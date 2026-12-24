# Support Tickets API

The flagship domain: a shared-inbox helpdesk. Email arrives via
[IMAP polling or Mailgun](/backend/email-ingestion) and becomes **tickets** with threaded
messages, internal notes, assignees, statuses, priorities, SLA due dates, and group-based
visibility.

This page documents the whole ticketing HTTP surface, which spans several blueprints that
all sit under `/api/tickets` (plus groups under `/api/groups`):

| Blueprint | Source | Surface |
| --- | --- | --- |
| `tickets_bp` | `tickets_routes.py` | tickets, thread, send, merge, batch, contacts, spam rules, stats, calendar, users |
| `notes_bp` | `notes_routes.py` | ticket notes (add/list/delete/pin) |
| `notifications_bp` | `notifications_routes.py` | `@mention` notifications |
| `groups_bp` | `groups_routes.py` (`/api/groups`) | groups, members, leaders, group→mailbox mapping |

[Mailboxes](/backend/mailboxes-api) live under `/api/tickets/mailboxes` and are documented
separately.

> [!IMPORTANT]
> Every ticket-reading endpoint starts from `ticket_visibility_filter(payload)`, so all
> results are already scoped to what the caller's **role + org + group** allow. See
> [Authentication & RBAC → ticket visibility](/backend/authentication#ticket-visibility).
> All routes here authenticate via `verify_jwt()` and fail with `abort(...)`.

## Tickets

### `GET /` (and `GET ""`) — list tickets

Paginated, filterable, searchable list. Each row is enriched with computed fields via
correlated subqueries (last message direction/preview/sender, whether the customer has
responded, contact id, overdue flag in the **user's timezone**).

**Query params:**

| Param | Effect |
| --- | --- |
| `status` | Comma-separated list, e.g. `open,pending`. |
| `priority` | Exact match. |
| `group_ids` | Comma-separated ids; supports the literal `unassigned`. |
| `assignee_ids` | Comma-separated ids; supports `unassigned`. |
| `search` | Matches short_code, subject, internal_subject, requester, and any message sender/`to`/`cc`/`bcc` (Postgres `unnest`). |
| `updated_since` | ISO datetime; returns only tickets with newer `last_activity_at` (polling). |
| `page`, `limit` | Pagination (defaults `1`, `25`; `limit` is clamped to 1–100). |

Response: `{ tickets: [...], total, page, limit, pages }`, with `Cache-Control: no-store`.
Ordered by `last_activity_at` desc. Each ticket carries `is_unread` for the **calling user**
(see [Read state](#read-state)).

### Read state {#read-state}

Read/unread is **per agent**, like a shared Gmail inbox: one agent opening a ticket does not
mark it read for anyone else. Stored in `tickets.ticket_reads (ticket_id, user_id,
last_read_at)`. A ticket is unread for a user when:

1. they explicitly marked it unread (row exists, `last_read_at` NULL), or
2. a customer message landed after they last read it (`tickets.last_inbound_at >
   last_read_at`, or no row at all).

`last_inbound_at` is stamped with the **server clock** on every inbound message (IMAP
fan-out and Mailgun), not the email's `Date` header, which can predate a read when polling
lags. Agent replies, notes, and field edits never make a ticket unread. Tickets that existed
before this feature have `last_inbound_at` NULL and read as "read" until their next customer
reply.

| Endpoint | Body | Effect |
| --- | --- | --- |
| `POST /<id>/read` | none | Mark read for the caller. Called by the detail view on open. |
| `POST /batch/read` | `{ ticket_ids, read: bool }` | Mark read / unread for the caller. Out-of-visibility ids are skipped. |

### `POST /` — create ticket

Creates an outbound ticket (agent-initiated email) **or** a note-only ticket. Auto-assigns
based on the chosen mailbox: a group-mapped mailbox sets `group_id`; a personal mailbox
sets `assignee_id`. `due_at` is seeded from the org SLA.

```json
{
  "subject": "Welcome call",
  "mailbox_id": 4,
  "requester_email": "lead@example.com",   // omit + as_note:true for a note-only ticket
  "priority": "normal",
  "body": "Hi there…",
  "body_html": "<p>Hi there…</p>",
  "tags": []
}
```

| Behavior | Detail |
| --- | --- |
| `as_note: true` or no `requester_email` | Stores a `TicketNote` instead of an outbound `TicketMessage`. Requires `body`. |
| otherwise | Stores an outbound `TicketMessage`. Requires `body`. |
| contact memory | A `requester_email` up­serts a `manual`-source [ticket contact](#contacts). |

Returns `{ id, short_code }` (201).

### `GET /<id>` — single ticket

Metadata only (no thread). 404 if outside the caller's visibility.

### `GET /<id>/messages` — messages

The message list (no notes), each with presigned S3 URLs for its attachments.

### `GET /<id>/thread` — full conversation

The endpoint the ticket detail screen renders. Merges **messages + notes** into one
timeline and sorts them:

1. pinned notes first,
2. then "Merged data from…" log notes,
3. then everything by timestamp.

For each item it rewrites attachment references so the client gets working links: raw S3
URLs embedded by the ingestion normalizer are swapped for **presigned** URLs, and inline
`cid:` references are resolved to presigned URLs by `cid`. Author display names are resolved
from a preloaded email→name map.

### `PATCH /<id>` — update fields

Enforces same-org (`ticket.org_id == payload.org_id`, else 403). Updatable when present:
`status`, `priority`, `assignee_id`, `group_id`, `due_at` (parsed flexibly), and
`internal_subject`.

### `GET /stats` — counts

`{ active, closed }` counts within the caller's visibility (`active` = status ≠ `closed`).

## Sending replies — `POST /<id>/send` {#sending-replies}

The most involved endpoint. Sends a reply/forward over **the mailbox's own SMTP server**
(not Mailgun) and records the outbound message. `multipart/form-data`.

**Form fields:** `from_mailbox_id` (required), `mode` (`reply` | `forward`), `subject`
(falls back to the ticket subject / `Fwd:`), `to` (comma-separated; defaults to requester),
`cc`, `bcc`, `body_html` / `body_text`, plus file parts `attachments`, `inline_images` with
parallel `inline_cids`, and `forward_attachment_ids` (re-attach existing S3 objects).

**Flow:**

1. Authorize the mailbox (a personal mailbox may only be used by its owner, else 403).
2. Decrypt the mailbox's SMTP password (Fernet) and build a MIME `EmailMessage`. Inline
   images are added as `related` parts with `Content-ID`; files and forwarded S3 objects are
   added as attachments. Threading headers (`In-Reply-To`/`References`) are set from the last
   message, except in `forward` mode.
3. Connect via `SMTP_SSL` (port 465) or `SMTP` + `starttls`, log in, send.
4. Persist an outbound `TicketMessage` (with a generated `Message-ID`), up­sert
   `outbound`-source [contacts](#contacts) for every recipient, bump `last_activity_at`, and
   upload the attachments/inline images to S3.

| Response | When |
| --- | --- |
| `200` | `{ "status": "sent" }`. |
| `400` | Missing/invalid `from_mailbox_id`. |
| `403` | Caller doesn't own the personal mailbox. |
| `409` | Duplicate outbound `Message-ID` detected. |
| `500` | SMTP send failed (`Send failed: …`). |

> [!NOTE]
> A `save_to_sent_folder()` helper exists to APPEND the sent message to the mailbox's IMAP
> *Sent* folder, but the call is **commented out** — sent mail is not mirrored back to the
> provider's Sent folder.

## Reopen rules

Inbound customer activity reopens a dormant ticket. `reopen_ticket_if_closed()` (and the
fan-out step) promote a ticket from `closed` or `waiting_customer` back to `open` when a new
**inbound** message lands. Outbound messages never change status. Any move back to `open`
(including an agent's `PATCH`) restarts the SLA; see
[SLA restart on reopen](/backend/workers#sla-restart-on-reopen) and
[Email Ingestion](/backend/email-ingestion).

## Merge

| Endpoint | Behavior |
| --- | --- |
| `GET /merge-lookup?code=<short_code>` | Resolve a ticket by short code (within visibility) for the merge dialog. |
| `POST /merge` | Merge `merge_ticket_ids` into `primary_ticket_id`. Re-parents messages, notes, and attachments to the primary (tagging each with `merged_from = <original short_code>`), deletes the merged tickets, and adds a "Merged data from…" log note. |

Both operate within `ticket_visibility_filter`, so you can only merge tickets you can see.

## Batch operations

| Endpoint | Body | Effect |
| --- | --- | --- |
| `DELETE /batch` | `{ ticket_ids }` | Delete (ORM cascade removes messages/notes/attachments). |
| `PATCH /assign` | `{ ticket_ids, assignee_id }` | Bulk reassign. |
| `PATCH /batch/status` | `{ ticket_ids, status }` | Bulk status change. `status` validated against the allowed set. |

All three intersect `ticket_ids` with the caller's visibility first, so out-of-scope ids are
silently skipped.

## Calendar & history

| Endpoint | Purpose |
| --- | --- |
| `GET /calendar-summary?start=&end=&assignee_id=` | Per-day counts (`overdue`, `due_today`, `open`, `due_future`) over a date range, computed in the user's timezone. Admins may pass `assignee_id` (uses the `relaxed` visibility filter). |
| `GET /by-date-summary?date=&assignee_id=` | Tickets due on a specific day (past = that day only & not closed; today = due-or-open; future = that day). |
| `GET /conversation-history?email=` | All visible messages to/from a given email address, split into `sent` / `received` (max 100). |

## Users — `GET /users`

Lists assignable users for dropdowns, scoped by role:

- **admin/superadmin** → all active users in the org (with `role` and `group_ids`).
- **agent** → active users in groups where the caller is a **leader**, plus the caller
  themselves.

## Notes

Internal, agent-only annotations. Add/list/delete/pin live in `notes_routes.py`; editing
lives in `tickets_routes.py`. All under `/api/tickets`.

| Endpoint | Behavior |
| --- | --- |
| `POST /<ticket_id>/notes` | Add a note (`multipart/form-data`: `body_html`, `body_text`, `attachments`, `inline_images` + `inline_cids`). Falls back to extracting plain text from HTML. Detects `@mentions` and creates [notifications](#notifications). Uploads attachments to S3. |
| `GET /<ticket_id>/notes` | List notes (ascending). |
| `DELETE /<ticket_id>/notes/<note_id>` | Delete a note (must belong to the ticket). |
| `PATCH /<ticket_id>/notes/<note_id>` | Edit `body_html`; records `updated_by`/`updated_at` and appends to `edit_log` (JSONB). |
| `PATCH /<ticket_id>/notes/<note_id>/pin` · `/unpin` | Pin (unpins others first) / unpin. One pinned note sorts to the top of the thread. |

**@mention notifications:** the note body is scanned for `@Name` tokens, matched against
org users by display name, and a `mention` `Notification` is created for each matched user
(except the author).

> [!CAUTION]
> `notes_routes.py` calls `abort(...)` on its validation/permission branches but never
> imports `abort` from Flask. Those branches (empty note, cross-ticket note id) raise a
> `NameError` → 500 instead of the intended 400/403. The happy paths are unaffected. See
> [Known Issues](/backend/known-issues#notes_routespy-uses-abort-without-importing-it).

## Notifications

In-app `@mention` notifications (`notifications_bp`, under `/api/tickets`).

| Endpoint | Behavior |
| --- | --- |
| `GET /notifications?unseen=true` | The caller's notifications (newest first, max 50); `unseen=true` filters to unseen. |
| `PATCH /notifications/<id>/read` | Mark one as seen (must belong to the caller). |

## Contacts (ticket CRM) {#contacts}

A lightweight contact book built passively from email traffic (`tickets.contacts`), distinct
from [Email Blaster contacts](/backend/email-api#contacts). Admin-only except autocomplete.

| Endpoint | Auth | Behavior |
| --- | --- | --- |
| `GET /contacts/autocomplete?q=` | any | Prefix search (≥2 chars), non-spam, ranked by recency + interaction count, max 15. |
| `GET /contacts` | admin | Paginated list with `spam` and `search` filters. |
| `PATCH /contacts/<id>/spam` | admin | Toggle `is_spam`. |
| `DELETE /contacts/<id>` | admin | Delete a contact. |

Contacts are up­serted automatically during inbound ingestion and outbound sends via
`upsert_contact()` (bumps `interaction_count`, updates `last_seen_at`).

## Spam rules

Per-org ingestion filters (`tickets.spam_rules`) evaluated by
[`is_spam_email()`](/backend/email-ingestion#spam-filtering).

| Endpoint | Behavior |
| --- | --- |
| `GET /spam-rules` | List the org's rules. |
| `POST /spam-rules` | Create a rule (`rule_type` ∈ `email`/`domain`/`subject`, `value`). |
| `PATCH /spam-rules/<id>` | Toggle `is_active`. |

> [!CAUTION]
> The `spam-rules` handlers reference `SpamRule`, but `tickets_routes.py` does **not** import
> it (it's missing from the top-level `from models import …`). As written, every
> `/api/tickets/spam-rules` call raises a `NameError` → 500. Adding `SpamRule` to the import
> fixes all three. See
> [Known Issues](/backend/known-issues#spam-rule-endpoints-reference-an-unimported-model).

## Groups

Group CRUD, membership, leadership, and group→mailbox mapping (`groups_bp`, under
**`/api/groups`**). Admin-only for mutations; reads enforce same-org. Groups drive ticket
auto-assignment and leader visibility.

| Endpoint | Auth | Behavior |
| --- | --- | --- |
| `GET /` (and `""`) | any (org-scoped) | List the org's groups with escalation settings. |
| `POST /` | admin | Create a group. |
| `PUT /<id>` | admin | Update `name`, `escalation_email`, `escalation_emails[]`, `escalation_enabled`. |
| `DELETE /<id>` | admin | Delete (removes members + mailbox links first). |
| `POST /<id>/members` | admin | Add a user to the group. |
| `GET /<id>/members` | any (same-org) | List members with `is_leader`. |
| `DELETE /<id>/members/<user_id>` | any | Remove a member. |
| `POST /<id>/members/<user_id>/leader` | any | Set/clear `is_leader`. |
| `GET /<id>/mailboxes` | any (same-org) | Mailboxes linked to the group. |
| `POST /<id>/mailboxes` | any | Bulk-link mailboxes (`mailbox_ids`). |
| `DELETE /<id>/mailboxes/<mailbox_id>` | any | Unlink a mailbox. |

The `escalation_emails` + `escalation_enabled` settings are consumed by the
[escalation worker](/backend/workers#sla-escalation-worker). Group→mailbox links drive
[inbound auto-assignment](/backend/email-ingestion#auto-assignment).

> [!NOTE]
> Some group sub-routes (add/remove members, leader toggle, mailbox linking) call
> `verify_jwt()` but **don't** re-check `is_admin` or same-org on every path, unlike the
> create/update/delete routes. Treat membership/mailbox mutation as effectively
> authenticated-but-not-strictly-admin-gated. Flagged in
> [Known Issues](/backend/known-issues#inconsistent-admin-checks-on-group-sub-routes).
