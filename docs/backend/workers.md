# Background Workers

Two behaviours run **outside** the HTTP request cycle, as long-lived processes defined in
the [`Procfile`](/backend/getting-started#process-model-procfile). Each builds its own Flask
app context via `create_app()` and loops forever.

| Process | File | Cadence | Job |
| --- | --- | --- | --- |
| `worker` | `worker/run_worker.py` | every **60s** | Poll IMAP mailboxes → create/append tickets. |
| `escalation_worker` | `worker/run_escalation_worker.py` | every **2h** | Email overdue tickets' escalation recipients. |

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
> status won't escalate even if overdue, and re-opening a previously-escalated ticket won't
> re-escalate it (the timestamp is already set). Tune the query in
> `process_overdue_escalations()` if you need different behaviour.

## Relationship to the web process

All three processes (`web`, `worker`, `escalation_worker`) share the same codebase and
`create_app()` factory, so they read the same `config.py`/env and the same models. The web
process never blocks on IMAP or escalation — those are entirely the workers' job. See
[Configuration & Deployment](/backend/configuration#deployment) for how they're run in
production.
