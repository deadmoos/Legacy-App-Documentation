# Planned Improvements

A prioritized, actionable backlog for the **frontend**. Security items come first
because they carry the most risk. Each entry states the problem, where it lives, the
impact, and a concrete recommendation.

> [!NOTE]
> This page documents *known gaps* — it does **not** describe changes that have been
> made. Nothing here has been implemented yet. Items reference real files so they can be
> picked up directly.

## Priority summary

| # | Improvement | Area | Severity | Effort |
| --- | --- | --- | --- | --- |
| 1 | [Sanitize all `v-html` (XSS)](#html-rendering--xss) | Security | 🔴 Critical | Medium |
| 2 | [Add a Content Security Policy](#content-security-policy-csp) | Security | 🔴 High | Low |
| 3 | [Enforce authorization in the route guard](#authorization-and-route-guards) | Security | 🔴 High | Medium |
| 4 | [CSRF defenses for cookie auth](#csrf-protection) | Security | 🟠 High | Medium |
| 5 | [Harden public share links](#public-share-links) | Security | 🟠 Medium | Low (frontend) |
| 6 | [Sensitive data in browser storage](#sensitive-data-in-browser-storage) | Security | 🟠 Medium | Medium |
| 7 | [Tighten logout](#tighten-logout) | Security | 🟡 Medium | Low |
| 8 | [Dependency & supply-chain hygiene](#dependency-and-supply-chain-hygiene) | Security | 🟡 Medium | Low |
| 9 | [Unify the HTTP client](#unify-the-http-client) | Reliability | 🟠 Medium | Low |
| 10 | [Fix routing & proxy gaps + add 404](#routing-and-error-handling) | Reliability | 🟠 Medium | Low |
| 11 | [Replace native `alert`/`confirm`](#user-experience) | UX | 🟡 Low | Low |
| 12 | [Code hygiene & logging](#code-hygiene--logging) | Quality | 🟡 Low | Low |
| 13 | [Testing & types](#testing-and-types) | Quality | 🟡 Medium | High |
| 14 | [Developer experience](#developer-experience) | DX | 🟢 Low | Low |

---

## Security

### HTML rendering / XSS

**The single highest-risk frontend issue.** Ticket threads render HTML that originates
from **inbound email** — i.e. fully attacker-controlled content — using `v-html`.

In `src/modules/support-tickets/views/TicketDetails.vue`:

```html
<!-- Merge note: RAW, no sanitization -->
<div v-html="item.body_html"></div>

<!-- Email body: custom, allowlist-incomplete sanitizer -->
<div v-html="collapseQuotedEmailHtml(sanitizeRenderedEmailHtml(item.body_html))" />
```

`sanitizeRenderedEmailHtml()` removes `script/style/iframe/object/embed/form/...` tags
and `on*` attributes, but:

- It **keeps inline `style`** (CSS-based exfiltration / UI redressing) and does not
  block dangerous URL schemes such as `javascript:` in `href` or `data:` URIs.
- It is a **hand-rolled allowlist** — easy to miss vectors (SVG, `srcset`, `<base>`,
  mutation-XSS via reparse, etc.).
- The **merge-note path applies no sanitizer at all.**

Other `v-html` sinks exist in `CreateTicketDialog.vue` and the quote/format helpers.

**Impact:** Stored XSS. A malicious email could run script in an authenticated agent's
session — session-riding, data theft, account actions.

**Recommendation:**

1. Add **[DOMPurify](https://github.com/cure53/DOMPurify)** and route **every** `v-html`
   value through it with a strict configuration (no `style`, scheme allowlist of
   `http/https/mailto`, `ADD_ATTR: ['target']`, force `rel="noopener noreferrer"` on
   links).
2. Apply it to **all** paths, including merge notes and plain-text formatting helpers.
3. Render untrusted email inside a **sandboxed iframe** (`sandbox` without
   `allow-scripts`) for defense in depth, or at minimum scope styles so email CSS can't
   affect the app shell.
4. Pair with a [Content Security Policy](#content-security-policy-csp) so any missed
   vector still can't execute inline script.

---

### Content Security Policy (CSP)

`vercel.json` currently sets only cache-control headers on `/api/*`. There is **no CSP**,
no `X-Content-Type-Options`, no `Referrer-Policy`, and no framing protection anywhere.

**Impact:** Nothing constrains script/style/connect sources, so an XSS payload (see
above) executes unimpeded, and the app can be framed (clickjacking).

**Recommendation:** Add a security-headers block in `vercel.json` (or Vercel project
config):

- `Content-Security-Policy` — restrict `default-src 'self'`, lock down `script-src`,
  allow only the API origin in `connect-src`, and constrain `img-src`/`style-src` to
  what PrimeVue/Tailwind and email rendering need.
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `X-Frame-Options: DENY` (or `frame-ancestors 'none'` in CSP)
- `Strict-Transport-Security` (HSTS)

> Building a CSP that tolerates PrimeVue's runtime styles and the email-HTML use case
> takes iteration — start in **report-only** mode.

---

### Authorization and route guards

Client-side authorization is **incomplete and inconsistently applied**. It is UX-only by
design, but today it doesn't even gate the UI consistently.

In `src/router.js`:

- **`adminOnly` meta is never read.** `/attendance/reports` sets
  `meta: { adminOnly: true }`, but `beforeEach` only checks `requiredPermission`. The
  flag is dead.
- **Admin screens are reachable by URL.** `/dashboard/admin-settings` (create/deactivate
  users) and `/contacts` are only hidden from the sidebar; any authenticated user can
  navigate to them directly.
- **`firstLoad` fetches the user once.** The guard caches the user on the first protected
  navigation and never re-validates on later navigations; expiry is only caught when a
  subsequent API call returns `401`.

**Impact:** Non-admins can render admin UIs (the backend is the only thing stopping the
underlying actions), and stale sessions linger until the next failed request.

**Recommendation:**

1. Teach the guard to honor role/permission meta generically, e.g.
   `meta: { roles: ['admin', 'superadmin'] }` and `meta: { adminOnly: true }`, and
   redirect unauthorized users to `/dashboard` or a dedicated **403** page.
2. Tag the admin routes (`admin-settings`, `contacts`, `attendance/reports`) with that
   meta.
3. Re-validate the session when appropriate (e.g. periodic `fetchUser`, or on focus)
   instead of only on `firstLoad`.
4. Keep treating all of this as **defense in depth** — never as a replacement for
   backend enforcement.

---

### CSRF protection

Auth is a cookie sent automatically with `withCredentials: true`. The frontend sends
**no anti-CSRF token or custom header** on state-changing requests.

**Impact:** If the session cookie isn't strictly `SameSite` (or a browser/route allows
cross-site sending), state-changing endpoints (`POST /tickets/:id/send`,
`DELETE /auth/users/:id`, etc.) are exposed to cross-site request forgery.

**Recommendation:**

- Confirm the backend sets the session cookie `SameSite=Strict` (or `Lax`) + `Secure` +
  `HttpOnly`.
- Adopt a CSRF token pattern: have the backend issue a token the SPA echoes in a header
  (e.g. `X-CSRF-Token`) on mutating requests — wire it once in the shared `http`
  interceptor so every client inherits it (another reason to
  [unify the client](#unify-the-http-client)).

---

### Public share links

The Deal Calculator exposes **public** routes
(`/deal-calculator/results/:token`, `/share/:token`) that fetch reports by token with no
auth.

**Impact:** Anyone with a token sees the report. If tokens are guessable, short-lived
sharing becomes long-lived exposure; tokens in URLs also leak via referrer headers and
browser history.

**Recommendation (frontend side):**

- Ensure the share UI communicates that links are sensitive.
- Add `Referrer-Policy: no-referrer` for share pages so tokens don't leak via the
  `Referer` header to third-party assets.
- Coordinate with the backend on token entropy, expiry, and revocation (the
  authoritative controls).

---

### Sensitive data in browser storage

`TicketDetails.vue` persists **reply/forward drafts** to `localStorage`, and `TicketList`
stores filters there; `DealCalcForm`/`Results` use `sessionStorage` for results.

**Impact:** Drafts can contain confidential customer email content and persist
indefinitely on shared/kiosk machines (data at rest, readable by any script — relevant
if XSS is ever achieved).

**Recommendation:**

- Scope draft keys to the user and **clear them on logout**.
- Add an explicit "discard draft" affordance and a TTL/cleanup for stale drafts.
- Consider keeping highly sensitive drafts in memory (or encrypted) rather than
  `localStorage`.

---

### Tighten logout

`Header.vue`'s `logout()` calls `POST /api/auth/logout` (good) and then tries
`document.cookie = 'token=...'`, which **cannot clear an HttpOnly cookie** and is
effectively a no-op. It also does not call `authStore.logout()` to clear in-memory user
state before redirecting.

**Recommendation:**

- Remove the misleading client-side cookie clear (rely on the server's `Set-Cookie`
  expiry).
- Explicitly call `authStore.logout()` and clear any user-scoped `localStorage`/
  `sessionStorage` before redirecting.

---

### Dependency and supply-chain hygiene

Dependencies are pinned with `^` ranges and there is no automated audit step.

**Recommendation:**

- Run `npm audit` in CI and on a schedule; track and patch advisories.
- Enable Dependabot/Renovate for controlled updates.
- Review the rich-text/quill plugins specifically (they touch untrusted HTML).

---

## Reliability & correctness

### Unify the HTTP client

Three clients use raw `axios.create(...)` instead of the shared
[`http`](/architecture/api-layer#the-shared-client-srcapihttpjs) instance and so bypass
the global 401 interceptor (and, for `dealCalcApi`, `withCredentials`):

| Client | File |
| --- | --- |
| Notifications | `api/support-tickets/notificationsApi.js` |
| Email Blaster | `api/email/emailApi.js` |
| Deal Calculator | `api/deal-calc/dealCalcApi.js` |

**Recommendation:** Rebuild all three with `http.create({ baseURL: '…' })` so 401
handling, credentials, and (future) CSRF headers are applied uniformly. This is also the
natural home for adding request/response logging and error normalization.

---

### Routing and error handling

- **Missing `/api/attendance` proxy/rewrite.** Not in `vite.config.js` (dev) or
  `vercel.json` (prod), so attendance calls aren't routed to Flask. **Add both.**
- **No catch-all 404 route.** Unknown paths render an empty `<router-view>`. **Add a
  `NotFound` route** and a `403` page for unauthorized access.
- **No global API-error surface.** Failures are handled ad-hoc per view (often
  `console.error` or a native `alert`). **Add consistent error toasts** (PrimeVue
  `ToastService` is already installed).

---

## Quality & developer experience

### User experience

UX and interface improvements have their own dedicated backlog — see
[UX / UI Improvements](/ux-ui-improvements). It covers feedback patterns (replacing
native `alert`/`confirm` with toasts), loading/empty/404 states, responsive/mobile
navigation, dark-mode toggle, accessibility, and more.

### Code hygiene & logging

- Remove leftover `console.log` debugging (e.g. `dealCalcApi.js`, `DealCalcForm.vue`,
  store/guard comments) before production — they can leak request/response shapes.
- Remove commented-out dead code (e.g. legacy imports in `main.js`, `/signup` route
  references in older docs).
- Standardize error handling so failures aren't silently swallowed.

### Testing and types

- There are **no automated tests**. Add unit tests (Vitest) for the auth store, the
  route guard, and the HTML sanitizer especially, plus component tests for critical
  flows (login, ticket reply, deal submission).
- Consider **TypeScript** (or JSDoc types) for API payloads and store shapes to catch
  contract drift with the backend.
- Add **ESLint + Prettier** with a CI check.

### Developer experience

- Keep the **dev proxy** (`vite.config.js`) and **prod rewrites** (`vercel.json`) in
  sync — both are currently missing `/api/attendance`.
- Document required local backend setup (the dev proxy assumes `localhost:5000`).
- Add a CI pipeline: install → lint → test → build.

---

## Suggested sequencing

1. **Stop the bleeding (security):** DOMPurify on all `v-html` → CSP (report-only) →
   route-guard authorization → CSRF.
2. **Make it robust:** unify the HTTP client → fix proxy/rewrite gaps → add 404/403 →
   global error toasts.
3. **Make it maintainable:** remove debug logging → add lint/format → add tests around
   auth, the guard, and the sanitizer → consider types.
