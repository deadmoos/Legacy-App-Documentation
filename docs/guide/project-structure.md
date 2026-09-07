# Project Structure

A guided tour of the `src/` tree. The goal is that you can open any file and know
where it belongs and what it talks to.

## Top-level layout

```
src/
├── api/                     # Axios clients (global + per-module)
│   ├── http.js              #   shared Axios instance (401 interceptor)
│   ├── api.js               #   /api/auth client (login, logout, me, users…)
│   ├── deal-calc/           #   Deal Calculator client
│   ├── email/               #   Email Blaster client
│   ├── hr/                  #   Attendance client
│   └── support-tickets/     #   Tickets, mailboxes, groups, contacts, notifications
├── assets/                  # Global CSS + static assets (tailwind.css, fullcalendar.css)
├── components/              # Shared, cross-module UI
│   ├── Header.vue           #   Top bar: logo, Home, NotificationBell, Logout
│   ├── Footer.vue
│   ├── NotificationBell.vue #   Unseen-notification drawer
│   ├── settings/            #   GeneralSettings.vue, timezones.json
│   └── sidebars/            #   GlobalSidebar.vue, EmailSidebar.vue
├── layouts/
│   └── DefaultLayout.vue    # Header + sidebar + <router-view> + Footer shell
├── modules/                 # Feature modules (see below)
│   ├── attendance/
│   ├── deal-calculator/
│   ├── email/
│   └── support-tickets/
├── stores/                  # Pinia stores
│   ├── authStore.js         #   current user + role getters
│   └── ticketNavStore.js    #   ticket list nav state (next/prev, filters, scroll)
├── views/                   # Top-level (non-module) screens
│   ├── auth/                #   Login, Signup, ForgotPassword
│   └── global/             #   Dashboard, Settings, AdminSettings, ContactsView
├── App.vue                  # Root component (<router-view>)
├── main.js                  # App bootstrap
└── router.js                # Global router + auth guard
```

## Anatomy of a module

Every module follows the same shape. Using **support-tickets** as the reference:

```
src/modules/support-tickets/
├── router.js                # Exports an array of routes (spread into the global router)
├── views/                   # Route-level screens
│   ├── TicketList.vue
│   ├── TicketDetails.vue
│   └── TicketCalendar.vue
├── components/              # Module-local components
│   ├── TicketCard.vue
│   ├── CreateTicketDialog.vue
│   ├── AssigneeDropdown.vue · StatusDropdown.vue · PriorityDropdown.vue
│   ├── BatchAssignDialog.vue · BatchStatusDropdown.vue
│   ├── MergeTicketsDialog.vue · MergeByCodeDialog.vue · DeleteMailboxDialog.vue
│   ├── EmailRecipientInputs.vue · RecipientField.vue · UserAvatar.vue
│   └── sidebar/             #   TicketSidebar.vue, TicketFiltersPanel.vue
├── settings/                # Settings panels mounted inside the global Settings view
│   ├── GroupSettings.vue
│   ├── MyMailboxSettings.vue
│   ├── OrgMailboxSettings.vue
│   └── components/MailboxSignatureEditor.vue
└── utils/
    └── emailQuoteParser.js  # Email thread / quote parsing helpers
```

The other modules are smaller variations on the same theme:

| Module | Base route | Notable files |
| --- | --- | --- |
| `attendance/` | `/attendance` | `views/{AttendanceDashboard,MyAttendance,AttendanceReports}.vue`, `components/PunchClockCard.vue` |
| `deal-calculator/` | `/deal-calculator` | `DealCalcApp.vue` (shell), `views/DealCalcForm.vue`, `views/DealCalcResults.vue`, `views/result-sections/*` |
| `email/` | `/email-blaster` | `views/{Dashboard,Campaigns,StartNewCampaign,Segments,Analytics,Settings}.vue` |

## Where things live — quick reference

| If you want to… | Look in… |
| --- | --- |
| Add or change a route | the module's `router.js`, then confirm it's spread in `src/router.js` |
| Change what the auth guard allows | `src/router.js` (`router.beforeEach`) |
| Add an API call | `src/api/<module>/…` (reuse the shared `http` instance — see [API Layer](/architecture/api-layer)) |
| Read the current user / role | `src/stores/authStore.js` |
| Change the top bar or logout | `src/components/Header.vue` |
| Change the left navigation | `src/components/sidebars/GlobalSidebar.vue` (or `EmailSidebar.vue`) |
| Change global theme/colors | `tailwind.config.js` + `src/assets/tailwind.css` + `main.js` (Aura preset) |
| Register a global PrimeVue component | `src/main.js` |

## Naming conventions

- **Components:** `PascalCase.vue`
- **API files & stores:** `camelCase.js`
- **Module folders:** `kebab-case`
- **Routes:** descriptive and nested under the module base (e.g. `/email-blaster/campaigns/start`)
