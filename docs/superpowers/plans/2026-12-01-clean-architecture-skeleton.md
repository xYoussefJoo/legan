# LEGAN Clean Architecture Skeleton Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split LEGAN's single-file back-end (`backend/Legan.Api/Program.cs`) into Domain / Application / Infrastructure / Api projects with typed entities, with no change in behaviour.

**Architecture:** First pin today's behaviour with characterisation tests and a legacy database fixture built by the old code. Then add typed Domain entities that round-trip unknown fields, a JSON-row repository behind Application ports, and move endpoints area by area (strangler style), keeping every characterisation test green after each task.

**Tech Stack:** .NET 8, ASP.NET Core Minimal API, EF Core SQLite 8.0.11, System.Text.Json, xUnit v3 + Microsoft.AspNetCore.Mvc.Testing 8.0.x.

**Spec:** `docs/superpowers/specs/2026-11-30-clean-architecture-skeleton-design.md`

## Global Constraints

- No change to any route, HTTP status code, response JSON shape, error `code` or error message (anti-goal). Exception allowed by spec call #2: payloads that cannot deserialise into typed entities → `400 { error, code: "invalid" }`, never 500.
- Unmodelled fields must round-trip unchanged; a field that was absent stays absent; `null` stays `null`; modelled value types may be normalised (`"1"` → `1`).
- `wwwroot`, `seed.json`, `legan.db` stay in `backend/Legan.Api`; `wwwroot` is not edited.
- DB: same `State` (Id, Json) and `Users` tables, row ids 1/2/3, `EnsureCreated`, no migrations.
- No MediatR, AutoMapper, FluentValidation or similar. Test-only packages: `xunit.v3`, `xunit.runner.visualstudio`, `Microsoft.NET.Test.Sdk`, `Microsoft.AspNetCore.Mvc.Testing` 8.0.x.
- Security preserved exactly: cookie `legan_admin` (HttpOnly, SameSite Strict, SameAsRequest, 10 h sliding), PBKDF2-SHA256 210000 iterations, 16-byte salt, 32-byte hash, format `base64(salt):base64(hash)`; login lockout 5 / 10 min; code/track lockout 10 / 10 min; `SameOrigin` on every write; dean-only actions; localhost-or-`LEGAN_SETUP_TOKEN` setup; security headers + CSP; static cache headers; response compression.
- One global write lock; optimistic concurrency on `rev` unchanged.
- Global HTTP JSON options are **not** changed (anonymous responses such as `/api/admin/session` must still emit `"username": null`). Entity (de)serialisation uses its own `LeganJson.Options`.
- Code, identifiers, comments and API messages in English; Arabic only where today's code already has it (audit notes, default dean name).
- Commits: the user's rule is **no `Co-Authored-By` / AI attribution lines**.
- Build with `dotnet build backend/Legan.sln`; test with `dotnet test backend/Legan.sln`.

## Review Focus

1. **Arabic text and the `settings.site` 400,000 limit.** Today the limit is measured on `JsonNode.ToJsonString()`, which escapes each Arabic char as `\uXXXX` (6 chars). A site with 70,000 Arabic chars must still be rejected with `"Site texts too long"`. → test in Task 8.
2. **Hand-crafted malformed PUT payloads** (a staff element that is a number, `rooms[].days` as a string, `factor: "abc"`) → `400` with `code: "invalid"`, never 500. → test in Task 4 (pinned on the old code, must stay green after Task 13).
3. **Two admins saving at once** (two tabs, same `rev`) → exactly one `200`, one `409 conflict`, also while old and new endpoints coexist. → tests in Task 4 and Task 13.
4. **Explicit `null` vs missing** (`assignments[].room: null` for heads/reserves, missing `room` on hand-made rows) survive a load/save cycle exactly. → test in Task 7.
5. **`rev` sent as a string** (`"rev": "3"`) is accepted exactly as today. → test in Task 4.

---

## File Structure

```
backend/
  Legan.sln                                  (new, classic .sln format)
  Legan.Domain/
    Serialization/JsonEntity.cs              base class: extension bag + explicit-null tracking
    Serialization/LeganJson.cs               Options, Read<T>, ToNode, JsonText
    Serialization/LenientConverters.cs       string / int / double / bool readers
    Schedule/ScheduleState.cs                aggregate + Staff, Room, Session, SessionRoom, Assignment,
                                             BusyBlock, Subject, ScheduleSettings (one file per type)
    Schedule/ScheduleValidator.cs            port of ValidateState
    Schedule/StateConstants.cs               Roles, RequestKinds, UserRoles, ResetScopes
    Requests/AbsenceRequest.cs, RequestDraft.cs, RequestRules.cs
    History/ArchiveStore.cs, ArchiveSnapshot.cs, Snapshotter.cs
    History/AuditStore.cs, AuditEntry.cs, AuditLog.cs, AssignmentDiff.cs
    Users/AdminUser.cs
  Legan.Application/
    Abstractions/*.cs                        ports (one interface per file)
    Common/Failure.cs, Result.cs
    Contracts/Inputs.cs                      today's input records, same names and properties
    Public/*.cs  Admin/*.cs                  one use case class per file
    DependencyInjection.cs                   AddLeganApplication()
  Legan.Infrastructure/
    Persistence/AppDb.cs, StateRow.cs
    Persistence/JsonRowScheduleRepository.cs, UserRepository.cs
    Security/Pbkdf2PasswordHasher.cs, InMemoryAttemptLimiter.cs
    Time/SystemClock.cs  Seed/FileSeedSource.cs  Concurrency/WriteGate.cs
    DependencyInjection.cs                   AddLeganInfrastructure(contentRoot)
  Legan.Api/
    Program.cs                               composition + middleware + MapXxx calls only (at the end)
    Http/HttpHelpers.cs                      SameOrigin, IsLocal, Ip, UserName, ToHttp(Failure)
    Endpoints/PublicEndpoints.cs, AdminAuthEndpoints.cs, AdminStateEndpoints.cs,
              AdminRequestEndpoints.cs, ArchiveAuditEndpoints.cs
  Legan.Tests/
    Support/LeganFactory.cs, FakeIpStartupFilter.cs, JsonAssert.cs
    Characterisation/*.cs                    HTTP-level behaviour pins
    Legacy/LegacyFixtureGenerator.cs, LegacyDbTests.cs, Fixtures/legacy/expected/*.json
    Domain/*.cs  Infrastructure/*.cs  ArchitectureTests.cs
    Fixtures/all-fields.json
```

---

## Phase A — Pin today's behaviour (old code, nothing moves)

### Task 1: Solution, test project and test host

**Files:**
- Create: `backend/Legan.sln`, `backend/Legan.Tests/Legan.Tests.csproj`, `backend/Legan.Tests/Support/LeganFactory.cs`, `backend/Legan.Tests/Support/FakeIpStartupFilter.cs`, `backend/Legan.Tests/Support/JsonAssert.cs`, `backend/Legan.Tests/Characterisation/SmokeTests.cs`
- Modify: `backend/Legan.Api/Program.cs:17` (connection string hook), end of file (`public partial class Program;`)
- Modify: `Check-Build.bat` (build `..\Legan.sln`)

**Interfaces:**
- Produces:
  - `LeganFactory(string? sourceDb = null) : WebApplicationFactory<Program>` — each instance uses its own temp DB file (copied from `sourceDb` when given); `string DbPath`.
  - `HttpClient LeganFactory.Client(string ip = "127.0.0.1")` — cookie-handling client sending header `X-Test-Ip`.
  - `Task<HttpClient> LeganFactory.AdminAsync(string role = "dean")` — runs setup for dean `dean` / `dean-pass-123` if needed, creates coordinator `coord` / `coord-pass-123` if needed, logs in as `role`, returns the client.
  - `JsonAssert.Mask(JsonNode node, params string[] keys) : JsonNode` — deep copy with those keys' values replaced by `"*"`; `JsonAssert.Equal(JsonNode expected, JsonNode actual)` uses `JsonNode.DeepEquals` and prints both on failure; `Task<JsonNode> ReadJson(this HttpResponseMessage)`.
  - `SeedData` static helper: `JsonObject Load()` reading `backend/Legan.Api/seed.json`.

- [ ] **Step 1:** `cd backend` → `dotnet new sln -n Legan --format sln` (classic `.sln`, so `WebApplicationFactory` finds the solution) → add `Legan.Api`. Create `Legan.Tests` (net8.0, `<OutputType>Exe</OutputType>` as xUnit v3 requires) with the four test packages, reference `Legan.Api`, add to sln. Add `[assembly: CollectionBehavior(DisableTestParallelization = true)]` (one test touches the process-wide `LEGAN_SETUP_TOKEN`).
- [ ] **Step 2: Write the failing smoke tests:** `Public_schedule_returns_seed_sessions`: GET `/api/public/schedule` → 200, `sessions.Count == 91`, `assignments.Count == 1453`. `Security_and_cache_headers`: GET `/` has `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` and the exact CSP string of `Program.cs:43-46`, plus `Cache-Control: no-cache`; GET `/assets/mark.svg` has `Cache-Control: public,max-age=604800`; GET `/api/public/schedule` with `Accept-Encoding: gzip` (client with automatic decompression off) has `Content-Encoding` set.
- [ ] **Step 3: Run** `dotnet test backend/Legan.sln` → FAIL (`Program` inaccessible / no factory).
- [ ] **Step 4: Implement.** In `Program.cs` change line 17 to resolve the connection string at runtime: `AddDbContext<AppDb>((sp, o) => o.UseSqlite(sp.GetRequiredService<IConfiguration>().GetConnectionString("Legan") ?? "Data Source=legan.db"))`, and add `public partial class Program;` at the end. `LeganFactory.ConfigureWebHost` sets `ConnectionStrings:Legan` to its temp file and registers `FakeIpStartupFilter` (an `IStartupFilter` that sets `Connection.RemoteIpAddress` from `X-Test-Ip`; no header = leave as is). Dispose deletes the temp DB (call `SqliteConnection.ClearAllPools()` first).
- [ ] **Step 5: Run** → PASS. Run `Check-Build.bat` (now `dotnet build ..\Legan.sln`) → `BUILD SUCCEEDED`.
- [ ] **Step 6: Commit** `test: add solution, test host and smoke test`.

### Task 2: Characterise the public API

**Files:** Create `backend/Legan.Tests/Characterisation/PublicApiTests.cs`
**Interfaces:** Consumes `LeganFactory`, `JsonAssert`, `SeedData` (Task 1).

Write these tests; each must pass against the old code (they describe today, so "red" here means a wrong expectation — fix the test, not the code).

| Test | Request | Expected |
|---|---|---|
| `Schedule_projection_shape` | GET `/api/public/schedule` | settings keys exactly `title, faculty, publicNames, site, deptOrder`; each session keys exactly `id,date,start,end,grade,subject,place,professor,rooms`; assignment keys exactly `sessionId,role,room,cls,name,title` |
| `Schedule_never_leaks_private_fields` | same | body text contains no seed staff `phone` (non-empty) and no staff `code` |
| `Schedule_hides_names_when_publicNames_false` | admin PUT with `settings.publicNames=false`, then GET | `assignments` empty, `settings.publicNames == false` |
| `Me_unknown_code_404` | POST `/api/public/me` `{code:"000000"}` | 404 `{error:"Unknown code",code:"badcode"}` |
| `Me_returns_member_view` | code of first seed staff with assignments | 200, keys `staff{name,title}, assignments, team, requests, today`; `today` matches `^\d{4}-\d{2}-\d{2}$`; every `team` item for own rows has `me: true` |
| `Me_inactive_staff_is_unknown` | PUT staff `active:false`, then `/me` with their code | 404 `badcode` |
| `Code_lockout_after_10_failures` | 10 × bad `/me` from IP `10.0.0.9`, then valid code from same IP | 11th → 429 `{error:"Too many attempts",code:"locked"}`; same valid code from `10.0.0.10` → 200 |
| `Track_unknown_404` | POST `/api/public/track` `{code:"abc"}` | 404 `{error:"Unknown tracking code",code:"badtrack"}` |
| `Submit_and_track_request` | POST `/api/public/requests` valid range request, then `/track` with returned `track` | 200 `{id:"RQ-0001", track}` (track matches `^[A-HJ-NP-Z2-9]{8}$`); track → `status:"pending"`, `staffName` = first word of staff name, keys = PublicRequest keys + `staffName` |
| `Submit_validation_messages` (theory) | kind `x` / weekday `7` / 61 dates / range > 120 days / `start 10:00 end 09:00` / reason `"ab"` | 400 `code:"invalid"` with `"Invalid request type"`, `"Invalid weekdays"`, `"Invalid dates"`, `"Period is too long"`, `"Invalid time range"`, `"Reason is required"` |
| `Submit_eleventh_pending_is_rejected` | 11 valid requests same code | 11th → 429 `{error:"Too many pending requests",code:"toomany"}` |
| `Submit_cross_origin_403` | header `Origin: http://evil.test` | 403, empty body |

- [ ] **Step 1:** Write the tests above.
- [ ] **Step 2: Run** `dotnet test backend/Legan.sln --filter PublicApiTests` → all PASS on old code.
- [ ] **Step 3: Commit** `test: characterise public API`.

### Task 3: Characterise admin session, setup, login and users

**Files:** Create `backend/Legan.Tests/Characterisation/AdminAuthTests.cs`

| Test | Expected |
|---|---|
| `Session_anonymous` | GET `/api/admin/session` → `{authenticated:false, username:null, name:"", role:null}` |
| `NeedsSetup_before_and_after` | `{needed:true, requiresToken:false}` from 127.0.0.1; `requiresToken:true` from 10.1.1.1; `needed:false` after setup |
| `Setup_from_remote_without_token_403` / `Setup_with_token_header_ok` | 10.1.1.1 → 403; with env `LEGAN_SETUP_TOKEN=t0k` and header `X-Setup-Token: t0k` → 200 `{ok:true}` (reset env in `finally`) |
| `Setup_twice_409` | 409 `{error:"Already configured",code:"configured"}` |
| `Setup_validation` | username `"A!"` → 400 `username` `"Invalid username"`; password 9 chars → 400 `weak` `"Password must have 10+ characters"`; empty name → user name `العميد` (seen in `/api/admin/users`) |
| `Login_bad_then_lockout` | wrong password → 401 `{error:"Wrong username or password",code:"badpass"}`; 6th try from same IP → 429 `{error:"Too many attempts. Try again later.",code:"locked"}` |
| `Login_sets_cookie_and_session` | `Set-Cookie` has `legan_admin`, `httponly`, `samesite=strict`; session → `authenticated:true, username:"dean", role:"dean"` |
| `Unauthenticated_admin_401` | GET `/api/admin/state` without login → 401 |
| `Password_change` | wrong current → 400 `{error:"Wrong password",code:"badpass"}`; short next → 400 `weak`; valid → 200 and the new password logs in |
| `Users_crud_and_rules` | coordinator POST `/api/admin/users` → 403; dean creates → 200; same username → 409 `exists`; role `"x"` → 400 `role`; name empty → 400 `name`; GET users → array of `{id,username,name,role}`; delete self → 400 `self`; delete unknown id → 404; deleting the only dean (from a second dean then removing back) → 400 `lastdean` |
| `Logout` | POST `/api/admin/logout` → 200; session → `authenticated:false` |

- [ ] **Step 1:** Write the tests. **Step 2:** `--filter AdminAuthTests` → PASS on old code. **Step 3:** Commit `test: characterise admin auth and users`.

### Task 4: Characterise admin state, reset, requests, archive and audit

**Files:** Create `backend/Legan.Tests/Characterisation/AdminStateTests.cs`, `AdminRequestsTests.cs`, `ArchiveAuditTests.cs`

**AdminStateTests**
- `Get_state_equals_seed`: GET `/api/admin/state` equals `seed.json` by value.
- `Put_roundtrip_increments_rev`: PUT the GET result → 200 `{rev:2}`; GET → `rev 2`, `updatedBy:"dean"`, `updatedAt` ISO-8601; all sections unchanged.
- `Put_rev_as_string_accepted` (Review Focus 5): `"rev":"1"` → 200 `{rev:2}`.
- `Put_stale_rev_409`: → 409 `{error:"The schedule was changed by someone else. Reload and try again.",code:"conflict",rev:1}`.
- `Put_parallel_same_rev` (Review Focus 3): two PUTs with `rev:1` via `Task.WhenAll` → one 200, one 409.
- `Put_only_allow_listed_keys`: PUT with `requests: []`, `rev`, extra top-level `"hack":1` → stored `requests` unchanged, no `hack` key; PUT without `subjects` keeps stored subjects.
- `Put_validation_messages` (theory, one mutation of the seed each): every `return "…"` in `ValidateState` (`Program.cs:92-170`) — `Missing sections`, `Too much data`, `Invalid staff`, `Invalid or duplicate staff id`, `Invalid staff name: <id>`, `Invalid or duplicate access code: <name>`, `Staff field too long: <name>`, `Load factor must be 0.1–3: <name>`, `Invalid session`, `Invalid or duplicate session id`, `Invalid session date/time: <subject>`, `Session field too long`, `Session rooms missing`, `Invalid session room`, `Invalid head/reserve count`, `Unknown professor`, `Invalid assignment`, `Too many subjects`, `Invalid or duplicate subject id`, `Invalid subject name`, `Subject field too long: <name>`, `Unknown professor for subject: <name>`, `Invalid subjects`, `Invalid busy block`, `Busy block needs a date or weekdays`, `Invalid busy date`, `Invalid busy time`, `Invalid room`, `Invalid room days`, `Invalid max gap`, `Invalid max sessions per day`, `Settings text too long`, `Invalid department order`, `Site texts too long` → 400 `{error, code:"invalid"}`. Mark the rows whose trigger is a *malformed shape* (`Invalid staff` via a number element, `Invalid subjects` via an object, `Invalid room days` via a string, `Site texts too long` via a string site) with `shapeCase: true`; Task 13 relaxes only those to "400 + code invalid". (Use `factor: 5` for the load-factor row, so it stays a typed case.)
- `Put_malformed_payloads_never_500` (Review Focus 2): `staff:[5]`, `rooms:[{"name":"A","days":"x"}]`, `staff[0].factor:"abc"`, `sessions:{}` → each 400 with `code:"invalid"` (assert status and code only).
- `Put_writes_audit_entry`: PUT that removes one assignment with `note:"n"` → audit top entry `kind:"assign"`, `note` starts with `"n"`, `removedCount:1`, removed row keys `name,role,room,cls,date,start,end,subject`; PUT changing only a staff title with no note → `kind:"data"`, note `"تعديل البيانات · تغيّر: الأعضاء"`; identical PUT → no new audit entry.
- `Reset_scopes` (theory over `assignments/schedule/all/fresh/seed`): emptied sections exactly as `Program.cs:487-492`; `seed` restores seed data but keeps current `settings`; response `{rev}`; audit note per scope as `Program.cs:494`.
- `Reset_invalid_scope_400_even_for_coordinator`: coordinator, scope `x` → 400 `{error:"Invalid scope",code:"invalid"}`; coordinator `all` → 403; coordinator `schedule` → 200.

**AdminRequestsTests**
- `Pending_summary`: `{pending:0, latest:""}`; after one staff request → `{pending:1, latest:"RQ-0001"}`.
- `Admin_records_approved_request`: POST `/api/admin/requests` → 200 `{id}`; stored request `status:"approved"`, `by:"admin"`, `createdBy`/`decidedBy` = `"dean"`, note trimmed to 500; unknown staff → 400 `{error:"Unknown staff member",code:"invalid"}`.
- `Decide_rules`: status `x` → 400 `"Invalid decision"`; `rejected` without note → 400 `{error:"A note is required when rejecting",code:"note"}`; unknown id → 404; approve → 200 and audit `kind:"request"` note starts `"موافقة على طلب RQ-0001 — "`; back to `pending` clears `decidedBy`/`decidedAt`.

**ArchiveAuditTests**
- `Archive_starts_with_baseline`: GET `/api/admin/archive` → one item, `baseline:true`, `name:"الجدول اليدوي الأصلي (شيت Excel)"`, `sessions:91`, `assignments:1453`.
- `Archive_create_get_delete`: POST `{name:"v1"}` → 200 summary keys `id,name,note,at,by,title,faculty,baseline,sessions,assignments`; GET by id → full snapshot whose assignment `room`/`cls` are strings; coordinator DELETE → 403; dean DELETE → 200; unknown → 404.
- `Archive_validation`: empty name → 400 `"Invalid name"`; after reset `assignments` → 400 `{error:"Nothing to archive",code:"empty"}`.
- `Archive_cap_40_keeps_baseline`: 41 creates → 40 items, baseline still present.
- `Audit_paging`: `skip=-5&take=999` → treated as `skip 0`, `take 200`; response `{total, items}`.

- [ ] **Step 1:** Write the tests (mask `id`, `at`, `created`, `updatedAt`, `decidedAt`, `track` where compared as whole documents).
- [ ] **Step 2: Run** `dotnet test backend/Legan.sln` → all PASS on old code.
- [ ] **Step 3: Commit** `test: characterise admin state, requests, archive and audit`.

### Task 5: Legacy database fixture (built by the old code)

**Files:**
- Create: `backend/Legan.Tests/Legacy/LegacyFixtureGenerator.cs`, `backend/Legan.Tests/Legacy/LegacyScenario.cs`, `backend/Legan.Tests/Legacy/Fixtures/legacy/expected/{state,archive,archive-items,audit}.json`
- Modify: `.gitignore` (already ignores `*.db`; confirm `Legacy/Fixtures/legacy/legacy.db` is ignored)

**Interfaces:**
- Produces: `LegacyScenario.DeanUser="dean"`, `DeanPassword="dean-pass-123"`, `CoordUser="coord"`, `CoordPassword="coord-pass-123"`; `LegacyScenario.FixtureDir` (absolute path to `Legacy/Fixtures/legacy` in the source tree); `legacy.db` + four expected JSON files in it.

- [ ] **Step 1: Write `Generate_legacy_fixture`**, which runs only when env `LEGAN_GEN_FIXTURE=1` (`Assert.SkipUnless`). Through HTTP on the **old** build it: sets up the dean, creates the coordinator; resets scope `assignments` once; PUTs an edited state containing staff edits (title, `factor: 1.5`, one `active:false`), one changed session, manual assignments (`locked:true, source:"manual"`, head with `room:null, cls:null`), two busy blocks (one weekly, one with `dates`), subjects with `dept/type/hours`, and the extra frontend fields `settings.site` (object with Arabic text), `settings.deptOrder`, `settings.codeHistory`, `settings.tt`, `settings.examRound`, `rooms[].days`, `sessions[].round/term/examType`; submits three staff requests, approves one, rejects one (with note), leaves one pending; records one admin request; archives once (`"v-legacy"`). Then it saves GET `/api/admin/state`, `/api/admin/archive`, every `/api/admin/archive/{id}` (as one array), and `/api/admin/audit?take=200` into `expected/*.json`, and copies the factory's DB to `FixtureDir/legacy.db` (after `ClearAllPools`).
- [ ] **Step 2: Run** `$env:LEGAN_GEN_FIXTURE=1; dotnet test backend/Legan.sln --filter Generate_legacy_fixture` → PASS; `legacy.db` and the four JSON files exist; `git status` shows the JSON files but not `legacy.db`.
- [ ] **Step 3: Commit** `test: generate legacy DB fixture with the pre-refactor build`, then `git tag pre-refactor` (anyone can regenerate the fixture by checking out this tag).

### Checkpoint A: Baseline health and performance (old code)

Uses the owner's skills `anthropic-skills:performance-security-health` and `anthropic-skills:performance-peak` (steps 1–2 only: discover + measure). **Nothing is changed or "fixed" here**: Project 1 forbids behaviour changes, so every finding becomes a recommendation for after Project 1.

**Files:** Create `backend/perf/bench.mjs` (Node 18+ `fetch`, no packages), `docs/reports/baseline/` (report PDF + `bench.json`)

- [ ] **Step 1:** Start the old build on a fresh copy of the DB (`dotnet run --urls http://localhost:5190`), create the dean.
- [ ] **Step 2: `bench.mjs`** — for each endpoint: 20 warm-up calls, then 5 runs × 200 sequential calls; record p50/p95/p99 (ms) per run and report the median run. Endpoints: GET `/api/public/schedule`, POST `/api/public/me` (valid seed code; use a fresh IP-less run so lockout is not hit), GET `/api/admin/state`, PUT `/api/admin/state` (round-trip of the GET body with the current `rev`), GET `/api/admin/audit`. Output `bench.json`.
- [ ] **Step 3:** Run `performance-security-health` against `http://localhost:5190` + the source (headers via `curl -sI`, `dotnet list package --vulnerable`, Lighthouse only if it runs locally; passive checks only). Save the PDF as `docs/reports/baseline/legan-performance-security-report.pdf`.
- [ ] **Step 4:** Commit `docs: baseline performance and security report`.

---

## Phase B — Build the layers

### Task 6: Projects and the dependency rule

**Files:** Create `backend/Legan.Domain/Legan.Domain.csproj`, `backend/Legan.Application/Legan.Application.csproj`, `backend/Legan.Infrastructure/Legan.Infrastructure.csproj`, `backend/Legan.Tests/ArchitectureTests.cs`; modify `Legan.Api.csproj`, `Legan.Tests.csproj`, `Legan.sln`.

**Interfaces:** Produces the references: Domain → none; Application → Domain; Infrastructure → Application, Domain, `Microsoft.EntityFrameworkCore.Sqlite` 8.0.11; Api → Application, Infrastructure; Tests → all four. All net8.0, `Nullable` and `ImplicitUsings` enabled. Application's only package is `Microsoft.Extensions.DependencyInjection.Abstractions` 8.0.x (for `AddLeganApplication`).

- [ ] **Step 1: Write the failing test** `Dependency_rule_holds`: by reflection on `GetReferencedAssemblies()`, Domain references no `Legan.*`, no `Microsoft.EntityFrameworkCore*`, no `Microsoft.AspNetCore*`; Application references only `Legan.Domain` among `Legan.*` and no EF Core/ASP.NET Core; Infrastructure references no `Legan.Api`. Use a marker type per assembly (`Legan.Domain.AssemblyMarker`, etc.).
- [ ] **Step 2: Run** → FAIL (projects missing). **Step 3:** Create projects + marker classes. **Step 4: Run** full suite → PASS. **Step 5: Commit** `build: add Domain, Application and Infrastructure projects`.

### Task 7: Domain serialisation and entities

**Files:** Create `Legan.Domain/Serialization/*`, `Legan.Domain/Schedule/{ScheduleState,Staff,Room,Session,SessionRoom,Assignment,BusyBlock,Subject,ScheduleSettings}.cs`, `Legan.Domain/Requests/AbsenceRequest.cs`, `Legan.Domain/History/{ArchiveStore,ArchiveSnapshot,AuditStore,AuditEntry}.cs`, `Legan.Domain/Users/AdminUser.cs`, `Legan.Tests/Fixtures/all-fields.json`, `Legan.Tests/Domain/RoundTripTests.cs`

**Interfaces (produced):**
- `abstract class JsonEntity { [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; } [JsonIgnore] public HashSet<string> NullKeys { get; } }`
- `static class LeganJson`: `JsonSerializerOptions Options` (camelCase, `DefaultIgnoreCondition = Never`, the lenient converters, and a `DefaultJsonTypeInfoResolver` modifier described below); `T Read<T>(JsonNode node)` (throws `JsonException` on bad shape); `JsonObject ToNode<T>(T value)`; `string JsonText(JsonElement e)` (Undefined/Null → `""`, String → value, else `GetRawText()`; same results as today's `S()` for scalars).
- Resolver modifier, for every property of a `JsonEntity` type: wrap `Set` so a `null` value adds the JSON name to `NullKeys`; set `ShouldSerialize = (obj, v) => v is not null && !(v is JsonElement { ValueKind: JsonValueKind.Undefined }) || ((JsonEntity)obj).NullKeys.Contains(name)`. This gives "absent stays absent, null stays null" for every level without per-type code.
- Lenient converters: `string?` accepts string/number/bool (raw text, `true`/`false`); `int?` accepts integer numbers or integer strings; `double?` accepts numbers or invariant numeric strings; `bool?` accepts `true`/`false` or the strings `"true"`/`"false"`. Anything else → `JsonException`. Output is always the declared type.
- Entities (`List<T?>?` for every array of entities, so `[null]` and a missing section stay detectable):
  - `ScheduleState`: `int? Rev; ScheduleSettings? Settings; List<Staff?>? Staff; List<Room?>? Rooms; List<Session?>? Sessions; List<Assignment?>? Assignments; List<BusyBlock?>? Busy; List<AbsenceRequest?>? Requests; List<Subject?>? Subjects; string? UpdatedBy; string? UpdatedAt`
  - `Staff`: `Id, Name, Title, Category, Dept, Phone, Code` (string?), `CanProctor, CanHead, CanReserve, Active` (bool?), `Factor` (double?)
  - `Room`: `Id, Name, Location` (string?), `Proctors` (int?), `Classes` (JsonElement), `Days` (JsonElement — validated as shape in Task 8)
  - `Session`: `Id, Date, Start, End, Grade, Subject, ProfessorId, Place, SubjectId, Round, Term, ExamType` (string?), `Heads, Reserves` (int?), `List<SessionRoom?>? Rooms`; `SessionRoom`: `Name, Location` (string?), `Proctors` (int?), `Classes` (JsonElement)
  - `Assignment`: `Id, SessionId, StaffId, Role, Source` (string?), `Locked` (bool?), `Room, Cls` (JsonElement — mixed string/number/null in seed)
  - `BusyBlock`: `Id, StaffId, Type, DateFrom, DateTo, Start, End, Note` (string?), `List<int>? Weekdays`, `List<string>? Dates`
  - `Subject`: `Id, Name, Code, Grade, Year, Term, ProfessorId, Dept, Type` (string?), `Hours` (double?)
  - `ScheduleSettings`: `Title, Faculty, AcademicYear` (string?), `MaxGap, MaxPerDay` (int?), `Relax, PublicNames` (bool?), `List<string>? HeadTitles`, `Site, DeptOrder, CodeHistory, Tt, ExamRound` (JsonElement)
  - `AbsenceRequest`: `Id, StaffId, Kind, DateFrom, DateTo, Start, End, Reason, Created, Status, By, Track, CreatedBy, DecidedBy, DecidedAt, DecisionNote` (string?), `Serial` (int?), `List<int>? Weekdays`, `List<string>? Dates`
  - `ArchiveStore`/`AuditStore`: `List<ArchiveSnapshot?>? Items` / `List<AuditEntry?>? Items`
  - `ArchiveSnapshot`: `Id, Name, Note, At, By, Title, Faculty` (string?), `Baseline` (bool?), `List<SnapshotSession?>? Sessions` (`Id,Date,Start,End,Subject,Grade,Place`), `List<SnapshotAssignment?>? Assignments` (`SessionId,StaffId,Name,Title,Dept,Role,Room,Cls`, all string?)
  - `AuditEntry`: `Id, At, By, Kind, Note` (string?), `AddedCount, RemovedCount` (int?), `List<AuditRow?>? Added, Removed`; `AuditRow`: `Name, Role, Room, Cls, Date, Start, End, Subject` (string?)
  - `AdminUser` (not a `JsonEntity`; EF entity): `int Id; string Username = ""; string Name = ""; string Role = "coordinator"; string Hash = ""`
- Before writing `all-fields.json`, grep `backend/Legan.Api/wwwroot/*.js` for writes to each section (`settings.X =`, object literals pushed into `staff/rooms/sessions/assignments/busy/subjects`). Fields found that are not listed above go in the fixture only (they ride in `Extra`); list them in a comment at the top of `RoundTripTests.cs`.

- [ ] **Step 1: Write the failing tests** in `RoundTripTests.cs`:
  - `Seed_roundtrips_by_value`: `ToNode(Read<ScheduleState>(seed))` DeepEquals seed.
  - `All_fields_fixture_roundtrips` (fixture includes unknown keys at every level, e.g. `staff[0].futureField`, `sessions[0].rooms[0].x`).
  - `Null_and_absent_are_preserved` (Review Focus 4): assignment with `"room": null` and one with no `room` key → output has `"room": null` and no `room` key respectively; same for a string field (`"title": null`).
  - `Lenient_values_normalise`: `factor:"1.5"` → `1.5`, `heads:"2"` → `2`, `active:"false"` → `false`, `code:123456` → `"123456"`.
  - `Bad_shape_throws_JsonException`: `staff: [5]`, `subjects: {}`, `heads: "x"`.
  - `Legacy_expected_state_roundtrips`: `Legacy/Fixtures/legacy/expected/state.json` round-trips by value.
- [ ] **Step 2: Run** `--filter RoundTripTests` → FAIL. **Step 3:** Implement. **Step 4: Run** → PASS. **Step 5: Commit** `feat(domain): typed entities with lossless JSON round-trip`.

### Task 8: Domain validation

**Files:** Create `Legan.Domain/Schedule/ScheduleValidator.cs`, `Legan.Domain/Schedule/StateConstants.cs`, `Legan.Tests/Domain/ScheduleValidatorTests.cs`

**Interfaces:**
- Consumes: entities from Task 7.
- Produces: `static class ScheduleValidator { string? Validate(ScheduleState s) }` — same checks, limits, messages and order as `ValidateState` (`Program.cs:92-170`), reading `x ?? ""` where today reads `S(...)`. Shape checks on `JsonElement` fields: `Days` present and not an array of ≤7 ints 0..6 → `"Invalid room days"`; `DeptOrder` present and not an array of ≤50 non-null items of text length ≤80 → `"Invalid department order"`; `Site` present and (not an object, or `JsonNode.Parse(site.GetRawText())!.ToJsonString().Length > 400000`) → `"Site texts too long"`.
- `StateConstants`: `Roles = ["head","proctor","reserve"]`, `RequestKinds = ["emergency","leave","teaching","mission","other"]`, `UserRoles = ["dean","coordinator"]`, `ResetScopes = ["assignments","schedule","all","fresh","seed"]`, `CodePattern = @"^\d{6}$"`.

- [ ] **Step 1: Write the failing tests:** one row per message from Task 4's `Put_validation_messages` (same mutations, applied to the typed state; skip the `shapeCase` rows that cannot be typed, except `Site`/`Days`/`DeptOrder` which are `JsonElement`), `Valid_seed_returns_null`, and `Site_limit_counts_escaped_arabic` (Review Focus 1: site `{ "about": <70,000 × 'ع'> }` → `"Site texts too long"`; 60,000 × `'a'` → null).
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implement. **Step 4: Run** → PASS. **Step 5: Commit** `feat(domain): schedule validation`.

### Task 9: Domain rules for requests, archive and audit

**Files:** Create `Legan.Domain/Requests/{RequestDraft,RequestRules}.cs`, `Legan.Domain/History/{Snapshotter,AuditLog,AssignmentDiff}.cs`, `Legan.Tests/Domain/{RequestRulesTests,HistoryTests}.cs`

**Interfaces (produced):**
- `record RequestDraft(string? Kind, string? DateFrom, string? DateTo, string? Start, string? End, string? Reason, int[]? Weekdays, string[]? Dates)`
- `static class RequestRules`:
  - `(AbsenceRequest? Request, string? Error) Build(RequestDraft d, string staffId, DateTime utcNow)` — port of `BuildRequest` (`Program.cs:173-205`), `Created = utcNow.ToString("O")`, `Weekdays`/`Dates` always set (possibly empty).
  - `string NewTrack(IEnumerable<AbsenceRequest?> existing)` — alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, length 8, `RandomNumberGenerator`, unique.
  - `int NextSerial(IEnumerable<AbsenceRequest?> existing)` — max `Serial` + 1 (missing = 0).
  - `string FormatId(int serial)` → `"RQ-" + serial.ToString("D4")`.
- `static class Snapshotter`: `ArchiveSnapshot Create(ScheduleState s, string name, string note, string by, DateTime utcNow)` (id `"AR-" + Guid.NewGuid().ToString("N")[..8]`, `room`/`cls` via `LeganJson.JsonText`); `ArchiveSnapshot Baseline(ScheduleState seed, DateTime utcNow)` (name `"الجدول اليدوي الأصلي (شيت Excel)"`, note `"التوزيع اليدوي قبل المنظومة — مرجع للمقارنة"`, by `"النظام"`, `Baseline = true`); `JsonObject Summary(ArchiveSnapshot? x)` (keys as `Program.cs:610-615`); `void Add(ArchiveStore store, ArchiveSnapshot snap)` (insert at 0, cap 40, drop the last non-baseline first).
- `static class AuditLog`: `AuditEntry Entry(string by, string kind, string note, DateTime utcNow, List<AuditRow?>? added = null, List<AuditRow?>? removed = null)` (id `"LG-" + Guid…[..10]`); `void Append(AuditStore store, AuditEntry e)` (insert at 0, keep ≤400 entries and stop after the entry that makes rows > 60000, as `Program.cs:628-630`).
- `static class AssignmentDiff`: `(string Kind, string Text, List<AuditRow?> Added, List<AuditRow?> Removed)? Compare(ScheduleState before, ScheduleState after, string note)` — port of `AuditDiff` (`Program.cs:633-665`): multiset diff on key `sessionId|staffId|role|room|cls` (with `JsonText`), rows capped at 1500, "other" sections compared as `LeganJson.ToNode` of each section with `JsonNode.DeepEquals`, same Arabic texts; returns `null` when nothing changed.
- Add `static string ResetNote(string scope)` to `StateConstants` (Task 8) with the five Arabic notes of `Program.cs:494`.

- [ ] **Step 1: Write the failing tests:** `RequestRulesTests` — each message from Task 2's `Submit_validation_messages`; dates-shape sets `dateFrom/dateTo` to first/last sorted date and clears weekdays; weekday-shape allows empty dates; range of exactly 120 days OK, 121 → `"Period is too long"`; `NewTrack` never returns an existing code (seeded with 1,000 codes) and matches `^[A-HJ-NP-Z2-9]{8}$`; `NextSerial` of `[3, null, 7]` → 8. `HistoryTests` — baseline summary of seed has `sessions:91, assignments:1453, baseline:true`; `Add` with 41 items keeps 40 and the baseline; `Append` trims to 400; `Compare` removed-one → `("assign", …, 0 added, 1 removed)`; staff-title change → `("data", "تعديل البيانات · تغيّر: الأعضاء", …)`; identical → `null`; a type-only difference (`factor:"1"` vs `1`) → `null`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implement. **Step 4: Run** → PASS. **Step 5: Commit** `feat(domain): request, archive and audit rules`.

### Task 10: Infrastructure, ports and the shared write gate

**Files:**
- Create: `Legan.Application/Abstractions/{IScheduleRepository,IUserRepository,IPasswordHasher,IClock,ISeedSource,IAttemptLimiter,IWriteGate}.cs`, `Legan.Application/Common/{Failure,Result}.cs`, all `Legan.Infrastructure` files from File Structure, `Legan.Tests/Infrastructure/{RepositoryTests,PasswordHasherTests,AttemptLimiterTests}.cs`
- Modify: `Legan.Api/Program.cs` — delete `AppDb`, `StateRow`, `AdminUser` class definitions (now in Infrastructure/Domain with the **same class and DbSet names**: `AppDb.State`, `AppDb.Users`), register `AddLeganInfrastructure(builder.Environment.ContentRootPath)`, replace `var gate = new SemaphoreSlim(1, 1);` with `var gate = app.Services.GetRequiredService<IWriteGate>();`, and move the seed-on-empty block into `AppDb`-level initialiser `DbInitializer.EnsureSeeded(AppDb, ISeedSource)` called at startup.

**Interfaces (produced):**
- `IScheduleRepository`: `Task<ScheduleState> GetStateAsync()`; `void StageState(ScheduleState s)`; `Task<ArchiveStore> GetArchiveAsync()` (row 2; if missing, creates it with `Snapshotter.Baseline(seed)` and **saves immediately**, as today); `void StageArchive(ArchiveStore s)`; `Task<AuditStore> GetAuditAsync()` (row 3; created empty and saved if missing); `void StageAudit(AuditStore s)`; `Task SaveChangesAsync()`. Staging writes `LeganJson.ToNode(x).ToJsonString()` into the tracked row; nothing hits the DB until `SaveChangesAsync`.
- `IUserRepository`: `Task<bool> AnyAsync()`, `Task<AdminUser?> FindByUsernameAsync(string u)`, `Task<AdminUser?> FindAsync(int id)`, `Task<List<AdminUser>> ListAsync()` (ordered by Id), `Task<bool> ExistsAsync(string u)`, `Task<int> CountDeansAsync()`, `void Add(AdminUser u)`, `void Remove(AdminUser u)`, `Task SaveChangesAsync()`.
- `IPasswordHasher`: `string Hash(string password)`, `bool Verify(string password, string stored)` (same algorithm and format as `PasswordUtil`).
- `IClock`: `DateTime UtcNow { get; }`, `string EgyptToday()` (`"Egypt Standard Time"` on Windows, `"Africa/Cairo"` elsewhere, `yyyy-MM-dd`).
- `ISeedSource`: `ScheduleState ReadSeed()`, `string ReadSeedJson()` (from `<contentRoot>/seed.json`).
- `IAttemptLimiter`: `bool IsLocked(string bucket, string ip, int max)`, `void Fail(string bucket, string ip)` (10-minute window, same rule as `Program.cs:221-223`), `void Reset(string bucket, string ip)`. Buckets: `"login"`, `"code"`.
- `IWriteGate`: `Task WaitAsync()`, `void Release()` (one `SemaphoreSlim(1,1)`); registered as a singleton, like the limiter and clock.
- `sealed record Failure(int Status, string? Code = null, string? Message = null, int? Rev = null)`; `sealed record Result<T>(T? Value, Failure? Error) { bool Ok; static Result<T> Success(T v); static Result<T> Fail(Failure f); }` with `implicit` conversions from `T` and `Failure`.
- `AddLeganInfrastructure(this IServiceCollection, string contentRoot)` registers `AppDb` with the runtime connection-string lookup from Task 1.

- [ ] **Step 1: Write the failing tests:** `RepositoryTests` (temp SQLite file) — fresh DB seeds row 1 from seed; `GetArchiveAsync` on a fresh DB creates row 2 with one baseline item and a second call does not duplicate it; staged state is not visible from a second `AppDb` until `SaveChangesAsync`; opening a **copy of `legacy.db`** (skip if absent) returns a state equal to `expected/state.json`. `PasswordHasherTests` — format `^[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]{43}=$`; verify true/false; garbage stored value → false. `AttemptLimiterTests` — locked after `max` fails, separate per bucket and IP, unlocked after `Reset`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implement and modify `Program.cs`. **Step 4: Run** the whole suite → PASS (all characterisation tests still green). **Step 5: Commit** `feat(infrastructure): JSON-row repository, ports and shared write gate`.

### Task 11: Move the public area

**Files:**
- Create: `Legan.Application/Contracts/Inputs.cs` (move the record types `CodeInput`, `RequestInput`, `Credentials`, `UserInput`, `PasswordChange`, `AdminRequestInput`, `DecisionInput`, `ResetInput`, `ArchiveInput` unchanged), `Legan.Application/Public/{GetPublicSchedule,GetMemberSchedule,TrackRequest,SubmitRequest,PublicProjections}.cs`, `Legan.Application/DependencyInjection.cs`, `Legan.Api/Http/HttpHelpers.cs`, `Legan.Api/Endpoints/PublicEndpoints.cs`
- Modify: `Legan.Api/Program.cs` — delete the three public endpoints, `FindStaffByCode`, `PublicRequest`, `codeFailures`, the record types; call `app.MapPublicEndpoints()`.

**Interfaces:**
- Consumes: ports (Task 10), `RequestRules` (Task 9), entities (Task 7).
- Produces:
  - `GetPublicSchedule.ExecuteAsync() : Task<JsonObject>` (projection of `Program.cs:242-272`).
  - `GetMemberSchedule.ExecuteAsync(string ip, string? code) : Task<Result<JsonObject>>`.
  - `TrackRequest.ExecuteAsync(string ip, string? code) : Task<Result<JsonObject>>`.
  - `SubmitRequest.ExecuteAsync(string ip, RequestInput input) : Task<Result<(string Id, string Track)>>` — holds `IWriteGate`, inserts at index 0 with `status:"pending"`, `by:"staff"`.
  - `PublicProjections.Request(AbsenceRequest r) : JsonObject` (keys of `Program.cs:232-239`) and `PublicProjections.FindStaffByCode(ScheduleState s, string? code) : Staff?` (`Active != false`). The never-expose rule (phone, code, reason in schedule) lives only here.
  - `HttpHelpers`: `bool SameOrigin(HttpContext)`, `bool IsLocal(HttpContext)`, `string Ip(HttpContext)`, `string UserName(HttpContext)`, `IResult ToHttp(this Failure f)` — `Code == null` → `Results.StatusCode(f.Status)`; else `Results.Json(Rev is null ? new { error = Message, code = Code } : new { error = Message, code = Code, rev = Rev }, statusCode: Status)`.
  - `AddLeganApplication(this IServiceCollection)` registers every use case as scoped (extend it in Tasks 12–14).
- Endpoint order of checks stays exactly as today (e.g. `/api/public/requests`: SameOrigin → lockout → gate → code lookup → pending limit → build).

- [ ] **Step 1:** No new tests: `PublicApiTests` is the gate. **Step 2:** Implement. **Step 3: Run** full suite → PASS. **Step 4: Commit** `refactor: move public endpoints to Application use cases`.

### Task 12: Move admin session, setup, login and users

**Files:** Create `Legan.Application/Admin/{NeedsSetup,Setup,Login,ChangePassword,ListUsers,CreateUser,DeleteUser}.cs`, `Legan.Api/Endpoints/AdminAuthEndpoints.cs`; modify `Program.cs` (delete these endpoints, `loginFailures`, `PasswordUtil`, `UserRoles`; call `app.MapAdminAuthEndpoints()`).

**Interfaces:**
- `NeedsSetup.ExecuteAsync() : Task<bool>` (API adds `requiresToken = !IsLocal`).
- `Setup.ExecuteAsync(UserInput u) : Task<Result<bool>>` (API keeps the SameOrigin + local/token check first; default name `العميد`, name cut to 80).
- `Login.ExecuteAsync(string ip, Credentials c) : Task<Result<AdminUser>>` (API does `SignInAsync` with claims `Name`, `Role`, `"display"`).
- `ChangePassword.ExecuteAsync(string username, PasswordChange p) : Task<Result<bool>>`.
- `ListUsers.ExecuteAsync() : Task<List<UserSummary>>` with `record UserSummary(int Id, string Username, string Name, string Role)`.
- `CreateUser.ExecuteAsync(UserInput u) : Task<Result<bool>>`; `DeleteUser.ExecuteAsync(int id, string currentUsername) : Task<Result<bool>>` (API keeps SameOrigin → dean check before calling).
- `/api/admin/session` and `/api/admin/logout` stay pure API.

- [ ] **Step 1:** Gate = `AdminAuthTests`. **Step 2:** Implement. **Step 3: Run** full suite → PASS. **Step 4: Commit** `refactor: move admin auth and users to use cases`.

### Task 13: Move admin state and reset

**Files:** Create `Legan.Application/Admin/{GetAdminState,SaveAdminState,ResetState}.cs`, `Legan.Api/Endpoints/AdminStateEndpoints.cs`; modify `Program.cs` (delete `ValidateState`, `AuditDiff`, the state/reset endpoints); modify `AdminStateTests.cs` (shape rows).

**Interfaces:**
- `GetAdminState.ExecuteAsync() : Task<JsonObject>` = `LeganJson.ToNode(await repo.GetStateAsync())`.
- `SaveAdminState.ExecuteAsync(JsonObject incoming, string actor) : Task<Result<int>>`: `LeganJson.Read<ScheduleState>` (on `JsonException` → `Failure(400, "invalid", "Invalid data")`) → `ScheduleValidator.Validate` (400 invalid) → gate → rev check (conflict unless `incoming.Rev == (stored.Rev ?? 0)`; 409 with `Rev`) → copy `Settings, Staff, Rooms, Sessions, Assignments, Busy` and `Subjects` when not null → `AssignmentDiff.Compare(before, after, note[..200])` → `AuditLog.Append` → rev + 1, `UpdatedBy`, `UpdatedAt` → stage all → one `SaveChangesAsync`. Note: `note` arrives in `incoming.Extra` (`"note"`), read with `LeganJson.JsonText`, trimmed. **Validation runs before the gate**, as today.
- `ResetState.ExecuteAsync(string? scope, bool isDean, string actor) : Task<Result<int>>`: invalid scope → 400 first, then dean-only scopes → `Failure(403)`; `seed` = `ISeedSource.ReadSeed()` with current `Settings`; audit note `StateConstants.ResetNote(scope)`.
- The endpoint keeps `JsonObject incoming` as its bound parameter (framework behaviour for non-JSON bodies unchanged).

- [ ] **Step 1: Update tests:** in `Put_validation_messages`, rows with `shapeCase: true` now assert only `400` + `code:"invalid"` (spec call #2). `Put_malformed_payloads_never_500` and `Put_parallel_same_rev` stay unchanged.
- [ ] **Step 2:** Implement. **Step 3: Run** full suite → PASS. **Step 4: Commit** `refactor: move admin state and reset to use cases`.

### Task 14: Move admin requests, archive and audit

**Files:** Create `Legan.Application/Admin/{GetPendingSummary,RecordAdminRequest,DecideRequest,ListArchive,GetArchiveItem,CreateArchive,DeleteArchive,GetAuditLog}.cs`, `Legan.Api/Endpoints/{AdminRequestEndpoints,ArchiveAuditEndpoints}.cs`; modify `Program.cs` (delete all remaining helpers: `LoadStore`, `StoreSave`, `Snapshot`, `BaselineFromSeed`, `Summary`, `Audit`, `BuildRequest`, `NewTrack`, `NextSerial`, `Parse`, `S`, `IsDate`, `IsTime`, `Today`, `Kinds`, `Roles`, `gate`).

**Interfaces:**
- `GetPendingSummary.ExecuteAsync() : Task<JsonObject>` → `{pending, latest}`.
- `RecordAdminRequest.ExecuteAsync(AdminRequestInput i, string actor) : Task<Result<string>>` (id).
- `DecideRequest.ExecuteAsync(string id, DecisionInput i, string actor) : Task<Result<bool>>` (status/note checks before the gate, as today; 404 = `Failure(404)`).
- `ListArchive.ExecuteAsync() : Task<JsonObject>`; `GetArchiveItem.ExecuteAsync(string id) : Task<JsonObject?>`; `CreateArchive.ExecuteAsync(ArchiveInput i, string actor) : Task<Result<JsonObject>>` (summary); `DeleteArchive.ExecuteAsync(string id, string actor) : Task<Result<bool>>` (API: SameOrigin → dean → use case).
- `GetAuditLog.ExecuteAsync(int? skip, int? take) : Task<JsonObject>` → `{total, items}`, `skip = max(0, skip ?? 0)`, `take = clamp(take ?? 50, 1, 200)`.

- [ ] **Step 1:** Gate = `AdminRequestsTests` + `ArchiveAuditTests`. **Step 2:** Implement. **Step 3: Run** full suite → PASS. **Step 4:** Check `Program.cs` holds only: builder + services, auth/cookie config, pipeline (headers, compression, static files, auth), DB init, `MapXxxEndpoints()` calls, `app.Run()`, `public partial class Program;`. **Step 5: Commit** `refactor: move requests, archive and audit; Program.cs is composition only`.

### Task 15: Legacy DB proof, docs and manual run

**Files:** Create `Legan.Tests/Legacy/LegacyDbTests.cs`; modify `README-AR.md` (new `## v6.0` section), `CLAUDE.md` (Commands + Architecture sections), `index.html` **not** touched.

- [ ] **Step 1: Write `LegacyDbTests`** (skip with `Assert.SkipUnless(File.Exists(legacy.db), "Run the generator at tag pre-refactor")`): factory on a copy of `legacy.db`; dean and coordinator log in with the `LegacyScenario` passwords; GET `/api/admin/state` equals `expected/state.json`; `/api/admin/archive` equals `expected/archive.json`; each archive item equals `expected/archive-items.json`; `/api/admin/audit?take=200` equals `expected/audit.json` (all by value, no masking — same DB, same ids and timestamps).
- [ ] **Step 2: Run** full suite → PASS (0 skipped on this machine, since `legacy.db` exists locally).
- [ ] **Step 3: Docs.** `README-AR.md` `## v6.0`: short Arabic note that the back-end was split into layers with no change in behaviour, and to run `Check-Build.bat` (it now builds `backend\Legan.sln`). `CLAUDE.md`: commands `dotnet build backend/Legan.sln`, `dotnet test backend/Legan.sln`; architecture section describes the four projects, ports, and that the frontend contract is unchanged; update "no test suite" line.
- [ ] **Step 4: Manual check.** Delete local `backend/Legan.Api/legan.db`, run `Start-LEGAN.bat`, open `/#admin`: create dean, open each admin tab, save one change, archive once, open `/#portal` with a seed code. Report what was checked.
- [ ] **Step 5: Commit** `docs: v6.0 notes; add legacy DB compatibility test`.

### Checkpoint B: After-refactor health and performance

- [ ] **Step 1:** Same setup as Checkpoint A on the new build; run `bench.mjs` → `docs/reports/after/bench.json`.
- [ ] **Step 2: Regression budget:** for every endpoint, median-run p50 and p95 must be ≤ 120% of baseline. Typed (de)serialisation of the whole state is the likely cost (`/api/public/schedule`, PUT state). If over budget: profile, fix inside the new code without changing behaviour, re-run.
- [ ] **Step 3:** Re-run `performance-security-health` → `docs/reports/after/…pdf`; every item that was OK in the baseline must still be OK (headers, CSP, cookie flags, rate limits).
- [ ] **Step 4:** Run `performance-peak` step 3 (audit of the 31 techniques) and write its "Not applied / Recommended next steps" into `docs/reports/after/next-steps.md` as input for Projects 2 and 3. Apply nothing without the owner's OK.
- [ ] **Step 5:** Commit `docs: after-refactor performance and security report`.

---

## Done when

All tests pass (`dotnet test backend/Legan.sln`), the legacy DB test ran (not skipped), `ArchitectureTests` hold, Checkpoint B is within budget with no OK→FIX regressions, and the app runs from `Start-LEGAN.bat` with the admin screens working (spec, "Tests" section).
