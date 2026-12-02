# Smart substitutes for approved excuses — design

Date: 2026-12-02 · Status: draft for approval (builder check done) · Branch: `feature/smart-substitutes`

## Intent

When the dean approves a staff member's excuse (absence request), the excused member's upcoming committees must be covered. LEGAN already refills them, but it picks whoever has the fewest hours and then re-balances hours across **everyone**, so one excuse can change many people's schedules.

The owner wants a **smarter, smaller** replacement:

- **Like for like, because of experience:** an academic is replaced by an academic first. A TA knows exam procedure (cheating, answer sheets, attendance); an accountant or technician may not.
- **Nobody else moves**, except at most one clearly shown swap when there is no other way.
- **The dean confirms** a preview before anything is saved.
- **The substitute finds out** inside LEGAN (member portal).

The replacement engine lives **on the server, in C#** (owner's choice): the first piece of “the server owns the scheduling rules” (Project 3).

## Goals

1. When excuses are approved, each affected upcoming committee seat of the excused member gets a substitute chosen on the server by: the hard rules + the academic-first ladder + fairness.
2. No other member's assignments change, except at most **one same-day swap per seat**, shown in the preview.
3. The dean sees a **preview** and confirms; nothing is saved before that.
4. The same flow is used when the dean approves one request, when the dean records an emergency (already approved), and from a new **“إيجاد بدلاء”** (find substitutes) action on any approved request — for example after an emergency preview was cancelled.
5. The substitute's member portal marks the new committee as a substitution, highlighted until their next visit.
6. Every substitution is recorded in the audit log.

## Non-goals

- Porting the full distribution engine (`Sched.run`, hour balancing, timetabling) to C#. That stays in the browser until Project 3.
- External notifications (WhatsApp/SMS/e-mail). Only 31 of 128 staff have a phone number.
- Changing the full “توزيع المراقبين” distribution.
- **Changing “حل المشاكل تلقائيًا” (auto-resolve)** — owner's decision. It keeps its own plan, its reserve/head reductions and its full rebuild of upcoming committees: it is the deliberate “fix everything” button for many excuses at once, and its dialog already says the upcoming committees are redistributed. Moving it onto the server engine would mean porting its accept/hold logic and deciding who loses each reduced seat; that belongs with Project 3.
- Restoring committees when an approved excuse is reopened (stays manual, as today).
- Real database tables (Project 2). Data stays in the JSON document.

## Anti-goals (failure even if it “works”)

- **The two rule engines disagree:** the C# engine picks a substitute that the browser engine considers illegal, or the reverse.
- Any change to an assignment of a member who is neither the excused member nor the one swap partner.
- Saving without the dean's confirmation, or applying a preview computed on stale data.
- Breaking existing behaviour: the 221 existing tests stay green, and a `legan.db` from before keeps working.
- Exposing who was excused or why in public views. The member portal says “بديل” (substitute), never whom they replace.

## Current behaviour (facts this design builds on)

- **Approve one request** (`admin.js` `A.approve`): `PATCH /api/admin/requests/{id}` → reload → `reconcile()` = `Sched.run(adm, { mode: 'fill', fromDate: today, relax, balance: true })` → full `PUT /api/admin/state`. `balance: true` is what moves other people.
- **Auto-resolve** (`excuses.js` `resolvePlan`/`resolveGo`): accepts requests by priority (emergency → mission → teaching → leave → other, then oldest), may reduce `reserves`/`heads` of sessions in a short period (“remedies”), approves each request, saves remedies, then **rebuilds all upcoming unlocked assignments** (`mode: 'all'`).
- **Emergency** (`emergencyForm`): `POST /api/admin/requests` creates an already-approved request, then the page redistributes like the single approval (builder: confirm in `admin.js`).
- **Rules** (`scheduler.js`): `createContext` + `reasons(ctx, staffId, session, role, ignore)` return every reason a person cannot take a role in a session. Reasons: `inactive`, `role` (missing `canHead`/`canProctor`/`canReserve`), `headTitle` (head limited to `settings.headTitles`, default `['مدرس مساعد']`), `busy` (a busy block or an **approved** request covers the session — `blockHits`: listed `dates`, or `weekdays` within an optional `dateFrom`/`dateTo`, or a `dateFrom`–`dateTo` range; optional `start`/`end` time overlap, otherwise whole day), `professor` (teaches an overlapping exam that day), `same` (already in this session), `overlap`, `perday` (`maxPerDay`, default 5), `gap` (idle gap above `maxGap` minutes, default 30). `Sched.candidates(state, sessionId, role, replacing)` exposes them per person.
- **Fairness score** (`score`): heads and reserves → `[same-role count, hour band, works that day ? 0 : 1, minutes, count]`; proctors → `[hour band, 0, works that day ? 0 : 1, minutes, count]`. Minutes and counts are divided by the member's `factor`. Lower wins.
- **Staff data:** `category` is `assistant` (معيد, مدرس مساعد, مدرس عملي), `teacher` (معلم), `doctor` (دكتور — never proctors), or `admin` (technicians, accountants, specialists…). `title` has 23 values, several with one person. `dept` is empty for everyone.

## Approaches considered

- **A — in the browser, next to the existing engine.** One copy of the rules; smallest change; moves to C# with the engine in Project 3.
- **B — on the server, in C# (chosen by the owner).** The long-term direction (the server owns the rules), more C# to learn; until Project 3 the rules exist twice (JS for full distribution, C# for substitutes). Risk handled by the **parity test** below.
- **C — Project 3 first, then this feature.** Cleanest end state; the feature waits behind a large project.

## Design (decided)

### Which seats need a substitute

Preview and apply take one or more request ids. Each request must exist and be **pending** or **approved** (rejected → 400 `invalid`); the batch may mix both, but in practice the UI sends one request. For the request(s), the seats are the excused member's assignments whose session:
- is **today or later** (Egypt date, as the rest of LEGAN), and
- is **covered by that request** (`blockHits` with the request's dates/weekdays/range/time).

Their other committees are not touched. Pending requests in the batch are treated as approved in the working copy. Seats are processed **in chronological order**, and each choice is applied to the working copy before the next, so later choices see earlier ones (no double booking, loads stay current). With several requests, they are processed in the order given.

### The ladder (who may substitute, in order)

Academic categories: `assistant`, `teacher` (and `doctor`, though doctors never hold proctor/reserve/head flags). Every other category, including unknown ones, counts as non-academic.

| Excused member is | Tier 1 | Tier 2 | Tier 3 | Tier 4 |
|---|---|---|---|---|
| academic | same `title` | same `category` | other academic category | non-academic — flagged ⚠ in the preview |
| non-academic (admin) | same `title` | same `category` | academic | — |

(The admin row is the designer's call: each group carries its own load first.)

A candidate must have **no** rule reason for that session and role (all reasons above, including `perday` and `gap`), and is never the excused member. Within a tier, the lowest fairness score wins (same score as the browser engine), then **staff id** as the final tie-break, so the same data always gives the same preview (no random seed). Head seats follow the same ladder; `headTitles` already limits who is eligible.

### One swap when nobody is free

If no tier has a free candidate for seat S (session on date D):
1. Go through candidates Q in ladder order whose **only** obstacle is one of their own **unlocked** assignments B on the same date D (that is, `reasons(Q, S, role, ignore: B)` is empty).
2. Find a replacement R for B with the same ladder relative to Q, excluding the excused member and Q.
3. The first Q with an R wins: Q takes seat S, R takes B.

At most one swap per seat; swaps never chain. If none works, the seat stays **empty**, shown in red in the preview. The dean can still approve.

### What gets written when the dean confirms

- The excused member's assignment in seat S is **removed**. The substitute gets a new assignment with the same `sessionId`, `role`, `room`, `cls` and `locked` value, `source: "substitute"`, plus new fields `substituteFor` (excused staff id), `requestId` and `assignedAt` (UTC ISO).
- A swap moves B to R (`staffId = R`, `assignedAt` set, `source: "substitute"`, `substituteFor: Q`).
- Pending request(s) in the batch become **approved** (`decidedBy`, `decidedAt`), the same as `PATCH …/requests/{id}` today, in the **same save** as the substitutions. If the dean cancels the preview, the request stays pending and nothing changes. An emergency request is already approved, so cancelling leaves its committees as they are (the issues tab shows them, as today).
- `rev + 1`, `updatedBy`, `updatedAt`, as for every save.
- **Audit** (designer's call after the builder check): for each request that this apply approves, the same `request` entry `DecideRequest` writes today (`"موافقة على طلب {id} — {name}"`), so approvals stay visible as approvals; plus one entry per apply of kind `assign` (existing kind, so the audit view needs no change), with `added`/`removed` rows from the existing `AssignmentDiff` and the note `"بدلاء لعذر {requestId} — {excused name}"` (a batch lists the request ids).

### Server parts

- **Domain** — new `Legan.Domain/Scheduling/`:
  - `ScheduleRules`: port of `createContext`, `blockHits`, `reasons`, `score`, settings defaults (`maxGap` 30, `maxPerDay` 5, `headTitles` default `['مدرس مساعد']`; a comma/Arabic-comma separated string is accepted, as in JS).
  - `SubstitutePlanner`: seats → ladder → one swap → plan.
  - `Assignment` gains typed `SubstituteFor`, `RequestId`, `AssignedAt` (still round-trip safe).
- **Application** — `PreviewSubstitutes` (read-only) and `ApplySubstitutes` (under the write gate).
- **API** — `POST /api/admin/substitutes/preview` with `{ requestIds }` and `POST /api/admin/substitutes/apply` with `{ rev, requestIds, decisions }`. Both: signed in (any admin, as approving is today), `SameOrigin`, the existing `Failure` → HTTP mapping.
  - **Preview** returns `rev` and one item per seat: `assignmentId`, `sessionId`, `date`, `start`, `end`, `subject`, `role`, `room`, `excusedStaffId` + name, `substitute` (`staffId`, `name`, `title`, `tier`, current hours) or `null`, `swap` (`staffId`, `name`, the moved session's id, time and subject, and `toStaffId` + name) or `null`, `warning` (`nonAcademic`, `empty`).
  - **Apply** takes the plan the dean saw. Under the gate it checks `rev` (stale → 409 `conflict`, like `PUT /state`), re-checks each request's status (approving, rejecting and recording requests do **not** change `rev` today, so this check is what catches a decision made in between), and re-checks every decision against the current rules. Anything no longer valid → 409 with a clear message, and nothing is saved.
- **Member portal** — `POST /api/public/me` adds `substitute: true` and `assignedAt` to the member's own assignments when present. No `substituteFor`, no names, no reasons.

### Browser parts (`wwwroot`)

- `A.approve` and the emergency submit call **preview → dialog → apply** instead of `PATCH` + `reconcile()`. `resolveGo` (auto-resolve) is unchanged.
- **“إيجاد بدلاء”** button on an approved request's card, shown when the excused member still holds an upcoming seat covered by that request; it opens the same preview (designer's call after the builder check).
- **Preview dialog:** one row per seat (date, time, subject, room, role), the substitute with a tier label (`نفس الوظيفة` / `نفس الفئة` / `أكاديمي آخر` / `⚠ غير أكاديمي`), the swap line when there is one, red “سيبقى المكان فاضي” when empty, and the summary “لا تغيير على أي عضو آخر” plus counts. Buttons: `موافقة وحفظ` / `إلغاء`. Styling follows the existing dialogs.
- **Member portal:** a `بديل` badge on substitute assignments; rows with `assignedAt` after the member's last visit get a highlight and a one-line notice. The last visit is kept in `localStorage` per code (wrapped in try/catch; without it, nothing is highlighted).
- Bump the static files' `?v=` query.

### Keeping the two engines in agreement (parity test)

A test in `Legan.Tests` runs `scheduler.js` in Node and, for the seed data, `Fixtures/all-fields.json` and the legacy expected state, compares — for every session × role × staff member — the set of reasons from JS `Sched.candidates` with C# `ScheduleRules`. Any difference fails the build. If `node` is not on PATH the test is **skipped with a message** (it runs on the developer PC). Any later rule change must be made in both places.

### Tests

- **Domain:** each ladder tier for an academic and an admin; heads; `perday`/`gap` respected; the one-swap path; no swap → empty seat; locked assignments; only seats inside the excuse and only from today; sequential choices with no double booking; deterministic result.
- **HTTP:** preview changes nothing (state and `rev` unchanged); apply approves, applies and writes the `request` + `assign` audit entries; a request approved or rejected by someone else between preview and apply → 409; a rejected request → 400; stale `rev` → 409; a decision invalidated in between → 409 and nothing saved; anonymous → 401; cross-origin → 403; unknown request → 404; **only the excused member and the swap partner changed** (diff of all other assignments is empty); `/me` shows the substitute flag and not the excused member.
- The existing 221 tests stay green. The browser parts are checked with a Playwright walk-through, as in Project 1.

## Constraints

- .NET 8, no new libraries. Node is used only by the parity test.
- Data stays the single JSON document (Project 1's repository). `rev` optimistic concurrency and the single write gate apply.
- Arabic UI, RTL, existing CSP (no inline scripts). Code and API messages in English.
- README-AR gets a new `## v6.1` section.

## Left to the builder

- Class, file and DTO names beyond the fields listed; how the dialog markup is split across `excuses.js`/`admin.js`.
- Exact Arabic wording, following the tone of existing dialogs.
- How the parity test invokes Node.
