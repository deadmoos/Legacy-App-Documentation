# Routing & Navigation

Routing is handled by **Vue Router 4** in HTML5 history mode
(`createWebHistory`). The global router lives in `src/router.js`; each module
contributes its own route array.

## How routes are assembled

`src/router.js` imports each module's route array and spreads them into one flat list:

```js
import emailRoutes from '@/modules/email/router.js'
import dealCalcRoutes from '@/modules/deal-calculator/router.js'
import ticketRoutes from '@/modules/support-tickets/router'
import attendanceRoutes from '@/modules/attendance/router.js'

const routes = [
  { path: '/', redirect: '/login' },
  { path: '/login', component: Login },
  { path: '/forgot-password', component: () => import('@/views/auth/ForgotPassword.vue') },
  { path: '/contacts',  component: DefaultLayout, meta: { requiresAuth: true }, children: [ /* … */ ] },
  { path: '/dashboard', component: DefaultLayout, meta: { requiresAuth: true }, children: [ /* … */ ] },

  ...emailRoutes,
  ...ticketRoutes,
  ...dealCalcRoutes,
  ...attendanceRoutes,
]
```

> [!NOTE]
> To add a module: create `src/modules/<name>/router.js` that `export default`s an
> **array** of routes, then import and spread it in `src/router.js`. Wrap authenticated
> screens in `DefaultLayout` and set `meta: { requiresAuth: true }`.

## Route map

| Path | Component | Auth | Notes |
| --- | --- | --- | --- |
| `/` | — | public | Redirects to `/login`. |
| `/login` | `views/auth/Login.vue` | public | Email + password sign-in. |
| `/forgot-password` | `views/auth/ForgotPassword.vue` | public | Lazy-loaded. |
| `/contacts` | `views/global/ContactsView.vue` | **requiresAuth** | Admin tool (menu hidden for non-admins; **not** role-gated in the guard). |
| `/dashboard` | `views/global/Dashboard.vue` | **requiresAuth** | Landing screen after login. |
| `/dashboard/settings` | `views/global/Settings.vue` | inherits auth | Personal + module settings host. |
| `/dashboard/admin-settings` | `views/global/AdminSettings.vue` | inherits auth | User management (menu hidden for non-admins; **not** role-gated in the guard). |
| `/email-blaster/*` | Email module | **requiresAuth** | See [Email Blaster](/modules/email-blaster). |
| `/tickets`, `/tickets/:id`, `/tickets/calendar` | Tickets module | **requiresAuth** | See [Support Tickets](/modules/support-tickets). |
| `/deal-calculator` | `DealCalcForm.vue` | **requiresAuth** | Internal calculator. |
| `/deal-calculator/results` | `DealCalcResults.vue` | **requiresAuth** | Reads result from `sessionStorage`. |
| `/deal-calculator/results/:token` | `DealCalcResults.vue` | **public** | Shareable, tokenized report. |
| `/deal-calculator/share/:token` | `DealCalcResults.vue` | **public** | Alias of the shared report route. |
| `/attendance`, `/attendance/my` | Attendance module | **requiresAuth** | Punch clock + personal history. |
| `/attendance/reports` | `AttendanceReports.vue` | **requiresAuth** + `adminOnly` meta | ⚠️ `adminOnly` is **declared but not enforced** by the guard (see below). |

> [!WARNING]
> There is no catch-all `404` route. Unknown paths resolve to the SPA shell via the
> Vercel `/(.*) → /index.html` rewrite but render an empty `<router-view>`. Adding a
> `NotFound` route is tracked in [Planned Improvements](/planned-improvements#routing-and-error-handling).

## The global navigation guard

`router.beforeEach` (in `src/router.js`) runs before every navigation:

```js
let firstLoad = true

router.beforeEach(async (to, from, next) => {
  const authStore = useAuthStore()
  const requiresAuth = to.matched.some(r => r.meta.requiresAuth)
  if (!requiresAuth) return next()                 // public route

  if (firstLoad) {                                 // fetch the user ONCE per app load
    firstLoad = false
    await authStore.fetchUser()
  }
  if (!authStore.user) return next('/login')       // not authenticated

  if (to.meta.requiredPermission && !authStore.can(to.meta.requiredPermission)) {
    return next('/dashboard')                       // optional permission gate
  }
  return next()
})
```

What it does:

1. **Public routes** pass straight through.
2. On the **first** protected navigation, it calls `authStore.fetchUser()`
   (`GET /api/auth/me`) and caches the result.
3. If there's no user, it redirects to `/login`.
4. If a route declares `meta.requiredPermission`, it checks `authStore.can(perm)`.

### Known guard limitations

These are documented here because they shape how navigation *actually* behaves, and
are expanded with fixes in [Planned Improvements](/planned-improvements#authorization-and-route-guards):

- **`firstLoad` fetches the user only once.** If the session expires mid-session, the
  guard won't re-detect it on navigation; detection relies on a subsequent API call
  returning `401`. There is also no re-validation after `/login`.
- **`adminOnly` meta is never read.** The guard only checks `requiredPermission`, so
  `meta: { adminOnly: true }` on `/attendance/reports` has no effect — access is
  gated only by the backend.
- **Role-gated screens are reachable by URL.** `/dashboard/admin-settings` and
  `/contacts` are merely hidden from the sidebar for non-admins; typing the URL still
  mounts the component (the backend is what rejects the data calls).

## Layout & sidebar switching

`DefaultLayout.vue` is the authenticated shell. It renders the `Header`, a sidebar, the
routed view, and the `Footer`. The sidebar is chosen by path:

```js
// DefaultLayout.vue
const isEmailBlaster = computed(() => route.path.startsWith('/email-blaster'))
// → <component :is="isEmailBlaster ? EmailSidebar : GlobalSidebar" />
```

- **`GlobalSidebar.vue`** — the default menu (Dashboard, Tickets, Calendar, Deal
  Calculator, Email Blaster, Settings, and — for admins — Admin Settings & Contacts).
  Admin items use a `visible` flag computed from `authStore.user?.role`.
- **`EmailSidebar.vue`** — the Email Blaster sub-navigation, shown only under
  `/email-blaster`.

The `Header` also hosts the [`NotificationBell`](/modules/support-tickets#notifications),
which navigates to the relevant ticket when a notification is clicked.
