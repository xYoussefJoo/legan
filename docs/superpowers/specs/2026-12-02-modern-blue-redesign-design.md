# Modern blue redesign — design

Date: 2026-12-02
Status: approved by product owner

## Intent

Keep the working LEGAN system exactly as it behaves, but give it a contemporary,
confident visual identity, add a real signup screen, and add an in-product guide
that explains the dashboard and the six steps to a publishable exam table.

The audience is the dean, exam coordinators and staff of an Egyptian university
faculty. Arabic, RTL, mobile-first. The interface must read as an official
institutional system, not a startup landing page.

## Goals

- One coherent visual language across the public schedule, member portal, admin
  dashboard and auth screens.
- A signup screen that creates the dean account and lands the user signed in.
- A guide screen that teaches the workflow, explains all 14 admin tabs, and links
  straight into them.
- Responsive at 390 / 768 / 1024 / 1440; keyboard focus visible; reduced motion
  respected.
- Zero runtime/console errors on every admin tab.

## Non-goals

- Re-implementing the scheduling engines or the admin tools in React.
- Changing API contracts, validation rules, data shapes or business logic.
- Print layouts (kept as-is).

## Anti-goals

- A generic SaaS look: identical rounded cards everywhere, gradient washes as
  decoration, all-caps eyebrows, numbered markers on non-sequences.
- Losing density in the admin tables.
- Breaking existing deep links (`#admin/<tab>`, `#portal?c=`).

## Approaches considered

1. **Theme layer + two React screens (chosen).** Override design tokens and key
   components in a new stylesheet loaded after `legacy.css`; build `/signup` and
   `/guide` as real React routes; keep the vanilla admin screens untouched except
   for entry links. Lowest risk, keeps every workflow intact, still delivers the
   new screens in modern React.
2. **Full React rewrite of the admin shell.** Best long-term structure, but weeks
   of work and high regression risk across 600 KB of proven UI code.
3. **CSS-only reskin.** Fastest, but cannot deliver the signup or guide screens.

## Design direction — "graduated blue"

Blue carries structure; depth encodes hierarchy. **One gradient surface per
screen** (hero, sidebar, or auth panel); everything else is crisp white on cool
paper with blue hairlines. Gold appears once per screen as the institutional seal
accent. Red is reserved for errors, never decoration.

### Tokens

| Role | Value |
| --- | --- |
| Navy (deep) | `#071638` |
| Brand | `#0f3f9e` |
| Bright | `#2f74ef` |
| Sky | `#6aa4ff` |
| Paper | `#f5f8fe` |
| Ink | `#0d1a33` |
| Muted | `#5b6880` |
| Line | `#e0e7f4` |
| Gold accent | `#d9a53a` |
| Gradient | `linear-gradient(135deg,#081f52 0%,#0f3f9e 52%,#2f74ef 100%)` |
| Card radius | 18px |
| Control radius | 12px |
| Shadow | `0 18px 48px -18px rgba(9,32,80,.28)` |

### Typography

- Headings: **Readex Pro** 500/600 — geometric Arabic, distinct without shouting.
- Body/UI: **IBM Plex Sans Arabic** 400/500/600/700 — excellent Arabic numerals
  and Latin.
- Scale: 12 / 13 / 14 / 15 / 17 / 20 / 24 / 30 / 38 / 48 (clamp on display).
- No letter-spacing on Arabic; line-height 1.6 for body, 1.25 for headings.

### Layout

- Header: 64px, sticky, translucent white with 14px blur, 3px gradient hairline.
- Hero: full-bleed brand gradient, soft radial highlights, 48px grid mask at 6%
  white, pill eyebrow, white primary CTAs (ghost secondary).
- Content: `1240px` wrap, 16px gutters on mobile, 8px spacing grid.
- Admin: gradient sidebar 260px with pill active state; main on paper; panel
  headings on hairlines.
- Auth: two columns — gradient story panel + white card; single column below 900px.

### Motion

Only for state: 180ms hover lift on buttons/cards, 200ms underline draw on nav,
no page-load choreography.

## Screens

### `/signup`

Right column (RTL first): gradient panel with seal, headline "ابدأ تشغيل شؤون
الامتحانات", three promises and the 3-step summary. Left column: white card with
name, username, password + confirm, strength meter, token field only when the
server asks for it, live validation, submit to `/api/admin/setup` then
`/api/admin/login`, then `/#admin`. If already configured, an inline notice with a
login link instead of the form.

### `/guide`

Dashboard-style page: slim sidebar linking to all admin tabs and back to the
schedule; main column has a gradient hero ("ستة خطوات..."), six sequenced step
cards (member data → rooms → subjects → timetable → distribution → review/publish)
each with what/why/where and a deep link, a 14-tab reference grid, a pre-publish
checklist, and a closing CTA. Publicly readable; every link goes to `/#admin/<tab>`.

### Entry points

- Public header: "الدليل" ghost button.
- Admin login card: link to `/signup` (setup mode) and `/guide`.
- Admin sidebar: "الدليل" link.

## Constraints

- Next.js 16 App Router, React 19, TypeScript, no UI libraries.
- The legacy scripts stay classic and ordered; no change to load order.
- Theme overrides must not use `!important` except to neutralise an existing
  `!important`.
- Keep API calls same-origin through the existing proxy.

## Left to the builder

Exact shadow curves, compressed mobile behaviour of the guide sidebar, icon set
(inline SVG), and the precise copy of the guide, as long as it matches the real
tab behaviour documented in `CLAUDE.md`.

## v5 — "Exam registry" modernization

**Approved direction:** exam registry / ledger. Keep the v3 navy/azure/gold palette;
modernize through composition, type and surface discipline. The interface should
read like a well-kept faculty record, not a SaaS landing page.

### Intent

- The public home and guide are the cover and index of an exam register: deep navy
  cover, paper pages, ruled tables, tabular numerals, one gold seal rule.
- Admin is the working ledger: calm, dense, legible, with a slim dark rail and flat
  white sheets.
- No new hues. No glassmorphism, neon or gradient-card kit.

### Tokens (v3, refined)

- Ink `#0b1836`, paper `#f6f8fd`, surface `#ffffff`, soft `#edf2fb`,
  line `#dfe7f4`, muted `#5b6880`.
- Brand `#0f3f9e`, deep `#081f52`, bright `#2f74ef`, sky `#6aa4ff`,
  gold `#d9a53a`.
- Radius: 10px controls, 14px panels, 20px hero/record. No 24–28px pill stacks.
- Shadow: only `0 1px 2px rgba(9,32,80,.05)` on sheets; one deep shadow for the
  hero record.
- Numerals: `font-variant-numeric: tabular-nums` in stats, timetables, times and
  counts.
- Scale: hero h1 `clamp(2.3rem,5.2vw,3.7rem)`, section h2
  `clamp(1.35rem,2.2vw,1.8rem)`, panel h3 `1.05rem`, body `0.95rem`,
  small `0.78rem`.

### Home

- Hero becomes a two-column cover at ≥1024px: copy left (eyebrow, h1, period,
  search, actions); record card right (period, three stats, fairness note).
  Delete the separate benefits strip and fold its content into the card.
- Record card: 8% white tint on navy, 1px white border, 20px radius, 3px gold top
  rule, inner hairline dividers; stats are big tabular numerals.
- Hero background: navy gradient + 32px ledger grid at 5% white + soft radial glow
  + ghost seal. One 450ms fade/rise for copy and card; reduced-motion off.
- Day chips become a horizontal date rail: selected = white fill/navy text, others
  transparent with a hairline. Keep 44px height.
- Table: sticky light header, no vertical rules, 1px row hairlines, alternating day
  bands, row hover, tabular numbers, compact 12px cells.
- Cards view: flat white sheet, 14px radius, 3px top accent, no lift; session time
  as a tabular block instead of a gradient pill.

### Admin

- Sidebar: 232px dark rail, 36px logo, grouped nav, 36px rows with 10px radius.
  Active = 3px sky inset + 10% white fill + white text. No white pill, no gold
  active bar.
- Top: sticky 64px white blur bar with 20px display title, muted subtitle, actions
  right.
- Content max-width 1320px; 24px gutters; 8px spacing.
- Panels: white sheets, 1px line, 14px radius, no shadow. Section titles on
  hairlines. Stats: top hairline, big number.
- Tables: soft header, row hairlines, hover.
- Flow strip: compact numbered rail with connectors; current step bright, completed
  steps muted.
- Buttons: 44px, 10px radius; primary gradient, secondary outline, no hover lift.
- Dialogs/toasts: white sheets with a 4px status rule; backdrop 45% navy.

### Guide & signup

- Match the cover: navy side/hero, ledger grid, gold hairline, record-card motif.
- Guide step cards: flat white sheets, 14px radius, numbered rail; numbering is a
  real sequence, so keep it.
- Signup: story cover left, white form card right; 20px radius; two columns at
  ≥960px.

### Motion

- Hero fade/rise only; 180ms color/border transitions on controls. No per-card
  hover lifts, no scroll effects.

### Accessibility

- 4.5:1 text, 44px targets, 2px focus ring, reduced-motion, no overflow at 360px.

### Non-goals

- No change to API, data model, engines, routes, copy meaning or the 17 admin tabs.
- No new dependencies. No palette change. No rewrite of legacy engines.
