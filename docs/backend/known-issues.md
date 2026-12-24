# Known Issues & Gotchas

An honest catalogue of bugs, inconsistencies, and sharp edges in the backend — the
counterpart to the frontend's [Planned Improvements](/planned-improvements). Each entry says
what it is, where it lives, the impact, and the fix. Nothing here is hypothetical; it's all
visible in the current code.

> [!TIP]
> Severity legend: 🔴 will break at runtime · 🟠 security/correctness risk · 🟡 inconsistency
> or footgun.

## Correctness bugs

### 🔴 Spam-rule endpoints reference an unimported model {#spam-rule-endpoints-reference-an-unimported-model}

`api/tickets_api/routes/tickets_routes.py` defines `GET/POST/PATCH /api/tickets/spam-rules`,
which use `SpamRule` — but `SpamRule` is **missing** from the file's top-level
`from models import …`. Every call to those three endpoints raises `NameError` → 500.

**Fix:** add `SpamRule` to the import in `tickets_routes.py`. (The model exists and is
exported from `models/__init__.py`.)

### 🔴 `notes_routes.py` uses `abort` without importing it {#notes_routespy-uses-abort-without-importing-it}

`api/tickets_api/routes/notes_routes.py` imports only `Blueprint, request, jsonify` from
Flask, yet calls `abort(...)` on its validation/permission branches (empty note,
cross-ticket note id). Those branches raise `NameError` → 500 instead of the intended
400/403. Happy paths work.

**Fix:** `from flask import abort` (or `from werkzeug.exceptions import abort`).

### 🔴 Login assumes the user exists {#login-assumes-the-user-exists}

`POST /api/auth/login` queries `user_org`/`role`/groups using `user.id` **before** checking
that `user` is non-null. A login attempt with an unknown email dereferences `None` →
`AttributeError` → 500, instead of a clean 401.

**Fix:** check `if not user: return 401` immediately after the lookup, before reading
`user.id`.

### 🟢 Same-named attachments overwrote each other (fixed) {#same-named-attachments-overwrote-each-other}

Until the Drive release, S3 keys were built from the filename alone:
`tickets/<ticket_id>/<filename>` (Mailgun) and `emails/<org_id>/<message_id>/<filename>`
(IMAP). A second `Scan.pdf` on the same ticket, or two `document.pdf` in one email, replaced
the first object, so older messages opened the newer file. Keys now include the message id
and the file's position. **Objects overwritten before the fix are not recoverable** unless S3
versioning was on for the bucket; old keys were deliberately left as they are.

### 🟠 An inbound email that fails once is never retried {#failed-inbound-email-is-never-retried}

If normalizing an IMAP email fails (one S3 error is enough), `mark_normalization_failed()`
commits its `email_normalization_cache` row as `failed`. `claim_normalization()` inserts with
`ON CONFLICT DO NOTHING`, so that row can never be claimed again, and
`wait_for_normalization()` raises for `failed` on every later poll. The result is that **no
ticket is created** and the only trace is a line in the worker log.
`cleanup_stale_normalization_locks()` marks stale rows `failed` too, with the same effect.
Found by reading the code on 2026-12-21; not yet reproduced or seen in production.

To check for affected emails (read-only):

```sql
SELECT org_id, message_id, error_message, created_at
FROM tickets.email_normalization_cache
WHERE status = 'failed'
ORDER BY created_at DESC;
```

**Fix:** let exactly one worker atomically re-claim a `failed` row, with a limited number of
attempts and a backoff. Also check `_fetch_and_process()` in `imap_ingest.py`: `last_seen_uid`
can move past a failed email when a later one in the batch succeeds, so it may not be fetched
again.

### 🟡 Duplicate `reset-password` route {#duplicate-reset-password-route}

Two handlers are registered for `POST /api/auth/reset-password`: the public OTP-based
`reset_password_with_otp` and an admin "force reset another user" `reset_password`. Flask
dispatches the **first-registered** rule, so the admin force-reset variant is effectively
unreachable at that path.

**Fix:** give the admin route a distinct path (e.g. `POST /api/auth/users/<id>/reset-password`).

## Security & data integrity

### 🟠 Email HTML is not sanitized for XSS {#email-html-is-not-sanitized-for-xss}

Despite the column name `ticket_messages.body_html_sanitized`, stored HTML is only
**cleaned** (hidden elements, tracking pixels, comments, MSO snippets removed) by
`clean_email_html()` — it is **not** sanitized against XSS. Scripts are stripped during
cleaning, but inline styles and dangerous URL schemes (`javascript:`, `data:`) are not
neutralized, and outbound HTML is stored as authored. Because this content is rendered with
`v-html` on the frontend, it's a stored-XSS surface. This is the mirror of the frontend's
highest-severity concern (see frontend
[Planned Improvements → HTML rendering / XSS](/planned-improvements#html-rendering--xss)).

**Fix:** sanitize with a vetted allowlist (e.g. `bleach`, which is already a dependency) on
ingest **and** before storing outbound HTML, and rename the column to reflect reality.

### 🟠 `JWT_SECRET_KEY` is read two different ways {#jwt_secret_key-is-read-two-different-ways}

- `token_required` (auth/email routes) verifies with `current_app.config["JWT_SECRET_KEY"]`,
  which **falls back to `SECRET_KEY`**.
- `verify_jwt` (tickets/groups/mailboxes/attendance) verifies with
  `os.environ['JWT_SECRET_KEY']` **directly**.

If `JWT_SECRET_KEY` is not set in the environment, the two halves of the app use different
keys (or `verify_jwt` raises `KeyError`). Tokens issued by login may then fail verification
on ticketing routes.

**Fix:** read the key one way everywhere (prefer `current_app.config`), and always set
`JWT_SECRET_KEY` explicitly. See [Configuration](/backend/configuration#environment-variables).

### 🟡 Inconsistent admin checks on group sub-routes {#inconsistent-admin-checks-on-group-sub-routes}

In `groups_routes.py`, create/update/delete guard with `is_admin(payload)`, but several
mutating sub-routes — add/remove member, toggle leader, link/unlink mailbox — only call
`verify_jwt()` without an admin or same-org check. Any authenticated user could modify group
membership or mailbox links.

**Fix:** apply `is_admin(payload)` and the same-org guard consistently to all group
mutations.

### 🟡 Email Blaster contacts are globally unique by email {#email-blaster-contacts-are-globally-unique-by-email}

`email.contacts.email` is declared `unique=True` (globally), while scoping is per-`user_id`.
Two users importing the same address collide on the second insert, and the upload's
duplicate check (per-user) won't detect it.

**Fix:** replace the global unique constraint with a composite `UniqueConstraint(user_id,
email)` (mirroring how `tickets.contacts` uses `(org_id, email)`).

## Consistency & architecture

### 🟡 Two auth paths diverge {#two-auth-paths-diverge}

The codebase has two authentication mechanisms (see
[Architecture → two auth paths](/backend/architecture#two-auth-paths)):

- `@token_required` (auth/email) — returns JSON error envelopes, injects `current_user`.
- `verify_jwt()` (tickets/attendance/etc.) — `abort()`s with HTML errors, returns a payload
  dict.

Their JWT payloads also differ (login emits `mailbox_ids`; `verify_jwt` emits `groups` with
leader flags and a **dead, unused `exp`**). Clients get inconsistent error shapes depending
on which module they hit.

**Fix:** consolidate on a single decorator that returns a consistent JSON error contract and
one payload shape.

### 🟡 Two inbound paths (IMAP vs Mailgun) diverge {#two-inbound-paths-imap-vs-mailgun-diverge}

Inbound email is handled by two largely separate code paths
([Email Ingestion](/backend/email-ingestion#two-entry-points)):

- **IMAP** — normalization cache + deterministic normalizer + multi-ticket fan-out; short
  codes from a DB sequence (`Ticket-<n>`); presigned attachment URLs.
- **Mailgun webhook** — an older self-contained handler with its own HTML cleaning and CID
  logic; **random** `TKT-####` short codes (collision-prone, different format); **public** S3
  URLs embedded in stored HTML.

They drift in behavior and duplicate logic.

**Fix:** route the Mailgun webhook through the same `normalize_email` → cache → fan-out
pipeline as IMAP, and use `generate_next_short_code()` for both.

### 🟡 Deal Calculator relies on server-side session {#deal-calculator-relies-on-server-side-session}

`/api/deal-calc/calculate` stashes results in the Flask `session`, and the send-link
endpoints read them back. This couples two requests to the same session cookie — fragile
across cross-origin/SameSite boundaries, and it means a calculation can't be shared or
retried statelessly. A lost session yields `"No active calculation in session"`.

**Fix:** have `/calculate` return (or persist) a token the client passes explicitly to
`send-link`, instead of relying on session state.

### 🟡 Mixed timezone-aware and naive datetimes {#mixed-timezone-aware-and-naive-datetimes}

Most models default to **naive** `datetime.utcnow()`; the attendance module is fully
**timezone-aware** (`datetime.now(timezone.utc)`). Comparisons between the two (e.g. ticket
`due_at` math that mixes `utcnow()` with tz-aware values in places) are error-prone and have
already required `astimezone(utc)` patches in the ticket list.

**Fix:** standardize on timezone-aware UTC everywhere (as attendance already does), or store
all datetimes as `DateTime(timezone=True)`.

## Operational / observability

### 🟡 `print()`-based logging {#print-based-logging}

The workers and several routes log with emoji-tagged `print()` rather than the `logging`
module. Output is readable but unstructured, hard to filter by level, and noisy (some debug
prints expose payloads).

**Fix:** adopt `logging` with levels and structured context; drop debug prints that echo
request data.

### 🟡 Sent mail isn't mirrored to the provider's Sent folder {#sent-mail-isnt-mirrored}

`tickets_routes.send_reply` builds the outbound message and has a `save_to_sent_folder()`
helper to IMAP-`APPEND` it to the mailbox's Sent folder, but the call is **commented out**.
Replies sent from the app won't appear in the mailbox's own Sent folder in other clients.

**Fix:** re-enable (and harden) `save_to_sent_folder` once folder-name detection is reliable.

---

These map back to the inline callouts throughout the API reference. Where a fix touches both
sides of the stack (e.g. XSS sanitization), see the frontend
[Planned Improvements](/planned-improvements) for the other half.
