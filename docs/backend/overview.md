# Backend Overview

This is the one-screen mental model of the **Legacy Tools backend** — a single
**Flask** application that serves every `/api/*` request the [frontend](/guide/introduction)
makes. The pages that follow drill into each layer; start here for the shape of the
whole thing.

The backend is the **source of truth** for all data and **all authorization**. The Vue
SPA only renders what this API returns and only *hides* UI it thinks a user can't use —
every real access decision is made here (see [Authentication & RBAC](/backend/authentication)).

## What it is

- A **Flask 3** app assembled by an application factory (`create_app()` in `app.py`).
- Backed by **PostgreSQL on Supabase** via SQLAlchemy + Flask-Migrate (Alembic).
- Five product domains behind one API: **Auth/RBAC, Support Tickets, Deal Calculator,
  Email Blaster, Attendance**.
- Two long-running **workers** (IMAP polling + SLA escalation) alongside the web process.
- Integrated with **Mailgun** (transactional + inbound email), **IMAP/SMTP** (per-mailbox
  send/receive), and **AWS S3** (attachments & media).

## The layers

```
 Procfile
   ├── web:  gunicorn app:app ──────────────► Flask app (create_app)
   ├── worker: run_worker.py ───────────────► IMAP poll loop (every 60s)
   └── escalation_worker: run_escalation_worker.py ► SLA escalation (every 2h)

 Flask app  (app.py → create_app)
    │   • config from env (config.py)        • CORS (credentials, whitelist)
    │   • db + migrate init                  • global no-cache headers
    ▼
 Blueprints  (url_prefix per domain)
    │   /api/auth   /api/tickets   /api/tickets/mailboxes   /api/groups
    │   /api/deal-calc   /api/email   /api/campaigns   /api/contacts   /api/attendance
    ▼
 Auth gate  (auth.py / token_required)
    │   • JWT from `token` cookie or Authorization: Bearer
    │   • enriches payload: user_id, email, org_id, role, group_ids
    ▼
 Route handlers
    │   • RBAC + org scoping (ticket_visibility_filter, is_admin, require_admin)
    ▼
 SQLAlchemy models  (multi-schema: public, tickets, email, dealcalc, hr)
    │
    ▼
 PostgreSQL (Supabase)        External: Mailgun · IMAP/SMTP · AWS S3
```

## The product domains

| Domain | Blueprint prefix(es) | Source | Docs |
| --- | --- | --- | --- |
| **Auth & users** | `/api/auth` | `api/auth_api/` | [Auth API](/backend/auth-api) |
| **Support tickets** | `/api/tickets`, `/api/groups` | `api/tickets_api/` | [Tickets API](/backend/tickets-api) |
| **Mailboxes** | `/api/tickets/mailboxes` | `api/tickets_api/routes/mailboxes_routes.py` | [Mailboxes API](/backend/mailboxes-api) |
| **Email ingestion** | `/api/tickets/inbound` + workers | `api/tickets_api/services/` | [Email Ingestion](/backend/email-ingestion) |
| **Deal Calculator** | `/api/deal-calc` | `api/dealcalc_api/` | [Deal Calculator API](/backend/deal-calc-api) |
| **Email Blaster** | `/api/email`, `/api/campaigns`, `/api/contacts` | `api/email_api/` | [Email Blaster API](/backend/email-api) |
| **Attendance** | `/api/attendance` | `api/attendance_api/` | [Attendance API](/backend/attendance-api) |

## Request lifecycle (happy path)

1. The browser sends a same-origin `/api/...` request; the session **cookie** rides along
   automatically (`withCredentials` on the frontend, `supports_credentials` in CORS).
2. Flask routes the path to the matching **blueprint** by `url_prefix`.
3. The handler validates the JWT — either via the `@token_required` decorator
   (auth/email modules) or by calling `verify_jwt()` directly (tickets/groups/attendance).
   See [Authentication & RBAC](/backend/authentication#two-auth-paths).
4. The decoded payload carries `user_id`, `email`, `org_id`, `role`, and `group_ids`. The
   handler scopes its query to the caller's **org** and **role** (e.g.
   `ticket_visibility_filter`).
5. SQLAlchemy reads/writes the relevant schema; side effects (send email via SMTP/Mailgun,
   upload to S3) happen inline.
6. The response is JSON, and an `after_request` hook stamps **no-cache** headers on
   everything.

## Background processing

Two of the most important behaviours happen **outside** the request cycle, in worker
processes:

- **Inbound email → tickets.** `worker/run_worker.py` polls every enabled IMAP mailbox
  on a 60-second loop, normalizes each message once, and fans it out into one or more
  tickets. Mailgun-hosted mailboxes are fed by the `/api/tickets/inbound` webhook instead.
  Full detail in [Email Ingestion Pipeline](/backend/email-ingestion).
- **SLA escalation.** `worker/run_escalation_worker.py` checks every 2 hours for overdue
  open tickets and emails the responsible group's escalation recipients. See
  [Background Workers](/backend/workers).

## Core architectural facts

| Topic | Decision | Why it matters |
| --- | --- | --- |
| **App assembly** | Single `create_app()` factory; blueprints registered by `url_prefix` | One process serves all domains; the worker processes reuse the same factory for app context. |
| **Database** | Postgres on Supabase, organized into **schemas** (`public`, `tickets`, `email`, `dealcalc`, `hr`) | Domain isolation at the DB level. Alembic is told to ignore Supabase-managed schemas. See [Data Model](/backend/data-model). |
| **Multi-tenancy** | Every domain row is scoped by `org_id` | Org is read from the JWT, never trusted from the request body. |
| **Authorization** | Role + group rules enforced **server-side** in each handler | The frontend's role checks are UX only; this layer is the real gate. |
| **Auth transport** | JWT in an HttpOnly `token` cookie (also accepts `Authorization: Bearer`) | XSS can't read the token; the app is cookie-CSRF-relevant (see [Authentication](/backend/authentication)). |
| **Secrets at rest** | Mailbox IMAP/SMTP passwords are **Fernet-encrypted** (`MAILBOX_ENCRYPTION_KEY`) | DB compromise alone does not leak mailbox credentials. |
| **Two auth styles** | `@token_required` decorator *vs* `verify_jwt()` helper coexist | A known inconsistency — they return different error shapes. See [Known Issues](/backend/known-issues). |

## What the backend deliberately does *not* do

- It does **not** trust `org_id`, `role`, or identity from the request body — only from the
  verified JWT.
- It does **not** store mailbox passwords in plaintext — they are Fernet-encrypted blobs.
- It does **not** sanitize outbound/stored email HTML for XSS — rendering safety is left to
  the client (a cross-cutting concern flagged in
  [Known Issues](/backend/known-issues#email-html-is-not-sanitized-for-xss)).
- It does **not** run inbound email processing in the request path for IMAP — that is a
  worker loop; only Mailgun inbound is synchronous.

## Read next

- [Getting Started](/backend/getting-started) — run it locally, env vars, migrations.
- [Architecture](/backend/architecture) — the app factory, blueprints, and conventions.
- [Data Model](/backend/data-model) — every table, by schema.
- [Authentication & RBAC](/backend/authentication) — how identity and permissions work.
