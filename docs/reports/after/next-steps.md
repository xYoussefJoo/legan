# LEGAN — performance audit and next steps (after Project 1)

Produced with the `performance-peak` skill (step 3: audit of the 31 techniques) on 2026-12-01, after the Clean Architecture refactor.
**Nothing here was applied**: Project 1 changes no behaviour. Each item needs the owner's OK; most belong to Project 2 (real tables) or a separate frontend pass.

Status: ✅ applied · ⚠️ needs improvement · ❌ not applied · ➖ not applicable

## Measurements this audit rests on

| What | Before (tag `pre-refactor`) | After | Source |
|---|---|---|---|
| `GET /api/public/schedule` p50 / p95 | 18.2 / 24.5 ms | 15.5 / 22.3 ms | same-session A/B, `docs/reports/after/bench*.json` |
| `POST /api/public/me` | 8.3 / 13.4 ms | 7.3 / 11.3 ms | 〃 |
| `GET /api/admin/state` | 11.6 / 15.1 ms | 13.5 / 17.4 ms | 〃 |
| `PUT /api/admin/state` | 65.5 / 85.5 ms | 54.6 / 71.1 ms | 〃 |
| `GET /api/admin/audit` | 1.6 / 2.2 ms | 1.5 / 2.2 ms | 〃 |
| Lighthouse mobile (Slow 4G + 4× CPU) | 77 · LCP 3.5 s · TBT 500 ms | 81 · LCP 3.5 s · TBT 374 ms | `lighthouse-summary.json` (frontend unchanged; difference is run noise) |
| Lighthouse desktop | 98 · LCP 1.0 s | 97 · LCP 1.2 s | 〃 |
| First load | 33 requests · 594 KiB | 33 · 577 KiB | 〃 |

## Audit of the 31 techniques

| # | Technique | Status | Evidence |
|---|---|---|---|
| 1 | Skeleton loading | ➖ | Server-rendered strings into `#app`; CLS measured 0. |
| 2 | WebP / AVIF | ⚠️ | `aitu-logo.png` 31 KB PNG; small, a WebP would save ~10 KB (Lighthouse image-delivery). |
| 3 | Duplicate API calls | ✅ | Admin loads state once and keeps it in `adm`; public page one call. |
| 4 | Debounce | ✅ | Search filters run on local data (`norm()`); no request per keystroke. |
| 5 | Pagination | ⚠️ | Audit log is paged (`skip`/`take`); `GET /api/admin/state` returns the whole document (~264 KB) — fine now, revisit with real tables (Project 2). |
| 6 | CDN | ➖ | Faculty-internal tool on one server. |
| 7 | Background job queue | ➖ | No slow side work (no email, no image processing). |
| 8 | N+1 queries | ➖ | One row read per request today. **Watch in Project 2**: loading staff/sessions/assignments must use set-based queries, not per-session lookups. |
| 9 | Brotli / Gzip | ✅ | `UseResponseCompression`, Brotli served (246 KB → 21 KB). |
| 10 | Redis caching | ➖ | Reads are 2–16 ms on a single SQLite file; no need. |
| 11 | Unused dependencies | ✅ | No frontend libraries; back-end: EF Core SQLite only. **But** `SQLitePCLRaw.lib.e_sqlite3 2.1.6` has a High advisory — patch (see report). |
| 12 | API timeouts | ➖ | No outbound HTTP calls. |
| 13 | AI streaming | ➖ | No LLM features. |
| 14 | Optimistic UI | ✅ | Admin edits apply to `adm` immediately; `rev` conflicts reload. |
| 15 | Lazy loading | ⚠️ | All 17 scripts load on every page (`defer`), including admin-only code on the public schedule. |
| 16 | Parallel requests | ✅ | No request waterfalls on load. |
| 17 | Database indexes | ➖ | Primary-key lookups only. **Project 2**: index `assignments(sessionId)`, `assignments(staffId)`, `staff(code)`, `requests(track)`. |
| 18 | OpenTelemetry | ❌ | Not needed at this size; ASP.NET request logs exist. |
| 19 | Server / DB proximity | ✅ | SQLite file next to the app. |
| 20 | SSR / static generation | ➖ | SPA by design; first paint is limited by fonts and JS, not by rendering mode. |
| 21 | Third-party scripts | ⚠️ | No scripts, but Google Fonts CSS is render-blocking (est. 380 ms on desktop). Self-host + subset. |
| 22 | Code splitting | ⚠️ | No build step by design; admin scripts could load only on `#admin` (owner's call). |
| 23 | Virtualisation | ⚠️ | Not measured: assignment tables can reach 1,400+ rows; check INP on a slow phone before acting. |
| 24 | Required columns only | ✅ | Public endpoints project only what they show (no phone/code). |
| 25 | Connection pooling | ✅ | Microsoft.Data.Sqlite pools connections by default. |
| 26 | Unnecessary re-renders | ⚠️ | `render()` replaces `#app.innerHTML`; `patch()` exists for sub-regions. Main-thread work 3.5 s on throttled mobile. |
| 27 | Browser caching | ⚠️ | Versioned files (`?v=5.8`) are sent `no-cache` → 19 revalidations per visit. Send `max-age=31536000, immutable` when `?v=` is present. |
| 28 | Load balancing | ➖ | One server is enough (≈ 18 saves/s, reads unlocked). |
| 29 | Font optimisation | ⚠️ | 2 families, 7 weights from Google Fonts with `display=swap`; self-host WOFF2, subset Arabic + Latin, 3–4 weights. |
| 30 | Real-user monitoring | ❌ | None; optional (e.g. a tiny `web-vitals` beacon to the server). |
| 31 | Performance testing | ✅ | New in Project 1: `backend/perf/bench.mjs` (+ A/B method) and `docs/reports/*/legan-loadtest.js` (k6). |

## Recommended next steps (ranked by impact ÷ (effort + risk))

1. **Patch `SQLitePCLRaw`** (security, tiny change): pin the fixed version from GHSA-2m69-gcr7-jv3q; confirm `dotnet list backend/Legan.sln package --vulnerable --include-transitive` is clean.
2. **Long cache for `?v=` files** (one line in `Program.cs`'s static-file options): removes 19 round trips per repeat visit.
3. **Self-host and subset the fonts**: largest single first-paint win on mobile; tighten the CSP afterwards.
4. **Project 2 (real tables)**: indexes above, set-based loading (no N+1), and a narrower admin load than the whole document — re-run the A/B benchmark before/after.
5. **Admin-only scripts on demand** (owner's call: conflicts with "no build step" only if bundling is added; lazy `<script>` injection does not need a build).
6. **Check INP on a real slow phone** for the big assignment tables before considering virtualisation.
