# Architecture Overview

This page is the one-screen mental model of the frontend. The following pages drill
into each layer.

## Layers

```
 main.js  ──►  bootstraps Pinia, Vue Router, PrimeVue (Aura), global components, Quill
    │
    ▼
 App.vue  ──►  <router-view/>
    │
    ▼
 Vue Router (router.js)
    │   • global beforeEach guard
    │   • requiresAuth meta → fetch user once → allow / redirect to /login
    ▼
 DefaultLayout.vue  ──►  Header + Sidebar + <router-view/> + Footer
    │
    ▼
 Module views & components (PrimeVue + Tailwind)
    │   • local view state with ref()/reactive()
    │   • shared state via Pinia (auth, ticketNav)
    ▼
 Axios API clients (src/api/**)
    │   • baseURL '/api/...'  • withCredentials: true
    ▼
 /api/*  ──►  Vite dev proxy (local)  /  Vercel rewrites (prod)  ──►  Flask
```

## The request lifecycle (happy path)

1. User hits a protected URL, e.g. `/tickets`.
2. The router's `beforeEach` guard sees `meta.requiresAuth`. On the **first** navigation
   of the session it calls `authStore.fetchUser()` → `GET /api/auth/me`.
3. The browser automatically attaches the **HttpOnly session cookie**; the backend
   validates it and returns the user object (id, email, role, permissions…).
4. The guard stores the user in Pinia and calls `next()`.
5. The view mounts and its components call module API clients (e.g. `getThread(id)`).
6. Each Axios client sends the cookie (`withCredentials: true`); responses populate
   local component state.
7. If any call returns **401**, the shared `http` interceptor logs the user out and
   redirects to `/login`.

## Core architectural facts

| Topic | Decision | Why it matters |
| --- | --- | --- |
| **Auth transport** | HttpOnly cookie set by Flask; never read in JS | XSS can't directly exfiltrate the token, but the app is still cookie-CSRF-relevant. See [Authentication](/architecture/authentication). |
| **Authorization** | Enforced by the backend; the frontend only *hides* UI | Route/menu role checks are **UX**, not security. Direct navigation can still reach gated screens. |
| **API base** | Relative `/api/...` everywhere | One origin in prod (no CORS); host swap is config-only (`vercel.json` / `vite.config.js`). |
| **Module routing** | Each module exports a route array, spread into `router.js` | Modules can be added/removed without touching unrelated code. |
| **Shared HTTP** | `src/api/http.js` centralizes the 401 handler | …but several clients bypass it — a known inconsistency (see [API Layer](/architecture/api-layer)). |
| **State** | Pinia for cross-component/session state; `ref()` for local | Minimal global state — only `auth` and `ticketNav`. |

## What the frontend deliberately does *not* do

- It does **not** store or read auth tokens in `localStorage`/`sessionStorage`.
- It does **not** make trust decisions about data — it renders what the API returns.
- It does **not** hold third-party secrets (Mailgun, S3, SMTP all live server-side).
- It does **not** call the backend host directly — only relative `/api/*` paths.

## Read next

- [Routing & Navigation](/architecture/routing-and-navigation)
- [Authentication](/architecture/authentication)
- [API Layer](/architecture/api-layer)
- [State Management](/architecture/state-management)
- [Styling & UI](/architecture/styling-and-ui)
