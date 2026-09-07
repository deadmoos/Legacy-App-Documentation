# Mailboxes API

**Blueprint:** `mailboxes_bp` · **Prefix:** `/api/tickets/mailboxes` · **Source:**
`api/tickets_api/routes/mailboxes_routes.py`

A **mailbox** is the connection record for a real email account the help desk receives
from (IMAP) and sends from (SMTP). Mailboxes come in two flavours, distinguished by
`owner_user_id`:

| Kind | `owner_user_id` | Who manages it | Tickets |
| --- | --- | --- | --- |
| **Personal** | the owning user | the owner (self-service) | auto-assigned to the owner |
| **Org / shared** | `NULL` | admins/superadmins | auto-assigned via group mapping |

All routes authenticate with `verify_jwt()`. Admin-gated routes use
`is_admin(payload)` (`admin`/`superadmin`).

## Credential encryption

IMAP and SMTP passwords are **never stored in plaintext**. On write they are encrypted with
**Fernet** and stored as `bytea` (`imap_password_enc`, `smtp_password_enc`):

```python
fernet = Fernet(os.environ["MAILBOX_ENCRYPTION_KEY"])   # at import time
...
mailbox.smtp_password_enc = fernet.encrypt(data["smtp_password"].encode())
```

They are decrypted only in-process: when [polling IMAP](/backend/email-ingestion),
[sending a reply](/backend/tickets-api#sending-replies), or testing a
connection. Listing endpoints never return passwords. The key is required at startup — see
[Getting Started](/backend/getting-started#configure-the-environment).

## List & inspect

### `GET /` (and `GET ""`) — list mailboxes

Returns mailboxes visible to the caller, by role and `scope`:

| Caller / `scope` | Returns |
| --- | --- |
| `scope=org` (admin only) | Org-wide mailboxes (`owner_user_id IS NULL`). Non-admins → 403. |
| admin / superadmin (default) | Org mailboxes + the caller's personal mailbox. |
| agent / end_user | The caller's personal mailbox + mailboxes linked to their groups. |

Each entry includes `email`, `type`, `display_name`, signature fields, and **non-secret**
IMAP/SMTP config (host/port/username/flags) — never passwords.

## Create & update

### `POST /` — create a mailbox

Creates a personal mailbox by default, or a shared one with `is_shared: true` (admins only).
Encrypts any provided `imap_password` / `smtp_password`.

```json
{
  "email": "support@org.com",
  "is_shared": true,
  "imap_host": "imap.org.com", "imap_port": 993, "imap_use_ssl": true,
  "imap_username": "support@org.com", "imap_password": "•••",
  "smtp_host": "smtp.org.com", "smtp_port": 587, "smtp_use_tls": true,
  "smtp_username": "support@org.com", "smtp_password": "•••",
  "smtp_from_name": "Org Support", "smtp_from_email": "support@org.com"
}
```

### `POST /user` — upsert my personal mailbox

The self-service path. If the caller already has a personal mailbox it is **updated**
(whitelisted fields + optional password re-encryption); otherwise a new `type: "personal"`
mailbox is created. Returns 200 (updated) or 201 (created).

### `PATCH /<id>` — update an org mailbox (admin)

Admin-only. Rejects personal mailboxes (use `POST /user` for those). Updates the whitelisted
connection fields and re-encrypts passwords only when a non-empty value is supplied.

## Test connections

| Endpoint | Auth | Tests |
| --- | --- | --- |
| `POST /test` | any | Raw IMAP login with the posted `host`/`port`/`username`/`password`. 200 on success, 400 with the error string otherwise. |
| `POST /test-connection` | any | The caller's **personal** mailbox: IMAP **and** SMTP. Falls back to the stored (decrypted) password when the request omits it. Returns `{ success, errors[] }`. |
| `POST /<id>/test-connection` | admin | An **org** mailbox: IMAP + SMTP, same pattern. |

SMTP testing chooses `SMTP_SSL` for port 465, otherwise `SMTP` + `starttls` when
`smtp_use_tls` is set — the same logic used when sending replies.

## Signatures

| Endpoint | Auth | Behavior |
| --- | --- | --- |
| `PATCH /<id>/signature` | owner (personal) or admin (org, same-org) | Sets `signature_html` + `signature_enabled`. Empty HTML forces `signature_enabled = false`. |
| `POST /<id>/signature-image` | owner (personal) or admin (org) | Uploads an image (`multipart`, field `image`, must be `image/*`) to S3 under `tickets/signatures/mailbox-<id>/…` and returns its public URL + `s3_key`. |

## Delete

Both delete routes require you to decide what happens to the mailbox's tickets:

| Endpoint | Auth | Body | Behavior |
| --- | --- | --- | --- |
| `DELETE /user` | owner | `{ action, target_mailbox_id? }` | Delete the caller's personal mailbox. `reassign` moves its tickets to another mailbox the caller owns; `delete` removes the tickets (cascade), then the mailbox. |
| `DELETE /<id>` | admin | `{ action, target_mailbox_id? }` | Delete an org mailbox. `reassign` moves tickets to another mailbox in the same org; `delete` removes tickets, then the mailbox. Also clears `group_mailboxes` links. |

`reassign` requires a valid `target_mailbox_id` (owned by the caller / in the same org, else
403); an invalid `action` returns 400. Personal-vs-org routes are not interchangeable
(each rejects the other kind).

## Mailbox types & the poller

The `type` field (`imap` / `personal` / `mailgun`) controls ingestion:

- `imap` / `personal` mailboxes with credentials are polled by the
  [IMAP worker](/backend/workers#imap-polling-worker).
- `mailgun` mailboxes are **skipped** by the poller — they receive mail through the
  [inbound webhook](/backend/email-ingestion#mailgun-inbound-webhook) instead.

See [Email Ingestion Pipeline](/backend/email-ingestion) for how a polled message becomes a
ticket, and [Tickets API → sending replies](/backend/tickets-api#sending-replies)
for the outbound SMTP path that consumes these credentials.
