# Krikbuzz Live architecture

This document describes the implementation in this repository and records the production observations listed under [Production deployment observations](#production-deployment-observations). It does not claim that the simulator is running.

## System diagram

```mermaid
flowchart LR
  Browser[React + Vite browser client]
  API[Express REST API]
  WS[WebSocket server at /ws]
  Mongo[(MongoDB via Mongoose)]
  Gemini[Gemini Developer API]
  Worker[Durable commentary worker]
  Simulator[Optional match simulator]

  Browser -->|REST JSON| API
  Browser <-->|ball, commentary, chat and lifecycle events| WS
  API --> Mongo
  WS --> Mongo
  Simulator -->|process delivery| Mongo
  Simulator -->|broadcast committed ball; notify worker| WS
  Simulator --> Worker
  Worker -->|claim jobs, persist text/status| Mongo
  Worker --> Gemini
  Worker -->|commentary event| WS
  API -->|Ask question/context| Gemini
  API -->|moderation request| Gemini
```

The Express app and WebSocket server share one Node HTTP server. `server/server.js` connects MongoDB before creating that server, starts the commentary worker, and optionally starts the `demo` simulator only when `DEMO_SIMULATOR_ENABLED=true`. The simulator defaults to a two-second interval and repairs stuck `demo` state by advancing the cycle while preserving every ball and the global sequence.

## Frontend/backend communication

The frontend's API helpers are in `client/src/lib/chatApi.js`. `VITE_API_BASE_URL` supplies the backend base URL; HTTPS becomes WSS for WebSocket URLs. The client loads matches and persisted ball history first, then connects to `/ws?matchId=...&since=...`. WebSocket delivery sequence numbers let it ignore duplicates, buffer out-of-order events, and request history when a gap appears. On reconnect it resumes from the last sequence held in client state.

REST routes registered in the current server:

| Route | Access | Use |
| --- | --- | --- |
| `GET /api/health` | Public | Read API/database readiness status. |
| `POST /api/auth/signup` | Public | Create a fan account and return a JWT. |
| `POST /api/auth/login` | Public | Verify credentials and return a JWT. |
| `GET /api/matches` | Public | List match state. |
| `GET /api/matches/:id/balls?since=...&cycleId=...` | Public | Read ball history after a sequence. Optional `cycleId` scopes the browser's initial load; omitted `cycleId` preserves the global all-cycle response. |
| `POST /api/matches/:id/simulate` | Admin JWT | Start the simulator for an eligible match. |
| `GET /api/matches/:id/commentary?cycleId=...` | Public | Read current or completed-cycle commentary history. |
| `POST /api/matches/:id/ask` | Public, rate limited | Ask a question against persisted match data. |
| `GET /api/matches/:id/chat?cycleId=...` | Public | Read up to the latest 50 messages for a cycle. |
| `POST /api/matches/:id/chat` | Fan/admin JWT | Moderate, persist, and publish a chat message. |
| `POST /api/matches/:id/predictions` | Fan/admin JWT | Save a prediction for the current over. |
| `GET /api/matches/:id/predictions/me?...` | Fan/admin JWT | Read the signed-in user's prediction for a context. |
| `GET /api/matches/:id/leaderboard` | Public | Read match leaderboard. |

The WebSocket endpoint is `/ws`, with query values `matchId`, optional `since`, and optional `cycleId`. Browser origins are checked against `CLIENT_URL` in production. Clients without an `Origin` header are allowed by the current verifier. WebSocket connection does not require a JWT. Chat and commentary sockets receive live events without replaying chat/commentary history; the web client loads bounded history for the active cycle over REST. Ball replay remains sequence based and follows the public `since` contract.

## MongoDB models and relationships

The schemas live in `server/models`:

| Model/collection | Main data and relationship |
| --- | --- |
| `Match` / `matches` | Stable unique `matchId`, active `cycleId`, teams, format, innings, aggregate/current score fields, status/result, sequence counter, and simulator lease. Innings are embedded subdocuments and store summary status plus exactly three completed highlights. |
| `MatchCycle` / `matchcycles` | Completed historical cycle snapshot keyed uniquely by `(matchId, cycleId)`. It stores result, innings snapshot, completion time, and final sequence. `matchId` refers to the stable match identity, not a Mongoose reference. |
| `Ball` / `balls` | One committed delivery with match/cycle identifiers, innings, globally increasing per-match `seq`, over/ball position, players, runs, extras, and wicket data. `(matchId, seq)` is unique. |
| `CommentaryJob` / `commentaryjobs` | Durable job and delivery snapshot keyed uniquely by `(matchId, cycleId, seq)`. It tracks status, attempts, retry time, lease, worker, safe error diagnostics, and completion time. |
| `Commentary` / `commentaries` | Generated line keyed uniquely by `(matchId, cycleId, seq)`, corresponding to a delivery/job identity. |
| `User` / `users` | Unique normalized email, name, password hash (excluded from normal query selection), and `fan` or `admin` role. |
| `Chat` / `chats` | Match/cycle, user ObjectId (`userId` references `User`), display-name snapshot, text, moderation flag, and timestamps. |
| `Prediction` / `predictions` | Match/cycle, user ObjectId (`userId` references `User`), innings, over, selected bucket, points, and evaluation state. Unique per `(matchId, cycleId, userId, innings, over)`. |

Predictions for a final partial over are settled at innings completion using all stored deliveries in that over, including extras. Points use the normal run buckets (`0-5`, `6-10`, `11+`). Updates filter on `isEvaluated: false`; startup and simulator recovery revisit unsettled predictions so a crash cannot score one twice or leave an ended innings pending. The leaderboard filters to the active `cycleId`.

`Ball`, `CommentaryJob`, and `Commentary` share match/cycle/sequence identity but use string match IDs rather than MongoDB foreign keys. `MatchCycle` preserves completed cycle summaries while the active match document advances. Chat history is cycle scoped; ball sequence remains global across cycles so replay can resume by `since` alone.

## Ball processing and WebSocket events

1. `processBall` validates the submitted delivery and opens a MongoDB session transaction.
2. Within the transaction, it reads the live match, assigns the next global sequence, creates the `Ball`, and creates a `CommentaryJob` containing a delivery snapshot. It updates the active innings and match counters, applies innings/match completion transitions, and saves the match. The ball and commentary job are committed atomically with the match update.
3. The simulator calls `broadcastBallAndQueueCommentary` only after `processBall` resolves. The ball event is broadcast immediately to match subscribers; the commentary worker is notified independently. A Gemini delay therefore does not block ball delivery.
4. A WebSocket subscriber first registers before replay, captures a sequence high-water mark, reads persisted balls through that boundary, then drains events accumulated during replay. Ball events carry `type: "ball"`, `seq`, and `ball`. A `connected` event reports the current sequence and match status. An optional `cycleId` selects a valid historical stream for cycle-scoped events.
5. Commentary events are cycle scoped and use a separate pending queue during connection replay. Chat events are scoped to both match and cycle. Innings transitions and match completion are also broadcast. A heartbeat sends pings every 30 seconds and terminates clients that fail to pong.

The React client reconnects with exponential delays capped at eight seconds and reconciles sequence gaps through REST ball history. Subscriber maps and request limiters are in process memory; running multiple backend instances would not share live subscribers or limiter state.

## Durable AI commentary job lifecycle

The `CommentaryJob` outbox record is created in the same database transaction as its ball. The worker starts when the API starts, polls every two seconds, and also receives a notification after a committed simulated delivery. It allows up to two concurrent jobs by default.

The worker atomically claims the oldest due pending job, or a processing job whose lease expired. Claiming sets `processing`, assigns a 25 second lease and worker ID, and increments `attempts`. It generates from the saved delivery snapshot, validates the response (single line, at most 280 characters and 40 words), and inserts the unique `Commentary` record. On Gemini failure, it saves the data-only fallback and marks the job completed. Safe diagnostic categories/status/request IDs are stored without raw provider error text. Expired leases allow a later worker/process to recover jobs abandoned by a crash. Shutdown stops polling and waits up to four seconds for in-flight work before reporting a remaining count; a still-processing job can be recovered after its lease expires.

Commentary is asynchronous and does not block ball persistence or broadcast. Gemini has a 2.5 second request timeout; on provider failure or timeout, the worker persists and broadcasts a concise template built only from the committed delivery snapshot. The unique `(matchId, cycleId, seq)` key makes the fallback race safe.

## Innings summaries

When an innings completes, the simulator claims its stored innings summary once and sends the completed innings plus persisted deliveries to Gemini. Exactly three validated lines are saved on the innings. A 30 second claim lease allows recovery after a process crash, including when the completed cycle has already moved into `MatchCycle`. If Gemini fails or returns anything other than three lines, the service saves exactly three highlights derived from the persisted score and deliveries. The scorecard displays the saved highlights.

## Gemini integration

`server/services/geminiService.js` wraps the Google GenAI SDK. It reads `GEMINI_API_KEY` on the server, uses `GEMINI_MODEL` or the code default `gemini-3.5-flash-lite`, applies request timeouts, normalizes provider errors, and logs only allowlisted diagnostics. The key is not required for process startup, but AI operations fail when it is missing or unavailable.

- **Commentary:** Gemini receives only the committed delivery facts and is instructed not to invent other match context.
- **Ask the Match:** Gemini receives the question plus a structured persisted context: current match/innings, aggregates, recent deliveries, and up to three completed cycle summaries. The active cycle includes up to 1,200 balls and is marked truncated when more exist. Instructions require an explicit insufficient-data response instead of unsupported inference. The endpoint limits question size and is rate limited in process memory.
- **Moderation:** Gemini receives the submitted chat text and must return exactly `ALLOW` or `REJECT`. Any provider error, malformed answer, or ambiguous output fails closed. A message is stored and broadcast only after moderation allows it.

Gemini output does not authoritatively update scores or delivery records. Tests in this repository mock provider behavior; they do not verify live model responses, quotas, or output quality. Available Gemini requests are limited by the selected model and Google project quota, so commentary, questions, and chat moderation can be delayed or unavailable when a quota is reached.

## Authentication and authorization

Signup hashes a password with bcryptjs and issues a JWT that expires in seven days. New accounts receive the `fan` role. Login compares the submitted password against the hash and is limited to ten attempts per IP in ten minutes. Non-string auth fields return 400. Protected routes require `Authorization: Bearer <token>`; middleware verifies the token with `JWT_SECRET` and reloads the user from MongoDB. The simulator route additionally requires `role === "admin"`. The client keeps the session in `sessionStorage`, checks token expiry on load, and clears it when an authenticated API request returns 401. Admins are provisioned with the guarded email promotion script; WebSocket subscriptions and read-only match/AI routes are public.

## Trade-offs and limitations

- Ball and commentary-job creation are transactional. This makes the outbox durable with the committed delivery, but requires a MongoDB deployment that supports transactions.
- Commentary uses persisted jobs, leases, and bounded concurrency; provider failures settle through a durable data-only fallback.
- Ball replay uses a global per-match sequence across cycles. Commentary and chat remain cycle scoped. The WebSocket server and rate limiters are process local, so the deployment guide recommends one backend instance.
- The optional simulator is disabled unless explicitly enabled. On Render's documented Free Web Service tier, a service can spin down after 15 minutes without qualifying inbound activity and can take about a minute to wake. A simulator running only in process memory can stop during sleep/restart; this tier does not guarantee an always-running match. Browser reconnect and persisted ball replay help clients recover after wake.
- Gemini free-tier access and quotas vary by model and project. Rate limits or quota exhaustion can interrupt AI features. Backend errors are normalized and chat moderation fails closed. Commentary always falls back to a stored delivery-only line after provider failure.
- The deployment uses Vercel for the frontend and Render for the backend. Render's dashboard reports **Live** and Vercel's dashboard reports **Ready**. The frontend loads and displays **LiveFeed Connected**; match data and Ask the Match were observed working. New per-ball AI commentary generation has not yet been verified in production. These observations do not establish that the simulator is running.

## Production deployment observations

- Frontend: [https://krikbuzz-live-rose-beta.vercel.app/](https://krikbuzz-live-rose-beta.vercel.app/)
- Backend: [https://krikbuzz-live-api-c63l.onrender.com](https://krikbuzz-live-api-c63l.onrender.com)
- Health endpoint: [https://krikbuzz-live-api-c63l.onrender.com/api/health](https://krikbuzz-live-api-c63l.onrender.com/api/health)
- Render dashboard status: **Live**.
- Vercel dashboard status: **Ready**.
- The frontend loads and displays **LiveFeed Connected**. Match data and Ask the Match were observed working.
- New per-ball AI commentary generation has **not** yet been verified in production.
- No claim is made that the simulator is running.
