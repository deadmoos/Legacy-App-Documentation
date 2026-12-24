# Data Model

The backend persists to **PostgreSQL (Supabase)** through SQLAlchemy. Tables are organized
into five application **schemas**, each owned by a product domain. This page is the
reference for every table, grouped by schema.

> [!NOTE]
> Models are declared in `models/` and aggregated in `models/__init__.py`, which is the
> import surface (`from models import Ticket, User, ...`). Each model sets
> `__table_args__ = {"schema": "<name>"}`.

## Schemas at a glance

| Schema | Domain | Key tables |
| --- | --- | --- |
| `public` | Identity, orgs, RBAC, groups | `users`, `organizations`, `roles`, `permissions`, `role_permissions`, `user_orgs`, `groups`, `group_members`, `password_resets` |
| `tickets` | Support desk | `tickets`, `ticket_messages`, `ticket_notes`, `ticket_attachments`, `mailboxes`, `group_mailboxes`, `notifications`, `contacts`, `spam_rules`, `email_normalization_cache` |
| `email` | Email Blaster | `contacts`, `campaigns`, `segments`, `contact_segment` |
| `dealcalc` | Deal Calculator | `deals` |
| `hr` | Attendance | `attendance_sessions`, `attendance_breaks`, `attendance_audits` |
| `drive` | Google Drive export | `connections`, `exports`, `export_associations`, `export_events`, `ticket_destinations`, `oauth_states` |

Cross-schema foreign keys are common: nearly everything points back to `public.users`,
`public.organizations`, or `public.groups`.

```
public.organizations ─┬─< public.user_orgs >─ public.users ─┬─< tickets.tickets
                      │                                      ├─< hr.attendance_sessions
                      ├─< public.groups ─< public.group_members
                      │         └─< tickets.group_mailboxes >─ tickets.mailboxes
                      └─< tickets.contacts / spam_rules

tickets.tickets ─┬─< tickets.ticket_messages ─< tickets.ticket_attachments
                 ├─< tickets.ticket_notes ─────< tickets.ticket_attachments
                 └─  tickets.notifications
```

---

## Schema: `public`

### `users` — `User`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `name` | varchar(100) | required |
| `email` | varchar(120) | **unique**, required |
| `number` | varchar(20) | unique, nullable |
| `signature_url` | varchar(512) | nullable (used by Email Blaster) |
| `password_hash` | varchar(128) | **bcrypt** (`set_password`/`check_password`) |
| `is_active` | bool | default `true`; deactivation is a soft delete |
| `created_at` | datetime | `utcnow` |
| `timezone` | varchar(64) | default `"UTC"`; drives ticket due-date and attendance day math |

### `password_resets` — `PasswordReset`

OTP-based password reset. `user_id` → `users.id`, `otp_code` (6 chars), `otp_expires_at`,
`used`, `created_at`. See [Auth API → forgot/reset password](/backend/auth-api#password-reset-otp).

### `organizations` — `Organization`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `name` | varchar(120) | unique |
| `default_sla_hours` | int | default `48`; seeds a ticket's `due_at` |
| `created_at` | datetime | |

### RBAC tables

| Table / model | Columns | Purpose |
| --- | --- | --- |
| `roles` / `Role` | `id`, `key` (unique: `end_user`/`agent`/`admin`/`superadmin`), `name` | The four role keys. |
| `permissions` / `Permission` | `id`, `action` (unique, e.g. `ticket.read.own`) | Fine-grained actions. |
| `role_permissions` / `RolePermission` | (`role_id`, `permission_id`) PK | Role→permission mapping. |
| `user_orgs` / `UserOrg` | (`user_id`, `org_id`) PK, `role_id` | A user's membership + role **within an org**. |

> [!NOTE]
> `permissions` / `role_permissions` exist in the schema but the running code authorizes
> almost entirely on the **role key** (`admin`/`superadmin` checks) and group membership —
> not on fine-grained permission rows. See
> [Authentication & RBAC](/backend/authentication#roles).

### `groups` — `Group`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `org_id` | int FK → organizations | required |
| `name` | varchar(120) | |
| `escalation_email` | varchar(255) | legacy single recipient, nullable |
| `escalation_emails` | text[] | array of escalation recipients |
| `escalation_enabled` | bool | default `false`; gates the escalation worker |

### `group_members` — `GroupMember`

(`user_id`, `group_id`) composite PK, plus `is_leader` (bool). **Leadership** matters for
ticket visibility — a group leader sees the group's unassigned tickets (see
[Authentication & RBAC](/backend/authentication#ticket-visibility)).

---

## Schema: `tickets`

### `mailboxes` — `Mailbox`

The connection record for a real email account the desk sends/receives from.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `org_id` | int FK → organizations (`ON DELETE SET NULL`) | nullable |
| `owner_user_id` | int FK → users | **null = org/shared mailbox**, set = personal |
| `type` | varchar(16) | `imap` / `personal` / `mailgun` |
| `email` | varchar(255) | required |
| `imap_host/port/use_ssl/username` | | incoming config (port default 993) |
| `imap_password_enc` | bytea | **Fernet-encrypted** |
| `smtp_host/port/use_tls/username` | | outgoing config (port default 587) |
| `smtp_password_enc` | bytea | **Fernet-encrypted** |
| `smtp_from_name`, `smtp_from_email` | | display identity for outbound mail |
| `last_seen_uid` | bigint | IMAP sync cursor |
| `enabled` | bool | default `true`; the poller only reads enabled mailboxes |
| `signature_html`, `signature_enabled` | text / bool | per-mailbox signature |
| `created_at` | datetime | |

### `tickets` — `Ticket`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `short_code` | varchar(20) | **unique** human code (e.g. `Ticket-1042`, `TKT-1234`) |
| `subject` | varchar(255) | required (the inbound subject) |
| `internal_subject` | varchar(255) | agent-set override; `display_subject = internal or subject` |
| `requester_email` | varchar(255) | required |
| `status` | varchar(50) | default `open`; see status values below |
| `priority` | varchar(20) | default `normal` |
| `org_id` | int FK → organizations | |
| `group_id` | int FK → groups (`ON DELETE SET NULL`) | nullable |
| `assignee_id` | int FK → users | nullable |
| `mailbox_id` | int FK → mailboxes | which mailbox owns the thread |
| `tags` | json | default `[]` |
| `created_at`, `updated_at`, `last_activity_at` | datetime | |
| `last_seen_uid` | bigint | nullable |
| `due_at` | datetime | `created_at + org_sla hours`; reset to `now + SLA` on every reopen |
| `org_sla` | int | default `48` |
| `escalation_email_sent_at` | datetime | set by the escalation worker (dedupe); cleared on reopen |
| `last_inbound_at` | datetime | server time of the latest customer message; drives unread |

`messages` and `notes` are `cascade="all, delete-orphan"` relationships, so deleting a
ticket removes its thread.

**`tickets.ticket_reads`** holds per-user read markers: PK `(ticket_id, user_id)`, both
`ON DELETE CASCADE`, plus `last_read_at` (NULL = explicitly marked unread). See
[Read state](/backend/tickets-api#read-state).

**Status values** seen in the code: `open`, `pending`, `waiting_customer`,
`waiting_third_party`, `waiting_internal_review`, `closed`. Inbound mail
[reopens](/backend/tickets-api#reopen-rules) `closed`/`waiting_customer` tickets.

### `ticket_messages` — `TicketMessage`

One email in a thread (inbound or outbound).

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `ticket_id` | int FK → tickets | required |
| `direction` | varchar(10) | `inbound` / `outbound` |
| `sender_email` | varchar(255) | |
| `body_text` | text | required (`[No content]` fallback) |
| `body_html_sanitized` | text | nullable (name is aspirational — see warning) |
| `message_id`, `in_reply_to`, `references` | | RFC 5322 threading headers |
| `source_message_id` | varchar(255) | indexed; canonical id used for dedupe + threading |
| `to`, `cc`, `bcc` | text[] | recipient arrays |
| `merged_from` | varchar(20) | short_code of the ticket this was merged from |
| `sent_or_received_at` | datetime | thread sort key |
| `normalized_at` | datetime | when the normalizer finished |

Composite index `ix_ticket_msg_ticket_source` on (`ticket_id`, `source_message_id`).

> [!WARNING]
> Despite the column name `body_html_sanitized`, the stored HTML is **cleaned** (hidden
> elements, tracking pixels, comments stripped) but **not sanitized against XSS** — scripts
> are removed during cleaning, yet inline styles and dangerous URL schemes are not
> neutralized, and outbound HTML is stored as-authored. Rendering safety is the client's
> job. See [Known Issues](/backend/known-issues#email-html-is-not-sanitized-for-xss).

### `email_normalization_cache` — `EmailNormalizationCache`

Idempotency + dedup table for the [ingestion pipeline](/backend/email-ingestion). Composite
PK (`org_id`, `message_id`).

| Column | Type | Notes |
| --- | --- | --- |
| `message_id`, `org_id` | | composite PK (RFC id, scoped per org) |
| `status` | varchar(20) | `processing` / `complete` / `failed` |
| `normalized_text`, `normalized_html` | text | immutable once `complete` |
| `attachments_meta` | json | manifest of uploaded S3 attachments (shared across tickets) |
| `error_message`, `attempt_count` | | failure tracking |
| `created_at`, `completed_at` | datetime | |

### `ticket_notes` — `TicketNote`

Internal (agent-only) notes on a ticket.

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `ticket_id` | int FK → tickets (`ON DELETE CASCADE`) | |
| `author_id` | int FK → users | |
| `body_text`, `body_html` | text | |
| `merged_from` | varchar(20) | |
| `updated_at`, `updated_by` | | edit tracking |
| `edit_log` | jsonb | append-only `{edited_by, edited_at}` entries |
| `is_pinned` | bool | one pinned note sorts to the top of the thread |

Relationships: `author`, `updated_by_user`, `attachments` (dynamic), and `notifications`
(`@mention` notifications cascade-delete with the note).

### `ticket_attachments` — `TicketAttachment`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `ticket_id` | int FK → tickets | |
| `message_id` | int FK → ticket_messages | nullable (set for message attachments) |
| `note_id` | int FK → ticket_notes | nullable (set for note attachments) |
| `filename`, `content_type`, `size` | | |
| `s3_key`, `s3_etag` | | object location in S3 (served via presigned URLs). New keys include the message id and position, so same-named files no longer share an object. |
| `is_inline`, `cid` | bool / varchar | inline images referenced by `cid:` in the HTML |
| `created_at` | datetime | |

### `group_mailboxes` — `GroupMailbox`

(`group_id`, `mailbox_id`) composite PK, both `ON DELETE CASCADE`. Maps which group owns
which shared mailbox — used for **auto-assigning** new tickets to a group.

### `notifications` — `Notification`

In-app `@mention` notifications. `user_id`, `org_id` (both required, cascade), nullable
`ticket_id`/`note_id` (cascade), `type` (e.g. `mention`), `message`, `seen`, `created_at`.

### `contacts` — `TicketContact`

A lightweight CRM built passively from email traffic. Unique (`org_id`, `email`).

| Column | Type | Notes |
| --- | --- | --- |
| `org_id`, `email` | | unique together |
| `display_name` | | nullable |
| `first_seen_at`, `last_seen_at` | datetime | `last_seen_at` indexed |
| `interaction_count` | int | bumped on every up­sert |
| `source` | varchar(20) | `inbound` / `outbound` / `manual` |
| `is_spam` | bool | flagged contacts are filtered from autocomplete and ingestion |

### `spam_rules` — `SpamRule`

Per-org ingestion filters. `org_id`, `rule_type` (`email` / `domain` / `subject`),
`value`, `is_active`, `created_at`. Evaluated by `is_spam_email()` during
[ingestion](/backend/email-ingestion#spam-filtering).

---

## Schema: `email` (Email Blaster)

> These tables are **separate** from `tickets.contacts`. Here `user_id` is a bare integer
> column (no FK constraint) and scoping is per-user, not per-org.

| Table / model | Columns |
| --- | --- |
| `contacts` / `Contact` | `id`, `user_id`, `email` (unique), `name`, `created_at`; M2M with segments |
| `segments` / `Segment` | `id`, `user_id`, `name`, `created_at`; M2M with contacts |
| `campaigns` / `Campaign` | `id`, `user_id`, `name`, `body_type`, `template_id`, `template_name`, `template_values` (json), `email_subject`, `email_body`, `created_at` |
| `contact_segment` | association table (`contact_id`, `segment_id`) |

---

## Schema: `dealcalc`

### `deals` — `Deal`

A persisted, shareable property calculation (keyed by a `share_token` UUID).

| Column group | Columns |
| --- | --- |
| Identity | `id`, `share_token` (unique) |
| Inputs | `purchase_price`, `estimated_value`, `interest_rate`, `predicted_rental_income`, `renovation_costs`, `building_survey_tier`, `house_price_growth`, `rental_growth` |
| Media | `media_files` (comma-joined S3 URLs, text) |
| Cached outputs | `total_startup_costs`, `monthly_profit`, `annual_rental_roi`, `annual_property_roi`, `combined_roi` |
| Meta | `created_at` |

See [Deal Calculator API](/backend/deal-calc-api) — note the outputs are **recomputed on
read** from inputs, so the cached output columns are not the source of truth.

---

## Schema: `hr` (Attendance)

All attendance datetimes are **timezone-aware UTC** (`DateTime(timezone=True)`), unlike the
rest of the app.

### `attendance_sessions` — `AttendanceSession`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `org_id`, `user_id` | int FK | |
| `punch_in_at`, `punch_out_at` | timestamptz | |
| `status` | varchar(30) | `active` / `on_break` / `completed` / `auto_completed` |
| `total_break_seconds`, `gross_work_seconds`, `net_work_seconds` | int | net = gross − breaks |
| `user_agent` | varchar(255) | captured at punch-in |
| `note` | text | editable while the session is open |
| `created_at`, `updated_at` | timestamptz | |

### `attendance_breaks` — `AttendanceBreak`

`session_id` FK, `break_started_at`, `break_ended_at`, `duration_seconds`, `reason`,
`created_at`. Cascade-deletes with its session.

### `attendance_audits` — `AttendanceAudit`

Audit trail for admin punch-in/out corrections: `org_id`, `session_id`, `target_user_id`,
`edited_by_user_id`, `old_/new_punch_in_at`, `old_/new_punch_out_at`, `reason`,
`created_at`. See [Attendance API → admin edits](/backend/attendance-api#admin-edit-a-session).

---

## Schema: `drive` {#schema-drive}

Added by migration `c9d0e1f2a3b4` (applied to production 2026-12-23). Models in
`models/drive_models.py`. See [Google Drive Export](/modules/google-drive).

| Table | Holds |
| --- | --- |
| `connections` | The org's connected Google account: status, encrypted refresh token, who connected it. |
| `exports` | One per file copied to one folder: source identity (S3 key, ETag, size, MD5), destination, `status`, attempts, lease, encrypted resumable-upload session, the Drive file id and its verified size and MD5, and `availability_status`. Unique per source + destination, which is what makes saving idempotent. |
| `export_associations` | Which ticket and attachment asked for an export, and who asked. `current_ticket_id` follows merges; links become NULL when a ticket or attachment is deleted, so history survives. |
| `export_events` | Append-only history: `requested`, `saved`, `attempt_failed`, `failed`, `retry_requested`, `merged`, `attachment_deleted`, `external_change_observed`, `reuse_refused`, … with actor and detail. |
| `ticket_destinations` | Each ticket's chosen folder (deleted with the ticket). |
| `oauth_states` | Short-lived, single-use state for the Google sign-in. |

Ticket merges and deletes lock the affected tickets and record the change here in the same
transaction.

## Migrations

Schema changes are managed by **Alembic** via Flask-Migrate (`migrations/versions/`). Two
project-specific details in `migrations/env.py`:

- `include_schemas=True` so Alembic sees all five application schemas.
- An `include_object` filter that **skips Supabase-managed schemas** (`auth`, `vault`,
  `storage`, `realtime`) so autogenerate never tries to drop Supabase's own objects.

A Postgres sequence, `tickets.ticket_short_code_seq`, backs `generate_next_short_code()`
(`SELECT nextval(...)` → `Ticket-<n>`).

See [Getting Started → migrations](/backend/getting-started#database-migrations) for the
commands.
