

\# Krikbuzz Live



Krikbuzz Live is a real-time cricket match platform featuring persistent match scoring, live updates, over-based predictions, fan chat, and Google Gemini AI-powered features.



\## Features



\- \*\*Authentication:\*\* Email/password signup and login with JWT-based authentication.

\- \*\*Role-Based Access Control:\*\* Fan and admin roles with protected admin endpoints.

\- \*\*Persistent Cricket Scoring:\*\* PostgreSQL-backed scoring for runs, extras, wickets, strike rotation, and innings transitions.

\- \*\*Real-Time Updates:\*\* Socket.IO communication with persistent match event history and ordered event replay.

\- \*\*Predictions:\*\* Over-based predictions with automatic scoring and leaderboard updates.

\- \*\*Fan Chat:\*\* Persistent match chat with rate limiting and AI-assisted content moderation.

\- \*\*Gemini AI:\*\* Match-related Q\&A, AI-generated commentary, and chat moderation.

\- \*\*Admin Dashboard:\*\* Match management, delivery updates, demo reset, and user role management.

\- \*\*Demo Simulator:\*\* A clearly labelled simulated match feed for demonstrating live scoring functionality.

\- \*\*Responsive UI:\*\* Cricket-focused interface for desktop, tablet, and mobile screens.



\## Technology Stack



\- \*\*Frontend:\*\* React 19, TypeScript, Vite, Tailwind CSS v4

\- \*\*Backend:\*\* Node.js, Express, TypeScript, Socket.IO

\- \*\*Database:\*\* PostgreSQL, Neon PostgreSQL, Drizzle ORM

\- \*\*Authentication:\*\* Email/password authentication, JWT

\- \*\*Validation:\*\* Zod

\- \*\*AI:\*\* Google Gemini API using `@google/genai`

\- \*\*Testing:\*\* TypeScript-based scoring and prediction tests



\## Project Structure



```text

krikbuzz-live/

├── src/

│   ├── db/

│   │   ├── schema.ts

│   │   ├── index.ts

│   │   └── drizzle.config.ts

│   ├── server/

│   │   ├── routes.ts

│   │   ├── scoring.ts

│   │   └── matchService.ts

│   └── ...

├── tests/

├── drizzle/

├── server.ts

├── package.json

├── README.md

└── .env.example

```



\## Getting Started



### Prerequisites



\- Node.js

\- npm

\- PostgreSQL database (local PostgreSQL or Neon)

\- Google Gemini API key for AI features



### Installation



Clone the repository:



```bash

git clone https://github.com/chennojubhargavi2710/krikbuzz-live.git

cd krikbuzz-live

```



Install dependencies:



```bash

npm install

```



Create a `.env` file using `.env.example` as a reference and configure the required environment variables.



### Environment Variables

Create a `.env` file in the project root. Use `.env.example` as a template.

| Variable | Description |
|---|---|
| `GEMINI_API_KEY` | Google Gemini API key. Required for Gemini-powered features. |
| `JWT_SECRET` | Secret used to sign authentication tokens. Set a stable, strong random value in production. |
| `SQL_HOST` | PostgreSQL hostname. |
| `SQL_USER` | PostgreSQL application database username. |
| `SQL_PASSWORD` | PostgreSQL application database password. |
| `SQL_DB_NAME` | PostgreSQL database name. |
| `SQL_ADMIN_USER` | Database username used by Drizzle Kit. |
| `SQL_ADMIN_PASSWORD` | Database password used by Drizzle Kit. |
| `AI_MODEL` | Optional Gemini model name. Defaults to `gemini-3.5-flash-lite`. |
| `AI_COMMENTARY_MODEL` | Optional model for AI commentary. Defaults to `AI_MODEL`. |
| `DEMO_AI_COMMENTARY` | Set to `false` to disable AI commentary in the demo simulator. |
| `APP_URL` | Application URL example/configuration value. |
| `ADMIN_EMAILS` | Admin email configuration example; verify usage before relying on it. |

`JWT_SECRET` has an ephemeral fallback in development, but configure a stable secret in production. Never commit `.env` or expose API keys, database passwords, or JWT secrets.
### Database Setup



The project uses Drizzle ORM with PostgreSQL.



After configuring the database environment variables, apply the schema:



```bash

npx drizzle-kit push --config=src/db/drizzle.config.ts

```



### Run Locally



Start the development server:



```bash

npm run dev

```



Open:



```text

http://localhost:3000

```



### Build and Test



Production build:



```bash

npm run build

```



TypeScript check:



```bash

npm run lint

```



Run tests:



```bash

npm test

```



\## Authentication and Test Logins



\- New users can register through the application's signup page.

\- Existing users can log in using their email and password.

\- Authentication uses JWT tokens.

\- Admin access is protected by server-side role checks.

\- No shared public test credentials are provided. Create a user through the signup flow to test fan functionality.

\- Use an appropriately configured admin account to test admin-only functionality.



Never publish real user passwords or private credentials in this repository.



\## API Endpoints



All API routes use the `/api` prefix.



### Health



\- `GET /api/health`



### Authentication



\- `POST /api/auth/signup`

\- `POST /api/auth/login`

\- `GET /api/auth/me`

\- `POST /api/auth/sync`

\- `PATCH /api/auth/profile`



### Matches and Scoring



\- `GET /api/matches`

\- `GET /api/matches/:matchId`

\- `GET /api/matches/:matchId/score`

\- `GET /api/matches/:matchId/deliveries`

\- `GET /api/matches/:matchId/balls`

\- `GET /api/matches/:matchId/commentary`

\- `GET /api/matches/:matchId/events`



### Predictions and Leaderboard



\- `GET /api/matches/:matchId/predictions`

\- `POST /api/matches/:matchId/predictions`

\- `GET /api/matches/:matchId/leaderboard`

\- `GET /api/leaderboard`



### Fan Chat and AI



\- `GET /api/matches/:matchId/chat`

\- `POST /api/matches/:matchId/chat`

\- `POST /api/matches/:matchId/ask`

\- `GET /api/matches/:matchId/ai-commentary`



### Admin



\- `GET /api/admin/overview`

\- `POST /api/admin/matches`

\- `PATCH /api/admin/matches/:matchId`

\- `POST /api/admin/matches/:matchId/deliveries`

\- `POST /api/admin/demo/reset`

\- `PATCH /api/admin/users/:userId/role`



\## Feature Status



| Feature | Status |

|---|---|

| Email/password authentication | Implemented |

| JWT authentication | Implemented |

| Fan and admin role checks | Implemented |

| Persistent PostgreSQL scoring | Implemented |

| Socket.IO match updates | Implemented |

| Event history and replay | Implemented |

| Over-based predictions | Implemented |

| Leaderboard | Implemented |

| Persistent fan chat | Implemented |

| Gemini AI moderation | Implemented with fallback |

| AI commentary | Implemented with fallback |

| Ask the Match | Implemented |

| Admin match management | Implemented |

| Demo match simulator | Implemented |



\## AI Usage Log



Google Gemini AI is integrated into the application for:



1\. \*\*Match Q\&A:\*\* Answers match-related questions using available match data.

2\. \*\*AI Commentary:\*\* Generates commentary for cricket match events.

3\. \*\*Chat Moderation:\*\* Assists in identifying inappropriate fan chat content.



AI requests are handled on the server. The Gemini API key is stored in environment variables and is not exposed in the frontend.



Fallback behavior is provided for supported AI features when the AI service is unavailable. Demo simulator events are simulated data and are labelled accordingly.



\## Deployment



The application is deployed as a Render Web Service and uses Neon PostgreSQL.



\- \*\*Live application:\*\* https://krikbuzz-live-cx7r.onrender.com/

\- \*\*Source repository:\*\* https://github.com/chennojubhargavi2710/krikbuzz-live



Production environment variables must be configured in the hosting platform. Do not commit production secrets.



\## Known Limitations



\- The demo simulator displays simulated cricket data and is not an official live sports data feed.

\- AI-generated features depend on Gemini API availability and configured API access.

\- Render's free web service may sleep after periods of inactivity, which can cause a delay when the application is opened again.



\## License



This project is developed as an independent project.
