# Contacts & Admin

Two global admin-oriented screens plus the supporting Settings host. They are not part
of a feature module — they live under `src/views/global/` — but they share an
administrative audience and the same authorization caveats.

## Contacts — `/contacts`

`views/global/ContactsView.vue`. A directory of email contacts harvested from ticket
interactions, with spam management.

- **Search** by email (`@input` triggers a refetch).
- **Filter** by spam state (Non-spam / Spam / All).
- **DataTable** columns: Email, Name, Last Seen, interaction Count, and a **Spam**
  toggle.
- Marking a contact as spam prompts a native `confirm()` (it prevents future tickets and
  removes the contact from autocomplete); the toggle is optimistic and rolls back on
  error.

API (`api/support-tickets/contactsApi.js`):

| Function | Method & path |
| --- | --- |
| `getContacts(params)` | `GET /api/tickets/contacts` (params: `page`, `limit`, `search`, `spam`) |
| `toggleContactSpam(id, is_spam)` | `PATCH /api/tickets/contacts/:id/spam` |

> [!WARNING]
> The Contacts menu item is hidden from the sidebar for non-admins, but `/contacts` is
> only `requiresAuth` in the router — **not role-gated**. Any authenticated user who
> navigates to the URL mounts the view; only the backend rejects the data calls. See
> [Authorization & route guards](/planned-improvements#authorization-and-route-guards).

## Admin Settings — `/dashboard/admin-settings`

`views/global/AdminSettings.vue`. Two tabs, like the Settings page: **People** and
**Google Drive**. `?tab=drive` opens the Drive tab, and so does Google's redirect after
connecting (`?drive=<result>`).

### People tab

A `DataTable` of everyone in the org, active and inactive (`GET /api/auth/users`), with
search over name, email and phone, a **Show deactivated** filter and sortable columns.

- **Add user** opens a dialog (Name, Email, Phone, Password, Role) that posts to
  `POST /api/auth/signup`. Its role list offers End user / Agent / Admin (not Superadmin).
- **Edit** (pencil) opens a dialog for name, email, phone, role and an optional **Set new
  password**, saved with [`PATCH /api/auth/users/:id`](/backend/auth-api#patch-users).
  Only changed fields are sent. Your own role is locked, and the password field is hidden on
  your own row. Superadmin rows can only be edited by a superadmin. Moving someone to End user
  shows a warning that they will lose access to their tickets.

### Deactivation

Deactivating (disabled on your own row) opens a **Deactivate User** dialog that requires:

- **Reassign open tickets** to either a user or a group, and
- A **mailbox action**: transfer the user's mailbox to the org, or disable it.

It then calls `DELETE /api/auth/users/:id` with a `reassign` + `mailbox_action` payload
and refreshes the list. Groups for reassignment come from `groupsApi.list()`.

### Google Drive tab {#google-drive-tab}

`views/global/DriveSettings.vue`: connection status, **Connect / Reconnect / Disconnect**,
and **Exports needing attention** with **Try again**. Shows a loading state, and a retry
message if the settings cannot be loaded. See [Google Drive Export](/modules/google-drive).

> [!WARNING]
> Like Contacts, Admin Settings is hidden from the menu for non-admins but **not gated
> in the route guard** — `/dashboard/admin-settings` is reachable by URL for any
> authenticated user. Because it can **create and deactivate users**, this is a
> high-value screen to gate properly client-side (in addition to the backend's
> authoritative checks). See
> [Planned Improvements](/planned-improvements#authorization-and-route-guards).

## Settings host — `/dashboard/settings`

`views/global/Settings.vue` is the container that hosts personal and module settings,
including:

- `components/settings/GeneralSettings.vue` — timezone selection (from
  `components/settings/timezones.json`), persisted via `PATCH /api/auth/me`.
- The tickets module's mailbox/group settings panels (see
  [Support Tickets → Settings panels](/modules/support-tickets#settings-panels)).

## Roles in the frontend

The frontend recognizes these roles (from `authStore` getters and the Admin role
`Select`):

| Role | Source | Frontend treatment |
| --- | --- | --- |
| `superadmin` | `isSuperAdmin` getter | Highest privilege; not assignable from the Admin UI. |
| `admin` | `isAdmin` getter, sidebar visibility | Sees Admin Settings + Contacts menu items. |
| `agent` | `isAgent` getter | Standard helpdesk user. |
| `end_user` | default in Admin create form | Limited user. |

Remember: these only influence **what UI is shown**. The backend's RBAC
(`Organization`, `Role`, `Permission`, `Group`) is the real authority.
