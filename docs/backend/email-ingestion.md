# Email Ingestion Pipeline

How inbound email becomes tickets. This is the most intricate subsystem in the backend: it
deduplicates, normalizes, uploads attachments, and **fans a single email out to multiple
tickets** when several monitored mailboxes are addressed at once — all idempotently.

## Two entry points

| Source | Trigger | Code path | Mailbox `type` |
| --- | --- | --- | --- |
| **IMAP** | The [poller worker](/backend/workers#imap-polling-worker), every 60s | `services/imap_ingest.py` → normalizer → cache → fan-out | `imap`, `personal` |
| **Mailgun** | Inbound HTTP webhook `POST /api/tickets/inbound` | `routes/inbound_routes.py` (self-contained) | `mailgun` |

> [!IMPORTANT]
> These two paths are **not** unified. The IMAP path uses the normalization cache +
> fan-out machinery described below; the Mailgun webhook is an **older, self-contained
> handler** with its own HTML cleaning, CID handling, and ticket matching. They produce
> similar results but share little code. This divergence is tracked in
> [Known Issues](/backend/known-issues#two-inbound-paths-imap-vs-mailgun-diverge).

## The IMAP path

```
poll_enabled_mailboxes()                       worker loop, every 60s
   │  cleanup_stale_normalization_locks()
   │  for each enabled, non-mailgun mailbox:
   │     decrypt IMAP password (Fernet)
   │     fetch UIDs > last_seen_uid  (fallback: last 24h by date)
   ▼
process_inbound_message(msg, parsed_msg, mbox)
   │  1. skip self-sent (sender == mailbox.smtp_from_email)
   │  2. require Message-ID
   │  3. spam check  → is_spam_email()
   │  4. normalize ONCE  → claim/normalize/finalize  (EmailNormalizationCache)
   │  5. resolve recipient mailboxes in this org (To + Cc)
   │  6. upsert contacts (sender + cc)
   │  7. for each recipient mailbox: find-or-create a ticket
   ▼
fan_out_to_tickets(cache, tickets, …)          all-or-nothing transaction
   │  create TicketMessage + TicketAttachment per ticket (dedup per ticket)
   │  reopen closed / waiting_customer tickets
   ▼
mbox.last_seen_uid = highest processed UID      advance the cursor
```

### Polling & the UID cursor

`poll_enabled_mailboxes()` reads every `enabled` mailbox whose `type != "mailgun"`. It
fetches messages with UID greater than `last_seen_uid`; on the first run (or if that range
is empty) it falls back to "messages from the last 24 hours" by date. After a batch, it
advances `last_seen_uid` to the highest **successfully processed** UID and commits. Errors on
one message roll back and continue to the next.

### Per-message processing

`process_inbound_message()` returns `(processed: bool, msg_uid)` and enforces several gates:

1. **Self-send guard** — if the sender equals the mailbox's `smtp_from_email`, skip (don't
   ticket our own outgoing mail).
2. **Message-ID required** — no `Message-ID` header → skip.
3. **[Spam](#spam-filtering)** — `is_spam_email()` → skip.
4. **[Normalize once](#normalization-idempotency)** — claim the work in the cache, or wait
   for whoever is already normalizing this `(org_id, message_id)`.
5. **Recipient resolution** — `find_recipient_mailboxes()` returns every enabled, non-mailgun
   mailbox in the org whose address appears in `To` or `Cc`. No match → skip.
6. **Contact memory** — up­sert the sender and each Cc as `inbound` [contacts](/backend/tickets-api#contacts).
7. **Find or create a ticket per recipient mailbox** (see below), then **fan out**.

### Ticket resolution

For each addressed mailbox, the message is attached to an existing ticket if one matches,
else a new ticket is created:

1. **Already ingested?** A `TicketMessage` with this `source_message_id` on a ticket for this
   mailbox → reuse that ticket (idempotency).
2. **`find_ticket_for_mailbox()`** —
   - **Subject code:** a `TKT-####-#` pattern in the subject matching a ticket on this
     mailbox.
   - **Thread headers:** `In-Reply-To` / `References` matching a prior message's
     `source_message_id` on this mailbox.
3. **Create** a new ticket with a fresh short code (`generate_next_short_code()` →
   `Ticket-<seq>`), `due_at = received + org SLA`, and [auto-assignment](#auto-assignment).

### Auto-assignment

A new ticket is routed at creation time:

- If the mailbox is mapped to a group (`group_mailboxes`), set `group_id`.
- Otherwise, if it's a personal mailbox, set `assignee_id = owner_user_id`.

The Mailgun path goes one step further: for a group-mapped mailbox it also looks up the
group **leader** and assigns the ticket to them.

## Normalization & idempotency {#normalization-idempotency}

`normalize_email()` (`services/email_normalizer.py`) turns a raw email into a deterministic,
**immutable** normalized form, stored once per `(org_id, message_id)` in
`email_normalization_cache`. It is intentionally a **pure** function with one allowed side
effect — uploading attachments to S3 — and is forbidden from touching tickets or mailbox
logic.

It produces:

- `normalized_text` — plain-text body (`[No content]` fallback).
- `normalized_html` — cleaned HTML (hidden elements, tracking pixels, comments, MSO snippets,
  zero-width chars stripped via BeautifulSoup), with `cid:`/`[image: …]` references rewritten
  to the uploaded S3 URLs.
- `attachments_meta` — a JSON manifest (`filename`, `s3_key`, `s3_url`, `size`,
  `content_type`, `cid`, `is_inline`) shared by every ticket the email fans out to.

> [!NOTE]
> Attachment upload is **all-or-nothing**: if anything fails mid-normalization, every S3
> object uploaded so far is deleted before the error propagates, so a retry starts clean.

### The cache as a lock

`services/email_normalization_cache.py` makes normalization safe under concurrency and
re-runs:

| Function | Role |
| --- | --- |
| `claim_normalization()` | Atomic `INSERT … ON CONFLICT DO NOTHING`. The inserter "wins" and does the work; everyone else gets the existing row. |
| `wait_for_normalization()` | Polls (up to 30s) for the winner to reach `complete`; raises on `failed`. |
| `finalize_normalization()` | Writes outputs, flips status to `complete`, stamps `completed_at`. |
| `mark_normalization_failed()` | Records the error, bumps `attempt_count`. |
| `cleanup_stale_normalization_locks()` | Marks `processing` rows older than 15 min as `failed` (recovers crashed workers). Run at the top of every poll. |

This guarantees each distinct email is normalized **exactly once** even if it lands in
several mailboxes (or the worker restarts mid-run).

## Fan-out

`fan_out_to_tickets()` (`services/fanout_tickets.py`) writes the normalized email into **all**
target tickets in a single transaction:

- Per ticket, skip if a `TicketMessage` with this `source_message_id` already exists
  (idempotent).
- Create the `TicketMessage` (inbound) + a `TicketAttachment` per manifest entry (reusing
  the already-uploaded S3 objects — no re-upload).
- **Reopen** the ticket if it was `closed` or `waiting_customer`.
- Bump `last_activity_at` / `updated_at`.
- Commit **all or none**; a drift check logs `CRITICAL` if the bodies somehow differ across
  tickets (they shouldn't — they share one cache row).

## Spam filtering

`is_spam_email()` (`utils/spam_utils.py`) is a cheap, header-only check run before
normalization:

1. The sender is a [contact](/backend/tickets-api#contacts) flagged `is_spam` → spam.
2. Any active [`spam_rules`](/backend/tickets-api#spam-rules) row matches: `email` (exact
   sender), `domain` (sender domain), or `subject` (substring) → spam.

Spam messages are skipped entirely (no ticket, no normalization).

## Mailgun inbound webhook

`POST /api/tickets/inbound` (`routes/inbound_routes.py`) handles mail forwarded by Mailgun
for `type: "mailgun"` mailboxes. It is a self-contained handler:

1. Resolve the mailbox by `recipient` (must be a `mailgun` mailbox, else `Ignored`/200).
2. [Spam](#spam-filtering) check; up­sert sender + Cc contacts.
3. Match an existing ticket by `In-Reply-To`, then by a `TKT-####` subject code; otherwise
   create one with a **random** short code (`TKT-<1000–9999>`) and the same group/leader
   [auto-assignment](#auto-assignment).
4. Skip duplicates by `Message-Id`.
5. Create the inbound `TicketMessage`, upload attachments to S3, and rewrite `cid:` /
   `[image: …]` references in the HTML to public S3 URLs (with alt-text and fuzzy fallbacks
   for Mailgun's CID quirks).

It always returns `200` (`Saved` / `Ignored` / `Duplicate`) except on an unhandled exception
(`500`), so Mailgun won't endlessly retry benign cases.

> [!WARNING]
> The Mailgun path creates random `TKT-####` short codes (collision-prone, and a different
> format from the IMAP path's sequence-backed `Ticket-<n>`), and it stores attachment URLs as
> **public** `https://<bucket>.s3.amazonaws.com/...` links rather than presigned URLs. See
> [Known Issues](/backend/known-issues#two-inbound-paths-imap-vs-mailgun-diverge).

## Shared utilities

| Helper | File | Role |
| --- | --- | --- |
| `upload_to_s3` / `delete_from_s3` | `utils/s3_utils.py` | Put/delete an object; uploads return the **key** (not a URL). |
| `upsert_contact` | `utils/contact_utils.py` | Up­sert a `tickets.contacts` row (normalizes email, bumps `interaction_count`). Caller controls commit. |
| `generate_next_short_code` | `utils/utils.py` | `SELECT nextval('tickets.ticket_short_code_seq')` → `Ticket-<n>`. |
| `reopen_ticket_if_closed` | `utils/utils.py` | Promote `closed`/`waiting_customer` → `open` on inbound activity. |

## Threading model

Three header-derived fields make threading work:

- `source_message_id` — the canonical id used for **dedup** and **thread matching** (and set
  on outbound replies too, so customer responses re-thread).
- `message_id` — the stored RFC `Message-ID`.
- `in_reply_to` / `references` — used by `find_ticket_for_mailbox()` to attach replies to the
  right existing ticket.

See [Background Workers](/backend/workers) for how the poller is operated, and
[Tickets API](/backend/tickets-api) for the read/reply side.
