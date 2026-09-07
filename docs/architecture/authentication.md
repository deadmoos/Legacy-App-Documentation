# Authentication

The frontend uses **cookie-based session authentication**. The Flask backend issues an
**HttpOnly session cookie** on login; the browser attaches it automatically to every
same-origin `/api/*` request because all Axios clients set `withCredentials: true`.

> [!IMPORTANT]
> The frontend never reads, stores, or forwards the auth token itself. There is no
> bearer token in `localStorage` or `sessionStorage`. The session lives entirely in the
> cookie, which JavaScript cannot read (HttpOnly). This is a deliberate, good baseline —
> but it makes the app **CSRF-relevant** (see below).

## The actors

| Piece | File | Role |
| --- | --- | --- |
| Auth API client | `src/api/api.js` | `baseURL: /api/auth`. Exposes `login`, `logout`, `fetchUser`, `getSettings`, `updateTimezone`, plus user CRUD used by Admin. |
| Shared HTTP client | `src/api/http.js` | `baseURL: /api`, `withCredentials: true`. Holds the global **401 interceptor**. |
| Auth store | `src/stores/authStore.js` | Pinia store holding the current `user` and role getters. |
| Route guard | `src/router.js` | Calls `fetchUser()` and gates `requiresAuth` routes. |

## Login flow

`views/auth/Login.vue`:

```js
await api.post('/login', { email: email.value, password: password.value })
// On success → router.push('/dashboard')
// On failure → show error.response?.data?.message || 'Login failed!'
```

1. The user submits email + password.
2. `POST /api/auth/login` authenticates and the backend responds with a
   `Set-Cookie` session cookie.
3. The SPA redirects to `/dashboard`; the route guard then fetches the user.

There is no client-side token handling — the cookie does all the work.

## Session bootstrap

The auth store loads the user once, lazily, on the first protected navigation:

```js
// src/stores/authStore.js
async fetchUser() {
  try {
    const response = await http.get('/auth/me')
    this.user = response.data
  } catch (err) {
    this.user = null
  }
}
```

The returned `user` object drives the role getters:

```js
getters: {
  isSuperAdmin: (s) => s.user?.role === 'superadmin',
  isAdmin:      (s) => s.user?.role === 'admin',
  isAgent:      (s) => s.user?.role === 'agent',
  can: (s) => (perm) => s.user?.permissions?.includes(perm),
}
```

These getters are consumed by sidebars and views to **show or hide UI**.

> [!WARNING]
> Role getters are **presentation only**. They decide what to render, not what a user is
> allowed to do. A determined user can call any API the backend exposes regardless of
> what the UI shows. All real authorization must be enforced server-side.

## Session expiry handling

The shared client centralizes 401 handling:

```js
// src/api/http.js
http.interceptors.response.use(
  res => res,
  err => {
    if (err.response?.status === 401 && !sessionExpiredHandled) {
      sessionExpiredHandled = true
      useAuthStore().logout()
      alert('Session expired. Please login again.')
      router.push('/login')
    }
    return Promise.reject(err)
  }
)
```

- Any `401` from a client built on `http` triggers a single logout + redirect.
- A module-level `sessionExpiredHandled` flag prevents duplicate alerts when several
  calls fail at once.

> [!CAUTION]
> Clients that **don't** use the shared `http` instance bypass this interceptor:
> `emailApi.js`, `deal-calc/dealCalcApi.js`, and `support-tickets/notificationsApi.js`
> create their own `axios.create(...)`. A `401` from those will not trigger the global
> logout. This inconsistency is tracked in
> [API Layer](/architecture/api-layer#known-inconsistencies) and
> [Planned Improvements](/planned-improvements#unify-the-http-client).

## Logout

`components/Header.vue`:

```js
const logout = async () => {
  await api.post('/logout')
  document.cookie = 'token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT;'
  router.push('/login')
}
```

- `POST /api/auth/logout` invalidates the session server-side (the authoritative step).
- The `document.cookie = 'token=...'` line is **best-effort only**: it cannot clear an
  HttpOnly cookie from JavaScript, so it is effectively a no-op for the real session
  cookie. Server-side invalidation is what matters.

> [!NOTE]
> The logout handler does not explicitly call `authStore.logout()` to clear in-memory
> user state before redirecting. The store is reset on the next app load / guard run.
> Hardening notes are in [Planned Improvements](/planned-improvements#tighten-logout).

## Security summary

| Property | Status |
| --- | --- |
| Token in JS-readable storage | ✅ No (HttpOnly cookie) |
| Centralized 401 handling | ⚠️ Partial (only via `http` instance) |
| CSRF protection (frontend) | ❌ No anti-CSRF token/header in requests — relies on cookie `SameSite` + backend |
| Client-side authorization treated as security | ❌ No — UX only, backend enforces |
| Re-validation of expired sessions on navigation | ⚠️ Only on the next API `401`, not in the guard |

These are expanded, with concrete remediations, in
[Planned Improvements → Security](/planned-improvements#security).
