# Krikbuzz Live

Krikbuzz Live is a live cricket match centre. The React client reads persisted match state and follows delivery, commentary, and chat updates from an Express service backed by MongoDB. A simulator generates match deliveries for the looping `demo` match when enabled.

## Features

- Match selector, live score and over view, innings scorecard, and match statistics.
- Persisted ball history with a WebSocket feed, automatic reconnect, and sequence replay after a gap or reconnect.
- Gemini delivery commentary with a persisted, data-only fallback line for every committed ball.
- Three stored innings highlights generated once per completed innings, with a data-only fallback.
- Fan account signup and login, moderated match chat, and cycle scoped chat history.
- Over run bucket predictions, per user prediction lookup, scoring, and a match leaderboard.
- Predictions on an innings-ending partial over are scored from every delivery in that over, including extras; the final partial over is bucketed by its total runs.
- Ask the Match answers based on a bounded context assembled from persisted match and delivery data.
- T20, ODI, and Test innings models and result processing.
- Current partnership, and a second-innings win probability estimate (a hand-written formula, not a trained model).
- Demo retention: only the current and previous `demo` cycles keep their balls and commentary.
- A persisted Gemini call budget for commentary and innings summaries.

## Technology

- Frontend: React 19, Vite 8, Tailwind CSS 4, and Lucide React.
- Backend: Node.js ES modules, Express 5, and the `ws` WebSocket package.
- Data: MongoDB with Mongoose.
- Identity: bcryptjs password hashing and seven day JSON Web Tokens.
- AI: Google Gemini Developer API through `@google/genai`.
- Checks: Node's built in test runner and ESLint.

## Architecture

The browser calls the backend REST API for match lists, history, chat, predictions, and Ask the Match. It connects to the same backend at `/ws` for live delivery, commentary, and chat events. MongoDB stores match state, balls, chat, predictions, commentary, and commentary jobs. See [ARCHITECTURE.md](ARCHITECTURE.md) for the data and event flows.

## Local setup

Prerequisites: a Node.js version compatible with the installed Vite 8 toolchain, npm, and a MongoDB deployment/URI. The API server connects to MongoDB before it starts accepting requests.

1. Clone the [GitHub repository](https://github.com/ARYANROY20/krikbuzz-live).
2. Install the two package trees:

   ```sh
   cd server
   npm install
   cd ../client
   npm install
   ```

3. Create `server/.env` from [`server/.env.example`](server/.env.example). Fill in a MongoDB URI and a long random JWT signing secret. Set `CLIENT_URL=http://localhost:5173` for the local Vite origin. Gemini credentials are only needed for AI commentary, Ask the Match, and chat moderation.
4. Create `client/.env.local` from [`client/.env.example`](client/.env.example) and set `VITE_API_BASE_URL=http://localhost:5000`.
5. Start the backend and frontend in separate terminals using the commands below.

The browser keeps its seven-day JWT in `sessionStorage`, checks expiry after a refresh, and clears the session after an authenticated request returns 401.

Do not commit local environment files. `VITE_API_BASE_URL` is public browser configuration and must never contain a database URI, JWT secret, or AI key.

### Environment variables

| Variable | Used by | Purpose |
| --- | --- | --- |
| `PORT` | Backend | HTTP and WebSocket listener port; defaults to `5000`. |
| `MONGODB_URI` | Backend | MongoDB connection string. Required in production. |
| `JWT_SECRET` | Backend | Signs and verifies account tokens. Required in production. |
| `CLIENT_URL` | Backend | Allowed browser origin for CORS and production WebSocket origin checks. Required in production. |
| `DEMO_SIMULATOR_ENABLED` | Backend | Set to `true` to automatically start the looping `demo` simulator. |
| `GEMINI_API_KEY` | Backend | Server side Gemini Developer API key. Required for successful Gemini requests, but not for server startup. |
| `GEMINI_MODEL` | Backend | Gemini model name; defaults in code to `gemini-3.5-flash-lite`. |
| `COMMENTARY_MAX_RPM` | Backend | Gemini calls per minute for commentary and summaries; default `8`. |
| `COMMENTARY_MAX_PER_DAY` | Backend | Gemini calls per day for commentary and summaries; default `350`. |
| `VITE_API_BASE_URL` | Frontend | Public backend base URL used to derive REST and WebSocket URLs. In local development, the client falls back to localhost when unset; production builds show a configuration error if missing. |
| `NODE_ENV` | Backend/runtime | When `production`, startup requires `MONGODB_URI`, `JWT_SECRET`, and `CLIENT_URL`, and production origin checks apply. |

The repository's safe backend template is [`server/.env.example`](server/.env.example); the client template is [`client/.env.example`](client/.env.example). Both contain placeholders, not working credentials.

### Run frontend and backend

From the repository root, use two terminals:

```sh
cd server
npm run dev
```

```sh
cd client
npm run dev
```

The backend listens on `PORT` (default `5000`); Vite serves the frontend on its configured development port (normally `5173`). For a backend production-style start, use `npm start` from `server`. To create and serve a frontend build, run `npm run build` and then `npm run preview` from `client`.

The API routes are mounted in `server/routes`: `GET /api/health`; `POST /api/auth/signup`; `POST /api/auth/login`; and match routes under `/api/matches` for match listing, balls, simulator start, commentary, Ask, chat, predictions, and leaderboard. WebSocket clients connect to `/ws` with a `matchId` query parameter. The deployed health endpoint is [https://krikbuzz-live-api-c63l.onrender.com/api/health](https://krikbuzz-live-api-c63l.onrender.com/api/health).

### Seed data and test accounts

`node seed/seedDemoMatch.js` from `server` can create a `demo` India vs Australia T20 match if one does not already exist. It requires a configured MongoDB connection and writes to that database. It does not create a user account. Set `DEMO_SIMULATOR_ENABLED=true` on Render to run the simulator automatically; it produces a ball about every two seconds and starts a new cycle without resetting the global sequence. Balls and commentary older than the previous `demo` cycle are deleted.

### Test login

Use this pre-created fan account to evaluate authenticated fan features:

- **Email:** `aryan.test@example.com`
- **Password:** `Krikbuzz@123`
- **Role:** `fan`

Fan accounts can also be created through the app's signup flow or `POST /api/auth/signup`; signup requires a name, email, and password of at least eight characters. There is no public admin signup. The protected simulator endpoint requires an existing user whose database role is `admin`. An operator can promote an account by email with `node seed/promoteUserToAdmin.js user@example.com --apply` after selecting a non-production `MONGODB_URI`; this script was not run as part of review.

## Tests and verification

Frontend, from `client`: `npm run test:chat`, `test:m6`, `test:live-match`, `test:predictions`, `npm run lint`, `npm run build`.

Backend, from `server`: run each `test:*` script in `package.json`. Database-backed tests need a dedicated replica-set database whose name contains `test`, set in `TEST_MONGODB_URI` (the integration and simulator tests also read `MONGODB_URI`; point it at the same test database). Never use production.

Last run on 31 December 2026 (commit `b35cd62`) against a local database: all scripts, lint and build passed. This includes two full match cycles with 50 local WebSocket clients receiving each checked ball within 1 second. Gemini is mocked in tests, and local timing does not measure the deployed service.

## Feature status

| Feature | Implemented in repository | Covered by tests run above | Production verified here |
| --- | --- | --- | --- |
| Live match REST data and WebSocket ball feed/replay | Yes | Yes, including client replay and WebSocket reliability tests | Yes: match data was observed working, and the frontend displayed “LiveFeed Connected” |
| Ball processing and innings/results | Yes | Yes, schema/rules/completion tests; DB transaction integration not run | No |
| Predictions and leaderboard | Yes | Yes, frontend prediction and backend prediction read/rules tests | No |
| Login/signup and protected actions | Yes | Yes, chat and simulator authorization tests | No |
| Fan chat and Gemini moderation | Yes | Yes, mocked/service and WebSocket tests | No live Gemini check |
| Gemini commentary and durable jobs | Yes | Yes, with test doubles | AI lines observed; on the free quota many balls use the template fallback |
| Ask the Match | Yes | Yes, service/controller tests | Yes: observed working in production |
| Public deployment | Deployment instructions exist in [`DEPLOYMENT.md`](DEPLOYMENT.md) | Not applicable | Render dashboard reports **Live**; Vercel dashboard reports **Ready** |

## AI usage log

The backend's shared Gemini service uses `GEMINI_API_KEY` and optional `GEMINI_MODEL` for three functions:

- **Commentary:** after a delivery is committed, the service sends that delivery's structured details to Gemini for one short line. Output is validated, persisted in `Commentary`, and broadcast asynchronously; every ball receives a Gemini line or the data-only fallback. On the free tier, most balls can receive the fallback.
- **Commentary fallback:** if Gemini fails, times out after 12 seconds, or the call budget is used up, a concise line built from that ball's persisted fields is saved and broadcast.
- **Innings summary:** when an innings completes, three highlights are generated from stored innings and delivery records and saved. A restart-safe claim prevents duplicate generation; Gemini failures use three stored-data highlights.
- **Ask the Match:** the service builds a bounded context from persisted current match state, up to 1,200 current-cycle balls, and up to three completed cycle summaries. It sends the user's question and this context to Gemini, instructing it to rely only on supplied data. Unsupported or missing facts should be identified as insufficient data.
- **Chat moderation:** before a submitted message is stored or broadcast, Gemini classifies it as `ALLOW` or `REJECT`. Invalid output and provider failure fail closed; messages are rejected or return a temporary unavailable response rather than being published unmoderated.

These are Gemini generated outputs, not independent scorekeeping. AI behavior depends on provider availability, model access, and quota. Unit tests use controlled test doubles and do not demonstrate live model quality or availability.

## Deployment and links

- Repository: [ARYANROY20/krikbuzz-live](https://github.com/ARYANROY20/krikbuzz-live)
- Deployment guide: [DEPLOYMENT.md](DEPLOYMENT.md), describing a Vercel frontend, Render backend, and MongoDB Atlas setup.
- Frontend: [https://krikbuzz-live-rose-beta.vercel.app/](https://krikbuzz-live-rose-beta.vercel.app/)
- Backend: [https://krikbuzz-live-api-c63l.onrender.com](https://krikbuzz-live-api-c63l.onrender.com)
- Health endpoint: [https://krikbuzz-live-api-c63l.onrender.com/api/health](https://krikbuzz-live-api-c63l.onrender.com/api/health)

Production observations: the frontend loads, match data and Ask the Match have worked, and Render logs have shown the simulator running. Availability depends on the simulator setting, Render sleep, and Gemini quota.

The deployment guide documents Render Free Web Service spin down after 15 minutes without qualifying inbound activity and a wake delay that can take about a minute. It also notes that Gemini quotas depend on the model and project and may limit AI calls.
