# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

LEGAN (لِجان) is an exam-committee and invigilation scheduler for a faculty at Assiut International Technological University. It does two jobs: it places exams on days (timetabling), then assigns staff to exam rooms as head (رئيس لجنة فرعية), proctor (مراقب) or reserve (احتياطي), keeping hours and roles fair. The UI is Arabic, RTL and mobile-first. `README-AR.md` is the user guide and the version-by-version changelog (Arabic). Read the relevant `## vX.Y` section before changing a feature.

## Commands

Run everything from `backend/Legan.Api` (requires the .NET 8 SDK):

```
dotnet build                                   # what Check-Build.bat does (restore + build)
dotnet run --urls "http://localhost:5190"      # what Start-LEGAN.bat does
```

- Public schedule: `http://localhost:5190`. Admin: `/#admin` (or `/#admin/<tab>`). Member portal: `/#portal` (direct link `/#portal?c=<6-digit code>`).
- The first admin (dean) account can only be created from localhost, unless `LEGAN_SETUP_TOKEN` is set and sent as the `X-Setup-Token` header.
- To reset to the seed data, stop the server and delete `legan.db`. It is recreated from `seed.json` on the next start.
- There is no test suite, linter or JS build step. Frontend files are served as they are, and only `Program.cs` changes need a rebuild. The pure engines (`scheduler.js`, `ttengine.js`, `schedimport.js`) export through `module.exports` when it exists, so they can be checked in Node, e.g. `node -e "const S=require('./scheduler.js'); …"`.

## Architecture

### Backend: `backend/Legan.Api/Program.cs` (single file, Minimal API)
- **All schedule data is one JSON document**, stored in `State` row `Id=1` (SQLite via EF Core, `EnsureCreated`, no migrations). Its sections are `staff`, `rooms`, `sessions` (exams), `assignments`, `busy` (teaching/busy blocks), `subjects`, `settings` and `requests`, plus `rev`, `updatedBy` and `updatedAt`. Row 2 holds the archive of approved snapshots (max 40, seeded with a baseline built from `seed.json`), and row 3 holds the audit log (max 400 entries). Admin accounts are in a separate `Users` table.
- **The server does not schedule.** The distribution and timetabling engines run in the admin's browser. The server validates (`ValidateState`), stores the result, diffs assignments for the audit log (`AuditDiff`), and serializes every write through one `SemaphoreSlim gate`.
- `PUT /api/admin/state` copies only an allow-list of keys (`settings, staff, rooms, sessions, assignments, busy`, plus `subjects` if present). **Adding a new top-level state section** therefore takes three changes: the copy list in `Program.cs`, `ValidateState`, and the `save()` body in `admin.js`. `requests` are never written through this endpoint, only through the `/api/public/requests` and `/api/admin/requests*` endpoints.
- Optimistic concurrency: the client sends `rev`, a mismatch returns 409 `conflict`, and `admin.js` reloads the state.
- Public endpoints (`/api/public/*`) project a limited view of the data. Phone numbers, access codes and excuse reasons must never reach the public schedule. Members authenticate with a 6-digit staff `code`, and request tracking uses an 8-character `track` code. Both are rate-limited per IP.
- Every state-changing endpoint checks `SameOrigin(c)`. Admin auth uses a cookie with roles `dean` and `coordinator`; some actions (users, destructive resets, archive delete) are dean-only.
- Date format is `yyyy-MM-dd`, time format is `HH:mm`, weekday `0` is Sunday, and "today" is in Egypt time.

### Frontend: `backend/Legan.Api/wwwroot` (vanilla JS, no libraries, no bundler)
- **Load order matters.** `index.html` loads classic `defer` scripts that share one global scope: `scheduler → importer → schedimport → app → admin → wizard → fairness → subjects → ttengine → timetable → excuses → build2 → roomdays → xlsx → flow → nav-groups → selectx`. Later files use globals from earlier ones (`adm`, `ui`, `Sched`, `TT`, `esc`, `norm`, …).
- **Watch for global name collisions.** A duplicate top-level `const` breaks the whole script. A duplicate `function` silently overrides the earlier one; this happened in v2.3, when `reviewHTML` in `wizard.js` overrode the one in `app.js`. Search all of `wwwroot` before adding a top-level name.
- **Event delegation, no inline handlers** (the CSP is `script-src 'self'`). Markup uses `data-act`, `data-form`, `data-change` and `data-input`, which dispatch to the action tables `A`, `F`, `C` and `I` defined in `app.js`. Other files add to them with `Object.assign(A, {...})`, and view state lives in `ui` (also extended with `Object.assign(ui, …)`).
- **Rendering:** `render()` replaces `#app.innerHTML` from string templates (always escape with `esc()`); `patch()` re-renders a sub-region. Hash routing: `#admin/<tab>`, `#portal/<tab>`, anything else is the public site (`viewFor()`). Admin tabs are defined in `TABS` (`admin.js`), then regrouped and reordered by `nav-groups.js`. `flow.js` draws the workflow breadcrumb.
- Admin edits mutate `adm` in memory, then call `save(msg, note)`, which sends a `PUT` with the full editable state.
- Engines and modules:
  - `scheduler.js` (`Sched`): invigilator distribution. Pure functions, no DOM. Hard rules (`Sched.HARD`) are role eligibility (`canHead`/`canProctor`/`canReserve`, with head limited to the configured head job titles), approved excuses and teaching blocks, never proctoring your own subject's exam, no overlapping sessions, `maxPerDay`, and `maxGap` between a person's sessions on the same day. The objective is equal hours first, then equal count, weighted by each person's load `factor`. Manual (locked 🔒) assignments survive redistribution.
  - `ttengine.js` (`TT`) with the `timetable.js` UI: exam timetabling. Places subjects on days and times per grade and checks room availability and invigilator capacity.
  - `wizard.js` / `build2.js`: the guided "توزيع المراقبين" (invigilator distribution) page. `fairness.js`: fairness index, archive, before/after comparison, audit view. `excuses.js`: capacity impact of excuses before approval, plus auto-resolve. `roomdays.js`: which weekdays each room is available.
  - `importer.js` (an `.xlsx`/CSV reader built on `DecompressionStream` + `DOMParser`), `schedimport.js` (importing a full schedule sheet), `xlsx.js` (`XL`, a hand-written styled `.xlsx` writer). No third-party libraries, by design.
  - `selectx.js` wraps every single-select `<select>` in a custom picker. The native element stays in the DOM and still fires `change`. Add `data-native` to opt out.
- Arabic search goes through `norm()` in `app.js` (folds hamza forms, taa marbuta, alef maqsura, diacritics). Use it for any new search or filter.

## Conventions

- Static files are referenced with a cache-busting query (`styles.css?v=5.8`, `app.js?v=5.8`, …). Bump it in `index.html` when shipping frontend changes.
- User-facing text is Arabic. Code, identifiers, comments and API error messages are English; the client maps error `code`s to Arabic in `errText()`.
- Every change so far is recorded as a new `## vX.Y` section in `README-AR.md`. When `Program.cs` changes, the entry includes a note to run `Check-Build.bat`.
- `seed.json` is the real 2026/27 data imported from the original Excel sheet, and it is the baseline for the "before/after" fairness comparison.
