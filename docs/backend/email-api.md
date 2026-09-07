# Email Blaster API

A simple bulk-email tool: upload contacts, group them into segments, render a templated
email, and send a campaign via **Mailgun**. The surface is spread across four blueprints,
all scoped **per user** (by the `user_id` in the JWT) and guarded by `@token_required`.

| Blueprint | Prefix | Source |
| --- | --- | --- |
| `email_bp` | `/api/email` | `email_api/routes/email_routes.py` |
| `segments_bp` | `/api/email/segments` | `email_api/routes/segments_routes.py` |
| `campaign_bp` | `/api/campaigns` | `email_api/routes/campaign_routes.py` |
| `contacts_bp` | `/api/contacts` | `email_api/routes/contacts_routes.py` |

> [!NOTE]
> These **email-blaster contacts** (`email.contacts`) are a different table from the
> [ticket contacts](/backend/tickets-api#contacts) (`tickets.contacts`). They scope by
> `user_id` (a bare integer, no org), so the data is owned by an individual user rather than
> the org.

> [!TIP]
> At the time of writing, the frontend's `emailApi` client exposes **no endpoint functions**
> — the Email Blaster views are UI scaffolding. The backend documented here is ahead of the
> frontend wiring (see the frontend [Email Blaster module](/modules/email-blaster)).

## Sending — `email_bp` (`/api/email`)

### `POST /send` 🔒

Renders and sends a campaign to one or more recipients, then records it as a `Campaign`.

```json
{
  "campaign_name": "March Update",
  "recipient": "a@x.com, b@y.com",        // comma-separated
  "subject": "Hello",
  "body_type": "template" | "html",
  "message_body": "…",                     // raw HTML for body_type=html, or template message
  "template_name": "welcome",              // when body_type=template
  "template_values": { "logo_url": "…", "first_name": "…" }
}
```

- `body_type: "template"` renders `templates/emails/<template_name>.html` (Jinja) with
  `template_values`, plus the sender's `signature_url` as an `<img>` and any `logo_url`.
- `body_type: "html"` uses `message_body` directly.
- Each recipient is sent individually via Mailgun (`send_email_mailgun`, EU endpoint); the
  response reports per-recipient `sent`/`failed`.
- A `Campaign` row is saved with the rendered body.

Returns `{ "message": "Campaign sent", "results": [{ email, status }] }`. Missing required
fields → `400`; template render failure → `500`.

### `GET /templates` 🔒

Lists available templates by scanning `templates/emails/*.html` and extracting `{{ var }}`
placeholders:

```json
{ "templates": [{ "name": "welcome", "variables": ["first_name", "logo_url"] }], "status": "success" }
```

### `POST /render-preview` 🔒

Renders a template with supplied `template_values` + `message_body` and returns the **HTML**
(not JSON) for a live preview. `500` (`"Preview failed"`) on render error.

## Campaigns — `campaign_bp` (`/api/campaigns`) {#campaigns}

### `GET /list` 🔒

The caller's campaigns (newest first): `id`, `name`, `body_type`, `email_subject`,
`email_body`, `created_at`.

## Contacts — `contacts_bp` (`/api/contacts`) {#contacts}

### `POST /upload` 🔒

Bulk-import contacts from a **CSV** (`multipart`, field `file`). The CSV must have `email`
and `name` header columns (case-insensitive). Rows with an existing email **for that user**
are skipped.

```json
// 200
{ "message": "42 contacts uploaded", "status": "success" }
```

`400` for a missing/empty/non-CSV file or missing required columns.

### `GET /list` 🔒

The caller's contacts (newest first): `id`, `name`, `email`, `created_at`.

> [!WARNING]
> `email.contacts.email` is declared **globally unique**, not unique-per-user. If two users
> upload the same address, the second insert violates the constraint. The upload's duplicate
> check is also per-user, so it won't catch a collision with *another* user's contact. See
> [Known Issues](/backend/known-issues#email-blaster-contacts-are-globally-unique-by-email).

## Segments — `segments_bp` (`/api/email/segments`) {#segments}

Named groupings of contacts (many-to-many via `contact_segment`).

| Endpoint | Behavior |
| --- | --- |
| `GET /` 🔒 | List the caller's segments, each with its contacts. |
| `POST /create` 🔒 | Create a segment from `{ name, contact_ids }` (only the caller's contacts are linked). |
| `PUT /<id>` 🔒 | Rename and replace the segment's contact set. |
| `DELETE /<id>` 🔒 | Delete a segment. |
| `GET /<id>/contacts` 🔒 | Return just the segment's contact **emails** (for addressing a send). |

## External dependencies

| Concern | Detail |
| --- | --- |
| **Mailgun** | `send_email_mailgun()` posts to `https://api.eu.mailgun.net/v3/<domain>/messages` with `MAILGUN_API_KEY` / `MAILGUN_DOMAIN` / `MAIL_DEFAULT_SENDER`. |
| **Templates** | Jinja files in `templates/emails/` (e.g. `welcome.html`). |
| **Signature** | The sender's `User.signature_url` is injected into templated sends. |

See [Configuration](/backend/configuration#environment-variables) for the Mailgun variables.
