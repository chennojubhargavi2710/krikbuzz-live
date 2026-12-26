

\# Krikbuzz Live — System Architecture



\## 1. Project Overview



Krikbuzz Live is a real-time cricket platform that provides live match information, ball-by-ball commentary, match predictions, leaderboards, fan chat, and AI-powered match assistance.



The application uses a React frontend, an Express and TypeScript backend, PostgreSQL for persistent storage, Socket.IO for real-time communication, and Google Gemini for AI-powered features.



\## 2. Technology Stack



| Layer | Technology |

|---|---|

| Frontend | React 19, TypeScript |

| Build Tool | Vite |

| Styling | Tailwind CSS |

| Backend | Node.js, Express, TypeScript |

| Real-time Communication | Socket.IO |

| Database | PostgreSQL |

| ORM | Drizzle ORM |

| AI Integration | Google Gemini API |

| Authentication | Email/password, password hashing, JWT |

| Database Hosting | Neon PostgreSQL |

| Application Hosting | Render |



\## 3. System Architecture Diagram



```mermaid

flowchart TB

&#x20;   U\["Users: Fans and Admins"]

&#x20;   FE\["React Frontend"]

&#x20;   API\["Express API Server"]

&#x20;   AUTH\["Authentication and Authorization"]

&#x20;   MATCH\["Match and Score Services"]

&#x20;   PRED\["Prediction and Leaderboard Services"]

&#x20;   CHAT\["Fan Chat and Moderation"]

&#x20;   AI\["Google Gemini AI"]

&#x20;   RT\["Socket.IO Real-time Communication"]

&#x20;   ORM\["Drizzle ORM"]

&#x20;   DB\[("Neon PostgreSQL")]



&#x20;   U --> FE

&#x20;   FE --> API

&#x20;   FE <--> RT

&#x20;   API --> AUTH

&#x20;   API --> MATCH

&#x20;   API --> PRED

&#x20;   API --> CHAT

&#x20;   CHAT <--> AI

&#x20;   MATCH <--> AI

&#x20;   API --> ORM

&#x20;   ORM <--> DB

&#x20;   RT <--> API

```



\## 4. Application Components



\### 4.1 Frontend



The frontend is developed using React and TypeScript.



Responsibilities:

\- Display match information and live scoreboards.

\- Show ball-by-ball commentary and match events.

\- Provide prediction and leaderboard interfaces.

\- Support fan chat and AI match assistance.

\- Provide administrative interfaces for match management.

\- Communicate with backend APIs and real-time services.



\### 4.2 Backend



The backend uses Node.js, Express, and TypeScript.



Responsibilities:

\- Handle HTTP API requests.

\- Authenticate users and validate JWT tokens.

\- Enforce role-based access for administrative operations.

\- Manage matches, innings, players, deliveries, and predictions.

\- Process chat messages and AI-related requests.

\- Persist application data using Drizzle ORM.

\- Broadcast relevant match updates through Socket.IO.



\### 4.3 Database



Neon PostgreSQL stores persistent application data. Drizzle ORM provides typed database queries and schema management.



The database contains nine primary tables.



\## 5. Database Design



| Table | Purpose |

|---|---|

| `users` | Stores user identity, email, username, role, password hash, and timestamps. |

| `matches` | Stores match details, teams, venue, format, status, toss information, and result. |

| `players` | Stores players associated with matches and their team and role information. |

| `innings` | Stores innings scores, wickets, overs, extras, and current player references. |

| `deliveries` | Stores individual ball records, runs, extras, wickets, players, and commentary. |

| `match\_events` | Stores ordered match events and their JSON payloads. |

| `predictions` | Stores user predictions, actual outcomes, and awarded points. |

| `chat\_messages` | Stores match-related fan chat messages and moderation information. |

| `simulator\_locks` | Stores simulator ownership and lock expiry information. |



\### 5.1 Main Relationships



\- A user can create multiple matches through the administrative functionality.

\- A match can have multiple players.

\- A match can have multiple innings.

\- An innings can contain multiple deliveries.

\- Deliveries reference the relevant match, innings, and player records.

\- A match can contain multiple match events.

\- A user can submit predictions for multiple match overs.

\- A match can contain multiple predictions and chat messages.

\- Simulator locks identify the active owner for a match.



\### 5.2 Data Integrity



The database uses:

\- Primary keys to identify records.

\- Foreign keys to maintain relationships.

\- Unique constraints to prevent duplicate records in important operations.

\- Indexes to support frequently used queries.

\- Cascading deletes where dependent records should be removed with their parent records.

\- Timestamps to track record creation and updates.



Delivery and match-event sequence numbers help preserve event ordering. Prediction uniqueness is enforced for a user, match, innings, and over.



\## 6. Main Application Data Flow



\### 6.1 Authentication



1\. A user registers or logs in using email and password.

2\. The backend validates the submitted credentials.

3\. Password hashes are used for credential verification.

4\. The backend issues a JWT after successful authentication.

5\. Protected API requests use the token for authentication.



\### 6.2 Match Updates



1\. Match data is created or updated through the application.

2\. The backend processes the operation.

3\. Match, innings, and delivery information is persisted in PostgreSQL.

4\. Match events are recorded with sequence numbers.

5\. Relevant updates are communicated to connected clients using Socket.IO.



\### 6.3 Predictions and Leaderboard



1\. An authenticated user submits a prediction for a match over.

2\. The backend validates and stores the prediction.

3\. Prediction status and actual match outcomes are evaluated.

4\. Points are awarded based on the prediction result.

5\. Leaderboard data is calculated from recorded prediction results.



\### 6.4 Fan Chat and AI



1\. A user submits a message in a match chat.

2\. The backend processes the message and moderation flow.

3\. AI-assisted moderation can use Google Gemini, with fallback rules where applicable.

4\. Accepted messages are stored in PostgreSQL.

5\. Match-related AI questions are processed through the backend's Gemini integration.



\## 7. API Organization



The application exposes REST API endpoints for:



\- Authentication and user profiles.

\- Match listings and match details.

\- Scores, innings, deliveries, balls, commentary, and events.

\- Predictions and leaderboards.

\- Fan chat and AI match assistance.

\- Match simulation.

\- Administrative match and user management.



The API is organized under `/api`, with authentication, match, leaderboard, chat, AI, and admin route groups.



\## 8. Deployment Architecture



\- The frontend and backend application are deployed through Render.

\- PostgreSQL is hosted on Neon.

\- The backend connects to Neon using environment-based database configuration and SSL.

\- Google Gemini API access is configured through an environment variable.

\- Application secrets and database credentials are stored as deployment environment variables rather than committed to source control.



\## 9. Design Decisions and Trade-offs



\### PostgreSQL



A relational database was selected because matches, innings, deliveries, users, and predictions have clear relationships and require consistent data storage.



\### Drizzle ORM



Drizzle provides TypeScript-friendly schema definitions and database queries. It also allows schema changes to be managed through migrations or schema push workflows.



\### REST APIs and Socket.IO



REST APIs handle normal data retrieval and updates. Socket.IO supports real-time communication without requiring clients to repeatedly request the same updates.



\### JWT Authentication



JWT provides stateless authentication for protected API requests. Role-based authorization separates administrative operations from normal fan operations.



\### Event Sequence Numbers



Sequence numbers provide an ordering mechanism for deliveries and match events. Unique constraints help prevent duplicate sequence entries.



\### AI Integration with Fallbacks



Google Gemini provides AI-powered features. Fallback handling helps retain basic application functionality when AI services are unavailable.



\### Demo Match Simulator



A dedicated demo match identifier supports simulated live-match functionality. Simulator locks help coordinate simulator ownership.



\## 10. Security Considerations



\- Passwords are stored as hashes rather than plaintext.

\- JWT secrets and API keys are configured through environment variables.

\- Protected endpoints require authentication.

\- Administrative operations require appropriate authorization.

\- Database access uses environment-based credentials and SSL.

\- Sensitive environment files are excluded from source control.



\## 11. Current Limitations and Future Improvements



Potential improvements include:

\- Automated integration and end-to-end testing.

\- More comprehensive monitoring and error reporting.

\- Improved caching for frequently requested match data.

\- Expanded match data provider integrations.

\- Stronger production-grade rate limiting and abuse prevention.

\- Additional load and concurrency testing for real-time match updates.



\---



\*\*Project:\*\* Krikbuzz Live

\*\*Database:\*\* Neon PostgreSQL

\*\*Architecture:\*\* React frontend + Express backend + PostgreSQL + Socket.IO + Gemini AI
