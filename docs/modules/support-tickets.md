# Support Tickets

The flagship module: a shared-inbox helpdesk. Email arrives via IMAP ingestion and
Mailgun on the backend and becomes **tickets** with threaded messages, internal notes,
assignees, statuses, priorities, and group-based visibility.

- **Base route:** `/tickets`
- **Source:** `src/modules/support-tickets/`
- **API:** `src/api/support-tickets/*`

## Routes

| Path | View | Notes |
| --- | --- | --- |
| `/tickets` | `views/TicketList.vue` | Paginated, filterable list. |
| `/tickets/:id` | `views/TicketDetails.vue` | Full thread + reply/note/forward editor. `props: true`. |
| `/tickets/calendar` | `views/TicketCalendar.vue` | FullCalendar view of tickets. |

All routes are wrapped in `DefaultLayout` with `meta.requiresAuth`.

## Key screens & components

### Ticket list — `TicketList.vue`

- Paginated list with the `TicketFiltersPanel` (status, priority) in a sidebar.
- Two views, toggled top-right: **cards** (`TicketCard`) and a dense Gmail/Freshdesk-style
  **list** (`TicketListRow`). List columns (status, priority, assignee, tags) appear based on
  the list's own width via CSS container queries in `TicketList.vue`.
- Page size selector (10 / 25 / 50 / 100; backend caps at 100). Always starts at **25** on
  load and is deliberately not remembered, to keep default queries light. The card/list
  choice is remembered per user in `localStorage` under `ticketListPrefs_<user_id>`.
- **Responsive:** the filter panel is docked on the right at `xl` (1280px+) and becomes a
  slide-in drawer (a "Filters" button with an active-filter count) below that. The list view
  uses a CSS grid that stacks each ticket into three lines (contact/time, subject, pills)
  when the list is narrower than 780px. Cards move their controls under the content on phones.
  On phones the global sidebar is an off-canvas menu opened from the header's hamburger
  (`DefaultLayout.vue`, `uiStore.mobileNavOpen`). Layout decisions that CSS can't make use
  `src/composables/useMediaQuery.js`.
- **Per-user unread state**: unread tickets get bold text, a dot, and an accent bar. Toggle
  one via the dot (list) or eye button (card); bulk "Mark read / Mark unread" in the batch
  bar. `TicketDetails` marks a ticket read on open. See
  [Read state](/backend/tickets-api#read-state).
- Inline `AssigneeDropdown`, `StatusDropdown`, `PriorityDropdown` per row/card (assign
  permissions shared via `composables/useAssignableUsers.js`).
- Batch operations via `BatchAssignDialog` and `BatchStatusDropdown`.
- Persists filter selections to `localStorage` and seeds the
  [`ticketNav` store](/architecture/state-management#ticketnav--srcstoresticketnavstorejs)
  so opening a ticket and coming back restores filters, page, and scroll.

### Ticket details — `TicketDetails.vue`

The largest view in the app. It handles:

- Rendering the full thread from `GET /api/tickets/:id/thread` — emails, notes, and
  merge records.
- A **Quill** editor for replies, internal notes, and forwards.
- Recipient management (`EmailRecipientInputs`, `RecipientField`), mailbox selection,
  and attachment upload.
- **Draft persistence** to `localStorage`, keyed per ticket and mode (reply/forward),
  restored on return.
- Next/prev navigation across the list using the `ticketNav` store getters.
- Email **quote collapsing** (`collapseQuotedEmailHtml`) and HTML cleanup helpers
  (plus `utils/emailQuoteParser.js`).

### Supporting components

| Component | Role |
| --- | --- |
| `TicketCard.vue` | Summary card with status/priority/assignee pills. |
| `TicketListRow.vue` | Dense row for the list view: mailbox pill over the contact, subject + preview, compact status/priority pills. |
| `PillSelect.vue` | Small tinted pill that opens a popup menu; the compact status/priority editor in list rows. |
| `CreateTicketDialog.vue` | Modal to compose a new ticket/email (group, mailbox, assignee, rich editor). |
| `MergeTicketsDialog.vue` / `MergeByCodeDialog.vue` | Merge related tickets. |
| `AssigneeDropdown` / `StatusDropdown` / `PriorityDropdown` | Inline editable metadata. |
| `BatchAssignDialog` / `BatchStatusDropdown` | Bulk actions over selected tickets. |
| `UserAvatar.vue` | Agent/user avatar. |
| `sidebar/TicketSidebar.vue`, `sidebar/TicketFiltersPanel.vue` | Filtering UI. |

## Settings panels

Mounted inside the global Settings screen:

| Panel | Purpose |
| --- | --- |
| `settings/MyMailboxSettings.vue` | Personal IMAP/SMTP mailbox config with test + save. |
| `settings/OrgMailboxSettings.vue` | Org/shared mailboxes (accordion, per-mailbox edit). |
| `settings/GroupSettings.vue` | Group CRUD + member and mailbox assignment. |
| `settings/components/MailboxSignatureEditor.vue` | Quill-based signature editor (with image upload). |

## Notifications

`components/NotificationBell.vue` (in the header) polls
`GET /api/tickets/notifications?unseen=true` on mount and whenever the drawer opens.
Clicking a notification calls `PATCH /api/tickets/notifications/:id/read` and navigates
to `/tickets/:ticket_id`.

> [!NOTE]
> Notifications are fetched on mount and on drawer open — there is no background polling
> interval, so the unseen badge updates only on those events or a reload. A polling/
> real-time improvement is noted in [Planned Improvements](/planned-improvements#user-experience).

## API surface

See the [API Layer](/architecture/api-layer#endpoint-reference-by-client) for full
signatures. Summary:

- **Tickets:** `getThread`, `sendTicketReply`, `addNote`, `batchUpdateStatus`,
  `getTicketStats`, mailbox helpers.
- **Mailboxes:** create/update/delete (org + personal), test connection, signature +
  signature image upload.
- **Groups:** CRUD, members (add/remove/set-leader), mailbox assignment.
- **Contacts:** list, toggle spam (see [Contacts & Admin](/modules/contacts-and-admin)).
- **Notifications:** list unseen, mark read.

## Rendering email HTML

Ticket threads display **HTML authored by external senders**. `TicketDetails.vue`
renders this with Vue's `v-html`. Three paths exist:

```html
<!-- 1) Merge notes — rendered RAW, no sanitizer -->
<div v-html="item.body_html"></div>

<!-- 2) Normal email body — passed through a custom sanitizer first -->
<div v-html="collapseQuotedEmailHtml(sanitizeRenderedEmailHtml(item.body_html))" />

<!-- 3) Plain-text fallback — wrapped by formatPlainTextAsHtml -->
<div v-html="formatPlainTextAsHtml(item.body_text)" />
```

`sanitizeRenderedEmailHtml()` parses the HTML with `DOMParser`, removes
`script/style/iframe/object/embed/form/input/button/link/meta/title` and strips `on*`
event-handler attributes — but **keeps inline styles and does not neutralize dangerous
URL schemes** (e.g. `javascript:` in `href`, `data:` URIs) or use a vetted sanitizer
library.

> [!DANGER]
> This is the app's highest-severity frontend security concern:
> - Path **(1)** renders untrusted HTML with **no sanitization at all**.
> - Path **(2)**'s custom sanitizer is **allowlist-incomplete** and hand-rolled.
>
> Both are stored-XSS vectors because the content originates from inbound email. The
> recommended fix (adopt **DOMPurify** with a strict config, sanitize *every* `v-html`
> path, and add a CSP) is detailed in
> [Planned Improvements → HTML rendering / XSS](/planned-improvements#html-rendering--xss).
