# Krikbuzz Live

Real-time cricket match centre with persistent PostgreSQL scoring, ordered Socket.IO replay, over-based predictions, moderated fan chat, and grounded Gemini AI commentary & match Q&A.

## Features (M1–M7)

- **M1 – Authentication & RBAC**: Firebase Google Sign-In verified cryptographically on the backend via `firebase-admin`, synced atomically to PostgreSQL `users` with `fan` and `admin` roles. Admin routes return HTTP `401` when unauthenticated and HTTP `403` for non-admin fans.
- **M2 – Persistent Cricket Scoring Engine**: Transaction-safe scoring engine (`src/server/scoring.ts` + `src/server/matchService.ts`) handling normal deliveries, wides, no-balls, byes, leg-byes, wickets, strike rotation, over/innings transitions, and full score reconstruction strictly from persisted `deliveries`.
- **M3 – Real-Time WebSocket Communication**: Socket.IO server attached to Express with monotonically increasing sequence numbers, persistent `match_events` history, automatic reconnection, and ordered `since` sequence replay with client deduplication.
- **M4 – Over-Based Predictions & Leaderboard**: One prediction per fan per upcoming over (`low` 0–5, `medium` 6–9, `high` 10+, `wicket`), auto-locked when the over begins, scored automatically when the over completes (`10 pts` exact, `3 pts` correct outcome, `0 pts` miss), and ranked live on `/leaderboard`.
- **M5 – Live Fan Chat & AI Moderation**: Persisted PostgreSQL fan chat with server-side sliding-window rate limiting (**5 messages / 10 seconds per user**, HTTP `429`), Gemini AI moderation returning **HTTP 422** before storage/broadcast for disallowed content, and strict rule-based fallback moderation if the AI service is unavailable.
- **M6 – AI Commentary & Ask the Match**: Server-side Gemini (`gemini-helium`) non-blocking ball-by-ball commentary stored with each delivery (transparent `AI` vs `Auto` labeling) and an interactive **Ask the Match** assistant grounded exclusively in live PostgreSQL snapshots.
- **M7 – Responsive & Accessible UI/UX**: Broadcast-grade deep navy + crisp light UI with `Barlow Condensed`, `Plus Jakarta Sans`, tabular numerals (`JetBrains Mono`), responsive desktop/tablet/mobile layouts, and loading/empty/error states.
- **Always-Live `demo` Simulator**: Backend-only simulator running every 2.6 seconds with a PostgreSQL lease lock (`simulator_locks`) preventing duplicate instances across restarts. Clearly labeled as simulated match data.

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Recharts, Socket.IO Client, Lucide React
- **Backend**: Node.js, Express, TypeScript (`tsx`), Socket.IO, Zod
- **Database**: PostgreSQL (Cloud SQL) + Drizzle ORM
- **Auth**: Firebase Authentication + `firebase-admin`
- **AI**: Google Gemini API (`@google/genai`, `gemini-helium`, server-side only)

## Key Commands

- `npm run dev` — Start full-stack Express + Socket.IO + Vite dev server on port 3000
- `npm run build` — Build production frontend bundle (`dist/`)
- `npm start` — Run production server (`tsx server.ts`)
- `npm run lint` — TypeScript type check (`tsc --noEmit`)
- `npm test` — Run automated cricket scoring & prediction unit tests

## Key API Endpoints

- `GET /api/health`
- `GET /api/auth/me` · `PATCH /api/auth/profile`
- `GET /api/matches` · `GET /api/matches/:matchId` · `GET /api/matches/:matchId/score`
- `GET /api/matches/:matchId/deliveries` · `GET /api/matches/:matchId/commentary` · `GET /api/matches/:matchId/events?since=<seq>`
- `GET /api/matches/:matchId/predictions` · `POST /api/matches/:matchId/predictions` · `GET /api/leaderboard`
- `GET /api/matches/:matchId/chat` · `POST /api/matches/:matchId/chat`
- `POST /api/matches/:matchId/ask` · `GET /api/matches/:matchId/ai-commentary`
- `GET /api/admin/overview` · `POST /api/admin/matches` · `PATCH /api/admin/matches/:matchId` · `POST /api/admin/matches/:matchId/deliveries` · `POST /api/admin/demo/reset` · `PATCH /api/admin/users/:userId/role`

## Known Limitations

- The `demo` match uses simulated cricket outcomes to provide an always-live feed and is explicitly labeled as simulated.
- Authentication uses Firebase Google Sign-In popup; email/password login is not enabled in the default OAuth setup.
- Live AI commentary and moderation depend on `GEMINI_API_KEY` availability; when unavailable, deterministic commentary and strict fallback moderation rules are used transparently.
