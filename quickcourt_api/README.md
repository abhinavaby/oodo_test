# QuickCourt backend

Phase 1 foundation for the QuickCourt API: FastAPI, PostgreSQL, database
migrations, customer accounts, JWT access/refresh tokens, role checks and
health/readiness endpoints. The API is served under `/api/v1`.

## Requirements

- Python 3.10+
- Docker Desktop (or a local PostgreSQL 16+ instance)

## Run locally (PowerShell)

```powershell
cd "C:\files\New folder\oodo_test\quickcourt_api"
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `JWT_SECRET_KEY` in `.env` to a random secret of at least 32 characters
before using the API outside local development. Start PostgreSQL and apply
the initial migration:

```powershell
docker compose up -d db
alembic upgrade head
uvicorn app.main:app --reload
```

The API is available at `http://localhost:8000`; interactive OpenAPI docs are
at `http://localhost:8000/docs`. Liveness is `GET /health`; database
readiness is `GET /ready`.

Run tests with:

```powershell
pytest
```

## Phase 1 endpoints

- `POST /api/v1/auth/register` — create a customer account
- `POST /api/v1/auth/login` — authenticate with email and password
- `POST /api/v1/auth/refresh` — rotate a refresh token
- `POST /api/v1/auth/logout` — revoke a refresh session
- `GET /api/v1/auth/me` — current user and role
- `GET`, `PATCH`, `DELETE /api/v1/users/me` — profile and account deactivation
- `GET /health`, `GET /ready` — liveness and dependency readiness

Access tokens are short-lived JWTs. Refresh-token identifiers are stored in
PostgreSQL so rotation, logout, and account deactivation can revoke sessions.
Registration always creates a `customer`; clients cannot choose privileged
roles. `require_roles(...)` is provided for protected routes added in later
phases. Passwords are Argon2-hashed and never stored in plaintext.

Success responses use `data` and `meta.request_id`; errors use the
specification's `error.code`, `error.message`, and `error.details` shape.
