# UX / UI Improvements

A focused backlog of **user-experience and interface** improvements for the frontend.
Security, reliability, and tooling items live separately in
[Planned Improvements](/planned-improvements) — this page is purely about how the app
*looks and feels* to use.

> [!NOTE]
> This page documents *opportunities* — nothing here has been implemented yet. Items
> reference real files/components so they can be picked up directly. PrimeVue's
> `ToastService` and `ConfirmationService` make most of these low-effort wins.

## Priority summary

| # | Improvement | Area | Impact | Effort |
| --- | --- | --- | --- | --- |
| 1 | [Replace native `alert` / `confirm`](#native-browser-dialogs) | Feedback | High | Low |
| 2 | [Consistent toast feedback](#inconsistent-feedback-patterns) | Feedback | High | Low |
| 3 | [Button loading & disabled states](#missing-loading--pending-states) | Forms | High | Low |
| 4 | [Real form validation](#weak-form-validation) | Forms | High | Medium |
| 5 | [404 / 403 / error screens](#missing-empty-error-and-not-found-states) | Navigation | High | Low |
| 6 | [Empty & loading states everywhere](#missing-empty-error-and-not-found-states) | Content | Medium | Medium |
| 7 | [Responsive layout & mobile nav](#responsive-layout--mobile) | Layout | High | Medium |
| 8 | [Manual dark-mode toggle](#dark-mode-is-system-only) | Theming | Medium | Low |
| 9 | [Active-route highlighting & user identity in header](#navigation--orientation) | Navigation | Medium | Low |
| 10 | [Notification UX (polling, mark-all-read)](#notification-experience) | Engagement | Medium | Medium |
| 11 | [Draft autosave indicators](#draft-and-autosave-feedback) | Tickets | Medium | Low |
| 12 | [Accessibility pass](#accessibility-a11y) | A11y | High | Medium |
| 13 | [Confirm destructive actions](#destructive-actions) | Safety | Medium | Low |
| 14 | [Consistent date/time formatting](#consistent-datetime-formatting) | Polish | Low | Low |
| 15 | [Login screen polish](#login-screen-polish) | Onboarding | Medium | Low |
| 16 | [Visual consistency & design tokens](#visual-consistency) | Polish | Medium | Medium |

---

## Feedback & status

### Native browser dialogs

The app uses the browser's built-in `alert()` and `confirm()` in several places, which
are jarring, unstyled, un-themeable, and block the main thread:

| Location | Call |
| --- | --- |
| `src/api/http.js` | `alert('Session expired. Please login again.')` |
| `src/modules/deal-calculator/views/DealCalcForm.vue` | `alert('Submission failed. Please check input and try again.')` |
| `src/views/global/ContactsView.vue` | `confirm('Mark this contact as spam?…')` |

**Recommendation:** Replace `alert()` with PrimeVue **Toast** (already installed via
`ToastService` in `main.js`) and `confirm()` with **ConfirmDialog** /
`ConfirmationService`. This gives consistent theming, dark-mode support, and
non-blocking UX.

### Inconsistent feedback patterns

Success/error feedback is expressed differently across screens:

- **Inline colored text:** `AdminSettings.vue` uses
  `<p class="text-green-600">` / `<p class="text-red-500">`; `Login.vue` shows a red
  paragraph.
- **Silent failures:** several catches only `console.error(...)` (e.g. notification
  fetch, group fetch, logout), so the user sees nothing when something breaks.
- **Native alerts:** see above.

**Recommendation:** Standardize on a single feedback channel — PrimeVue **Toast** for
transient success/error, inline field messages for validation. Add a small composable
(e.g. `useToastFeedback()`) so every view reports outcomes the same way, and never
swallow an error without telling the user.

### Missing loading / pending states

Action buttons don't reflect in-flight requests, so users can double-submit:

- `Login.vue` — the **Sign In** button has no `:loading` / `:disabled` while the request
  is pending; Enter-to-submit isn't wired either.
- `AdminSettings.vue` — **Create User** and **Deactivate** buttons don't show progress.
- `DealCalcForm.vue` — **Submit** doesn't disable during the (potentially slow,
  multipart) upload.

**Recommendation:** Bind PrimeVue's `:loading` and `:disabled` to a per-action `pending`
ref on every button that triggers a request. Disable the form while submitting.

---

## Forms & input

### Weak form validation

Forms accept input with little or no client-side validation:

- `Login.vue` — no email-format or empty-field checks before posting.
- `AdminSettings.vue` "Add New User" — no validation on email, phone, or password
  strength (password feedback is explicitly disabled via `:feedback="false"`); the
  submit fires regardless.

**Recommendation:** Add lightweight client validation (required fields, email format,
password rules) with inline `<small class="p-error">` messages under each field. Disable
submit until valid. Consider a schema validator if forms grow. Keep the backend as the
source of truth, but fail fast in the UI.

### Login screen polish

`views/auth/Login.vue`:

- The **"Remember me"** checkbox (`checked1`, defaulted to `true`) is rendered but not
  used — it has no effect on session lifetime. Either wire it up or remove it.
- The error message is generic; map known backend errors (wrong password vs. unknown
  user vs. server down) to clearer copy where safe.
- No "show password" affordance beyond `toggleMask`, no caps-lock hint, no link back to
  anything but Forgot Password.

**Recommendation:** Wire or drop "Remember me", add `@keyup.enter="login"`, surface a
loading state, and keep the field labels/aria intact.

---

## Navigation & orientation

### Missing empty, error, and not-found states

- **No 404 route.** Unknown URLs render a blank `<router-view>` (see
  [Routing](/architecture/routing-and-navigation)). Users hitting a bad/expired link get
  an empty page.
- **No 403 screen** for unauthorized access (see the
  [authorization gap](/planned-improvements#authorization-and-route-guards)).
- **Sparse empty states.** Lists/tables (tickets, contacts, attendance) generally lack
  friendly "nothing here yet" illustrations or guidance; some show only a thin loading
  boolean.

**Recommendation:** Add `NotFound.vue` (catch-all route) and `Forbidden.vue`, and give
every list a deliberate **empty state** (icon + message + primary action) and a
consistent **loading skeleton** (the pattern in `PunchClockCard.vue` is a good model).

### Navigation & orientation

- **No active-route highlighting.** `GlobalSidebar.vue` and `Header.vue` use plain
  `router-link`s without an `router-link-active` style, so users can't tell where they
  are.
- **No user identity in the header.** `Header.vue` shows a logo, "Home", the bell, and
  "Logout" — but not the signed-in user's name/avatar or role. There's no account menu.
- **Breadcrumbs absent** on deep screens (e.g. ticket details, email campaign steps).

**Recommendation:** Add active styling to nav links, show the current user (avatar +
name, reusing `UserAvatar.vue`) with a dropdown that houses Logout and Settings, and add
breadcrumbs to nested module routes.

### Responsive layout & mobile

`DefaultLayout.vue` uses a fixed `w-64` sidebar that's always visible:

```html
<aside class="w-64 shrink-0">…</aside>
```

There's no collapse, no hamburger, and no off-canvas drawer for small screens, so the
content area is cramped on phones/tablets.

**Recommendation:** Make the sidebar collapsible and switch to a PrimeVue **Drawer**
(off-canvas) below a breakpoint, with a hamburger toggle in the header. Audit wide
tables (tickets, contacts, attendance reports) for horizontal scrolling / responsive
column hiding on mobile.

---

## Theming & visual polish

### Dark mode is system-only

PrimeVue is configured with `darkModeSelector: 'system'` (in `main.js`), so the theme
follows the OS and the user can't override it in-app.

**Recommendation:** Add a light/dark/system toggle in the header (persist the choice to
`localStorage`) by switching the dark-mode selector to a class and toggling it. Many
users expect an explicit control.

### Consistent date/time formatting

Timestamps are formatted three different ways across the app:

| Approach | Seen in |
| --- | --- |
| `new Date(iso).toLocaleString()` | `ContactsView.vue` |
| `Intl.DateTimeFormat('en-GB', …)` | `PunchClockCard.vue` |
| `dayjs(ts).fromNow()` | `NotificationBell.vue` |

Plus a per-user timezone exists (`GeneralSettings.vue` / `PATCH /api/auth/me`) that isn't
consistently applied.

**Recommendation:** Centralize formatting in one helper/composable (built on Day.js,
which is already a dependency) that respects the user's saved timezone, and use it
everywhere for a consistent, locale-aware presentation.

### Visual consistency

- **Brand tokens are underused.** `tailwind.config.js` defines `brand-*` colors and
  `shadow-brand`, but many components hardcode `gray-*`, `yellow-800`, `red-100`, etc.
- **Spacing/padding** varies between screens (`p-4` vs `p-6` headers, ad-hoc gaps).
- **External logo dependency.** `Header.vue` loads the logo from
  `https://legacyoutsourcing.co.uk/...svg`; if that host is slow/unreachable the header
  breaks. There's also no visible favicon/app title branding.

**Recommendation:** Lean on the brand design tokens, define a small set of spacing/typography
conventions, bundle the logo locally as a static asset, and set a favicon + document
title.

---

## Engagement & module-specific UX

### Notification experience

`components/NotificationBell.vue`:

- Fetches **only** on mount and when the drawer opens — there's no polling/real-time, so
  the unseen badge goes stale until a reload.
- No **"mark all as read"**, no grouping, and no distinction between notification types.
- Clicking marks read and navigates, but there's no way to review already-read history.

**Recommendation:** Add background polling (or push/SSE), a "mark all read" action, and a
read/unread history view. Show a subtle animation when new items arrive.

### Draft and autosave feedback

`TicketDetails.vue` autosaves reply/forward drafts to `localStorage`, but the UI gives no
signal that a draft was saved or restored, and there's no obvious "discard draft" button.

**Recommendation:** Show a small "Draft saved" / "Draft restored" indicator and an
explicit discard control. (Also clear drafts on logout — see the
[storage note](/planned-improvements#sensitive-data-in-browser-storage).)

### Destructive actions

Some destructive or high-impact actions lack confirmation or clear consequences:

- **Logout** (`Header.vue`) fires immediately with no confirm — easy to hit accidentally,
  and unsaved ticket drafts aren't surfaced.
- **User deactivation** (`AdminSettings.vue`) *does* have a good reassignment dialog —
  use it as the template for other destructive flows.
- **Mailbox deletion** and **group/member removal** should clearly state what cascades.

**Recommendation:** Gate destructive actions behind a styled **ConfirmDialog** that
states the consequence, and use consistent `severity="danger"` styling.

---

## Accessibility (a11y)

Accessibility hasn't had a dedicated pass. Likely gaps to audit:

- **Keyboard navigation & focus management** in dialogs/drawers
  (`CreateTicketDialog`, `BatchAssignDialog`, the notification `Sidebar`) — ensure focus
  trapping and restore-on-close.
- **Color contrast** — combinations like `text-yellow-200` on `bg-yellow-800/70`
  (merge-note banner in `TicketDetails.vue`) and muted `text-gray-400/500` should be
  checked against WCAG AA.
- **Labels & ARIA** — icon-only buttons (trash, edit pencil, the bell) need
  `aria-label`s; form inputs should keep associated `<label for>`s (Login does this
  well).
- **Status announcements** — toasts and loading states should be announced to screen
  readers (`aria-live`).
- **Reduced motion** — respect `prefers-reduced-motion` for Swiper carousels and ripple
  effects.

**Recommendation:** Run an automated audit (axe / Lighthouse), add `aria-label`s to
icon buttons, verify contrast against the brand palette, and confirm every interactive
flow is keyboard-operable.

---

## Suggested sequencing

1. **Quick wins (hours):** swap `alert`/`confirm` for Toast/ConfirmDialog, add button
   loading states, add active-link styling, wire/remove "Remember me", add a 404 route.
2. **Consistency (days):** centralize feedback + date formatting, standardize empty/
   loading states, add the dark-mode toggle and header user menu.
3. **Deeper UX (weeks):** responsive/mobile navigation, full accessibility pass,
   notification polling + history, and draft-state affordances.
