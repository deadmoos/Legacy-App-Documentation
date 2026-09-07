# Email Blaster

Outbound email-campaign tooling: manage an audience, build segments, compose and send
campaigns, and review analytics.

- **Base route:** `/email-blaster`
- **Source:** `src/modules/email/`
- **API:** `src/api/email/emailApi.js`

> [!IMPORTANT]
> **Status: in progress.** The module ships a navigable UI shell, but the API client
> (`emailApi.js`) currently exports only a configured Axios instance with **no endpoint
> functions**. Several views are placeholders. Treat this module as scaffolding pending
> backend wiring.

## Routes

Defined in `modules/email/router.js`, all under `DefaultLayout` with
`meta.requiresAuth`:

| Path | View | State |
| --- | --- | --- |
| `/email-blaster` | — | Redirects to `/email-blaster/dashboard`. |
| `/email-blaster/dashboard` | `views/Dashboard.vue` | Light landing view. |
| `/email-blaster/campaigns` | `views/Campaigns.vue` | Parent wrapper (`<router-view>`). |
| `/email-blaster/campaigns/start` | `views/StartNewCampaign.vue` | Campaign composer (most built-out view). |
| `/email-blaster/campaigns/previous` | `views/PreviousCampaigns.vue` | Placeholder. |
| `/email-blaster/audience` | `views/Audience.vue` | Parent wrapper. |
| `/email-blaster/audience/contacts` | `views/MyContacts.vue` | Contact list UI. |
| `/email-blaster/audience/segments` | `views/Segments.vue` | Segment builder UI. |
| `/email-blaster/analytics` | `views/Analytics.vue` | Placeholder. |
| `/email-blaster/settings` | `views/Settings.vue` | Settings UI. |

## Navigation

When the route starts with `/email-blaster`, `DefaultLayout` swaps the global sidebar
for `components/sidebars/EmailSidebar.vue`, exposing the module's sub-navigation
(Dashboard, Campaigns, Audience, Analytics, Settings).

## API client

```js
// src/api/email/emailApi.js
const api = axios.create({
  baseURL: '/api/email',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})
export default api
```

> [!CAUTION]
> This client is created with raw `axios.create(...)` rather than the shared
> [`http`](/architecture/api-layer#the-shared-client-srcapihttpjs) instance, so it
> **bypasses the global 401 interceptor**. When endpoints are added, prefer
> `http.create({ baseURL: '/api/email' })`. Tracked in
> [Planned Improvements](/planned-improvements#unify-the-http-client).

## Backend rewrites

`/api/email/*` is wired in both environments:

- **Dev:** Vite proxy → `http://localhost:5000`.
- **Prod:** `vercel.json` rewrite → Heroku.

So the plumbing is in place; only the endpoint functions and their backend counterparts
remain to be implemented.

## What's left to wire up

- Endpoint functions in `emailApi.js` (create/list campaigns, manage audience/segments,
  send, fetch analytics).
- Real data binding in `PreviousCampaigns`, `Analytics`, and the audience views.
- Validation and send-confirmation UX in `StartNewCampaign`.
