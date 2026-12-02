# Smart Substitutes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When an excuse is approved, the server proposes a like-for-like substitute (academic first) for each of the excused member's upcoming committees in the excuse period, the dean confirms a preview, and nobody else moves except at most one shown swap per seat.

**Architecture:** A C# port of the browser engine's rules (`ScheduleRules`) and a `SubstitutePlanner` live in `Legan.Domain/Scheduling`. Two use cases (`PreviewSubstitutes`, `ApplySubstitutes`) and two endpoints wrap them. The browser's approve / emergency / new "إيجاد بدلاء" actions call preview → dialog → apply. A parity test runs `scheduler.js` in Node and requires identical rule reasons from both engines.

**Tech Stack:** .NET 8, ASP.NET Core Minimal API, xUnit v3; vanilla JS (`wwwroot`); Node (parity test only).

**Spec:** `docs/superpowers/specs/2026-12-02-smart-substitutes-design.md`

## Global Constraints

- No new NuGet/npm packages. Node is used only by the parity test, which is **skipped with a message** when `node` is not on PATH.
- No behaviour change outside the spec: the existing 221 tests stay green; auto-resolve (`resolvePlan`/`resolveGo`) and the full distribution are untouched.
- Only the excused member's covered upcoming seats and at most one swap partner per seat change. Nothing is saved before the dean confirms.
- "Upcoming" = session `date >= IClock.EgyptToday()`.
- Deterministic: same data → same plan (tie-break by staff id; no random seed).
- Public outputs never contain who was excused or why; the portal gets `substitute: true` and `assignedAt` only.
- Code, identifiers, API messages in English; UI text in Arabic, following existing dialogs; CSP `script-src 'self'` (no inline handlers — use `data-act`).
- Every write: `SameOrigin`, signed in, one `IWriteGate`, `rev` + 1, `updatedBy`, `updatedAt`.
- Commits: no AI co-author lines (owner's rule). Work on branch `feature/smart-substitutes`.

## Review Focus

1. **Odd stored values** (values kept raw by `ReadTolerant`, e.g. `canHead: "on"`): JS treats them as truthy, C# reads them as missing → C# refuses where JS allows. Acceptable (conservative), but the planner must never crash on them. → test in Task 2.
2. **An excuse by weekdays with no end date** covers every future matching day: many seats, each chosen in order without double-booking anyone or exceeding `maxPerDay`. → test in Task 2.
3. **The dean saves the full state (PUT) between preview and apply** → apply must refuse (409), save nothing. → test in Task 3.
4. **Someone else approves/rejects the same request between preview and apply** (this does not change `rev`) → apply refuses. → test in Task 3.
5. **Member with `factor` 0 or missing** → treated as 1 (as JS), never a divide-by-zero. → test in Task 1.

---

## File Structure

```
backend/Legan.Domain/Scheduling/
  Block.cs              # absence/busy period: dates | weekdays (+range) | range, optional time
  ScheduleRules.cs      # port of createContext / reasons / score; working copy (Add/Remove)
  SubstitutePlanner.cs  # seats → ladder → one swap → plan; Apply(plan) mutates the state
  SubstitutePlan.cs     # SubstitutePlan, SeatPlan, SwapPlan records + constants
backend/Legan.Domain/Schedule/Assignment.cs        # + SubstituteFor, RequestId, AssignedAt
backend/Legan.Application/Admin/Substitutes.cs     # PreviewSubstitutes, ApplySubstitutes
backend/Legan.Application/Contracts/Inputs.cs      # + SubstitutesInput, ApplySubstitutesInput, ...
backend/Legan.Application/Public/GetMemberSchedule.cs  # + substitute flag
backend/Legan.Api/Endpoints/AdminRequestEndpoints.cs   # + /api/admin/substitutes/preview|apply
backend/Legan.Api/wwwroot/substitutes.js           # NEW: preview dialog + actions (loaded after excuses.js)
backend/Legan.Api/wwwroot/admin.js, app.js, index.html
backend/Legan.Tests/Support/FixedClock.cs, LeganFactory.cs (optional fixed today)
backend/Legan.Tests/Support/StateBuilder.cs        # small hand-built states for domain tests
backend/Legan.Tests/Domain/ScheduleRulesTests.cs, SubstitutePlannerTests.cs, RulesParityTests.cs
backend/Legan.Tests/Characterisation/SubstitutesApiTests.cs
```

---

### Task 1: `ScheduleRules` — the rules, ported and proven equal to the browser's

**Files:** Create `Legan.Domain/Scheduling/Block.cs`, `ScheduleRules.cs`; tests `Legan.Tests/Domain/ScheduleRulesTests.cs`, `RulesParityTests.cs`, `Legan.Tests/Support/StateBuilder.cs`.

**Interfaces (produced):**
- `public sealed record Block(IReadOnlyList<string>? Dates, IReadOnlyList<int>? Weekdays, string? DateFrom, string? DateTo, string? Start, string? End)` with `static Block From(BusyBlock b)`, `static Block From(AbsenceRequest r)`, and `bool Hits(Session s)` = port of `blockHits` (`scheduler.js:23-36`; weekday = `DateOnly.DayOfWeek`, Sunday = 0).
- `public static class Reason` — string constants exactly as JS: `inactive role headTitle busy professor same overlap perday gap`.
- `public sealed class ScheduleRules`:
  - `static ScheduleRules Create(ScheduleState state, IEnumerable<AbsenceRequest>? alsoApproved = null)` — port of `createContext` (`scheduler.js:47-61`): settings defaults `maxGap` 30, `maxPerDay` 5, `headTitles` `["مدرس مساعد"]` when the property is absent; an empty list means no title limit; a raw string kept in `Settings.Extra["headTitles"]` is split on `,`/`،`. Blocks = busy blocks + requests with `Status == "approved"` + `alsoApproved`. Adds every assignment.
  - `IReadOnlyList<string> Reasons(string staffId, Session s, string role, Assignment? ignore = null)` — port of `reasons` (`scheduler.js:79-108`), same order of checks.
  - `ScoreKey Score(string staffId, Session s, string role)` — port of `score` (`scheduler.js:112-119`) without the random element; `factor <= 0` or missing → 1.
  - `void Add(Assignment a)`, `void Remove(Assignment a)`, `IReadOnlyCollection<Assignment> Of(string staffId)`, `Session? SessionOf(string id)`, `Staff? StaffOf(string id)`, `double Minutes(string staffId)`.
  - `public readonly record struct ScoreKey(int SameRole, int HourBand, int NotToday, double Minutes, double Count) : IComparable<ScoreKey>` (heads/reserves fill `SameRole`; proctors put 0 there and compare `HourBand` first — mirror JS exactly: proctor key `[band, 0, notToday, min, count]`).
- `StateBuilder` (tests): fluent helpers to build a small `ScheduleState` (`Staff(id, title, category, flags…)`, `Session(id, date, start, end, heads, rooms…, reserves)`, `Assign(...)`, `Busy(...)`, `Request(...)`).

- [ ] **Step 1: Write the failing tests.**
  - `ScheduleRulesTests` — one test per reason with a tiny `StateBuilder` state: inactive; missing role flag; head with a title not in `headTitles` (and allowed when `headTitles` is `[]`); busy by dates / weekdays+range / range / time window (outside the window → allowed); approved request blocks, pending does not, `alsoApproved` does; professor of an overlapping exam; same session; overlap; `perday` at `maxPerDay`; `gap` above `maxGap`; `ignore` removes an assignment from the day. `Score`: head ranks fewer heads first; proctor ranks lower hour band first, then "already works that day"; `factor: 0` behaves as 1 (Review Focus 5).
  - `RulesParityTests.Csharp_reasons_equal_scheduler_js` — for each of `seed.json`, `Fixtures/all-fields.json`, `Legacy/Fixtures/legacy/expected/state.json`: write a temp Node script that `require`s `backend/Legan.Api/wwwroot/scheduler.js`, calls `candidates(state, sessionId, role)` for every session × role, and prints `{ "sessionId|role|staffId": [reasons sorted] }` as JSON; compare with C# `ScheduleRules.Create(state).Reasons(...)` (sorted) for every key. `Assert.SkipUnless(node on PATH, "node not found — parity not checked")`. On mismatch, print the first 20 differing keys.
- [ ] **Step 2: Run** `dotnet test backend/Legan.sln --filter "ScheduleRulesTests|RulesParityTests"` → FAIL (types missing).
- [ ] **Step 3: Implement** `Block`, `Reason`, `ScheduleRules`, `ScoreKey`.
- [ ] **Step 4: Run** the same filter → PASS (parity runs, not skipped, on this PC); then the full suite → 221 + new, all green.
- [ ] **Step 5: Commit** `feat(domain): port the scheduling rules to C# with a JS parity test`.

### Task 2: `SubstitutePlanner` — seats, ladder, one swap

**Files:** Create `Legan.Domain/Scheduling/SubstitutePlan.cs`, `SubstitutePlanner.cs`; modify `Legan.Domain/Schedule/Assignment.cs`; test `Legan.Tests/Domain/SubstitutePlannerTests.cs`.

**Interfaces:**
- Consumes `ScheduleRules`, `Block` (Task 1).
- Produces:
  - `Assignment` + `string? SubstituteFor`, `string? RequestId`, `string? AssignedAt` (typed; round-trip safe).
  - `public sealed record SwapPlan(string MovedAssignmentId, string FromStaffId, string ToStaffId)`
  - `public sealed record SeatPlan(string AssignmentId, string SessionId, string ExcusedStaffId, string RequestId, string? SubstituteId, int? Tier, SwapPlan? Swap, string? Warning)` — `Warning` ∈ `null | "nonAcademic" | "empty"`; `Tier` 1–4.
  - `public sealed record SubstitutePlan(IReadOnlyList<SeatPlan> Seats)`
  - `public static class SubstitutePlanner`:
    - `SubstitutePlan Plan(ScheduleState state, IReadOnlyList<AbsenceRequest> requests, string today)` — requests in given order; pending ones treated as approved (`alsoApproved`); seats = the request's staff member's assignments with session `date >= today` and `Block.From(request).Hits(session)`, chronological (date, start, end, then assignment id); one working `ScheduleRules` for the whole plan: remove the excused seat, choose, `Add` the choice before the next seat.
    - `void Apply(ScheduleState state, SubstitutePlan plan, DateTime utcNow, Func<string> newId)` — remove each excused seat; add the substitute's assignment (same `SessionId`, `Role`, `Room`, `Cls`, `Locked`; `Source = "substitute"`, `SubstituteFor`, `RequestId`, `AssignedAt = utcNow.ToString("O")`); for a swap, set the moved assignment's `StaffId = ToStaffId`, `Source = "substitute"`, `SubstituteFor = FromStaffId`, `AssignedAt`. An `"empty"` seat: the excused seat is removed and nothing added.
- Ladder (spec table): academic = category `assistant | teacher | doctor`. Academic excused → tiers `same title`, `same category`, `other academic`, `non-academic` (tier 4 → `Warning = "nonAcademic"`). Non-academic excused → `same title`, `same category`, `academic`. Title compared trimmed. A candidate qualifies when `Reasons(...)` is empty and it is not the excused member; within a tier lowest `ScoreKey`, then ordinal staff id.
- Swap (spec "One swap"): for each candidate Q in ladder order (all tiers, excluding the excused member) and each of Q's **unlocked** assignments B on the same date with `Reasons(Q, S, role, ignore: B)` empty: remove B from the working copy, find R for B's session/role with the ladder **relative to Q** (excluding excused, Q), first found wins; otherwise restore B and continue. No chaining.

- [ ] **Step 1: Write the failing tests** (hand-built states, `today = "2027-01-10"`):
  - `Same_title_first` (معيد excused → another free معيد wins over a مدرس مساعد with fewer hours); `Same_category_second`; `Other_academic_third` (assistant → معلم); `Non_academic_last_is_flagged`; `Admin_excused_prefers_admin_then_academic`.
  - `Head_seat_only_head_titles`.
  - `Only_covered_upcoming_seats` (seat before `today` and seat outside the request period untouched).
  - `Pending_request_is_treated_as_approved`.
  - `Sequential_no_double_booking` (two simultaneous seats never get the same substitute; `maxPerDay` respected) — Review Focus 2 with a weekdays-only request over three weeks.
  - `One_swap_when_nobody_is_free` (expected Q and R; R ≠ excused, R ≠ Q); `Locked_assignment_is_never_swapped`; `Empty_when_no_swap_works`.
  - `Deterministic` (Plan twice → equal).
  - `Odd_values_do_not_crash` (state read with `ReadTolerant` containing `canHead: "on"`) — Review Focus 1.
  - `Apply_changes_only_excused_and_swap_partner` (diff of all other assignments empty; new assignment fields as specified; locked copied).
- [ ] **Step 2: Run** `--filter SubstitutePlannerTests` → FAIL. **Step 3:** Implement. **Step 4: Run** → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(domain): substitute planner (academic-first ladder, one swap)`.

### Task 3: Preview and apply endpoints

**Files:** Create `Legan.Application/Admin/Substitutes.cs`; modify `Contracts/Inputs.cs`, `DependencyInjection.cs`, `Legan.Api/Endpoints/AdminRequestEndpoints.cs`; tests `Legan.Tests/Support/FixedClock.cs`, `LeganFactory.cs`, `Characterisation/SubstitutesApiTests.cs`.

**Interfaces:**
- Consumes `SubstitutePlanner` (Task 2), `AssignmentDiff`, `AuditLog`, `IWriteGate`, `IClock`.
- Produces:
  - Inputs: `record SubstitutesInput(string[]? RequestIds)`; `record RequestRef(string? Id, string? Status)`; `record SubstituteDecision(string? AssignmentId, string? SubstituteId, string? SwapAssignmentId, string? SwapToId)`; `record ApplySubstitutesInput(int? Rev, RequestRef[]? Requests, SubstituteDecision[]? Decisions)`.
  - `PreviewSubstitutes.ExecuteAsync(SubstitutesInput i) : Task<Result<JsonObject>>` → `{ rev, requests: [{id, status, staffId, name}], items: [ { assignmentId, sessionId, date, start, end, subject, grade, role, room, cls, excusedStaffId, excusedName, substitute: {staffId, name, title, tier, hours} | null, swap: {assignmentId, sessionId, date, start, end, subject, fromStaffId, fromName, toStaffId, toName} | null, warning } ], summary: { seats, filled, swaps, empty, nonAcademic } }`. Read-only.
  - `ApplySubstitutes.ExecuteAsync(ApplySubstitutesInput i, string actor) : Task<Result<int>>` (new `rev`). Under the gate: `Rev` must equal stored rev (else `Failure(409, "conflict", <PUT /state message>, rev)`); every `RequestRef.Status` must equal the stored status (else `Failure(409, "changed", "The excuse was changed by someone else. Preview the substitutes again.")`); **recompute** the plan and require the decisions to equal it seat by seat (else the same `"changed"` 409). Then: approve pending requests (`Status`, `DecidedBy`, `DecidedAt`, `DecisionNote = ""`) + one `request` audit entry each (`"موافقة على طلب {id} — {name}"`); `SubstitutePlanner.Apply`; one `assign` audit entry from `AssignmentDiff.Compare(before, after, "بدلاء لعذر {ids} — {names}")`; rev + 1; one `SaveChangesAsync`.
  - Errors: empty/missing ids → 400 `invalid` "No requests"; unknown id → `Failure.NotFound`; rejected → 400 `invalid` "Request is rejected".
  - Endpoints: `POST /api/admin/substitutes/preview`, `POST /api/admin/substitutes/apply` → `Results.Ok(new { rev })`; both `RequireAuthorization` + `SameOrigin`.
  - Tests support: `FixedClock(string today)` implementing `IClock` (UtcNow = real now); `new LeganFactory(today: "2026-11-20")` replaces `IClock` — seed exams (21–26 Nov 2026) are then upcoming.
- **Ruling (recorded here so the executor doesn't re-decide):** apply re-checks rules by recomputing the deterministic plan and comparing it with the dean's decisions — stricter than checking each decision alone, and the same code path as preview.

- [ ] **Step 1: Write the failing tests** (`SubstitutesApiTests`, factory with `today: "2026-11-20"`, a pending staff request for a seed معيد covering one exam day):
  - `Preview_is_read_only` (state JSON and `rev` identical before/after; items cover exactly that member's seats that day).
  - `Apply_approves_substitutes_and_audits` (request approved by "Dean"; excused member has no seat that day; substitutes present with `source: "substitute"`; audit top two entries are `assign` then `request`).
  - `Apply_changes_nobody_else` (all assignments not belonging to the excused member, a substitute, or a swap partner are byte-for-byte unchanged).
  - `Stale_rev_409` (PUT state between preview and apply) — Review Focus 3.
  - `Request_changed_409` (PATCH reject/approve between preview and apply; nothing saved) — Review Focus 4.
  - `Approved_request_can_be_previewed` (emergency path) and `Rejected_request_400`, `Unknown_request_404`, `Anonymous_401`, `Cross_origin_403`.
- [ ] **Step 2: Run** `--filter SubstitutesApiTests` → FAIL. **Step 3:** Implement. **Step 4: Run** → PASS; full suite green.
- [ ] **Step 5: Commit** `feat: substitutes preview and apply endpoints`.

### Task 4: Member portal flag

**Files:** Modify `Legan.Application/Public/GetMemberSchedule.cs`; test in `Characterisation/SubstitutesApiTests.cs`.

**Interfaces:** each item of `/api/public/me` → `assignments` gains `substitute: true` and `assignedAt` **only** when `Source == "substitute"`; other items unchanged (existing `Me_returns_member_view` key-order test stays green). `team` unchanged.

- [ ] **Step 1: Write the failing test** `Portal_marks_substitute_without_naming_the_excused_member` (after an apply, the substitute's `/me` has `substitute: true` + `assignedAt`; the response contains neither the excused member's name nor the excuse reason).
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implement. **Step 4: Run** → PASS; full suite green.
- [ ] **Step 5: Commit** `feat: mark substitute committees in the member portal`.

### Task 5: Browser — preview dialog, actions, portal badge

**Files:** Create `wwwroot/substitutes.js`; modify `admin.js` (`approve`, `emergency`, request card at line ~536), `app.js` (`portalSchedule`), `index.html` (load `substitutes.js` after `excuses.js`; bump every `?v=5.8` to `?v=5.9`), `styles.css` (badge/highlight using existing tokens).

**Interfaces:**
- `substitutes.js` adds to `A`: `subsPreview(requestIds, { approving })` (POST preview → `openDialog(subsHTML(p), { wide: true, label: 'البدلاء' })`), `subsApply` (POST apply with `rev`, `requests`, `decisions` built from the preview; then `loadState(); refreshAdmin(); toast(...)`; on 409 show the server message and offer "معاينة مرة أخرى"), `findSubs` (button on approved requests).
- `A.approve` → `A.subsPreview([id], { approving: true })` (no PATCH, no `reconcile`). `emergency` → after the POST, `A.subsPreview([r.id])` instead of `reconcile`. Request card: for `approved` requests whose member still holds a covered upcoming seat (`Sched.blockHits` + `todayISO()`), add `<button data-act="findSubs" data-id>إيجاد بدلاء</button>`. `wApprove` keeps calling `A.approve` (now the new flow). `resolveGo` untouched.
- Dialog per spec: rows (day · time · subject · room · role), substitute + tier label (`نفس الوظيفة` / `نفس الفئة` / `أكاديمي آخر` / `⚠ غير أكاديمي`), swap line, red `سيبقى المكان فاضي`, summary `لا تغيير على أي عضو آخر`, buttons `موافقة وحفظ` / `إلغاء`. All text through `esc()`.
- Portal: `بديل` pill on rows with `a.substitute`; rows with `assignedAt` newer than `localStorage['legan-seen-' + code]` get class `is-new` and a one-line notice above the table; after rendering, store now. All storage in try/catch.

- [ ] **Step 1:** Run `dotnet test backend/Legan.sln` → green (server side done; no JS test runner by design).
- [ ] **Step 2:** Implement the browser parts.
- [ ] **Step 3: Browser walk-through (Playwright, demo DB, fixed scenario):** run the app on a scratch demo DB (never the owner's `legan.db`), sign in, and move three seed exams of one day to `today + 7` with one `PUT /api/admin/state` (the live app uses the real clock, so seed exams in Nov 2026 are past); submit a staff request covering that day from the portal; approve a staff request → preview shows substitutes with tier labels → `موافقة وحفظ` → audit shows both entries; emergency → preview; cancel → request stays pending (single approval) and nothing changed; "إيجاد بدلاء" appears on the approved emergency; portal of the substitute shows `بديل` + highlight, second visit no highlight; console errors 0.
- [ ] **Step 4: Commit** `feat(ui): substitutes preview dialog, find-substitutes action, portal badge`.

### Task 6: Docs

**Files:** `README-AR.md` (`## v6.1 — بدلاء أذكى للأعذار`), `CLAUDE.md` (Scheduling section: C# `ScheduleRules` mirrors `scheduler.js`, parity test, change both), and the spec status line → `implemented`.

- [ ] **Step 1:** Write the docs (README in the existing Egyptian-Arabic style; mention `Check-Build.bat` because C# changed).
- [ ] **Step 2:** Full suite green.
- [ ] **Step 3: Commit** `docs: v6.1 smart substitutes`.

---

## Done when

All tests green (parity **ran**, not skipped), the Playwright walk-through passed with 0 console errors, and the dean's flow is: approve → preview → confirm, with no other member's committees changed.
