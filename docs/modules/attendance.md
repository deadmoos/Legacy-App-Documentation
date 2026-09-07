# Attendance

A punch-clock and attendance-reporting tool. Employees punch in/out and take breaks;
admins review attendance reports.

- **Base route:** `/attendance`
- **Source:** `src/modules/attendance/`
- **API:** `src/api/hr/attendanceApi.js`

## Routes

Defined in `modules/attendance/router.js`, under `DefaultLayout`:

| Path | View | Auth | Notes |
| --- | --- | --- | --- |
| `/attendance` | `views/AttendanceDashboard.vue` | **requiresAuth** | Punch clock + summary. |
| `/attendance/my` | `views/MyAttendance.vue` | **requiresAuth** | Personal session history. |
| `/attendance/reports` | `views/AttendanceReports.vue` | **requiresAuth** + `adminOnly` meta | Org-wide reports. |

> [!WARNING]
> `/attendance/reports` declares `meta: { adminOnly: true }`, but the global route guard
> **does not read `adminOnly`** — it only honors `requiredPermission`. So this flag has
> no effect today and access is gated only by the backend. Fix tracked in
> [Planned Improvements → Authorization & route guards](/planned-improvements#authorization-and-route-guards).

## The punch-clock state machine

`components/PunchClockCard.vue` is driven by a `status` prop and emits intent events
that the dashboard translates into API calls:

```
not_started ──punch-in──►  working ──start-break──►  on_break
                              │                          │
                              │◄──────end-break──────────┘
                              │
                              └──punch-out──► completed_today
```

| Status | UI | Emits |
| --- | --- | --- |
| `not_started` | "Punch In" button | `punch-in` |
| `working` | "Start Break" + "Punch Out" | `start-break`, `punch-out` |
| `on_break` | "End Break" | `end-break` |
| `completed_today` | Summary panel | — |

The card also shows **gross**, **break**, and **net** time for the day (formatted from
seconds) and the active session's punch-in / break-start timestamps.

## Components

| Component | Purpose |
| --- | --- |
| `PunchClockCard.vue` | The interactive clock (status, totals, actions). |
| `AttendanceSummaryCards.vue` | Headline totals. |
| `AttendanceTimeline.vue` | Visual timeline of a session/day. |
| `AttendanceReportFilters.vue` | Filters for the reports view. |

## API client

```js
const attendanceApi = http.create({ baseURL: '/api/attendance' }) // built from shared http ✅
```

| Function | Method & path |
| --- | --- |
| `getAttendanceStatus()` | `GET /status` |
| `punchIn(payload?)` | `POST /punch-in` |
| `startBreak(payload?)` | `POST /start-break` |
| `endBreak()` | `POST /end-break` |
| `punchOut()` | `POST /punch-out` |
| `getMyAttendanceSessions(params?)` | `GET /my-sessions` |
| `getAttendanceReports(params?)` | `GET /reports` |
| `updateAttendanceSession(id, payload)` | `PATCH /sessions/:id` |

This client correctly uses the shared `http` instance (so it inherits the 401
interceptor and credentials).

> [!WARNING]
> **Proxy gap:** `/api/attendance/*` is **not** present in `vite.config.js` (dev proxy)
> or `vercel.json` (prod rewrites). Attendance calls will not be proxied to Flask until
> those rules are added. Tracked in
> [Planned Improvements → Routing & error handling](/planned-improvements#routing-and-error-handling)
> and [→ Developer experience](/planned-improvements#developer-experience).
