# Execution ledger — plan: docs/superpowers/plans/2026-12-01-clean-architecture-skeleton.md

Spec: docs/superpowers/specs/2026-11-30-clean-architecture-skeleton-design.md (reachable)
Setup: Ruling: work on branch `refactor/clean-architecture` in the main checkout, not a separate worktree — the .bat launchers and N: drive paths stay simple; user owns merge — cost if wrong: none (branch isolates main).

## Pre-flight
- T1→T2..5,15: LeganFactory/Client/AdminAsync/JsonAssert/SeedData — consumed as declared. OK.
- T5→T10,T15: LegacyScenario + FixtureDir + legacy.db — T10 repo test and T15 read the same paths. OK.
- T7→T8,T9,T10..14: entity names/types. T8 needs Room.Days/Settings.Site/DeptOrder as JsonElement — declared in T7. OK.
- T8→T9: ResetNote added to StateConstants (T8 file) by T9 — plan says so. OK.
- T9→T11,T13,T14: RequestRules.Build(RequestDraft,…) — T11 SubmitRequest takes RequestInput (Contracts, T11). Ruling: Application maps RequestInput→RequestDraft in the use case — Domain must not reference Application — cost if wrong: none.
- T10→T11..14: Result<T>/Failure, ports. T11 consumes HttpHelpers.ToHttp(Failure) produced in T11 itself. OK.
- T4 shapeCase rows → T13 relaxes them. OK.
Task 1: Ruling: xunit.v3 4.x on the .NET 10 SDK refuses VSTest; added backend/global.json pinning SDK 8.0.x (rollForward latestFeature) — matches the ".NET 8 SDK required" rule — cost if wrong: a machine with only SDK 10 must install SDK 8 (already required by README).
Task 1: Ruling: DisableTestParallelization attribute is obsolete in xunit v4 → xunit.runner.json parallelizeTestCollections=false — same effect — none.
Task 1: Ruling: HttpClient reformats Cache-Control ("public, max-age=…"); asset header compared with spaces removed — server value unchanged — none.
Task 1: complete (commits 2dd9d84..eaea7a7, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:     2, Skipped:     0, Total:     2, Duration: 1 s - Legan.Tests.dll (net8.0))
Task 2: complete (commits eaea7a7..350fa1c, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:    19, Skipped:     0, Total:    19, Duration: 6 s - Legan.Tests.dll (net8.0))
Task 3: complete (commits 350fa1c..d399788, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:    32, Skipped:     0, Total:    32, Duration: 13 s - Legan.Tests.dll (net8.0))
Task 4: Ruling: `rooms[].days = "x"` is NOT a shapeCase (plan listed it as one) — Task 7 types Room.Days as JsonElement, so the exact message "Invalid room days" stays cheap — cost if wrong: none (stricter test).
Task 4: complete (commits d399788..2ec8c48, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:    95, Skipped:     0, Total:    95, Duration: 1 m 12 s - Legan.Tests.dll (net8.0))
Task 5: complete (commits 2ec8c48..ea135ed, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:    95, Skipped:     1, Total:    96, Duration: 1 m 9 s - Legan.Tests.dll (net8.0))
Checkpoint A: Ruling: report PDF built from HTML with Edge headless instead of reportlab — Python is not installed; same content/layout rules — cost if wrong: none.
Checkpoint A: Ruling: SQLitePCLRaw 2.1.6 High advisory recorded as a recommendation, NOT patched in Project 1 — spec forbids changes beyond the refactor; raised to the user — cost if wrong: vulnerable native lib stays until the user approves the bump.
Checkpoint A: complete — baseline bench p50 schedule 16.18 / me 7.89 / state GET 11.37 / PUT 62.00 / audit 1.40 ms; Lighthouse mobile 77, desktop 98.
Task 6: Ruling: ArchitectureTests also checks the declared <ProjectReference>/<PackageReference> lists in each csproj — compiled-assembly refs only show types actually used, so empty projects would pass vacuously — cost if wrong: none (stricter).
Task 6: complete (commits 9ceea78..c6d3255, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:    96, Skipped:     1, Total:    97, Duration: 1 m 10 s - Legan.Tests.dll (net8.0))
Task 7: complete (commits c6d3255..b551c6a, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   109, Skipped:     1, Total:   110, Duration: 1 m 11 s - Legan.Tests.dll (net8.0))
Task 8: Ruling: added Domain/Schedule/DateText.cs (IsDate/IsTime/DayNumber) — plan named no home for the date helpers; RequestRules (Task 9) reuses it — cost if wrong: none.
Task 8: complete (commits b551c6a..8bba90c, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   149, Skipped:     1, Total:   150, Duration: 1 m 4 s - Legan.Tests.dll (net8.0))
Task 9: Ruling: AssignmentDiff.Compare returns a record AuditChange(Kind, Text, Added, Removed) instead of a nullable tuple — same fields, clearer at call sites (Task 13) — cost if wrong: none.
Task 9: complete (commits 8bba90c..e567e6b, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   180, Skipped:     1, Total:   181, Duration: 1 m 3 s - Legan.Tests.dll (net8.0))
Task 10: Ruling: Infrastructure references Microsoft.Extensions.Configuration.Abstractions 8.0.0 to resolve ConnectionStrings:Legan at runtime — needed by AddLeganInfrastructure — cost if wrong: none.
Task 10: complete (commits e567e6b..9626092, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   193, Skipped:     1, Total:   194, Duration: 1 m 12 s - Legan.Tests.dll (net8.0))
Task 11: Ruling: removed Program.cs local helpers IsLocal/SameOrigin/UserName/Ip/Today now (plan: Task 14) and use 'using static HttpHelpers' — top-level local functions shadow same-named members across the project (CS8801) — cost if wrong: none.
Task 11: complete (commits 9626092..b41370e, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   193, Skipped:     1, Total:   194, Duration: 1 m 8 s - Legan.Tests.dll (net8.0))
Task 12: Ruling: the seven account use cases live in one file Application/Admin/AdminAccounts.cs (plan: one per file) — each is a few lines and they share AccountRules; classes stay separate and individually registered — cost if wrong: a file split later.
Task 12: complete (commits b41370e..813148f, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   193, Skipped:     1, Total:   194, Duration: 1 m 15 s - Legan.Tests.dll (net8.0))
Task 13: Ruling: GetAdminState/SaveAdminState/ResetState share one file Application/Admin/AdminState.cs — same reason as Task 12 — cost if wrong: a file split later.
Task 13: complete (commits 813148f..2246bb2, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   193, Skipped:     1, Total:   194, Duration: 1 m 13 s - Legan.Tests.dll (net8.0))
Task 14: Ruling: removed Legan.Api's direct Microsoft.EntityFrameworkCore.Sqlite reference — Program.cs no longer uses EF; it comes transitively via Infrastructure (same 8.0.11) — cost if wrong: none.
Task 14: complete (commits 2246bb2..1fd2e19, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   193, Skipped:     1, Total:   194, Duration: 1 m 10 s - Legan.Tests.dll (net8.0))
Task 15: Ruling: manual check ran against a fresh DB via ConnectionStrings__Legan instead of deleting backend/Legan.Api/legan.db — that file is the user's (dated 2026-11-28); never delete without asking — cost if wrong: none.
Task 15: Ruling: manual check done as an HTTP smoke run on real Kestrel (20 static files 200, login, users, submit/track/approve request, portal, archive, audit, reset, logout) + Lighthouse page load; a human click-through of every admin tab is left to the user — no browser automation set up here — cost if wrong: a UI-only regression would surface at the user's check (frontend files are unchanged).
Task 15: Ruling: LegacyDbTests passed on first run (it proves Tasks 10–14); validity shown by a mutation check (one changed value in expected/state.json → FAIL, restored) — cost if wrong: none.
Task 15: complete (commits 1fd2e19..e16ac1a, tests: dotnet test backend/Legan.sln → Passed!  - Failed:     0, Passed:   197, Skipped:     1, Total:   198, Duration: 1 m 17 s - Legan.Tests.dll (net8.0))
Checkpoint B: first after-run over budget (GET state 176%, me 133%). Ruling: fixed inside the new code without behaviour change — read stored text straight into entities (one parse), single-pass writes, byte-equality fast path in AssignmentDiff, lazy NullKeys, shared small JsonElements, GET state serialised with ASP.NET's response encoder — cost if wrong: none (197 tests green).
Checkpoint B: Ruling: budget judged on a same-session A/B (old build from tag pre-refactor on :5191 vs new on :5190, alternating) instead of the morning baseline — run-to-run noise was up to 30% — cost if wrong: none; both numbers are in the report.
Checkpoint B: found + fixed a byte-level difference the value-based tests missed: GET /api/admin/state escaped Arabic as \uXXXX (old: raw UTF-8, 26% smaller). Test Get_state_writes_arabic_unescaped RED→GREEN.
Checkpoint B: complete — A/B p50 new/old: schedule 85%, me 88%, state GET 117%, PUT 83%, audit 96%; public schedule byte-identical; Lighthouse mobile 81 / desktop 97; no OK→FIX regressions.
Final review: fresh reviewer (opus) on 2dd9d84..aa0d601 — verdict "With fixes"; 0 Critical, 2 Important, 6 Minor.
Final: fixed #1 (value the old server stored in an unchecked field — relax "yes", hours "", weekdays ["x"], title {} … — made PUT 400 and a stored legan.db unloadable/500 everywhere) — LeganJson.ReadTolerant keeps such values raw in Extra (written back unchanged; a value set later wins); used for stored documents and PUT; validator reads kept raw values where the old code checked them (subjects, busy weekdays/dates) — TolerantReadTests + Put_accepts_values_the_old_server_accepted (12 cases) + Stored_unvalidated_values_do_not_break_the_app RED→GREEN, suite 217/217 (+1 skipped generator).
Final: fixed #2 (factor/hours "NaN" → 500) — LenientDoubleConverter rejects non-finite numbers; factor "NaN" → 400 invalid, hours "NaN" kept raw → 200 as before — Non_finite_numbers_are_not_read_as_numbers + Put_malformed_payloads_never_500(factornan) RED→GREEN, suite 217/217.
Final: minor (deferred): rev " 5"/"05" now accepted (old 409 by exact text compare); rev "abc"/true/5.0 → 409 as before thanks to tolerant read.
Final: minor (deferred): LeganJson.JsonText writes objects/arrays compact where old S() was indented (room/cls/note objects only; frontend never sends them).
Final: minor (deferred): SharedScalarElementConverter checks ConcurrentDictionary.Count on every miss once full — use a flag.
Final: minor (deferred): legacy-DB tests skip on a fresh clone (legacy.db gitignored by spec) — commit it under an exception or fail when CI=1.
Final: minor (deferred): global.json requires an 8.0.x SDK — machines with only SDK 9/10 must install SDK 8 (README already says so).
Final: minor (deferred): AdminStateEndpoints caches response options in a static field (first host's encoder).
Final: minor (deferred): a validated string field sent as an object (e.g. staff id {}) is kept raw and then fails validation as empty; the old server accepted it if its indented text was short — unrealistic input.
Final: Ruling: value types normalised on save — spec call #1 allows — cost if wrong: none.
Final: Ruling: shape-error payloads say "Invalid data" / a nearby message instead of the exact old one — spec call #2 allows; ReadTolerant now restores the old message in most cases — cost if wrong: a different error text on hand-made payloads.
Final: Ruling: key order in GET state, stored rows and archive items changed (modelled fields first) — values equal, JSON consumers unaffected — cost if wrong: none.
Final: Ruling: concurrent first GET of /archive or /audit may both insert row 2/3; users endpoints not under the write gate — same as the old code — cost if wrong: unchanged risk.
Final: Ruling: duplicate nested keys (old 500 → new 200) and seed reset with missing settings (old 500 → works) — improvements, not regressions — cost if wrong: none.
Final: Ruling: SQLitePCLRaw High advisory not patched in Project 1 — outside the refactor; raised to the owner — cost if wrong: vulnerable native lib until approved.
