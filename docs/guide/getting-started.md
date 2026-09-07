# Getting Started

This page covers running the **frontend** locally and building it for production.

## Prerequisites

- **Node.js** ≥ 18 (Vite 7 requires a modern Node).
- **npm** (the repo ships a `package-lock.json`).
- Access to a running backend — either the production Flask API (reached automatically
  via Vercel rewrites once deployed) or a **local Flask server on `http://localhost:5000`**
  for the Vite dev proxy (see [API Layer](/architecture/api-layer)).

## Install

```bash
# from the repository root
npm install
```

## Run the dev server

```bash
npm run dev
```

This starts Vite on **`http://localhost:5173`**. During development, requests to
`/api/*` are proxied to `http://localhost:5000` by the dev server (configured in
`vite.config.js`).

> [!IMPORTANT]
> The dev proxy targets a **local** backend (`localhost:5000`). If you do not run the
> Flask API locally, API calls will fail in `npm run dev`. There is no built-in
> fallback to the production backend in dev mode.

## Build & preview

```bash
# Production build → dist/
npm run build

# Serve the production build locally
npm run preview
```

## npm scripts

The scripts are defined in `package.json`:

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `vite` | Start the dev server with hot-module replacement. |
| `build` | `vite build` | Produce an optimized production bundle in `dist/`. |
| `preview` | `vite preview` | Serve the built `dist/` for a smoke test. |

## Key configuration files

| File | What it controls |
| --- | --- |
| `vite.config.js` | The `@ → src` alias, PrimeVue auto-import resolver, dev server port, and the `/api/*` dev proxies. |
| `vercel.json` | Production API **rewrites** (`/api/* → Heroku`) and the SPA fallback (`/(.*) → /index.html`), plus no-cache headers on `/api/*`. |
| `tailwind.config.js` | Tailwind content globs, brand color tokens, and the `tailwindcss-primeui` plugin. |
| `postcss.config.js` | Tailwind + Autoprefixer pipeline. |
| `main.js` | App bootstrap: Pinia, Vue Router, PrimeVue + Aura theme, global components, Quill registration. |

## Deployment model

The app deploys to **Vercel** as a static SPA:

1. Vercel builds the Vite bundle.
2. `vercel.json` **rewrites** every `/api/<service>/*` path to the Heroku Flask host,
   so the browser only ever talks to the same origin (no CORS in production).
3. Any non-API path falls through to `/index.html`, letting Vue Router handle it
   client-side.

See [Routing & Navigation](/architecture/routing-and-navigation) for how client-side
routes map onto this fallback.

## Tech stack reference

| Concern | Library | Version (approx.) |
| --- | --- | --- |
| Framework | `vue` | ^3.5 |
| Build tool | `vite` | ^7.0 |
| Router | `vue-router` | ^4.5 |
| State | `pinia` | ^3.0 |
| UI components | `primevue` + `@primevue/themes` | ^4.3 |
| Icons | `primeicons` | ^7.0 |
| CSS | `tailwindcss` + `tailwindcss-primeui` | ^3.4 |
| HTTP | `axios` | ^1.11 |
| Rich text | `quill`, `quill-mention`, `quill-table-better` | ^2.0 |
| Charts | `chart.js` | ^4.5 |
| Calendar | `@fullcalendar/*` | ^6.1 |
| Carousel | `swiper` | ^11.2 |
| Dates | `dayjs` | ^1.11 |

> [!TIP]
> Exact versions are pinned in `package-lock.json`. Run `npm audit` periodically — see
> [Planned Improvements → Dependency hygiene](/planned-improvements#dependency-and-supply-chain-hygiene).
