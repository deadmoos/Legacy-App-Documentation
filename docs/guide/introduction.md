# Introduction

The **Legacy Tools Dashboard** is the internal web application for Legacy Outsourcing.
It brings several previously separate tools together into a single authenticated
single-page application (SPA):

- **Support Tickets** — a shared inbox / helpdesk built on IMAP + Mailgun email ingestion.
- **Email Blaster** — outbound campaign tooling (audience, segments, campaigns). *In progress.*
- **Deal Calculator** — a property-investment calculator that produces shareable reports.
- **Attendance** — a punch-clock and attendance reporting tool.
- **Contacts & Admin** — global contact directory, user management, and org settings.

## How the pieces fit

```
┌────────────────────────────────────────────────────────────┐
│  Browser (Vue 3 SPA)                                        │
│                                                            │
│   Vue Router ──► route guard ──► Pinia (auth store)        │
│        │                                                   │
│        ▼                                                   │
│   Views & Components (PrimeVue + Tailwind)                 │
│        │                                                   │
│        ▼                                                   │
│   Axios API clients  ──►  /api/*  (relative URLs)          │
└───────────────────────────────┬────────────────────────────┘
                                │  Vercel rewrites (vercel.json)
                                ▼
                  Flask API on Heroku  ──►  Postgres (Supabase),
                  Mailgun, IMAP/SMTP, AWS S3
```

The frontend is intentionally **thin**: it renders UI, manages local view state, and
calls the backend. It holds no authoritative business logic and no secrets. Every
authorization decision is ultimately made by the Flask API — the frontend's role
checks are for **UX only** (see [Authentication](/architecture/authentication)).

## Design principles

The codebase follows a few consistent conventions. New work should match them:

| Principle | What it means in practice |
| --- | --- |
| **Module isolation** | A feature lives under `src/modules/<name>/` with its own `router.js`, `views/`, `components/`, and (optionally) `settings/`. |
| **Colocated API clients** | Each module's HTTP calls live in `src/api/<module>/`. Global/auth calls live in `src/api/`. |
| **Relative API base** | Clients call `/api/...`; Vite (dev) and Vercel (prod) proxy those to Flask. The frontend never hardcodes the backend host. |
| **PrimeVue first** | Use PrimeVue components for controls; use Tailwind utilities for layout and spacing. |
| **`<script setup>`** | All components use the Composition API with `<script setup>`. |

## Who this is for

- **New frontend contributors** who need to find their way around the codebase quickly.
- **Reviewers and maintainers** who need a reference for routing, auth, and module boundaries.
- **Anyone hardening the app** — start with [Planned Improvements](/planned-improvements),
  which is organized as an actionable, security-led backlog.

## Next steps

- [Getting Started](/guide/getting-started) — install dependencies and run the app locally.
- [Project Structure](/guide/project-structure) — a guided tour of the `src/` tree.
- [Architecture Overview](/architecture/overview) — the mental model in one page.
