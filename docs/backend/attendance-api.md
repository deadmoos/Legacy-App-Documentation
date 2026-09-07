# Attendance API

**Blueprint:** `attendance_bp` · **Prefix:** `/api/attendance` · **Source:**
`api/attendance_api/routes/attendance_routes.py`

A punch-clock: users punch in, take breaks, and punch out; admins get org-wide reports and
can correct mistakes (with an audit trail). All routes authenticate via `verify_jwt()`.

> [!IMPORTANT]
> Unlike the rest of the backend, attendance is **fully timezone-aware** — every datetime is
> UTC with `tzinfo` (`datetime.now(timezone.utc)`), and "today" is computed in the **user's
> own timezone** (`User.timezone`). This is the cleanest time handling in the codebase;
> the rest of the app uses naive `utcnow()`.

## Session lifecycle

```
 punch-in ──► active ──┬─ start-break ──► on_break ──┬─ end-break ──► active
                       │                              │
                       └──────── punch-out ──► completed
                       │
                       └─ (forgot) next local midnight ──► auto_completed
```

A user has at most **one** open session (`active` or `on_break`) at a time. `gross` work
time is punch-out minus punch-in; `net` subtracts total break seconds.

### Auto punch-out

Every state-changing endpoint first calls `auto_punch_out_stale_session()`. If the user
left a session open past the **next local midnight after punch-in**, it is closed at that
midnight (status `auto_completed`, totals finalized, any open break ended). This keeps each
local day's sessions tidy and prevents a forgotten punch-out from running forever.

## User endpoints

### `GET /status`

The live state for the punch-clock UI: current status (`working` / `on_break` /
`not_started`), the open session (with `open_break`), today's running totals (computed live,
including the in-progress break), and `server_time_utc`.

### `POST /punch-in`

Starts a session (captures `User-Agent`). `409` if a session is already open. Returns the
new session.

### `POST /start-break` / `POST /end-break`

Open/close a break on the current session. `start-break` → `409` if already on break;
`end-break` → `400` if there's no open break. Ending a break adds its duration to
`total_break_seconds` and returns the session + break.

### `POST /punch-out`

Closes the session (`completed`), computing `gross_work_seconds` and `net_work_seconds`.
`400` if no open session, or if a break is still open (end it first).

### `POST /note`

Attach/replace a free-text `note` on the **current open** session. Once punched out there's
no open session, so the note becomes read-only (`400`).

### `GET /my-sessions?days=N`

The caller's sessions over the last `N` local days (default 5). Returns a per-day summary, a
range summary, and full session rows (each with its breaks). Live totals are used for any
still-open session.

## Admin endpoints

Admin/superadmin only (`require_admin` → `403` otherwise).

### `GET /reports`

Org-wide report grouped by employee.

| Query param | Default | Notes |
| --- | --- | --- |
| `from`, `to` | last 7 days | `YYYY-MM-DD`, interpreted in the report timezone. Span clamped to **92 days**. |
| `user_id` | all | Filter to one employee. |
| `tz` | `Europe/London` | One of `Europe/London`, `Asia/Kolkata`, `UTC`. |

> [!NOTE]
> Reports render in a **single fixed timezone** (default UK) so the numbers are identical for
> every admin, regardless of each viewer's personal timezone. The employee filter lists only
> **active** users, but historical sessions keep an inactive ex-employee's real name.

The response includes a range summary, the list of selectable `employees`, and per-employee
`rows` (each broken down by day and session). Sessions that were admin-edited carry an `edit`
marker (who/when/why) preloaded from the audit table.

### `PATCH /sessions/<id>` — admin edit a session {#admin-edit-a-session}

Correct a **punched-out** session's `punch_in_at` and/or `punch_out_at` (ISO 8601). Every
edit:

- Recomputes `gross`/`net` from the corrected times (the session keeps its real lifecycle
  status — the audit row is what marks it edited).
- Writes an `AttendanceAudit` row recording the editor, the target user, old/new values, an
  optional `reason`, and the timestamp.

```json
// request
{ "punch_in_at": "2026-06-26T09:00:00Z", "punch_out_at": "2026-06-26T17:30:00Z", "reason": "Forgot to punch out" }
```

| Response | When |
| --- | --- |
| `200` | Updated; returns the session + the `edit` audit summary. |
| `400` | No times provided, bad ISO format, or punch-out ≤ punch-in. |
| `404` | Session not in the admin's org. |
| `409` | Session is still active/open — the user must punch out first. |

## Helper reference

| Helper | Role |
| --- | --- |
| `get_local_day_range_utc` | The user's current local day as a UTC `[start, end)` window. |
| `calculate_live_session_seconds` | Gross/break/net for a session, counting an in-progress break live. |
| `get_auto_punch_out_time_utc` | Next local midnight after punch-in. |
| `resolve_report_window` | Parse/clamp the report's `from`/`to` into a UTC window. |

See the frontend [Attendance module](/modules/attendance) for the UI.

> [!WARNING]
> There is **no Vercel rewrite or Vite proxy** for `/api/attendance` on the frontend side
> (noted in the frontend [API Layer](/architecture/api-layer)). The backend endpoints here
> work, but the frontend must add the proxy/rewrite for attendance to function in
> dev/production. Tracked in the frontend's Planned Improvements.
