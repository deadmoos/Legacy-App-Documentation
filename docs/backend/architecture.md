# Architecture

How the backend is wired together: the application factory, how blueprints map to URL
prefixes, the multi-schema database, cross-cutting middleware, and the conventions every
route follows.

## The application factory

Everything starts in `app.py`:

```python
def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)
    Config.validate(app)            # fail fast if DATABASE_URL / SECRET_KEY missing

    db.init_app(app)                # Flask-SQLAlchemy (extensions.py)
    migrate.init_app(app, db)       # Flask-Migrate
    CORS(app, supports_credentials=True, origins=Config.CORS_ORIGINS)

    # register blueprints (see table below) ...

    @app.after_request
    def add_no_cache_headers(response):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
        return response

    return app

app = create_app()                  # module-level instance for gunicorn (app:app)
```

The factory is used in three places: the `web` process (`gunicorn app:app`), and both
workers, which call `create_app()` and run inside `app.app_context()`.

`extensions.py` defines the shared `db` and `migrate` singletons so models and the factory
can import them without circular dependencies:

```python
# extensions.py
db = SQLAlchemy()
migrate = Migrate()
```

## Blueprint map

Each product domain is a Flask **blueprint**, registered with a `url_prefix`. Note that
several blueprints share the `/api/tickets` prefix — the ticketing domain is split across
files but presents one URL namespace.

| Blueprint | Registered prefix | Source file | Covered in |
| --- | --- | --- | --- |
| `auth_bp` | `/api/auth` | `auth_api/routes/auth_routes.py` | [Auth API](/backend/auth-api) |
| `tickets_bp` | `/api/tickets` | `tickets_api/routes/tickets_routes.py` | [Tickets API](/backend/tickets-api) |
| `notes_bp` | `/api/tickets` | `tickets_api/routes/notes_routes.py` | [Tickets API](/backend/tickets-api#notes) |
| `notifications_bp` | `/api/tickets` | `tickets_api/routes/notifications_routes.py` | [Tickets API](/backend/tickets-api#notifications) |
| `inbound_bp` | `/api/tickets` | `tickets_api/routes/inbound_routes.py` | [Email Ingestion](/backend/email-ingestion#mailgun-inbound-webhook) |
| `mailboxes_bp` | `/api/tickets/mailboxes` | `tickets_api/routes/mailboxes_routes.py` | [Mailboxes API](/backend/mailboxes-api) |
| `groups_bp` | `/api/groups` | `tickets_api/routes/groups_routes.py` | [Tickets API](/backend/tickets-api#groups) |
| `dealcalc_bp` | `/api/deal-calc` | `dealcalc_api/routes/dealcalc_routes.py` | [Deal Calculator API](/backend/deal-calc-api) |
| `email_bp` | `/api/email` | `email_api/routes/email_routes.py` | [Email Blaster API](/backend/email-api) |
| `segments_bp` | `/api/email/segments` | `email_api/routes/segments_routes.py` | [Email Blaster API](/backend/email-api#segments) |
| `campaign_bp` | `/api/campaigns` | `email_api/routes/campaign_routes.py` | [Email Blaster API](/backend/email-api#campaigns) |
| `contacts_bp` | `/api/contacts` | `email_api/routes/contacts_routes.py` | [Email Blaster API](/backend/email-api#contacts) |
| `attendance_bp` | `/api/attendance` | `attendance_api/routes/attendance_routes.py` | [Attendance API](/backend/attendance-api) |

Plus a bare health route:

```python
@app.route("/")
def health():
    return jsonify({"message": "Legacy Tools API is running"}), 200
```

> [!NOTE]
> The Email Blaster surface is spread across **four** prefixes (`/api/email`,
> `/api/email/segments`, `/api/campaigns`, `/api/contacts`). The frontend's
> [API Layer](/architecture/api-layer) maps its `emailApi` client onto these. Two
> different "contacts" concepts exist: **ticket contacts** under `/api/tickets/contacts`
> (a lightweight CRM built from email traffic) and **email-blaster contacts** under
> `/api/contacts` (CSV-uploaded marketing lists). They are unrelated tables in different
> schemas.

## Project layout

```
legacy-tools-dashboard-backend/
├── app.py                  # application factory + module-level `app`
├── auth.py                 # verify_jwt() — JWT decode + payload enrichment
├── config.py               # Config object (env vars) + validate()
├── extensions.py           # db, migrate singletons
├── utils.py                # trivial helpers (validate_email)
├── Procfile                # web / worker / escalation_worker process defs
├── requirements.txt
├── api/
│   ├── auth_api/routes/            # auth_routes.py
│   ├── tickets_api/
│   │   ├── routes/                 # tickets, notes, notifications, inbound,
│   │   │                           #   mailboxes, groups
│   │   ├── services/               # imap_ingest, email_normalizer,
│   │   │                           #   email_normalization_cache, fanout_tickets,
│   │   │                           #   mailgun_service
│   │   └── utils/                  # utils (visibility filter, short codes),
│   │                               #   s3_utils, contact_utils, spam_utils
│   ├── dealcalc_api/
│   │   ├── routes/                 # dealcalc_routes.py
│   │   └── services/               # calculations.py (pure ROI math)
│   ├── email_api/routes/           # email, campaign, contacts, segments
│   └── attendance_api/routes/      # attendance_routes.py
├── models/                 # SQLAlchemy models (see Data Model)
│   ├── user.py  rbac.py  ticketing_models.py
│   ├── email_models.py  dealcalc_models.py
│   └── hr/attendance_models.py
├── migrations/             # Alembic env + versions/
├── templates/emails/       # Jinja templates (welcome.html)
└── worker/                 # run_worker.py, run_escalation_worker.py
```

The consistent per-domain shape is **`routes/`** (HTTP handlers) → **`services/`**
(stateful business logic, e.g. the email pipeline) → **`utils/`** (pure helpers). Smaller
domains collapse the layers; the ticketing domain uses all three.

## Cross-cutting middleware

### CORS

`CORS(app, supports_credentials=True, origins=Config.CORS_ORIGINS)` allows credentialed
(cookie-bearing) cross-origin requests from a fixed whitelist:

```python
CORS_ORIGINS = [
    "https://legacy-tools-app.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
```

In production the SPA is same-origin via Vercel rewrites, so CORS mostly matters for local
development against `localhost:5173`.

### No-cache headers

The `after_request` hook stamps `Cache-Control: no-store…`, `Pragma`, and `Expires: 0` on
**every** response. The frontend's `vercel.json` does the same at the edge — defense in
depth so API data is never cached by the browser or CDN.

## Two auth paths

Routes authenticate in one of two ways, and the choice differs by module. This is a real
inconsistency to be aware of:

| Style | Used by | How errors surface |
| --- | --- | --- |
| `@token_required` decorator (`auth_routes.py`) | `auth`, `email`, `campaign`, `contacts`, `segments` | Returns JSON `{"message": ..., "status": "error"}` with 401/404. Injects `current_user`. |
| `verify_jwt()` helper (`auth.py`) | `tickets`, `notes`, `notifications`, `groups`, `mailboxes`, `attendance` | Calls `abort(401/404)` → Flask's default HTML error page. Returns an enriched **payload dict** (and optionally the `User`). |

Both read the JWT from the `token` cookie or `Authorization: Bearer` header. The full
mechanics — and the gotcha that `verify_jwt` re-issues a fresh `exp` it never uses — are in
[Authentication & RBAC](/backend/authentication).

## Conventions

- **Org scoping.** Handlers read `org_id` from the verified JWT payload and filter queries
  by it. They never trust an `org_id` from the request body.
- **Role checks.** Admin-only routes guard with `is_admin(payload)` (tickets/groups/
  mailboxes) or `require_admin(payload)` (attendance). Ticket visibility is computed by
  `ticket_visibility_filter(payload)`.
- **Timestamps.** Most models default to naive `datetime.utcnow()`. Attendance is the
  exception — it uses timezone-aware UTC (`datetime.now(timezone.utc)`) throughout. See
  [Known Issues → timezone handling](/backend/known-issues#mixed-timezone-aware-and-naive-datetimes).
- **Money/secrets stay server-side.** Mailgun keys, S3 credentials, SMTP passwords, and the
  Fernet key are only ever read here from the environment.

## Read next

- [Data Model](/backend/data-model) — the schemas and every table.
- [Authentication & RBAC](/backend/authentication) — identity, roles, and visibility.
- [Known Issues & Gotchas](/backend/known-issues) — the inconsistencies called out above.
