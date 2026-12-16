# Playfield Sports Clubs

A role-based sports facility booking and operations frontend built on the
project's existing React 18, JavaScript, and Vite stack. The frontend runs
against a shared, persisted mock business model by default. It includes customer,
branch-staff, and company-admin portals; the Express and Flask sample services
remain in place and are not required when using mock mode.

## Run locally

Requirements: Node.js 18+ and Python 3.9+ [Python is only needed to run the
existing AI-service sample].

Install the existing dependencies:

```powershell
npm install
npm --prefix frontend install
npm --prefix backend install
```

Start the application:

```powershell
npm run dev
```

Open the Vite URL (usually `http://localhost:5173`). The app starts in the
administrator demo. Use **Demo as** in the top bar to switch among the three
sample roles. Demo records are stored in this browser's local storage and can
be cleared by removing the `playfield.mock-business.v1` and
`playfield.demo-session.v1` keys.

Run the frontend checks:

```powershell
npm --prefix frontend test
npm --prefix frontend run build
```

## Frontend structure

- `frontend/src/domain/` — shared roles, lifecycle states, and business helpers.
- `frontend/src/data/` — interconnected sample branches, users, facilities,
  bookings, payments, sessions, maintenance, notifications, and audit events.
- `frontend/src/services/platformApi.js` — asynchronous service contracts,
  mock/live adapter selection, validation, authorization simulation, and local
  persistence.
- `frontend/src/portals/` — customer booking, staff operations, and admin
  management screens.
- `docs/backend-api.md` — backend integration behavior and examples.
- `docs/openapi.yaml` — OpenAPI 3.1 contract for the live adapter.

The shared services return `{ data, meta }` envelopes and throw `ServiceError`
for predictable validation, authorization, conflict, and network failures.
Availability is calculated from operating hours, active bookings, temporary
holds, maintenance windows, slot duration, and facility reset buffers. Historical
booking prices are snapshots; booking and payment status remain independent.

## Configure the API adapter

The committed example configuration is [frontend/.env.example](frontend/.env.example).
For mock mode, copy it to `frontend/.env.local` and keep:

```dotenv
VITE_API_MODE=mock
VITE_MOCK_LATENCY_MS=180
VITE_API_PROXY_TARGET=http://localhost:3001
```

To connect a backend implementing the documented contract, set
`VITE_API_MODE=live`, set `VITE_API_PROXY_TARGET` to that API's origin, and
restart Vite. The frontend calls `/api/v1`; the current Express service is the
original task-board sample and does not implement these routes. The existing
FastAPI foundation in `backend/` currently covers account authentication and
profiles with JWTs, not the Playfield business routes or cookie-session
contract; it is not directly compatible without backend work or an agreed
adapter change. In live mode, sign-in uses the backend's email/password
endpoint and its HttpOnly session cookie; the frontend sends credentialed
requests and does not persist session secrets. Demo role switching is hidden.

## Prototype and security boundaries

Mock payments, refunds, booking confirmations, and analytics are development
records only; no real financial transaction is made. Local storage and
frontend role checks are for demonstration, not production security. The
backend must independently authenticate users, authorize every resource,
enforce branch scope, validate state transitions, and atomically protect
availability and payment operations. Do not put payment credentials or
production secrets in this frontend.

The board currently keeps tasks in the Express process memory; restarting the
API resets them. The Flask assistant is an integration stub, not a model.
Connect your preferred on-device model in `ai-service/app.py`.

## QuickCourt API foundation

The FastAPI/PostgreSQL backend foundation and the existing Express API are in
`backend/`. QuickCourt setup, migrations, authentication endpoints, and tests
are documented in [`backend/README.md`](backend/README.md). Run the FastAPI
service separately from the taskboard Express API.
