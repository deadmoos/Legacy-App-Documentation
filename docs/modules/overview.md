# Modules Overview

The dashboard is composed of feature **modules** plus a few global screens. Each module
is self-contained (`router.js` + `views/` + `components/`) and is spread into the global
router. This page is the index; follow the links for detail.

## Module matrix

| Module | Base route | Maturity | API client | Backend services |
| --- | --- | --- | --- | --- |
| [Support Tickets](/modules/support-tickets) | `/tickets` | ✅ Production | `support-tickets/*` | IMAP ingest, Mailgun, S3 attachments, Postgres |
| [Email Blaster](/modules/email-blaster) | `/email-blaster` | 🚧 In progress (UI scaffolding) | `email/emailApi.js` (no endpoints yet) | TBD |
| [Deal Calculator](/modules/deal-calculator) | `/deal-calculator` | ✅ Production | `deal-calc/dealCalcApi.js` | Calculation engine, share links, email |
| [Attendance](/modules/attendance) | `/attendance` | ✅ Functional | `hr/attendanceApi.js` | Punch/break/session tracking |
| [Contacts & Admin](/modules/contacts-and-admin) | `/contacts`, `/dashboard/admin-settings` | ✅ Functional | `api.js`, `contactsApi.js`, `groupsApi.js` | Users, contacts, groups |

## Global (non-module) screens

| Screen | Route | File |
| --- | --- | --- |
| Login | `/login` | `views/auth/Login.vue` |
| Signup | (admin-driven) | `views/auth/Signup.vue` |
| Forgot Password | `/forgot-password` | `views/auth/ForgotPassword.vue` |
| Dashboard | `/dashboard` | `views/global/Dashboard.vue` |
| Settings | `/dashboard/settings` | `views/global/Settings.vue` |
| Admin Settings | `/dashboard/admin-settings` | `views/global/AdminSettings.vue` |
| Contacts | `/contacts` | `views/global/ContactsView.vue` |

## Cross-cutting components

Some components are shared across modules and live in `src/components/`:

| Component | Role |
| --- | --- |
| `Header.vue` | Top bar: logo, Home link, notification bell, logout. |
| `Footer.vue` | App footer. |
| `NotificationBell.vue` | Unseen-notification drawer; deep-links to tickets. |
| `sidebars/GlobalSidebar.vue` | Primary navigation menu (role-aware visibility). |
| `sidebars/EmailSidebar.vue` | Email Blaster sub-navigation. |
| `settings/GeneralSettings.vue` | Timezone selector backed by `timezones.json`. |

## How modules plug in

1. The module exports a route array from its `router.js`.
2. `src/router.js` imports and spreads it.
3. Authenticated routes wrap their views in `DefaultLayout` and set
   `meta: { requiresAuth: true }`.
4. The module's API calls live in `src/api/<module>/` and should be built from the
   shared `http` client (see [API Layer](/architecture/api-layer)).

See [Contributing](/contributing) for the step-by-step recipe to add a new module.
