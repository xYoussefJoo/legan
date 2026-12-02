# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

LEGAN (لِجان) is an exam-committee and invigilation scheduler for a faculty at Assiut International Technological University. It does two jobs: it places exams on days (timetabling), then assigns staff to exam rooms as head (رئيس لجنة فرعية), proctor (مراقب) or reserve (احتياطي), keeping hours and roles fair. The UI is Arabic, RTL and mobile-first. `README-AR.md` is the user guide and the version-by-version changelog (Arabic). Read the relevant `## vX.Y` section before changing a feature.

## Commands

Requires the .NET 8 SDK (pinned by `global.json` at the repo root). From the repo root:

```
dotnet build backend/Legan.sln                 # what Check-Build.bat does (restore + build)
dotnet test backend/Legan.sln                  # the whole test suite (~2 min; each test boots its own app)
```

Run the app from `backend/Legan.Api`: `dotnet run --urls "http://localhost:5190"` (what Start-LEGAN.bat does).

- Public schedule: `http://localhost:5190`. Admin: `/#admin` (or `/#admin/<tab>`). Member portal: `/#portal` (direct link `/#portal?c=<6-digit code>`).
- The first admin (dean) account can only be created from localhost, unless `LEGAN_SETUP_TOKEN` is set and sent as the `X-Setup-Token` header.
- To reset to the seed data, stop the server and delete `legan.db`. It is recreated from `seed.json` on the next start.
- There is no linter or JS build step. Frontend files are served as they are, and only back-end (C#) changes need a rebuild.
- Tests (`backend/Legan.Tests`, xUnit v3): `Characterisation/` pins every endpoint's status codes and bodies through `WebApplicationFactory` (`Support/LeganFactory` gives each test its own temp DB; `X-Test-Ip` sets the client IP); `Domain/` and `Infrastructure/` are unit tests; `Legacy/` opens `legacy.db`, a database written by the pre-refactor build (git tag `pre-refactor`, gitignored; regenerate there with `LEGAN_GEN_FIXTURE=1`), and compares against the committed `expected/*.json`.
- `backend/perf/bench.mjs` measures endpoint latency; `docs/reports/` holds the performance & security reports. The pure engines (`scheduler.js`, `ttengine.js`, `schedimport.js`) export through `module.exports` when it exists, so they can be checked in Node, e.g. `node -e "const S=require('./scheduler.js'); …"`.

## Architecture

### Backend: `backend/` (Clean Architecture, .NET 8 Minimal API, `Legan.sln`)
- **Projects and the dependency rule** (enforced by `ArchitectureTests`): `Legan.Domain` (no dependencies) ← `Legan.Application` ← `Legan.Infrastructure` ← `Legan.Api` (composition root; `wwwroot`, `seed.json` and `legan.db` stay here).
  - `Legan.Domain`: typed entities for every state section (`Schedule/`, `Requests/`, `History/`, `Users/`), `ScheduleValidator` (all PUT validation messages), `RequestRules` (absence requests, tracking codes, serials), `Snapshotter`/`AuditLog`/`AssignmentDiff` (archive + audit), `StateConstants`.
  - Every stored object derives from `JsonEntity`: fields the server does not model ride in `Extra` and round-trip unchanged, and `NullKeys` keeps "explicit null" distinct from "missing". **Always read/write documents with `LeganJson.Read<T>` / `LeganJson.ToNode`** (lenient readers: numeric strings, `"true"`/`"false"`). Raw values whose type varies (`assignments[].room/cls`, `settings.site`, `rooms[].days`, …) are `JsonElement`.
  - `Legan.Application`: ports (`Abstractions/`: `IScheduleRepository`, `IUserRepository`, `IPasswordHasher`, `IClock`, `ISeedSource`, `IAttemptLimiter`, `IWriteGate`), use cases as plain classes (`Public/`, `Admin/`) returning `Result<T>`/`Failure`, and the request-body records (`Contracts/Inputs.cs`). The public projections (what `/api/public/*` may expose) live in `Public/PublicProjections.cs`.
  - `Legan.Infrastructure`: `AppDb` (the real tables + the legacy `State`/`Users`), EF Core Migrations in `Persistence/Migrations` (`Baseline` = the old `EnsureCreated` schema, `RealTables`), `Persistence/Tables` (row classes + `ScheduleMapper`, entities ⇄ rows, lossless), `TablesScheduleRepository` (diffs against the rows it read and writes only changed rows; `RowDiff`), `DbInitializer.InitializeAsync` (startup), PBKDF2 hasher, in-memory lockouts, Egypt clock, `WriteGate`.
  - Migrations: dev tools are `dotnet tool restore` (`dotnet-ef` 8.0.11) + `Microsoft.EntityFrameworkCore.Design` (`PrivateAssets=all`, never in the publish output). New migration from the repo root: `dotnet dotnet-ef migrations add <Name> --project backend/Legan.Infrastructure --startup-project backend/Legan.Infrastructure --output-dir Persistence/Migrations`. `MigrationTests.Model_has_no_pending_changes` fails if a model change has no migration.
  - `Legan.Api`: `Program.cs` (services, cookie auth, headers/CSP, static files) and `Endpoints/*` (thin: `SameOrigin`/dean checks, then the use case, then `Failure.ToHttp()`).
  - Deployed behind Nginx on the same server: `UseForwardedHeaders` (first middleware) takes the visitor's IP/scheme from `X-Forwarded-For`/`X-Forwarded-Proto`, trusted from loopback only (`ProxyTests`). Lockouts, `IsLocal` (first-admin setup) and the cookie's Secure flag depend on it. Nginx must also forward `Host`, or `SameOrigin` rejects every write.
  - `SQLitePCLRaw.bundle_e_sqlite3` is pinned in `Legan.Infrastructure` (2.1.14) to override the vulnerable native SQLite that EF Core 8 pulls in (CVE-2025-6965); check with `dotnet list backend/Legan.sln package --vulnerable --include-transitive`.
- **The schedule is one document to the API, stored in real tables** (SQLite via EF Core Migrations). Its sections are `staff`, `rooms`, `sessions` (exams), `assignments`, `busy` (teaching/busy blocks), `subjects`, `settings` and `requests`, plus `rev`, `updatedBy` and `updatedAt`; each section is a table (`ScheduleMeta` holds the document row, `SessionRooms` the rooms of each exam). Every row keeps `Position` (list order), `Extra` (unknown fields + explicit nulls) and `Raw` (a `null` list entry), so documents round-trip byte-for-byte. The archive of approved snapshots (max 40, seeded with a baseline built from `seed.json`) is `ArchiveSnapshots`, the audit log (max 400 entries) is `AuditEntries`, both one row per item. Admin accounts are in `Users`.
- **Startup** (`DbInitializer.InitializeAsync`): records `Baseline` on a pre-migration database, runs `Migrate()`, then converts an old database once (the old build kept everything as JSON in `State` rows 1/2/3): `VACUUM INTO legan.db.bak-v1` first, copy into the tables, read back and compare, then empty `State`. A failed check rolls back and stops the app; `State` rows **and** a schedule in the tables refuses to start. A fresh database is seeded from `seed.json`.
- **The server does not schedule.** The distribution and timetabling engines run in the admin's browser. The server validates (`ScheduleValidator`), stores the result, diffs assignments for the audit log (`AssignmentDiff`), and serializes every write through one `IWriteGate`.
- `PUT /api/admin/state` (`SaveAdminState`) copies only an allow-list of sections (`settings, staff, rooms, sessions, assignments, busy`, plus `subjects` if present). **Adding a new top-level state section** therefore takes four changes: a property on `ScheduleState`, the copy list in `SaveAdminState`, `ScheduleValidator`, and the `save()` body in `admin.js`. `requests` are never written through this endpoint, only through the `/api/public/requests` and `/api/admin/requests*` endpoints.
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
  - **The rules exist twice until Project 3:** `Legan.Domain/Scheduling/ScheduleRules.cs` is a C# port of `scheduler.js` `createContext`/`reasons`/`score` (+ `Block.Hits` = `blockHits`). `RulesParityTests` runs `scheduler.js` in Node and requires identical reasons for every session × role × staff member on four data sets. **Change a rule in both places**, or the build fails (the test is skipped only when `node` is missing).
  - Substitutes for approved excuses (v6.1): `SubstitutePlanner` (Domain) picks, for each of the excused member's upcoming seats inside the excuse, a substitute by an academic-first ladder (same title → same category → other academic → non-academic ⚠; admin: same title → admin → academic), fairness score, then staff id; at most one same-day swap; nobody else moves. `POST /api/admin/substitutes/preview` (read-only) and `/apply` (re-computes the deterministic plan and requires exactly what the dean saw; 409 `conflict`/`changed` otherwise). UI: `substitutes.js` (approve, emergency, «إيجاد بدلاء»); the portal shows a «بديل» badge. Auto-resolve (`excuses.js`) still does its own full redistribution. Browser regression check: `backend/perf/e2e-substitutes.playwright.js` (scratch DB only).
  - `ttengine.js` (`TT`) with the `timetable.js` UI: exam timetabling. Places subjects on days and times per grade and checks room availability and invigilator capacity.
  - `wizard.js` / `build2.js`: the guided "توزيع المراقبين" (invigilator distribution) page. `fairness.js`: fairness index, archive, before/after comparison, audit view. `excuses.js`: capacity impact of excuses before approval, plus auto-resolve. `roomdays.js`: which weekdays each room is available.
  - `importer.js` (an `.xlsx`/CSV reader built on `DecompressionStream` + `DOMParser`), `schedimport.js` (importing a full schedule sheet), `xlsx.js` (`XL`, a hand-written styled `.xlsx` writer). No third-party libraries, by design.
  - `selectx.js` wraps every single-select `<select>` in a custom picker. The native element stays in the DOM and still fires `change`. Add `data-native` to opt out.
- Arabic search goes through `norm()` in `app.js` (folds hamza forms, taa marbuta, alef maqsura, diacritics). Use it for any new search or filter.

## Conventions

- Static files are referenced with a cache-busting query (`styles.css?v=5.8`, `app.js?v=5.8`, …). Bump it in `index.html` when shipping frontend changes.
- User-facing text is Arabic. Code, identifiers, comments and API error messages are English; the client maps error `code`s to Arabic in `errText()`.
- Every change so far is recorded as a new `## vX.Y` section in `README-AR.md`. When back-end (C#) code changes, the entry includes a note to run `Check-Build.bat`.
- `seed.json` is the real 2026/27 data imported from the original Excel sheet, and it is the baseline for the "before/after" fairness comparison.
