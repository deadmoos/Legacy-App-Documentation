# Styling & UI

The UI combines **PrimeVue 4** (components) with **TailwindCSS 3** (layout, spacing,
color utilities). PrimeIcons supplies the icon set.

## PrimeVue

Configured in `main.js`:

```js
app.use(PrimeVue, {
  theme: {
    preset: Aura,
    options: { darkModeSelector: 'system' }, // follows OS light/dark
  }
})
```

- **Theme:** Aura (`@primevue/themes/aura`).
- **Dark mode:** `system` — the app follows the operating-system preference.
- **Auto-import:** `unplugin-vue-components` + `PrimeVueResolver` (in `vite.config.js`)
  lets components be used without manual imports in most files.
- **Globally registered components** (in `main.js`): `Button`, `InputText`, `Checkbox`,
  `Select`, `Steps`, `Tabs`, `TabPanel`, `Toast`.
- **Global directives:** `v-tooltip`, `v-ripple`.
- **Services:** `ToastService` is installed for app-wide toasts.

> [!NOTE]
> Most other PrimeVue components (`DataTable`, `Dialog`, `Card`, `Tag`, `Skeleton`,
> `PanelMenu`, `ToggleSwitch`, `Sidebar`, `RadioButton`, `Password`…) are pulled in via
> auto-import or local imports per component, not registered globally.

## TailwindCSS

Configured in `tailwind.config.js` with `postcss.config.js` running Tailwind +
Autoprefixer.

- **Content scanning:** `index.html`, `src/**/*.{vue,js,ts,jsx,tsx}`, and PrimeVue/
  PrimeBlocks paths under `node_modules`.
- **Plugin:** `tailwindcss-primeui` — bridges Tailwind utilities with PrimeUI tokens
  (e.g. `bg-surface-0`, `dark:bg-surface-900`).
- **Brand tokens** (mapped to CSS variables under `theme.extend.colors`): `brand-blue`,
  `brand-blue-dark`, `brand-grey-bg`, `brand-text-light`, `brand-text-dark`,
  `brand-green`, `brand-teal`.
- **Shadow shortcut:** `shadow-brand` (driven by `--brand-shadow`).

### Surface & dark-mode pattern

Components lean on PrimeUI **surface** utilities so light/dark theming is automatic:

```html
<div class="bg-surface-0 dark:bg-surface-900 text-surface-900 dark:text-surface-0">
```

## Global styles & assets

| File | Purpose |
| --- | --- |
| `src/assets/tailwind.css` | The Tailwind entry stylesheet, imported in `main.js`. |
| `src/assets/fullcalendar.css` | Calendar overrides for the tickets calendar. |
| `src/style.css` | Legacy global stylesheet (import currently commented out in `main.js`). |
| `src/modules/deal-calculator/styles/style.module.css` | Module-scoped CSS for the Deal Calculator shell. |

## Layout shell

`layouts/DefaultLayout.vue` provides the authenticated chrome:

```
┌───────────────────────────────────────────────┐
│ Header (logo · Home · NotificationBell · Logout)│
├──────────┬────────────────────────────────────┤
│ Sidebar  │  <router-view/>                     │
│ (Global  │                                     │
│  or Email)│                                    │
├──────────┴────────────────────────────────────┤
│ Footer                                         │
└───────────────────────────────────────────────┘
```

The sidebar swaps between `GlobalSidebar` and `EmailSidebar` based on the route prefix
(see [Routing & Navigation](/architecture/routing-and-navigation#layout--sidebar-switching)).

## Rich text (Quill)

Quill powers the ticket reply/note editors and the mailbox signature editor. It is
registered once in `main.js`:

```js
import Quill from 'quill'
import QuillTableBetter from 'quill-table-better'
Quill.register({ 'modules/table-better': QuillTableBetter }, true)
```

Plugins in use: `quill-table-better` (tables) and `quill-mention` (@-mentions). The
editors produce HTML that is sent to the backend and later rendered in ticket threads —
see [Support Tickets → Rendering email HTML](/modules/support-tickets#rendering-email-html)
and the related XSS note in [Planned Improvements](/planned-improvements#html-rendering--xss).

## Conventions

- Prefer **Tailwind utilities** for layout/spacing; reach for scoped CSS only when a
  utility approach is awkward (e.g. PrimeVue CSS-variable overrides).
- Prefer **PrimeVue components** for interactive controls for consistency and a11y.
- Keep module-specific styling colocated within the module.
