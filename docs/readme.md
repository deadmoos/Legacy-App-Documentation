# Editing These Docs

This documentation is a **VitePress** site that lives in the `documentation/` folder of
the repository. Content pages are Markdown files under `documentation/docs/`.

## Run the docs locally

From the `documentation/` directory:

```bash
# install (first time)
npm install

# start the dev server with hot reload
npm run docs:dev

# build the static site → .vitepress/dist
npm run docs:build

# preview the built site
npm run docs:preview
```

The scripts are defined in `documentation/package.json`:

| Script | Command |
| --- | --- |
| `docs:dev` | `npx vitepress dev .` |
| `docs:build` | `node build.mjs` (calls VitePress `build('.')`) |
| `docs:preview` | `npx vitepress preview .` |

> VitePress is configured with `srcDir: 'docs'`, so pages live under
> `documentation/docs/` even though the site root is `documentation/`.

## Structure

```
documentation/
├── .vitepress/
│   └── config.js          # site title, nav, and per-section sidebars
├── docs/
│   ├── index.md           # home (hero + feature cards)
│   ├── guide/             # introduction, getting-started, project-structure
│   ├── architecture/      # overview, routing, auth, api-layer, state, styling
│   ├── modules/           # one page per feature module
│   ├── backend/           # backend API reference (maintained separately)
│   ├── planned-improvements.md
│   ├── contributing.md
│   └── readme.md          # this page
├── build.mjs
└── package.json
```

## Adding or moving a page

1. Create the Markdown file under the appropriate folder in `docs/`.
2. Add it to the relevant sidebar group in `.vitepress/config.js`.
3. Link to it from related pages (and from [Modules Overview](/modules/overview) if it's
   a module).
4. Run `npm run docs:dev` and check navigation and internal links.

## Authoring conventions

- Use VitePress **containers** for callouts: `> [!NOTE]`, `> [!TIP]`,
  `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`, `> [!DANGER]`.
- Prefer tables for reference material (routes, endpoints, props).
- Use **relative links without the `.md` extension** (e.g. `/modules/attendance`) —
  `cleanUrls` is enabled.
- Keep code examples faithful to the real source; reference file paths so readers can
  jump to the code.
