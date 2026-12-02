# Project 2 — Real SQLite Tables + EF Core Migrations

**Status:** draft for approval · **Date:** 2026-12-02 · **Branch:** `feature/real-tables`

## 1. Intent

Today everything LEGAN knows is in one table, `State`, holding three big JSON text rows:
row 1 = the schedule (staff, rooms, sessions, assignments, busy, requests, subjects, settings),
row 2 = the archive, row 3 = the audit log. `JsonRowScheduleRepository` reads and rewrites the
whole row on every save. That was fine for a prototype. It is wrong for go-live:

- a single field fix rewrites ~300 KB,
- there is no schema version, so a future change has no safe upgrade path on the server,
- Project 3 (C# scheduler) and admin TOTP need normal tables to build on.

Project 2 replaces the storage **only**. Every screen, endpoint and JSON answer stays byte-for-byte
the same. This was the plan from the Project 1 spec: "replace the JSON row with proper SQLite
tables (swap the repository only)".

## 2. Goals

1. Real tables for every section of the schedule, plus one row per archive snapshot and per audit entry.
2. EF Core Migrations own the schema; `Database.Migrate()` runs at startup.
3. A database made by the old build (JSON rows, `EnsureCreated`, no migration history) is upgraded
   automatically, once, on first start, with a backup taken first.
4. Saves write only the rows that changed, in one transaction.
5. All 278 existing tests stay green with their assertions unchanged. Allowed edits, all about *how
   storage is reached*, never *what is expected*:
   - `RepositoryTests`: its helpers (`Repo()`, `Fresh()`) use the new repository/initializer, and the
     3 `db.State` assertions become table assertions. No wrappers keep the old names alive.
   - `AdminStateTests.Stored_unvalidated_values_do_not_break_the_app`: only the planting step changes.
     Instead of `UPDATE State` on a running app, it builds a scratch **old-format** DB (State row 1 with
     the bad values, no migration history), then starts the factory on it, so the values arrive the
     way they would on the server: through the conversion. Its assertions stay as they are.
   API, legacy, parity and architecture tests are not edited.

## 3. Non-goals

- No API, contract or frontend change. `IScheduleRepository` keeps its exact shape.
- No change to how the Application layer works: it still loads the whole schedule, edits it in memory,
  stages it and saves. (Row-level queries come in Project 3, when there is a reason.)
- `Users` table untouched.
- The old `State` table is **not** dropped in this project (it is emptied after conversion; dropped in a later release).
- No Postgres/SQL Server, no TOTP, no scheduler port.

## 4. Anti-goals (must never happen)

- Losing or changing any stored value — including unknown fields (`Extra`), explicit `null` vs missing
  (`NullKeys`), values kept raw by `ReadTolerant`, list order, and `null` entries inside lists.
- Converting a database without a backup, or leaving a half-converted database behind.
- Starting the app on a database whose conversion failed verification.
- Shipping `Microsoft.EntityFrameworkCore.Design` or the `dotnet-ef` tool to production.

## 5. Constraints

- .NET 8 (SDK pinned by `global.json`), EF Core SQLite 8.0.11, SQLitePCLRaw 2.1.14, xUnit v3.
- Clean Architecture layers unchanged; all new code lives in `Legan.Infrastructure` (ArchitectureTests enforce it).
- One writer at a time is already guaranteed by `IWriteGate`; optimistic `rev` stays in the Application layer.
- Never touch `backend/Legan.Api/legan.db` (the user's file). Tests and trials use scratch copies.
- No live faculty database exists yet; the conversion protects the user's local DB and proves the path for any future upgrade.

## 6. Approaches considered

| | A. EF Core Migrations (**chosen**) | B. Hand-written SQL scripts + version table |
|---|---|---|
| Schema source | C# row classes, `dotnet ef migrations add` | `.sql` files run in order |
| Upgrade on server | `Database.Migrate()` at startup | own runner |
| Cost | Design package + tool (dev only) | own runner, own tests, easy to drift from the model |

A wins: standard, already-used EF Core, history table for free, and it is what the user should learn.

## 7. Design (decided)

### 7.1 Tables

All in `Legan.Infrastructure/Persistence/Tables/` as plain row classes (not the Domain entities —
Domain stays free of EF).

| Table | One row per | Notes |
|---|---|---|
| `ScheduleMeta` | the schedule (single row, Id=1) | `Rev`, `UpdatedBy`, `UpdatedAt`, `Extra`, `Sections` (see 7.3) |
| `Settings` | the schedule (single row) | 13 settings fields; `HeadTitles` as JSON text |
| `Staff` | staff member | 12 fields |
| `Rooms` | room | 6 fields |
| `Sessions` | exam session | 15 fields, minus `Rooms` |
| `SessionRooms` | room inside a session | FK to `Sessions` row, own `Position` |
| `Assignments` | seat | 11 fields incl. `SubstituteFor`, `RequestId`, `AssignedAt` |
| `Busy` | busy block | `Dates`, `Weekdays` as JSON text |
| `Subjects` | subject | 10 fields |
| `Requests` | absence request | 19 fields; list fields as JSON text |
| `ArchiveSnapshots` | snapshot | summary columns (`Id`, `Name`, `Note`, `At`, `By`, `Title`, `Faculty`, `Baseline`) + `Sessions`/`Assignments` as JSON payload |
| `AuditEntries` | audit entry | `Id`, `At`, `By`, `Kind`, `Note`, `AddedCount`, `RemovedCount` + `Added`/`Removed` as JSON payload |
| `StoreMeta` | archive / audit store (Key = "archive"/"audit") | `Extra` + `Sections` for the store object itself |

Column rules for every item table:

- `RowId` integer surrogate PK (old data may have duplicate or missing ids, so `Id` is **indexed, not unique**).
- `Position` integer — the list order. Reads use `ORDER BY Position`.
- Modelled scalar fields → typed columns (TEXT / INTEGER / REAL / bool).
- Fields typed `JsonElement` in the Domain (values `ReadTolerant` keeps raw, e.g. `Assignment.Room`, `Cls`) and lists of scalars → JSON text columns, stored exactly as `LeganJson` writes them.
- `Extra` TEXT — a JSON object with the entity's `Extra` bag (original key order) **and** its `NullKeys`.
  Values `ReadTolerant` keeps raw for typed fields (e.g. `relax: "yes"`) already live in `Extra`, so they
  ride along with no extra column.
- `Raw` TEXT nullable — when a list entry is not an object (e.g. `null`), the entry's JSON goes here and the typed columns are ignored. This keeps "null entries in lists" lossless.

Archive and audit grow **at the front** (`Insert(0)`). Their `Position` is stored reversed
(read `ORDER BY Position DESC`), so while a list is under its cap adding one item is one insert.
Once the caps bite (archive 40, audit 400 entries / 60k rows) or an item is deleted from the middle,
positions are renumbered. Accepted: only the small `Position` column is updated (≤ 400 rows), never
the JSON payloads. Stable positions are not a goal.

### 7.2 Mapping

A single `ScheduleMapper` (Infrastructure) converts Domain ⇄ rows in both directions, per table.
Rule: `rows → entity → LeganJson.Write` must equal `LeganJson.Write(entity)` for every entity.
That rule is what the tests check (7.7).

### 7.3 Missing vs null sections

`ScheduleState` sections are nullable on purpose (a missing section must stay missing).
`ScheduleMeta.Sections` stores, per section, one of `list` / `null` / `missing`, so an empty table
can be read back as `[]`, `null` or absent exactly as before. Same for `StoreMeta.Sections` (`items`).

### 7.4 Repository

`TablesScheduleRepository` replaces `JsonRowScheduleRepository` behind the same `IScheduleRepository`:

- `GetStateAsync` reads the meta + 9 tables (no tracking) and builds `ScheduleState`. It keeps a copy of
  the rows it read ("snapshot") for the diff.
- `StageState` / `StageArchive` / `StageAudit` map the document to rows and compute the diff against the
  snapshot: insert new positions, update rows whose content changed, delete positions that are gone.
  Nothing hits the DB until `SaveChangesAsync`.
- `SaveChangesAsync` writes all staged changes in **one transaction**.
- `GetArchiveAsync` / `GetAuditAsync` keep today's behaviour: on first access create the baseline
  archive / empty audit and save it immediately.

The diff compares by `Position` (simple, safe with duplicate ids). Inserting in the middle of a list
updates the rows after it — acceptable at LEGAN's size (hundreds of rows).

### 7.5 Migrations and startup

- `Microsoft.EntityFrameworkCore.Design` 8.0.11 in Infrastructure with `PrivateAssets=all`;
  `dotnet-ef` 8.0.x as a **local tool** (`.config/dotnet-tools.json`). A design-time
  `IDesignTimeDbContextFactory<AppDb>` so `dotnet ef` never runs the API.
- Migration 1 `Baseline`: exactly what `EnsureCreated` makes today (`State`, `Users`). Checked against
  the schema of `legacy.db`.
- Migration 2 `RealTables`: all tables in 7.1.
- Startup (`DbInitializer`, replaces `EnsureSeeded`):
  1. **Baseline step:** the file has a `State` table but no `__EFMigrationsHistory` → create the
     history table and record `Baseline` as applied.
  2. `Database.Migrate()`.
  3. **Conversion** (7.6) if `State` still has rows.
  Mixed state — `State` has rows **and** the new tables already hold a schedule (e.g. the old build
  was put back over a converted DB and wrote seed data into `State`): **refuse to start** with a clear
  log line naming both. Neither copy is overwritten; a human decides.
  4. **Seeding:** if `ScheduleMeta` is empty and nothing was converted, load `seed.json` through the
     mapper (fresh install).

### 7.6 One-time conversion (old JSON rows → tables)

1. Backup: `VACUUM INTO '<db>.bak-v1'` (safe with WAL; if the file exists, add a timestamp suffix).
   No backup → no conversion → startup fails with a clear log line.
2. In one transaction: read rows 1/2/3 with `LeganJson.ReadTolerant` (exactly what the old repository
   returned), map to tables, then **verify**: read back through the new repository and compare
   `LeganJson.Write` of each of the 3 documents with the original. Then delete the `State` rows.
3. Any mismatch → rollback, log which document differed, and **stop the app**. The old database is
   untouched and the backup exists.

Row 2/3 missing in the old DB (never opened the archive/audit) → leave the store empty; the
first-access rule in 7.4 creates them as today.

### 7.7 Testing

Existing (unchanged, must stay green): API, characterisation, `LegacyDbTests` (now proves the
conversion end to end: same answers + accepts a save), parity, architecture. `RepositoryTests`: the
3 `db.State` assertions become table assertions.

New:
- Round trip per table with `Fixtures/all-fields.json` (unknown fields, explicit nulls, raw values,
  null list entries, missing sections).
- Diff: saving an unchanged state writes 0 rows; changing one assignment updates 1 row; adding an
  archive item is 1 insert.
- Conversion: backup file is created; verification failure rolls back and leaves the old DB as it was;
  running twice converts once.
- Migrations: fresh DB → both migrations recorded; `legacy.db` copy → Baseline recorded, not re-run;
  the model has no pending changes (`HasPendingModelChanges` / snapshot check).

### 7.8 Deploy impact

The deploy guide lives outside the repo (`D:New_DownloadsLEGAN Deploy Guide.pdf`); I update it
after the build. Its update section gains one line: the first start after this update converts the
database and leaves `legan.db.bak-v1` next to it. Nothing else changes for the user's go-live steps.

## 8. Left to the builder

- Exact column types/lengths and index choices beyond `Id` and `Position`.
- How the snapshot for the diff is held (row copies, hashes, …).
- Names of the row classes and the mapper's internal structure.
- Task order and size in the plan.
