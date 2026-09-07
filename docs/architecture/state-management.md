# State Management

The app keeps global state deliberately small. **Pinia** holds only what must be shared
across components or survive navigation; everything else is local component state via
`ref()` / `reactive()`.

Pinia is installed in `main.js` before the router, so stores are available inside the
router guard:

```js
const pinia = createPinia()
app.use(pinia)
app.use(router)
```

## Stores

There are exactly two Pinia stores.

### `auth` — `src/stores/authStore.js`

The single source of truth for the current user and role.

| Member | Kind | Purpose |
| --- | --- | --- |
| `user` | state | The user object from `GET /api/auth/me` (id, email, role, permissions…), or `null`. |
| `fetchUser()` | action | Loads the user; sets `user = null` on failure. |
| `logout()` | action | Clears `user` in memory. |
| `isSuperAdmin` / `isAdmin` / `isAgent` | getters | Role booleans derived from `user.role`. |
| `can(perm)` | getter | `true` if `user.permissions` includes `perm`. |

Consumed by: the [route guard](/architecture/routing-and-navigation#the-global-navigation-guard),
`GlobalSidebar.vue` (admin menu visibility), and any view that tailors UI to role.

> [!WARNING]
> The role getters are for **UX gating only**. See
> [Authentication](/architecture/authentication#security-summary).

### `ticketNav` — `src/stores/ticketNavStore.js`

Preserves the ticket list's browsing context so navigating into a ticket and back feels
seamless.

| Member | Kind | Purpose |
| --- | --- | --- |
| `tickets` | state | The current ordered list, enabling next/prev navigation in `TicketDetails`. |
| `viewFilters` | state | Remembered filter selections. |
| `viewPage` | state | Remembered pagination page. |
| `viewScroll` | state | Remembered scroll offset. |
| `setTickets` / `setFilters` / `setPage` / `saveScroll` | actions | Setters for the above. |
| `clearViewState()` / `clear()` | actions | Reset view state / everything. |
| `getIndex(id)` / `getNext(id)` / `getPrev(id)` | getters | Locate adjacent tickets for in-thread navigation. |

## Local & browser storage

Beyond Pinia, some views persist small bits of state directly in the browser. None of
this is authentication state.

| Where | Used by | What |
| --- | --- | --- |
| `sessionStorage` | `DealCalcForm` → `DealCalcResults` | The most recent calculation result (`dealCalcResult`), so the results page can render without re-posting. |
| `localStorage` | `TicketDetails` | Per-ticket **reply/forward drafts** (keyed by ticket + mode). |
| `localStorage` | `TicketList` | Saved filter selections (per filter key). |

> [!CAUTION]
> Ticket reply **drafts** stored in `localStorage` may contain confidential customer
> email content and persist on the device until cleared. On shared machines this is a
> data-at-rest concern. Tracked in
> [Planned Improvements → Sensitive data in browser storage](/planned-improvements#sensitive-data-in-browser-storage).

## When to reach for Pinia vs. local state

| Situation | Use |
| --- | --- |
| Current user / role | `auth` store |
| State shared between sibling routes (e.g. list ↔ detail) | a store (`ticketNav` pattern) |
| Form fields, dialog open/close, fetch results for one screen | local `ref()` / `reactive()` |
| Anything that must survive a full reload | `localStorage`/`sessionStorage` (mind sensitivity) |
