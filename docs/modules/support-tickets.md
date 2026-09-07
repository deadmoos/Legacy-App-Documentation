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
- Inline `AssigneeDropdown`, `StatusDropdown`, `PriorityDropdown` per row/card.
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
