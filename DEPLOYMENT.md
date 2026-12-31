# Krikbuzz Live deployment guide

This guide describes the current Vercel + Render + MongoDB Atlas setup. The project is not deployed by this document.

## Render backend

Create one Render **Web Service** from this repository:

- Root directory: `server`
- Runtime: Node
- Build command: `npm install` (there is no backend compile step)
- Start command: `npm start`
- Use one backend instance. WebSocket subscribers and unrelated in-process request counters are not shared between instances. The commentary/summary Gemini budget is stored in MongoDB and shared by backend instances.
- Render supplies `PORT`; the server listens on it.

Set these environment variables in the Render service dashboard:

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGODB_URI` | Atlas application connection string; keep it in Render secrets |
| `JWT_SECRET` | Long random signing secret; keep it in Render secrets |
| `CLIENT_URL` | Exact Vercel site origin, with no path, for example `https://your-project.vercel.app` |
| `GEMINI_API_KEY` | Gemini Developer API key from Google AI Studio; keep it in Render secrets |
| `GEMINI_MODEL` | Model available to the project's Gemini API tier, for example `gemini-3.5-flash-lite` |
| `COMMENTARY_MAX_RPM` | Shared maximum Gemini calls per minute for ball commentary and innings summaries; defaults to `8` |
| `COMMENTARY_MAX_PER_DAY` | Shared maximum Gemini calls per day for ball commentary and innings summaries; defaults to `350`, resetting at midnight America/Los_Angeles |
| `DEMO_SIMULATOR_ENABLED` | `true` to automatically run the looping `demo` simulator |

Do not set API secrets in Vercel. Production startup refuses to run if `MONGODB_URI`, `JWT_SECRET`, or `CLIENT_URL` is missing. CORS and browser WebSocket connections accept only the configured `CLIENT_URL`; command-line/non-browser WebSocket clients with no `Origin` remain supported.

### Free service behavior

Render Free Web Services can spin down after 15 minutes without inbound HTTP requests or inbound messages on existing WebSocket connections. They can take about a minute to wake on the next request/connection. Browsers reconnect automatically and the ball feed uses sequence replay after reconnect. Set `DEMO_SIMULATOR_ENABLED=true` to start the `demo` loop automatically. The simulator repairs stuck demo state by starting another cycle while keeping sequence numbers. Balls and commentary older than the previous `demo` cycle are deleted. Render sleep or restart pauses the in-process loop until the service wakes; this tier does not provide an always-running match. [Render free-service limits](https://render.com/docs/free)

## Vercel frontend

Create a Vercel project from the same repository:

- Root directory: `client`
- Framework preset: Vite
- Build command: `npm run build`
- Output directory: `dist`

Set this Vercel environment variable for Production (and Preview if needed):

| Variable | Value |
| --- | --- |
| `VITE_API_BASE_URL` | Deployed Render backend base URL, for example `https://your-service.onrender.com` |

This value is public because Vite embeds it in browser assets. It must contain only the backend URL, never an API key, database URI, or JWT secret. REST and WebSocket URLs derive from it; HTTPS maps to WSS. If the value is missing in a production build, the app displays a configuration error instead of using localhost. Deploy again after changing the Vite environment variable so the new value is embedded in the built assets.

For local development, copy `client/.env.example` to an ignored local environment file and use the local backend URL.

## MongoDB Atlas

1. In Atlas Network Access, allow the Render service's documented outbound IP ranges for its region. Do not use `0.0.0.0/0` as a permanent shortcut. If the free Render service's outbound ranges cannot be safely allowlisted for this Atlas project, treat that as a deployment blocker rather than opening the cluster to all addresses.
2. Create a dedicated database user for the application with only the permissions it needs on the Krikbuzz database. Keep the operator account separate from the application user.
3. Store the connection string only as Render's `MONGODB_URI` secret. Never put it in Vercel or commit it.

### Required indexes

The models declare these indexes (MongoDB also creates the standard `_id_` index for each collection):

| Collection | Declared index | Purpose |
| --- | --- | --- |
| `matches` | `{ matchId: 1 }`, unique | Stable match identity |
| `users` | `{ email: 1 }`, unique | One account per email |
| `balls` | `{ matchId: 1, seq: 1 }`, unique | Global sequence uniqueness within a match |
| `balls` | `{ matchId: 1 }` | Match filtering |
| `matchcycles` | `{ matchId: 1, cycleId: 1 }`, unique | One record per historical cycle |
| `predictions` | `{ matchId: 1 }` | Match filtering |
| `predictions` | `{ matchId: 1, cycleId: 1, userId: 1, innings: 1, over: 1 }`, unique | One user prediction per over and cycle |
| `commentaries` | `{ matchId: 1, cycleId: 1, seq: 1 }`, unique | One commentary record per delivery and cycle |
| `commentarygeminiusages` | `{ scope: 1 }`, unique | Persistent shared commentary/summary Gemini minute and day counters |
| `chats` | `{ matchId: 1, cycleId: 1, createdAt: -1, _id: -1 }` | Cycle-scoped chronological history |
| `chats` | `{ matchId: 1 }` | Match filtering |

### Read-only index verification

Before changing production index behavior, inspect Atlas Data Explorer's **Indexes** view for each collection above, or use a read-only `mongosh` session connected to the selected database and run only:

```javascript
db.matches.getIndexes()
db.users.getIndexes()
db.balls.getIndexes()
db.matchcycles.getIndexes()
db.predictions.getIndexes()
db.commentaries.getIndexes()
db.chats.getIndexes()
```

Compare each index's key order and `unique` flag with the table. These commands only read metadata. Do not use `createIndex`, `dropIndex`, `syncIndexes`, migrations, or seed scripts for this check.

Mongoose currently has automatic index creation enabled by default. It may create schema-declared indexes after connecting, but does not remove existing indexes. For production, disabling `autoIndex` is reasonable **only after** verifying that every required index above already exists in the deployment database and resolving any missing or conflicting index through a separately reviewed maintenance plan. This deployment preparation does not change index settings and does not verify the live Atlas database.

The repository also contains `server/seed/migrateMatchesToInnings.js` (writes match documents only with `--apply`) and `server/seed/migratePredictionCycleIndex.js` (with `--apply`, creates the cycle-aware unique index and drops an obsolete index). Neither is part of `npm start`; do not configure either as a Render pre-deploy or start command.

## Admin simulator

Signup creates fan accounts only; there is no public admin signup or in-app admin provisioning endpoint. An authorized database operator must verify the intended account and grant its `role` as `admin` through a controlled Atlas administrative workflow. Keep that operator access separate from the Render application's database credentials, audit the grant, and do not expose admin credentials to the browser.

Promote an existing account with `node seed/promoteUserToAdmin.js user@example.com --apply` from `server` after confirming that `MONGODB_URI` points to the intended database. The script requires `--apply` and is not run by deployment.

After signing in as that administrator, use the existing protected endpoint with the intended match ID (normally `demo`):

```http
POST /api/matches/demo/simulate
Authorization: Bearer <administrator JWT>
Content-Type: application/json

{"action":"start"}
```

There is no public simulator control route. The API does not currently expose a stop action; stopping the service stops the process-local simulator and releases its lease through the existing lifecycle.

## AI usage

The backend uses the Gemini Developer API through the server-side `GEMINI_API_KEY`; do not add the key to Vercel or frontend variables. `GEMINI_MODEL` selects one model for commentary, Ask AI, and moderation. Gemini free-tier access is model- and project-specific and has finite request and token quotas. Ball commentary and innings summaries share a MongoDB-backed cap of 8 requests per minute and 350 per Los Angeles calendar day by default. After Gemini returns HTTP 429, those two features pause Gemini requests for 60 seconds and immediately persist their template fallback. Ask the Match and moderated fan chat do not use this commentary budget. Commentary is requested for every ball while the budget allows; other balls get the template line, and every committed ball is still broadcast. This deployment does not enable paid billing or configure Vertex AI. Google states that free-tier prompts and responses may be used to improve its products, so avoid sending private or sensitive content under that tier; check Google's current pricing and data terms before enabling AI traffic.

## Health and operations

`GET /api/health` returns HTTP 200 with `{ "status": "ok", "database": "connected" }` when Mongoose is connected. If the connection is unavailable, it returns HTTP 503 with `{ "status": "unavailable", "database": "disconnected" }`. It does not return connection details or internal errors.

The backend sends WebSocket ping frames every 30 seconds and terminates clients that fail to pong. SIGTERM and SIGINT stop the existing simulator lifecycle, close WebSocket clients and servers, close HTTP, then disconnect Mongoose. Render can still restart instances during deploys or idle sleep; clients reconnect and resume through persisted ball sequence replay.
