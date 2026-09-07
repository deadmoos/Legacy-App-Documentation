# Configuration & Deployment

Everything the backend needs to run: environment variables, the `Config` object, CORS, and
how it's deployed alongside the frontend.

## The `Config` object

`config.py` loads a `.env` (via `python-dotenv`) and exposes a `Config` class that
`create_app()` applies with `app.config.from_object(Config)`. `Config.validate(app)` is the
startup gate:

```python
@staticmethod
def validate(app):
    if not app.config.get("SQLALCHEMY_DATABASE_URI"):
        raise RuntimeError("❌ DATABASE_URL is missing")
    if not app.config.get("SECRET_KEY"):
        raise RuntimeError("❌ SECRET_KEY is missing")
```

So `DATABASE_URL` and `SECRET_KEY` are the only **formally validated** variables — but
several others are required in practice because they're read at **import time** (see the
warnings below).

## Environment variables

### Core

| Variable | Required | Read via | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | ✅ | `Config` | SQLAlchemy connection string (Supabase Postgres). Validated at startup. |
| `SECRET_KEY` | ✅ | `Config` | Flask secret (signs the session cookie used by the Deal Calculator). Validated at startup. Defaults to `"changeme"` if the env var is absent — but `validate()` still passes, so **set it**. |
| `JWT_SECRET_KEY` | ✅ (in practice) | `Config` **and** `os.environ` | Signs/verifies session JWTs. `Config` falls back to `SECRET_KEY`, **but** `auth.py`'s `verify_jwt()` reads `os.environ['JWT_SECRET_KEY']` directly — so it must be present in the environment for the ticketing/attendance routes to work. See the gotcha below. |
| `MAILBOX_ENCRYPTION_KEY` | ✅ | `os.environ` | Fernet key for mailbox IMAP/SMTP passwords. Read at **import time** in `tickets_routes.py`, `mailboxes_routes.py`, `imap_ingest.py` — the app won't start without it. |

### AWS S3

| Variable | Default | Purpose |
| --- | --- | --- |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | — | S3 credentials (attachments, media, signatures). |
| `AWS_REGION` | `eu-west-2` | S3 region. |
| `AWS_S3_BUCKET` | — | Bucket name. **Required to import the Deal Calculator blueprint** (`raise RuntimeError` at module load if unset). |
| `S3_PREFIX` | `dealcalc/` | Key prefix for Deal Calculator media. |
| `PUBLIC_CDN_BASE` | `""` | Optional CDN base for public URLs. |

Ticketing attachments use a fixed `tickets/` prefix.

### Mailgun & SMTP

| Variable | Default | Used by |
| --- | --- | --- |
| `MAILGUN_API_KEY` | — | OTP emails, Email Blaster sends, escalation emails (EU endpoint, hardcoded). |
| `MAILGUN_DOMAIN` | — | Mailgun domain. |
| `MAIL_DEFAULT_SENDER` | `noreply@legacypsl.co.uk` | From address for Mailgun sends. |
| `MAILGUN_BASE_URL` | `https://api.mailgun.net/v3` | Read by `services/mailgun_service.py` (a generic helper). |
| `MAILGUN_FROM`, `MAILGUN_REPLY_TO` | — | Read by `services/mailgun_service.py`. |
| `SMTP_SENDER` | `sales@legacypsl.co.uk` | Deal Calculator share emails (direct SMTP). |
| `SMTP_SERVER` | `smtp.office365.com` | Deal Calculator SMTP host. |
| `SMTP_PORT` | `587` | Deal Calculator SMTP port. |
| `SMTP_PASSWORD` | — | Deal Calculator SMTP password. |
| `FRONTEND_BASE_URL` | `https://legacy-tools-app.vercel.app` | Builds share links & escalation deep links. |

> [!NOTE]
> Per-**mailbox** SMTP/IMAP credentials (for ticket send/receive) are **not** environment
> variables — they're stored encrypted in the `mailboxes` table. The env-level `SMTP_*` vars
> only serve the Deal Calculator.

> [!WARNING]
> **`JWT_SECRET_KEY` must be set explicitly.** `token_required` (auth/email routes) verifies
> with `current_app.config["JWT_SECRET_KEY"]`, which falls back to `SECRET_KEY`. But
> `verify_jwt` (tickets/attendance/etc.) verifies with `os.environ['JWT_SECRET_KEY']`. If the
> env var is unset, the two halves of the app effectively use **different signing keys** (or
> `verify_jwt` raises `KeyError`). Always set `JWT_SECRET_KEY` to the same value the rest of
> the app expects. See [Known Issues](/backend/known-issues#jwt_secret_key-is-read-two-different-ways).

### CORS

`Config.CORS_ORIGINS` is a fixed whitelist (credentialed requests allowed):

```python
CORS_ORIGINS = [
    "https://legacy-tools-app.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
```

Add new frontend origins here. In production the SPA is same-origin via Vercel rewrites, so
CORS mainly matters for local dev.

## Deployment

The backend deploys **Heroku-style** from the `Procfile`:

```
web: gunicorn app:app
worker: python worker/run_worker.py
escalation_worker: python worker/run_escalation_worker.py
```

| Process | Scale | Notes |
| --- | --- | --- |
| `web` | horizontal | Stateless HTTP. `gunicorn app:app` serves `create_app()`'s module-level `app`. |
| `worker` | **1** | IMAP poller — see [Background Workers](/backend/workers#imap-polling-worker). |
| `escalation_worker` | **1** | SLA escalation — see [Background Workers](/backend/workers#sla-escalation-worker). |

### How the frontend reaches it

The browser only ever talks to the **frontend's** origin. The frontend's `vercel.json`
**rewrites** `/api/<service>/*` to this backend's host, so there's no CORS in production and
the host is a config-only swap:

```
/api/auth/:path*       → https://…herokuapp.com/api/auth/:path*
/api/tickets/:path*    → https://…herokuapp.com/api/tickets/:path*
/api/deal-calc/:path*  → https://…herokuapp.com/api/deal-calc/:path*
…
```

The exact rewrite list (and the known gap that `/api/attendance/*` is **not** rewritten) is
documented on the frontend side in [API Layer](/architecture/api-layer#production--vercel-rewrites).

### Database

Postgres is hosted on **Supabase**. Schema changes ship as Alembic migrations
(`flask db upgrade`); `migrations/env.py` filters out Supabase-managed schemas so
autogenerate stays scoped to the app's own schemas. See
[Data Model → migrations](/backend/data-model#migrations).

## Startup checklist

1. `DATABASE_URL`, `SECRET_KEY`, `JWT_SECRET_KEY`, `MAILBOX_ENCRYPTION_KEY` set.
2. `AWS_S3_BUCKET` (+ credentials) set — required for import.
3. Mailgun + Deal Calculator SMTP vars set if those features are used.
4. New frontend origins added to `CORS_ORIGINS`.
5. `flask db upgrade` applied.
6. `web` + one `worker` + one `escalation_worker` running.

See [Getting Started](/backend/getting-started) for local setup and
[Known Issues](/backend/known-issues) for the configuration gotchas referenced above.
