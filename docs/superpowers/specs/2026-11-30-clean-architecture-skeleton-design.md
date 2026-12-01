# LEGAN back-end — Project 1: Clean Architecture skeleton

Date: 2026-11-30 · Status: approved

## Intent

LEGAN's back-end is one `Program.cs` (~780 lines) that stores the whole schedule as a single JSON document in SQLite and leaves all scheduling rules to the admin's browser. The owner wants the server to own the data and the scheduling rules, built with Clean Architecture, in three projects done in order:

1. **This project — Clean Architecture skeleton:** move today's back-end into layers with typed domain entities, **with no change in behaviour**.
2. Real tables: replace the JSON row with proper SQLite tables (swap the repository only).
3. Scheduling on the server: port `scheduler.js` and `ttengine.js` to C# in the Domain layer.

Project 1's job is to create the seam that makes 2 and 3 cheap: after it, Domain/Application/API should not change when storage moves from the JSON row to tables.

## Goals

- Split the back-end into separate projects with compiler-enforced dependencies.
- Typed domain entities for every section of the state, replacing `JsonObject` handling in business logic.
- Use cases as plain Application classes; endpoints become thin.
- A test project that pins today's behaviour before the move and stays green after it.

## Non-goals

- No new SQLite tables, no schema change (project 2).
- No porting of the scheduling/timetabling engines (project 3).
- No frontend changes of any kind (`wwwroot` untouched).
- No new features, endpoints, or changed validation rules.

## Anti-goals (failure even if it "works")

- **Silently dropping fields.** The browser stores fields the server never declared (`settings.site`, `settings.deptOrder`, `settings.codeHistory`, `rooms[].days`, `sessions[].round/term/examType`, subject `type/hours/dept`, and more over time). Any field the server does not model must round-trip unchanged.
- Any change to a route, HTTP status code, response JSON shape, error `code`, or error message.
- Breaking an existing `legan.db` (the DB file must open and work as before, same `State` and `Users` tables, same row ids 1/2/3).
- Adding heavy dependencies (MediatR, AutoMapper, FluentValidation, …). The project deliberately avoids libraries.

## Constraints

- .NET 8, Minimal API, EF Core SQLite 8.0.x. Windows-first (the `.bat` launchers), port 5190.
- `Start-LEGAN.bat`, `Check-Build.bat` and `Open-Admin.bat` keep working; `cd backend\Legan.Api` + `dotnet run` stays the way to start the app.
- `wwwroot`, `seed.json` and `legan.db` stay inside `backend/Legan.Api` (content root unchanged).
- The admin frontend reads/writes the full state through `GET/PUT /api/admin/state` and must keep doing so unchanged.
- Security behaviour is preserved exactly: cookie settings, PBKDF2 (210k, same hash format), login lockout (5 / 10 min), code/track lockout (10 / 10 min), `SameOrigin` checks on every write, dean-only actions, localhost-or-token setup, security headers and CSP, static-file cache headers, response compression.
- All writes stay serialised (today: one `SemaphoreSlim`), and optimistic concurrency via `rev` stays identical.

## Approaches considered

- **A — Typed entities now, JSON-row storage behind a repository. (Chosen.)** Domain gets real classes; Infrastructure reads/writes them from the same JSON row for now. Project 2 then replaces only the repository. Chosen because it is the only option where project 1 produces a seam that later projects actually use.
- B — Move existing code into layers as-is (`JsonObject` everywhere). Fast, but Domain stays empty and project 2 would rewrite most of it.
- C — Merge projects 1 and 2 (layers + tables at once). Fewer steps, but one large risky change with no working checkpoint.

Structure decision: **separate projects** (owner's choice) rather than folders in one project, so the dependency rule is enforced by the compiler.

## Design (decided)

### Solution layout

```
backend/
  Legan.sln
  Legan.Domain/          entities, value rules, domain validation — no dependencies
  Legan.Application/     usecases, ports (interfaces) — references Domain
  Legan.Infrastructure/  EF Core SQLite, JSON-row repository, password hashing, clock — references Application, Domain
  Legan.Api/             Minimal API endpoints, auth, middleware, wwwroot, seed.json, legan.db — references Application, Infrastructure (composition root)
  Legan.Tests/           xUnit — references all
```

`Legan.Api` stays where it is so the `.bat` files and content root do not move; `Check-Build.bat` may build `Legan.sln` instead of the single project.

### Domain

- Entities for each state section: `Staff`, `Room`, `Session` (with its `SessionRoom` list), `Assignment`, `BusyBlock`, `Subject`, `AbsenceRequest`, `ScheduleSettings`, plus an aggregate `ScheduleState` (all sections + `Rev`, `UpdatedBy`, `UpdatedAt`).
- Every entity (and nested object such as `SessionRoom`, `ScheduleSettings`) carries an extension-data bag (`[JsonExtensionData]`-equivalent) so unmodelled fields round-trip.
- `ScheduleState` validation = today's `ValidateState`, same checks, same limits, same English messages, same order (first failing message wins).
- Absence request rules = today's `BuildRequest` (three shapes: dates / weekdays / range; 120-day limit; reason 3–1000 chars; the 5 kinds), tracking-code alphabet and serial numbering.
- Constants: roles `head/proctor/reserve`, kinds, user roles `dean/coordinator`.
- Archive snapshot and audit-entry shapes as domain types (stored in rows 2 and 3 as today).

### Application

- Ports: `IScheduleRepository` (load/save state with rev, load/save archive store, load/save audit store), `IUserRepository`, `IPasswordHasher`, `IClock` (UTC now + Egypt "today"), `ISeedSource` (reads `seed.json`), `IAttemptLimiter` (login and code lockouts), and a write-serialisation abstraction.
- Use cases, one class each (names indicative): `GetPublicSchedule`, `GetMemberSchedule`, `TrackRequest`, `SubmitRequest`, `GetAdminState`, `SaveAdminState` (validate → rev check → audit diff → save), `ResetState` (5 scopes), `GetPendingSummary`, `RecordAdminRequest`, `DecideRequest`, archive list/get/create/delete, `GetAuditLog`, and the user/session ones (`NeedsSetup`, `Setup`, `Login`, `ChangePassword`, `ListUsers`, `CreateUser`, `DeleteUser`).
- Use cases return a result type that the API maps to today's exact status codes and `{ error, code }` bodies.
- Public projections (what `/api/public/*` may expose) live here, so the "never expose phone, access code or excuse reason publicly" rule sits in one place.

### Infrastructure

- `AppDb` with the existing `State` (Id, Json) and `Users` tables, unchanged; `EnsureCreated` + seed-on-empty as today.
- `JsonRowScheduleRepository`: maps row 1 ⇄ `ScheduleState`, rows 2/3 ⇄ archive/audit stores (creating row 2 with the seed baseline on first access, as today).
- PBKDF2 password hasher (byte-identical format, so existing accounts still log in), in-memory attempt limiter, system clock with the Egypt time zone logic.

### Api

- `Program.cs` becomes composition + middleware + endpoint mapping (endpoint groups per area: public, admin session/users, admin state/reset, admin requests, archive/audit).
- Cookie auth, `SameOrigin`/`IsLocal` checks and `LEGAN_SETUP_TOKEN` stay API concerns.
- JSON output keeps today's property naming (camelCase) and shapes.

### Tests (`Legan.Tests`, xUnit + `Microsoft.AspNetCore.Mvc.Testing`)

1. **Characterisation tests first, against the current code**, before moving anything: hit each endpoint through `WebApplicationFactory` on a temp copy of the DB seeded from `seed.json`, and assert status codes and response bodies (including error codes and messages, lockouts, rev conflicts, reset scopes, dean-only rules, archive/audit side effects).
2. **Round-trip test:** load `seed.json` (and a fixture containing every known extra field) into `ScheduleState` and back; the JSON must be equal by value, including unknown fields.
3. **Existing-DB test:** no production database exists (owner confirmed), so the builder creates a fixture DB **with the pre-refactor build**, before any code moves. It should contain: a dean and a coordinator with known passwords, an edited schedule (staff edits, a changed session, manual assignments, busy blocks, subjects, and the extra frontend fields such as `settings.site`, `deptOrder`, `rooms[].days`), pending, approved and rejected requests with tracking codes, an archive snapshot beyond the baseline, and audit entries from saves, a reset, a request decision and archiving. The fixture is generated by a script or test kept in the repo (the `.db` itself stays ignored by git, and no real personal data goes into it beyond `seed.json`). After the refactor, the new code opens a copy of it: both logins work, and `GET /api/admin/state`, the archive and the audit log return the same documents as the old build did. Those expected documents are captured from the old build at fixture time.
4. Unit tests for domain validation and request building (same messages as today).

The refactor is done when all of the above pass on the new structure and the app runs from `Start-LEGAN.bat` with the admin screens working.

## Calls made after the builder review (designer's calls — owner may override)

1. **Value types may be normalised; presence may not.** Modelled fields get plain typed properties with lenient readers (accept a number, bool or numeric string where today's `ToString()` parsing accepts it) and are written back in their declared type. A field that was absent stays absent; `null` stays `null`. Rationale: the admin frontend always sends canonical types (e.g. `genCode()` produces string codes, `factor` is a number), so only hand-crafted payloads could differ. To keep `AuditDiff` honest, the "before" and "after" states are both compared **after** normalisation, so a type-only difference never logs a change. Archive snapshots keep today's stringified fields (`room`, `cls` as strings), as `Snapshot` does now.
2. **Exact validation messages for well-formed payloads only.** For any payload that deserialises into `ScheduleState`, validation lives in Domain and returns today's messages in today's order. A payload whose shape cannot be deserialised (an element that is not an object, a section of the wrong container type, `rooms[].days` not an array of ints, `settings.site` not an object) must return **400 with `code: "invalid"`**, never a 500. Its message should match today's message for that case where it is cheap to do so, but this is not required. The 400,000-character limit on `settings.site` is still enforced (measured on its serialised JSON).
3. **Model every field the frontend writes today, not only the ones the server reads.** Project 3 ports the scheduler, which needs `canHead/canProctor/canReserve`, `category`, `active`, `factor`, `headTitles`, `relax`, `locked`, `source`, `classes`, `subjectId` and so on, so they belong in Domain now. Fields not yet known still ride in the extension bag. The builder should list the fields by grepping `wwwroot` for writes to each state section, and the round-trip fixture should contain all of them.

## Left to the builder

- Exact class and folder names inside each project, and how endpoints are grouped.
- The concrete result/error type and how it maps to HTTP.
- Whether date/time fields are `string` or `DateOnly`/`TimeOnly` in Domain, **provided** serialised output is identical (`yyyy-MM-dd`, `HH:mm`) and tolerant reading matches today (today's code reads numbers and booleans leniently via `ToString()`, e.g. `factor`, `heads`, `proctors`, `active`, `publicNames` may arrive as number/bool or string).
- How the single-writer lock is expressed (keeping one global serialisation is fine).
- Order of migration steps, as long as characterisation tests exist before code moves.
