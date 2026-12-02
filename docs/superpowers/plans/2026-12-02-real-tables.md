# Real Tables + Migrations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the three JSON rows in `State` with real SQLite tables managed by EF Core Migrations, convert old databases once at startup, and keep every API answer byte-for-byte the same.

**Architecture:** Row classes + a pure `ScheduleMapper` (Domain ⇄ rows) in `Legan.Infrastructure/Persistence/Tables/`. A new `TablesScheduleRepository` implements the unchanged `IScheduleRepository`, diffing rows by `Position` and writing everything in one `SaveChanges`. `DbInitializer.InitializeAsync` runs the baseline step, `Migrate()`, the one-time conversion (backup → copy → verify → clear `State`) and seeding.

**Tech Stack:** .NET 8, EF Core SQLite 8.0.11, `Microsoft.EntityFrameworkCore.Design` 8.0.11 (dev only), `dotnet-ef` 8.0.11 local tool, xUnit v3.

**Spec:** `docs/superpowers/specs/2026-12-02-real-tables-design.md`

## Global Constraints

- SDK pinned by root `global.json` (8.0.100, latestFeature). EF packages exactly **8.0.11**.
- `Microsoft.EntityFrameworkCore.Design` with `PrivateAssets=all`; `dotnet-ef` only in `.config/dotnet-tools.json`. Neither may reach the publish output.
- All new code in `Legan.Infrastructure` (and tests). Domain, Application, Api contracts unchanged — `ArchitectureTests` must stay green.
- Never open or modify `backend/Legan.Api/legan.db`. Tests use temp files; manual runs use the scratchpad.
- Equality rule everywhere: `LeganJson.Write(x)` strings compared with `Assert.Equal` (byte-for-byte), not `JsonAssert`, unless an existing test already uses `JsonAssert`.
- Test edits allowed only as listed in spec Goal 5 (`RepositoryTests` helpers + its `db.State` assertions; the planting step of `AdminStateTests.Stored_unvalidated_values_do_not_break_the_app`).
- Commits on `feature/real-tables`, no Co-Authored-By / AI attribution lines. No push.
- Test command (from `backend/`): `dotnet test Legan.Tests --filter "FullyQualifiedName~<Name>"`; full suite: `dotnet test Legan.Tests` → 278 existing pass, 1 skipped at most (plus the new ones).

## Review Focus

1. **A list entry that is `null`** (e.g. `staff: [ {...}, null ]`) must come back as `null` in the same place — tested in Task 2 (`Null_list_entries_survive`).
2. **A session whose `rooms` is `[]` vs `null` vs missing** must come back the same — tested in Task 2 (`Session_rooms_shapes_survive`).
3. **A raw value inside an archive snapshot or audit payload** (a typed field holding the wrong type, kept by `ReadTolerant`) must not break reading the payload back — tested in Task 2 (`Payload_raw_values_survive`).
4. **Converted DB that is opened again** must not convert twice or re-seed — tested in Task 4 (`Second_start_converts_nothing`).
5. **Audit log at its 400-entry cap**: one more entry must not rewrite the `Added`/`Removed` payload columns of the other rows — tested in Task 3 (`Audit_at_cap_renumbers_positions_only`).

---

### Task 1: Migrations tooling, `Baseline` migration, `Migrate()` at startup

**Files:**
- Create: `.config/dotnet-tools.json` (repo root; `dotnet-ef` 8.0.11)
- Modify: `backend/Legan.Infrastructure/Legan.Infrastructure.csproj` (add Design 8.0.11, `PrivateAssets=all`)
- Create: `backend/Legan.Infrastructure/Persistence/DesignTimeDbFactory.cs`
- Create: `backend/Legan.Infrastructure/Persistence/Migrations/*_Baseline.cs` (generated)
- Modify: `backend/Legan.Infrastructure/Persistence/DbInitializer.cs`
- Modify: `backend/Legan.Api/Program.cs:69-72`
- Create: `backend/Legan.Tests/Support/OldFormatDb.cs`
- Test: `backend/Legan.Tests/Infrastructure/MigrationTests.cs`

**Interfaces:**
- Produces: `DbInitializer.InitializeAsync(AppDb db, ISeedSource seed, IClock clock) : Task` (this task: baseline step + `Migrate()` + today's seeding of `State` row 1; Task 4 extends it). `EnsureSeeded` is deleted; `RepositoryTests.Fresh()` calls `InitializeAsync(...).GetAwaiter().GetResult()`.
- Produces: `OldFormatDb.Create(string path, string? stateJson, string? archiveJson = null, string? auditJson = null)` — writes a DB exactly as the pre-migration build made it: `State`/`Users` tables, no `__EFMigrationsHistory`, rows 1/2/3 only for non-null arguments.
- Produces: `DbInitializer.BaselineMigrationId` (const string, the generated id of `Baseline`).

- [ ] **Step 1: Capture the old schema.** Before touching `AppDb`, run a throwaway snippet (or test) that prints `db.Database.GenerateCreateScript()` for the current model; paste the two `CREATE TABLE` statements as a `const string Ddl` in `OldFormatDb.cs`.
- [ ] **Step 2: Write the failing tests** in `MigrationTests`:

```csharp
[Fact] Fresh_db_records_Baseline()
    // InitializeAsync on a new temp file → __EFMigrationsHistory contains DbInitializer.BaselineMigrationId
[Fact] Old_format_db_gets_Baseline_recorded_not_run()
    // OldFormatDb.Create(path, SeedData.Load().ToJsonString()); InitializeAsync
    // → history contains Baseline; State row 1 text unchanged; Users table still empty
[Fact] Baseline_schema_matches_old_EnsureCreated_schema()
    // PRAGMA table_info(State) and (Users) are identical between a fresh migrated DB and OldFormatDb.Create(...)
[Fact] Model_has_no_pending_changes()
    // EF 8 has no HasPendingModelChanges: IMigrationsModelDiffer.HasDifferences(snapshot model, db design-time model) is false
```

- [ ] **Step 3: Run** `dotnet test Legan.Tests --filter "FullyQualifiedName~MigrationTests"` → FAIL (no `InitializeAsync`).
- [ ] **Step 4: Implement.** Add the tool manifest and package. `DesignTimeDbFactory : IDesignTimeDbContextFactory<AppDb>` uses `Data Source=design-time.db`. Generate from repo root:
  `dotnet tool restore && dotnet dotnet-ef migrations add Baseline --project backend/Legan.Infrastructure --startup-project backend/Legan.Infrastructure --output-dir Persistence/Migrations`.
  `InitializeAsync`: baseline step = if `sqlite_master` has table `State` and not `__EFMigrationsHistory`, run `db.GetService<IHistoryRepository>().GetCreateScript()` then `GetInsertScript(new HistoryRow(BaselineMigrationId, ProductInfo.GetVersion()))`; then `db.Database.MigrateAsync()`; then today's seeding (State row 1 from `seed.ReadSeedJson()` when empty). `Program.cs` awaits it (needs `IClock` from the scope).
- [ ] **Step 5: Run** the filter → PASS. **Run the full suite** → all green.
- [ ] **Step 6: Commit** `feat(db): EF Core migrations with Baseline step at startup`.

---

### Task 2: Row classes + `ScheduleMapper` (pure, no DB)

**Files:**
- Create: `backend/Legan.Infrastructure/Persistence/Tables/ItemRow.cs` and one file per row class
- Create: `backend/Legan.Infrastructure/Persistence/Tables/ScheduleMapper.cs`
- Test: `backend/Legan.Tests/Infrastructure/ScheduleMapperTests.cs`

**Interfaces:**
- Produces:
  - `abstract class ItemRow { long RowId; int Position; string? Extra; string? Raw; }`
  - Row classes (all `: ItemRow`; one property per Domain field, same name, same nullable type; `JsonElement` fields and scalar lists → `string?` JSON text):
    `ScheduleMetaRow` (+ `int? Rev`, `UpdatedBy`, `UpdatedAt`, `string Sections`), `SettingsRow`, `StaffRow`, `RoomRow`, `SessionRow` (+ `bool HasRoomsList`, `List<SessionRoomRow> Rooms` navigation), `SessionRoomRow` (+ `long SessionRowId`), `AssignmentRow`, `BusyRow`, `SubjectRow`, `RequestRow`, `ArchiveSnapshotRow` (summary columns + `string? Sessions`, `string? Assignments`), `AuditEntryRow` (summary columns + `string? Added`, `string? Removed`), `StoreMetaRow` (+ `string Key`, `string Sections`).
  - `sealed record ScheduleRows(ScheduleMetaRow Meta, SettingsRow? Settings, List<StaffRow> Staff, List<RoomRow> Rooms, List<SessionRow> Sessions, List<AssignmentRow> Assignments, List<BusyRow> Busy, List<RequestRow> Requests, List<SubjectRow> Subjects)`
  - `sealed record StoreRows<TRow>(StoreMetaRow Meta, List<TRow> Items)`
  - `static class ScheduleMapper`: `ScheduleRows ToRows(ScheduleState)`, `ScheduleState ToState(ScheduleRows)`, `StoreRows<ArchiveSnapshotRow> ToRows(ArchiveStore)`, `ArchiveStore ToArchive(StoreRows<ArchiveSnapshotRow>)`, `StoreRows<AuditEntryRow> ToRows(AuditStore)`, `AuditStore ToAudit(StoreRows<AuditEntryRow>)`.

Decided encodings (the implementer must follow these exactly):
- `Extra` column = `{"extra":{…},"nullKeys":[…]}` (omit a part when empty; column `null` when both empty). Extra keeps original key order.
- `JsonElement` column: `Undefined` → `null`; otherwise `GetRawText()`. Back: `null` → `default`; else `JsonDocument.Parse(text).RootElement.Clone()`.
- Scalar lists (`HeadTitles`, `Dates`, `Weekdays`) and payloads (`Sessions`, `Assignments`, `Added`, `Removed`): `LeganJson.Write(list)` or `null`; read back with `LeganJson.ReadTolerant<List<…>>`.
- `Raw`: entry is `null` → `Raw = "null"`, other columns default.
- `Position`: list index for schedule lists and session rooms; **reversed** for archive/audit items (`Position = Count - 1 - index`).
- `Sections` = JSON object of section name → `"list"` | `"object"` (settings) | `"null"` | `"missing"`; `StoreMetaRow.Sections` covers `items`.

- [ ] **Step 1: Write the failing tests:**

```csharp
static string W<T>(T x) => LeganJson.Write(x);
[Fact] All_fields_fixture_roundtrips()      // s = ReadTolerant<ScheduleState>(all-fields.json); Assert.Equal(W(s), W(ToState(ToRows(s))))
[Fact] Seed_roundtrips()                    // same with seed.json
[Fact] Null_list_entries_survive()          // staff: [x, null, y] → same order, null in the middle
[Fact] Session_rooms_shapes_survive()       // three sessions: rooms [], rooms null, rooms missing
[Fact] Missing_and_null_sections_survive()  // busy missing, subjects null, settings missing
[Fact] Raw_tolerant_values_survive()        // settings.relax = "yes", staff[0].active = "yes"
[Fact] Payload_raw_values_survive()         // archive snapshot whose assignment has role: 5; audit row with cls: {}
[Fact] Archive_and_audit_roundtrip()        // legacy expected archive-items/audit fixtures, ReadTolerant → rows → back
[Fact] Archive_positions_are_reversed()     // 3 items → positions 2,1,0
```

- [ ] **Step 2: Run** `--filter "FullyQualifiedName~ScheduleMapperTests"` → FAIL (types missing).
- [ ] **Step 3: Implement** row classes and mapper. One private `Map(Staff) → StaffRow` / `Map(StaffRow) → Staff` pair per entity; shared helpers for Extra/JsonElement/list/Raw encoding.
- [ ] **Step 4: Run** the filter → PASS.
- [ ] **Step 5: Commit** `feat(db): row classes and ScheduleMapper`.

---

### Task 3: `RealTables` migration + `TablesScheduleRepository` with diffing

**Files:**
- Modify: `backend/Legan.Infrastructure/Persistence/AppDb.cs` (DbSets + `OnModelCreating`)
- Create: `backend/Legan.Infrastructure/Persistence/Migrations/*_RealTables.cs` (generated)
- Create: `backend/Legan.Infrastructure/Persistence/RowDiff.cs`
- Create: `backend/Legan.Infrastructure/Persistence/TablesScheduleRepository.cs`
- Test: `backend/Legan.Tests/Infrastructure/TablesRepositoryTests.cs`, `backend/Legan.Tests/Support/SaveCounter.cs`

**Interfaces:**
- Consumes: Task 2 row classes and mapper; `DbInitializer.InitializeAsync` (Task 1).
- Produces: `TablesScheduleRepository(AppDb db, ISeedSource seed, IClock clock) : IScheduleRepository`.
- Produces: `RowDiff.Apply<TRow>(AppDb db, IReadOnlyList<TRow> loaded, IReadOnlyList<TRow> wanted) where TRow : ItemRow` — pairs by `Position`; missing → `Add`; content differs → attach loaded, `Entry(loaded).CurrentValues.SetValues(wanted)` with `wanted.RowId = loaded.RowId` (so EF updates only changed columns); gone → `Remove`. Content equality = all mapped scalar properties except keys/FKs (read them from `db.Model`). `SessionRow`: matched sessions recurse into their `Rooms` with `SessionRowId` set; new sessions are added with their `Rooms` navigation.
- Produces: `SaveCounter : SaveChangesInterceptor` with `int LastSaved` (from `SavedChangesAsync` result) and `HashSet<string> Modified` (`"Table.Column"` of every modified property, captured in `SavingChangesAsync`) — tests only.

Model rules (`OnModelCreating`): table names as in spec 7.1 (`ScheduleMeta`, `Settings`, `Staff`, `Rooms`, `Sessions`, `SessionRooms`, `Assignments`, `Busy`, `Subjects`, `Requests`, `ArchiveSnapshots`, `AuditEntries`, `StoreMeta`); `RowId` PK autoincrement; non-unique index on `Id` where the row has one; index on `Position`; `SessionRooms.SessionRowId` FK cascade delete; `StoreMeta.Key` unique.

Repository behaviour:
- `Get*Async` read with `AsNoTracking`, `OrderBy(Position)` (archive/audit descending), map, and keep the rows as that document's snapshot. `GetStateAsync` throws `InvalidOperationException` when `ScheduleMeta` is empty.
- `GetArchiveAsync` / `GetAuditAsync`: no `StoreMeta` row → build baseline (`Snapshotter.Baseline(seed.ReadSeed(), clock.UtcNow)`) / empty store, write it and `SaveChanges` immediately (only those rows).
- `Stage*` only maps and stores the wanted rows (replacing any earlier staging of the same document). Nothing is tracked.
- `SaveChangesAsync`: for each staged document, load its snapshot if never read (an empty DB gives an empty snapshot, no throw), `RowDiff.Apply` per table, one `db.SaveChangesAsync()`, then snapshot = the saved rows, clear staging and `ChangeTracker`.

- [ ] **Step 1: Write the failing tests** (each starts with `InitializeAsync` on a temp DB, then writes the seed through `StageState` + `SaveChangesAsync`, since Task 4 wires seeding):

```csharp
[Fact] State_roundtrips_through_tables()        // all-fields fixture: Assert.Equal(W(s), W(await new repo.GetStateAsync()))
[Fact] Unchanged_save_writes_nothing()          // Get → Stage same → Save → counter.LastSaved == 0
[Fact] One_assignment_change_writes_one_row()   // change assignments[3].room → LastSaved == 1
[Fact] Adding_an_archive_item_is_one_insert()   // Snapshotter.Add on a store under its cap → LastSaved == 1
[Fact] Audit_at_cap_renumbers_positions_only()  // 400 entries, append 1 → no AuditEntryRow had Added/Removed modified
                                                //   (counter.Modified has no "AuditEntries.Added" / "AuditEntries.Removed")
[Fact] Removing_a_session_removes_its_rooms()   // SessionRooms count drops by that session's rooms
[Fact] Stage_without_save_changes_nothing()     // other AppDb sees old value until SaveChangesAsync
[Fact] Archive_baseline_created_once()          // first GetArchiveAsync saves 1 row; second context reads 1 item
```

- [ ] **Step 2: Run** `--filter "FullyQualifiedName~TablesRepositoryTests"` → FAIL.
- [ ] **Step 3: Implement** the model, then generate: `dotnet dotnet-ef migrations add RealTables --project backend/Legan.Infrastructure --startup-project backend/Legan.Infrastructure --output-dir Persistence/Migrations`. Then `RowDiff` and the repository.
- [ ] **Step 4: Run** the filter → PASS; `MigrationTests` still PASS (incl. no pending changes); full suite green (the app still uses `JsonRowScheduleRepository`).
- [ ] **Step 5: Commit** `feat(db): real tables and diffing repository`.

---

### Task 4: Conversion, seeding, and the switch-over

**Files:**
- Modify: `backend/Legan.Infrastructure/Persistence/DbInitializer.cs`
- Modify: `backend/Legan.Infrastructure/DependencyInjection.cs:19` (register `TablesScheduleRepository`)
- Delete: `backend/Legan.Infrastructure/Persistence/JsonRowScheduleRepository.cs`
- Modify: `backend/Legan.Tests/Infrastructure/RepositoryTests.cs` (helpers + 3 `db.State` assertions only; `Dispose` also deletes `_db + ".bak-v1*"`)
- Modify: `backend/Legan.Tests/Characterisation/AdminStateTests.cs:170-192` (planting step only)
- Test: `backend/Legan.Tests/Infrastructure/ConversionTests.cs`

**Interfaces:**
- Consumes: `TablesScheduleRepository`, `OldFormatDb.Create`, `InitializeAsync` (Task 1 version).
- Produces: final `InitializeAsync` order: baseline step → `MigrateAsync` → mixed-state check → conversion → seeding.

Rules:
- **Mixed state:** `State` has rows **and** `ScheduleMeta` has a row → throw `InvalidOperationException` whose message contains `"both"` and the DB path. Nothing written.
- **Backup:** path = `db.Database.GetDbConnection().DataSource + ".bak-v1"`; if it exists, append `-yyyyMMddHHmmss` (UTC from `IClock`). `VACUUM INTO` with the path as a parameter-safe literal (escape `'`). Runs before the transaction. Failure → exception, no conversion.
- **Convert** in one `BeginTransaction`: for rows 1/2/3 that exist, `LeganJson.ReadTolerant` → `Stage*` → `SaveChangesAsync`; `ChangeTracker.Clear()`; read back with a **new** `TablesScheduleRepository`; compare `LeganJson.Write` strings per document; mismatch → throw `InvalidOperationException("Conversion check failed: <state|archive|audit>")` (rollback by dispose). Match → `DELETE FROM State` → commit.
- **Seeding:** no `State` rows and no `ScheduleMeta` row → `ReadTolerant<ScheduleState>(seed.ReadSeedJson())` → `StageState` → save. `State` is never written again.

- [ ] **Step 1: Write the failing tests** in `ConversionTests`:

```csharp
[Fact] Old_db_is_converted_and_reads_the_same()   // OldFormatDb with all-fields + archive + audit → repo docs Write-equal originals; State empty
[Fact] Backup_is_made_before_converting()          // <db>.bak-v1 exists and still holds State row 1 with the original text
[Fact] Existing_backup_is_not_overwritten()        // pre-create .bak-v1 → new file with timestamp suffix; old one byte-identical
[Fact] Failed_check_leaves_old_db_untouched()      // inject a mismatch (test hook: internal static Func<string,string>? VerifyHook) → throws "Conversion check failed"; State row 1 unchanged; tables empty
[Fact] Second_start_converts_nothing()             // InitializeAsync twice → one backup file, same rev, no re-seed
[Fact] Mixed_state_refuses_to_start()              // converted DB + INSERT State row 1 → throws, message contains "both"
[Fact] Missing_archive_row_stays_lazy()            // old DB with only row 1 → no StoreMeta rows after convert; first GetArchiveAsync makes the baseline
[Fact] Fresh_db_is_seeded_into_tables()            // new file → Staff row count == seed staff count; State empty
```

- [ ] **Step 2: Run** `--filter "FullyQualifiedName~ConversionTests"` → FAIL.
- [ ] **Step 3: Implement** `InitializeAsync` rules; swap DI; delete the old repository.
- [ ] **Step 4: Edit the two existing tests.** `RepositoryTests`: `Repo()` → `TablesScheduleRepository`; `Fresh()` → `InitializeAsync`; line 40 → `Assert.Equal(seed staff count, db.Set<StaffRow>().Count())`; line 68 → `StoreMeta` has key `"archive"` and 1 `ArchiveSnapshotRow`; line 78 → `StoreMeta` has key `"audit"` and 0 `AuditEntryRow`. `AdminStateTests`: build `s` from `SeedData.Load()` with the two bad values, `OldFormatDb.Create(path, s.ToJsonString())`, `new LeganFactory(path)`, `f.AdminAsync()`; every assertion after the planting block unchanged.
- [ ] **Step 5: Run** the full suite → all 278 + new tests green; `LegacyDbTests` (both) and `RepositoryTests.Legacy_db_reads_as_the_old_build_returned_it` **pass, not skip** (needs local `legacy.db`).
- [ ] **Step 6: Commit** `feat(db): one-time conversion and switch to real tables`.

---

### Task 5: End-to-end check and docs

**Files:**
- Modify: `CLAUDE.md:34` (Infrastructure line: tables + migrations + `InitializeAsync`)
- Modify: `README-AR.md` (one line near line 88: first start after the update converts and leaves `legan.db.bak-v1`)
- Modify (outside repo): scratchpad `legan-deploy-guide.html` → re-export `D:\New_Downloads\LEGAN Deploy Guide.pdf` (one line in the update section, same as README)

- [ ] **Step 1: Publish check.** `dotnet publish backend/Legan.Api -c Release -o <scratchpad>/pub` (local folder only — no server) → no `Microsoft.EntityFrameworkCore.Design.dll` and no `dotnet-ef` in `<scratchpad>/pub`.
- [ ] **Step 2: Converted-DB run.** Copy `legacy.db` to the scratchpad, run the API on it (`ConnectionStrings__Legan`, port 5190), confirm the `.bak-v1` file appears and `/api/admin/state` answers. Then run `backend/perf/e2e-substitutes.playwright.js` against a **fresh** scratch DB → `ALL OK`. Stop the server.
- [ ] **Step 3: Docs** — the three edits above.
- [ ] **Step 4: Commit** `docs: real tables in CLAUDE.md and README` (PDF is outside the repo).
