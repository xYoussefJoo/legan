# LEGAN frontend (Next.js)

This is the single **Next.js 16 (App Router) frontend** for LEGAN. It serves the
Arabic RTL system and the same hash routes (`#admin`, `#portal`,
`#portal?c=…`), plus a blue "graduated blue" theme and two React screens:
**/signup** and **/guide**.

Production is a **static export** served by `backend/Legan.Api` from
`../backend/Legan.Api/wwwroot`. That folder is generated output: never edit it
by hand, and do not reintroduce a separate "legacy" app tree.

## Run it (development)

Two processes: the .NET API and this app.

```powershell
# 1) API (from repo root)
cd backend/Legan.Api
dotnet run --urls "http://localhost:5190"

# 2) Next.js (from repo root, in another terminal)
cd frontend
npm run dev
```

Open <http://localhost:3000>. The API is proxied, so keep everything on port 3000.

| Env var         | Default                 | Meaning                              |
| --------------- | ----------------------- | ------------------------------------ |
| `LEGAN_API_URL` | `http://localhost:5190` | Origin of the .NET API (no `/api`).  |

Copy `.env.example` to `.env.local` to override it. `app/api/[...path]/route.ts`
is a **dev-only** proxy: it rewrites `Origin`/`Referer` to the API origin so the
backend's `SameOrigin()` guard accepts writes, and keeps cookies first-party.

## Build & deploy (production)

Stop `npm run dev` first (Windows keeps `app/api` open). Then:

```powershell
cd frontend
npm run build    # static export -> out/ (temporarily parks the dev API route)
npm run deploy   # clean-copy out/ into ../backend/Legan.Api/wwwroot
```

Then run the API normally:

```powershell
cd ../backend/Legan.Api
dotnet run --urls "http://localhost:5190"
```

`wwwroot/index.html` is the static shell; `/guide/` and `/signup/` are exported
React pages; `/legacy/*.js` and `/assets/*` come from `public/`. All `/api/*`
calls are same-origin and handled by the .NET API, so no Next server runs in
production.

## Routes

| Route            | What it is                                                     |
| ---------------- | -------------------------------------------------------------- |
| `/`              | Public schedule, search, member portal (`#portal`), admin (`#admin`). |
| `/signup`        | First-run dean account creation (wraps `/api/admin/setup` + login). |
| `/guide`         | The in-product guide: six workflow steps, all 17 admin tabs, pre-publish checklist. |

The signup screen handles all states: checking, form, validation, token-required
(`LEGAN_SETUP_TOKEN`), forbidden (non-local request) and already-configured.

## How the port is wired

- `app/page.tsx` renders exactly the DOM shell from `index.html` (`#app`,
  `#dialog-root`, `#print-root`, `#toasts`, skip link, `<noscript>`).
- `app/layout.tsx` sets `<html lang="ar" dir="rtl">`, the Arabic metadata, the
  font links, the icon and the theme colour, and imports `app/legacy.css`
  (the classic stylesheet, formerly `wwwroot/styles.css`) followed by
  `app/theme.css`.
- `app/theme.css` is the redesign layer: tokens (navy → azure gradients, Readex
  Pro / IBM Plex Sans Arabic, radii, shadows), then component overrides for the
  header, hero, buttons, fields, cards, tables, admin shell, login, footer,
  dialogs and toasts. It loads **after** `legacy.css`, so it wins without
  `!important` (except neutralising legacy `!important`).
- `components/LegacyScripts.tsx` appends the 18 app scripts in the original
  order (`scheduler → … → selectx`). They must stay classic, ordered,
  non-module scripts because they share one global scope. `app.js` is loaded
  once per page.
- `public/legacy/*.js` and `public/assets/*` are the source of the classic
  scripts and assets; `scripts/deploy.mjs` copies the exported `out/` into
  `wwwroot`.
- `app/api/[...path]/route.ts` forwards `/api/*` to `LEGAN_API_URL` in dev. It
  rewrites `Origin`/`Referer` to the API origin and strips hop-by-hop headers
  (`expect`, `connection`, `transfer-encoding`, …). `scripts/build.mjs` parks
  this route during `next build`, because `output: "export"` cannot contain
  Route Handlers.

## New screens

- `app/signup/page.tsx` + `components/signup/SignupScreen.tsx` (client): two-column
  gradient story panel and a white form card; client validation, password
  strength, setup-token field only when the server asks, then `/api/admin/setup`
  → `/api/admin/login` → `/#admin`. Shows a clear notice when a dean already
  exists.
- `app/guide/page.tsx` (server) + `app/guide/guide.module.css`: dashboard-style
  explainer with a gradient sidebar (17 tab links), gradient hero, six sequenced
  steps, a tab reference grid, pre-publish checklist and closing CTA. Mobile
  collapses the sidebar to a sticky top bar with a horizontal tab scroller.

## Entry points added to the ported scripts

These are applied in `public/legacy`, not in `wwwroot`:

- `app.js` header: a **الدليل** button linking to `/guide` (desktop and mobile menu).
- `admin.js` login card: a **دليل التشغيل** link; when setup is needed the legacy
  setup form is replaced by a card that links to `/signup`.
- `admin.js` sidebar footer: a **دليل التشغيل** link.
- `admin.js` overview: a `guide-strip` banner linking to `/guide`.

## Updating a classic file

The classic files now live in this frontend; `wwwroot` is only the deployed
copy. Edit `public/legacy/*.js`, `app/legacy.css` and `public/assets/*` directly.
Keep the single `boot()` guard at the bottom of `app.js`:

```js
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
```

Run `npm run dev` while editing, then `npm run build` followed by
`npm run deploy` when shipping. The build also TypeScript-checks the React
screens. Playwright is not
a project dependency — smoke checks can be run from a throwaway folder against
the dev server (`channel: "chrome"`) or against the deployed .NET app.
