# Background Workers

Several behaviours run **outside** the HTTP request cycle, as long-lived processes defined in
the [`Procfile`](/backend/getting-started#process-model-procfile). Each builds its own Flask
app context via `create_app()` and loops forever.

| Process | File | Cadence | Job |
| --- | --- | --- | --- |
| `worker` | `worker/run_worker.py` | every **60s** | Poll IMAP mailboxes → create/append tickets. |
| `escalation_worker` | `worker/run_escalation_worker.py` | every **2h** | Email overdue tickets' escalation recipients. |
| `drive_worker` | `worker/run_drive_worker.py` | every **5s** when idle, **60s** if Drive is not set up | Copy requested attachments to Google Drive. |

> [!IMPORTANT]
> Run **one instance** of each worker. Neither uses cross-process leader election; the IMAP
> poller relies on the per-message [normalization cache](/backend/email-ingestion#the-cache-as-a-lock)
> for idempotency, and the escalation worker dedupes via `escalation_email_sent_at`, but
> running multiple copies wastes IMAP connections and risks double work at the edges.

## IMAP polling worker

`worker/run_worker.py`:

```python
app = create_app()
with app.app_context():
    while True:
        try:
            poll_enabled_mailboxes()      # services/imap_ingest.py
        except Exception as e:
            print(f"❌ Worker error: {e}")
        time.sleep(60)
```

Each tick calls `poll_enabled_mailboxes()`, which:

1. Cleans up stale normalization locks (recovers any `processing` row older than 15 min).
2. Iterates every `enabled`, non-`mailgun` mailbox.
3. Decrypts the IMAP password, fetches messages newer than `last_seen_uid` (24h date
   fallback), and runs each through [the ingestion pipeline](/backend/email-ingestion).
4. Advances `last_seen_uid` to the highest successfully processed UID.

The full per-message logic — dedup, spam, normalization, fan-out, ticket creation — is
documented in [Email Ingestion Pipeline](/backend/email-ingestion#the-imap-path). This worker
is just the loop that drives it.

**Operational notes**

- A failure on one message rolls back and continues; a fatal error on one mailbox is logged
  and the loop moves to the next mailbox.
- Output is `print()`-based (emoji-tagged), so logs are human-readable but unstructured.
- Mailgun mailboxes are intentionally skipped here — they arrive via the
  [inbound webhook](/backend/email-ingestion#mailgun-inbound-webhook).

## SLA escalation worker

`worker/run_escalation_worker.py` checks every **2 hours** for tickets that have blown their
SLA and notifies the responsible group's escalation recipients.

```python
CHECK_INTERVAL_SECONDS = 2 * 60 * 60
```

### What counts as "overdue"

`process_overdue_escalations()` selects tickets joined to their group (and optional assignee)
where **all** of these hold:

- `status == "open"`,
- `due_at` is set and **in the past**,
- `escalation_email_sent_at` is still null (not yet escalated),
- the group has `escalation_enabled == true` and a non-empty `escalation_emails` array.

### What it does

For each match it emails every address in the group's `escalation_emails` via **Mailgun**
(EU endpoint), with the ticket's short code, subject, requester, status, priority, group,
assignee, due time, and a deep link (`FRONTEND_BASE_URL/tickets/<id>`). On success it stamps
`escalation_email_sent_at = now`, so each overdue ticket is escalated **once**.

| Field | Source |
| --- | --- |
| Recipients | `group.escalation_emails` (configured via [Groups → PUT](/backend/tickets-api#groups)) |
| Dedup | `Ticket.escalation_email_sent_at` |
| Sender | `MAIL_DEFAULT_SENDER` ("Legacy Tickets Escalation") |
| Link base | `FRONTEND_BASE_URL` |

> [!NOTE]
> Only `status == "open"` tickets escalate. A ticket parked in `pending` or a `waiting_*`
> status won't escalate even if overdue. Tune the query in
> `process_overdue_escalations()` if you need different behaviour.

### SLA restart on reopen

Whenever a ticket goes back to `open` (a customer reply reopening a `closed` /
`waiting_customer` ticket, an agent changing the status via `PATCH /<id>`, or
`PATCH /batch/status`), `restart_sla()` in `api/tickets_api/utils/utils.py`:

- sets `due_at = now + org.default_sla_hours` (falling back to `ticket.org_sla`, then 48h),
- clears `escalation_email_sent_at`, so the worker can email again **only if the new
  deadline is breached**,
- logs a `due_changed` event with `meta.reason` (shown as "SLA restarted" in the history drawer).

Without this, a reopened ticket kept its stale `due_at` and was escalated on the worker's
next pass. If the same `PATCH` also sends an explicit `due_at`, that value wins. Manually
moving `due_at` into the future also clears `escalation_email_sent_at`.

## Drive export worker

`worker/run_drive_worker.py` copies requested attachments from S3 to Google Drive, one at a
time (see [Google Drive Export](/modules/google-drive)).

- **Claims** a due export in the database with a 10-minute lease, renewed every 30 seconds
  while it works. A crashed or restarted worker's job is picked up again when its lease
  expires, and an interrupted upload resumes from its stored (encrypted) session.
- Unlike the other workers, it is **safe to run more than one**: claims are atomic.
- On `SIGTERM` (deploys, restarts) it stops between pieces and hands the job back.
- Retries temporary failures with backoff, up to 10 attempts; then the export becomes
  `needs_attention` and appears in Admin Settings → Google Drive.
- Idles without doing anything until the `GOOGLE_DRIVE_*` settings exist and an admin has
  connected the account.
- Logs only the error **type** on failure, never row contents or upload addresses.

Start it with `heroku ps:scale drive_worker=1`; it is not started automatically.

## Relationship to the web process

All processes (`web`, `worker`, `escalation_worker`, `drive_worker`, …) share the same codebase and
`create_app()` factory, so they read the same `config.py`/env and the same models. The web
process never blocks on IMAP or escalation — those are entirely the workers' job. See
[Configuration & Deployment](/backend/configuration#deployment) for how they're run in
production.
