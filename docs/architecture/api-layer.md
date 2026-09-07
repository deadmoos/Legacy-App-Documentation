# API Layer

All backend communication goes through **Axios** clients under `src/api/`. Clients use a
**relative** base URL (`/api/...`) so the same code works in development (Vite proxy)
and production (Vercel rewrites) without knowing the backend host.

## The shared client (`src/api/http.js`)

This is the canonical instance. New clients should be built from it.

```js
const http = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

// 401 → logout + redirect (single-shot)
http.interceptors.response.use(res => res, err => { /* see Authentication */ })
```

It provides two things every client should inherit:

1. **`withCredentials: true`** — sends the session cookie.
2. **The 401 interceptor** — global session-expiry handling.

Sub-clients are created with `http.create({ baseURL: '/api/<service>' })`, which
**inherits the interceptor**.

## Client inventory

| Client | File | Base URL | Built from `http`? |
| --- | --- | --- | --- |
| Auth / global | `api/api.js` | `/api/auth` | ✅ `http.create(...)` |
| Tickets | `api/support-tickets/ticketsApi.js` | `/api/tickets` | ✅ |
| Mailboxes | `api/support-tickets/mailboxApi.js` | `/api/tickets/mailboxes` | ✅ |
| Groups | `api/support-tickets/groupsApi.js` | `/api/groups` | ✅ |
| Contacts | `api/support-tickets/contactsApi.js` | `/api/tickets/contacts` (via `ticketsApi`) | ✅ |
| Settings (tickets) | `api/support-tickets/settingsApi.js` | reuses `ticketsApi` | ✅ |
| Attendance | `api/hr/attendanceApi.js` | `/api/attendance` | ✅ |
| Notifications | `api/support-tickets/notificationsApi.js` | `/api/tickets` | ❌ raw `axios.create` |
| Email Blaster | `api/email/emailApi.js` | `/api/email` | ❌ raw `axios.create` |
| Deal Calculator | `api/deal-calc/dealCalcApi.js` | `/api/deal-calc` | ❌ raw `axios.create` |

### Known inconsistencies

> [!CAUTION]
> Three clients (`notificationsApi`, `emailApi`, `dealCalcApi`) call `axios.create(...)`
> directly instead of `http.create(...)`. Consequences:
>
> - They **bypass the global 401 interceptor** — a session expiry on those calls won't
>   trigger the app-wide logout.
> - `dealCalcApi` also omits `withCredentials`, so it relies on same-origin proxying for
>   the cookie to be sent and would break if ever pointed cross-origin.
> - Headers and error handling drift between clients.
>
> Consolidating onto `http` is tracked in
> [Planned Improvements → Unify the HTTP client](/planned-improvements#unify-the-http-client).

## How `/api/*` reaches Flask

The browser only ever requests **same-origin** relative paths. Two layers map those to
the Flask backend depending on environment:

### Development — Vite proxy (`vite.config.js`)

```js
server: {
  port: 5173,
  proxy: {
    '/api/tickets/mailboxes':   { target: 'http://localhost:5000', changeOrigin: true },
    '/api/tickets/notifications':{ target: 'http://localhost:5000', changeOrigin: true },
    '/api/tickets':             { target: 'http://localhost:5000', changeOrigin: true },
    '/api/groups':              { target: 'http://localhost:5000', changeOrigin: true },
    '/api/auth':                { target: 'http://localhost:5000', changeOrigin: true },
    '/api/email':               { target: 'http://localhost:5000', changeOrigin: true },
    '/api/deal-calc':           { target: 'http://localhost:5000', changeOrigin: true },
  }
}
```

> [!NOTE]
> The dev proxy has **no `/api/attendance` entry**. Attendance calls in `npm run dev`
> will not be proxied unless a rule is added. Tracked in
> [Planned Improvements](/planned-improvements#developer-experience).

### Production — Vercel rewrites (`vercel.json`)

```json
{ "source": "/api/auth/:path*",   "destination": "https://…herokuapp.com/api/auth/:path*" }
{ "source": "/api/email/:path*",  "destination": "https://…herokuapp.com/api/email/:path*" }
{ "source": "/api/deal-calc/:path*","destination": "https://…herokuapp.com/api/deal-calc/:path*" }
{ "source": "/api/tickets/:path*","destination": "https://…herokuapp.com/api/tickets/:path*" }
{ "source": "/api/groups/:path*", "destination": "https://…herokuapp.com/api/groups/:path*" }
{ "source": "/(.*)",              "destination": "/index.html" }   // SPA fallback
```

`vercel.json` also sets **no-cache headers** on every `/api/*` response
(`Cache-Control: no-store, …`, `Pragma: no-cache`, `Expires: 0`) so API data is never
cached by the browser or CDN.

> [!WARNING]
> `vercel.json` does **not** rewrite `/api/attendance/*`. If the attendance module is
> used in production, a rewrite rule must be added or those calls will hit the SPA
> fallback and fail. Tracked in
> [Planned Improvements](/planned-improvements#routing-and-error-handling).

## Endpoint reference by client

### Auth / global — `api/api.js`

| Function | Method & path | Notes |
| --- | --- | --- |
| `login` (in `Login.vue`) | `POST /api/auth/login` | Sets session cookie. |
| `logout` (in `Header.vue`) | `POST /api/auth/logout` | Invalidates the session. |
| `fetchUser()` | `GET /api/auth/me` (via `http` in store) / `GET /api/auth/dashboard` (`api.js` helper) | Current user. |
| `getSettings()` | `GET /api/auth/me` | Profile/settings. |
| `updateTimezone(payload)` | `PATCH /api/auth/me` | Update timezone. |
| user create / list / delete (in Admin) | `POST /api/auth/signup`, `GET /api/tickets/users`, `DELETE /api/auth/users/:id` | See [Contacts & Admin](/modules/contacts-and-admin). |

### Tickets — `support-tickets/ticketsApi.js`

| Function | Method & path |
| --- | --- |
| `getThread(id)` | `GET /api/tickets/:id/thread` |
| `sendTicketReply(id, payload)` | `POST /api/tickets/:id/send` |
| `addNote(id, body_html)` | `POST /api/tickets/:id/notes` |
| `batchUpdateStatus(ids, status)` | `PATCH /api/tickets/batch/status` |
| `getMailboxes(scope)` | `GET /api/tickets/mailboxes?scope=…` |
| `updateMyMailbox(payload)` | `POST /api/tickets/mailboxes/user` |
| `getTicketStats()` | `GET /api/tickets/stats` |

### Mailboxes — `support-tickets/mailboxApi.js`

`getMailboxes(scope)`, `createMailbox`, `updateMailbox(id)`, `deleteOrgMailbox(id)`,
`deleteMyMailbox`, `testOrgMailboxConnection(id)`, `updateMailboxSignature(id)`,
`uploadMailboxSignatureImage(id, file)` (multipart).

### Groups — `support-tickets/groupsApi.js`

`list`, `create`, `update`, `delete`, `listMembers`, `addMember`, `removeMember`,
`setLeader`, `listMailboxes`, `assignMailbox`, `removeMailbox`.

### Contacts — `support-tickets/contactsApi.js`

`getContacts(params)` → `GET /api/tickets/contacts`; `toggleContactSpam(id, is_spam)` →
`PATCH /api/tickets/contacts/:id/spam`.

### Notifications — `support-tickets/notificationsApi.js`

`fetchUnseenNotifications()` → `GET /api/tickets/notifications?unseen=true`;
`markNotificationAsRead(id)` → `PATCH /api/tickets/notifications/:id/read`.

### Attendance — `hr/attendanceApi.js`

`getAttendanceStatus`, `punchIn`, `startBreak`, `endBreak`, `punchOut`,
`getMyAttendanceSessions(params)`, `getAttendanceReports(params)`,
`updateAttendanceSession(id, payload)`.

### Deal Calculator — `deal-calc/dealCalcApi.js`

| Function | Method & path | Notes |
| --- | --- | --- |
| `submitDealData(formData)` | `POST /api/deal-calc/calculate` | `multipart/form-data` (media uploads). |
| `fetchSharedDeal(token)` | `GET /api/deal-calc/shared/:token` | Public tokenized report. |
| `emailInvestorLink({email, token})` | `POST /api/deal-calc/send-link` | Email a share link. |
| `sendInvestorLink(email)` | `POST /api/deal-calc/send_investor_link` | Alternate (form-data) path. |

### Email Blaster — `email/emailApi.js`

Currently exports only a configured Axios instance — **no endpoint functions yet**. The
module's views are UI scaffolding pending backend wiring. See
[Email Blaster](/modules/email-blaster).
