# Modern blue redesign — implementation plan

Spec: `docs/superpowers/specs/2026-12-02-modern-blue-redesign-design.md`

Status: **done** (verified with Playwright against Chrome; see §6).

## 1. Foundation

1. [x] `frontend/app/theme.css` — tokens (navy → azure gradients, Readex Pro /
   IBM Plex Sans Arabic, radii, shadows) plus component overrides for header,
   nav, buttons, fields, hero, benefits, session cards, panels, stats, tables,
   admin sidebar/top, login, footer, dialogs, toasts, `.guide-strip`,
   `.setup-redirect`, responsive refinements and a print guard. Loaded after
   `legacy.css`.
2. [x] `frontend/app/layout.tsx` — Readex Pro added to the font link,
   `theme.css` imported after `legacy.css`, theme colour `#0f3f9e`.
3. [x] `frontend/app/page.tsx` — legacy DOM shell + `LegacyScripts` mounted once
   here (scripts moved out of the layout so `/signup` and `/guide` do not boot
   the legacy app).

## 2. Shared UI

4. [x] `frontend/components/Icon.tsx` — inline SVG set (dashboard, bolt,
   calendar, alert, bell, clock, users, book, lock, chart, scale, door, sliders,
   shield, check, arrow, spark, upload, layout), `aria-hidden`.

## 3. Signup

5. [x] `frontend/app/signup/page.tsx` + `frontend/components/signup/SignupScreen.tsx`
   (client) + `SignupScreen.module.css`.
   - `GET /api/admin/needs-setup` on mount.
   - Validation: name ≤80, username `^[a-z0-9._-]{3,32}$`, password ≥10,
     confirm match, strength meter.
   - `POST /api/admin/setup` (+ `X-Setup-Token` when required) → `POST
     /api/admin/login` → `location.assign("/#admin")`.
   - States: loading, configured, token required, forbidden, field/server
     errors.
   - Responsive two-column → single column, RTL.

## 4. Guide

6. [x] `frontend/app/guide/page.tsx` (server component) +
   `frontend/app/guide/guide.module.css`.
   - Sidebar: brand, **17** real tab links in 5 groups, back to schedule, CTA.
   - Hero (6 steps / 17 screens / 2 minutes), six sequenced step cards with tab
     deep links, tab reference grid, interactive pre-publish checklist, tip
     panel, closing CTA.
   - Mobile: sidebar collapses to a sticky top bar with a horizontal scroller.

## 5. Entry points

7. [x] `frontend/public/legacy/app.js` — **الدليل** button in the desktop header
   and the mobile menu.
8. [x] `frontend/public/legacy/admin.js` — setup mode replaced by a card linking
   `/signup` (with guide/back links); login card gains a guide link; sidebar
   footer gains **دليل التشغيل**; overview gains a `.guide-strip` banner.
9. [x] Originals in `backend/Legan.Api/wwwroot` untouched; the copy step is
   documented in `frontend/README.md`.

## 6. Verification

10. [x] `npm run build` passes (Next 16.4.6, Turbopack). Routes: `/`, `/guide`,
    `/signup`, `/_not-found`, `/api/[...path]`.
11. [x] Playwright (`channel: "chrome"`) smoke script:
    - public home desktop/mobile, table (20 exam rows) and card view (17 cards /
      33 room blocks);
    - `#admin` login, wrong-password toast, sign in, all 17 tabs, 0 console /
      page errors / failed requests;
    - `#portal`, `#portal?c=…`;
    - `/guide` desktop/mobile, `/signup` validation + configured state;
    - signup end-to-end against a throwaway database (needs-setup → validation
      → setup → logged-in `/#admin`), then the real `legan.db` restored;
    - `/#admin` in setup mode redirects to `/signup`;
    - responsive sweep at 360/390/768/1024/1280/1440 — 0 horizontal overflow,
      0 runtime problems, 44px mobile tap targets;
    - palette audit: brand tokens present, no large red surfaces; contrast
      ratios checked for ink/muted/brand on paper and nav on sidebar.

## 7. Wrap-up

12. [x] `frontend/README.md` updated with routes, theme layer, new screens,
    entry-point edits and the legacy copy step.
13. [x] Report: what changed, evidence from the smoke run, known limits.

