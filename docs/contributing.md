# Contributing (Frontend)

Conventions for working in the Legacy Tools Dashboard frontend. The goal is that new
code looks like the code already here.

## Principles

- **Keep modules self-contained.** UI, routes, and local helpers live together under
  `src/modules/<name>/`.
- **Keep API logic in `src/api/`** (global) or `src/api/<module>/` (module). Build new
  clients from the shared `http` instance — see [API Layer](/architecture/api-layer).
- **Use Tailwind** for layout/spacing; prefer utilities over custom CSS.
- **Use PrimeVue** components for controls and consistency.
- **Use `<script setup>`** (Composition API) for all components.

## Naming

| Thing | Convention | Example |
| --- | --- | --- |
| Components | `PascalCase.vue` | `TicketCard.vue` |
| API files / stores | `camelCase.js` | `ticketsApi.js`, `authStore.js` |
| Module folders | `kebab-case` | `support-tickets` |
| Routes | descriptive, nested under module base | `/email-blaster/campaigns/start` |

## Adding a route

1. Add the route to the module's `router.js` and `export default` an **array**.
2. Wrap authenticated screens in `DefaultLayout` and set `meta: { requiresAuth: true }`.
3. Confirm the array is spread in `src/router.js`:

   ```js
   import myModuleRoutes from '@/modules/my-module/router.js'
   // …
   const routes = [ /* … */, ...myModuleRoutes ]
   ```

4. If the route is admin-only, also gate it server-side — and, going forward, with the
   route guard (see
   [Planned Improvements → Authorization](/planned-improvements#authorization-and-route-guards)).

## Adding an API client

Prefer the shared instance so you inherit credentials and the 401 interceptor:

```js
import http from '@/api/http'

const api = http.create({ baseURL: '/api/my-module' })

export const getThings = (params) => api.get('/things', { params }).then(r => r.data)
```

Then make sure `/api/my-module/*` is proxied in **both** `vite.config.js` (dev) and
`vercel.json` (prod).

> [!CAUTION]
> Do **not** copy the pattern in `emailApi.js` / `dealCalcApi.js` /
> `notificationsApi.js` (raw `axios.create`) — those bypass the global interceptor and
> are slated to be migrated.

## Rendering untrusted HTML

If you must render server- or email-sourced HTML, **do not** use `v-html` directly.
Sanitize it first (the codebase's current sanitizer is incomplete — see the
[XSS improvement](/planned-improvements#html-rendering--xss)). New code should route
through a vetted sanitizer (DOMPurify) with a strict config.

## Adding a new module — checklist

- [ ] `src/modules/<name>/router.js` exports a route array.
- [ ] Routes spread into `src/router.js`.
- [ ] Views under `views/`, components under `components/`.
- [ ] API client under `src/api/<name>/`, built from `http`.
- [ ] Dev proxy + prod rewrite added for `/api/<name>/*`.
- [ ] Sidebar entry added (with role `visible` flag if admin-only).
- [ ] Docs: add a page under `documentation/docs/modules/` and link it in the sidebar
      config and [Modules Overview](/modules/overview).

## Editing the docs

This documentation is a VitePress site. See [Editing These Docs](/readme) for how to run
it locally.
