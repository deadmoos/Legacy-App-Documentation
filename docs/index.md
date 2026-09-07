---
layout: home

hero:
  name: Legacy Tools Dashboard
  text: Frontend Documentation
  tagline: A modular Vue 3 single-page application that unifies the Legacy Outsourcing internal tools — support tickets, email, attendance, deal calculations, and admin — behind one authenticated dashboard.
  actions:
    - theme: brand
      text: Get Started
      link: /guide/introduction
    - theme: alt
      text: Architecture
      link: /architecture/overview
    - theme: alt
      text: Planned Improvements
      link: /planned-improvements

features:
  - icon: 🧩
    title: Modular by design
    details: Each tool is a self-contained module under src/modules with its own routes, views, components, and API client. Modules are spread into the global router and can ship independently.
  - icon: 🔐
    title: Cookie-based auth
    details: Authentication is handled by an HttpOnly session cookie issued by the Flask backend. A Pinia store and a global router guard gate access to protected routes.
  - icon: 🎨
    title: PrimeVue + Tailwind
    details: UI is built with PrimeVue 4 (Aura theme) for components and TailwindCSS 3 for layout and spacing, with a small set of brand design tokens.
  - icon: 🛰️
    title: Thin frontend, Flask backend
    details: The SPA holds no business logic of record. All data is fetched from a Flask API (Postgres on Supabase, Mailgun, IMAP/SMTP, S3) proxied through Vercel rewrites.
---

## What is this?

The **Legacy Tools Dashboard** is the web frontend for Legacy Outsourcing's internal
tooling. It is a Vue 3 + Vite single-page application (SPA) that is deployed to Vercel
and talks to a Flask API hosted on Heroku.

This documentation set covers the **frontend only**. It explains how the app is
structured, how routing and authentication work, how the API layer is organized, and
what each feature module does. It also includes a [Planned Improvements](/planned-improvements)
page that catalogs known gaps — with an emphasis on **security**.

> [!NOTE]
> Looking for the backend? It is documented in full under the
> [Backend](/backend/overview) section — architecture, data model, auth/RBAC, every API
> module, the email ingestion pipeline, workers, and configuration. The backend is the
> source of truth for all authorization and data rules.

## Documentation map

| Section | Start here |
| --- | --- |
| **Guide** — install, run, and find your way around | [Introduction](/guide/introduction) · [Getting Started](/guide/getting-started) · [Project Structure](/guide/project-structure) |
| **Architecture** — how the app is wired together | [Overview](/architecture/overview) · [Routing](/architecture/routing-and-navigation) · [Authentication](/architecture/authentication) · [API Layer](/architecture/api-layer) · [State](/architecture/state-management) · [Styling](/architecture/styling-and-ui) |
| **Modules** — what each tool does | [Overview](/modules/overview) · [Support Tickets](/modules/support-tickets) · [Email Blaster](/modules/email-blaster) · [Deal Calculator](/modules/deal-calculator) · [Attendance](/modules/attendance) · [Contacts & Admin](/modules/contacts-and-admin) |
| **Backend** — the Flask API & data | [Overview](/backend/overview) · [Architecture](/backend/architecture) · [Data Model](/backend/data-model) · [Auth & RBAC](/backend/authentication) · [Tickets API](/backend/tickets-api) · [Email Ingestion](/backend/email-ingestion) |
| **Improvements** — what to fix next | [Planned Improvements](/planned-improvements) · [UX / UI Improvements](/ux-ui-improvements) |

## At a glance

- **Framework:** Vue 3 (`<script setup>`) + Vite 7
- **UI:** PrimeVue 4 (Aura theme) + TailwindCSS 3 + PrimeIcons
- **Routing:** Vue Router 4 (HTML5 history mode)
- **State:** Pinia (`auth`, `ticketNav`)
- **HTTP:** Axios, against a relative `/api` base, proxied to Flask
- **Rich text:** Quill (+ table & mention plugins)
- **Charts / carousels / dates:** Chart.js · Swiper · Day.js
- **Deploy:** Vercel (SPA fallback + API rewrites in `vercel.json`)
