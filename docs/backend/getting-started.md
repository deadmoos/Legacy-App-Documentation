# Getting Started

This page covers running the **backend** (`legacy-tools-dashboard-backend`) locally,
configuring its environment, applying database migrations, and how it is deployed.

## Prerequisites

- **Python 3.11+** (the repo ships a `venv/`, but create your own for development).
- **PostgreSQL** access — in practice a **Supabase** Postgres instance. The app expects the
  custom schemas `public`, `tickets`, `email`, `dealcalc`, and `hr` to exist (created by
  the migrations).
- Credentials for the external services you intend to exercise: **Mailgun**, **AWS S3**, and
  a **Fernet key** for mailbox password encryption.

## Install

```bash
# from the backend repo root
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

## Configure the environment

Configuration is read from environment variables (via `python-dotenv`, so a local `.env`
file works). `config.py` centralizes most of them into the `Config` object;
`Config.validate(app)` fails fast if `DATABASE_URL` or `SECRET_KEY` is missing.

The full catalogue — which variable is read where, and which are required vs optional — is
in [Configuration & Deployment](/backend/configuration#environment-variables). The minimum
to boot the web app:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLAlchemy connection string (Supabase Postgres). **Required.** |
| `SECRET_KEY` | Flask secret. **Required.** |
| `JWT_SECRET_KEY` | Signs/verifies session JWTs (falls back to `SECRET_KEY`). |
| `MAILBOX_ENCRYPTION_KEY` | Fernet key for mailbox IMAP/SMTP passwords. **Required to import the tickets blueprints** — see the note below. |

> [!IMPORTANT]
> `MAILBOX_ENCRYPTION_KEY` is read at **import time** in several tickets modules
> (`fernet = Fernet(os.environ["MAILBOX_ENCRYPTION_KEY"])` in
> `tickets_routes.py`, `imap_ingest.py`, and `mailboxes_routes.py`). If it is unset, the
> whole app fails to start with a `KeyError`/`raise`, because `app.py` imports those
> blueprints during `create_app()`. Generate one with
> `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.

## Run the dev server

```bash
# Flask debug server on http://localhost:5000
python app.py
```

`app.py` ends with `app = create_app()` and `app.run(debug=True)`, so running the module
directly starts the development server on port **5000** — which is exactly the host the
frontend's Vite proxy targets (see the frontend
[API Layer](/architecture/api-layer#development--vite-proxy)).

The health check confirms it is up:

```bash
curl http://localhost:5000/
# {"message": "Legacy Tools API is running"}
```

## Database migrations

The project uses **Flask-Migrate** (Alembic). Migrations live in `migrations/versions/`.

```bash
# apply all migrations to the configured DATABASE_URL
flask db upgrade

# after changing a model, autogenerate a new revision
flask db migrate -m "describe the change"
flask db upgrade
```

> [!NOTE]
> `migrations/env.py` sets `include_schemas=True` and an `include_object` filter that
> **skips the Supabase-managed schemas** (`auth`, `vault`, `storage`, `realtime`) so
> Alembic never tries to drop or alter Supabase's own tables. Keep that filter intact when
> editing `env.py`. More in [Data Model → Migrations](/backend/data-model#migrations).

## Run the workers

Inbound email and SLA escalation run as **separate processes**, not inside the web server:

```bash
# IMAP poller — pulls new mail into tickets every 60s
python worker/run_worker.py

# SLA escalation — emails overdue tickets' escalation recipients every 2h
python worker/run_escalation_worker.py
```

Both create their own Flask app context via `create_app()` and loop forever. See
[Background Workers](/backend/workers) for what each one does and how to operate them.

## Process model (Procfile)

Deployment is **Heroku-style** via the `Procfile`:

```
web: gunicorn app:app
worker: python worker/run_worker.py
escalation_worker: python worker/run_escalation_worker.py
```

| Process | Command | Role |
| --- | --- | --- |
| `web` | `gunicorn app:app` | Serves the HTTP API. Scales horizontally. |
| `worker` | `python worker/run_worker.py` | IMAP polling loop. **Run a single instance** (no cross-process locking beyond the per-message DB claim). |
| `escalation_worker` | `python worker/run_escalation_worker.py` | SLA escalation loop. Single instance. |

The frontend reaches this backend in production through **Vercel rewrites** (`/api/* →
Heroku`), so the browser only ever talks to one origin. Deployment specifics are in
[Configuration & Deployment](/backend/configuration#deployment).

## Tech stack reference

| Concern | Library | Notes |
| --- | --- | --- |
| Web framework | `Flask` 3.1 | App factory in `app.py`. |
| WSGI server | `gunicorn` 23 | Production `web` process. |
| ORM | `SQLAlchemy` 2.0 + `Flask-SQLAlchemy` 3.1 | Multi-schema models. |
| Migrations | `alembic` + `Flask-Migrate` 4.1 | `migrations/`. |
| DB driver | `psycopg2-binary` | PostgreSQL (Supabase). |
| Auth | `PyJWT` 2.10, `bcrypt` 4.3 | JWT sessions, bcrypt password hashes. |
| Crypto | `cryptography` (Fernet) | Mailbox password encryption. |
| Email (in) | `imap-tools` 1.11 | IMAP polling. |
| Email (out) | `smtplib` (stdlib), Mailgun via `requests` | Per-mailbox SMTP + Mailgun. |
| HTML parsing | `beautifulsoup4`, `bleach` | Email body cleaning. |
| Storage | `boto3` 1.40 | AWS S3 attachments/media. |
| Finance math | `numpy-financial`, `numpy` | Deal Calculator. |

> [!TIP]
> Exact versions are pinned in `requirements.txt`. The frontend's
> [Getting Started](/guide/getting-started) covers the other half of running the full app
> locally (Vite dev server + this backend on port 5000).
