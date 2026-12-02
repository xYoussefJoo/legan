using System.Text.Json.Nodes;
using Legan.Application.Abstractions;
using Legan.Application.Common;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;
using Legan.Domain.Scheduling;
using static Legan.Application.Public.PublicProjections;

namespace Legan.Application.Public;

// The member portal: a staff member (6-digit code) sees their assignments, their committees and their own requests.
public sealed class GetMemberSchedule(IScheduleRepository repo, IAttemptLimiter limiter, IClock clock)
{
    public async Task<Result<JsonObject>> ExecuteAsync(string ip, string? code)
    {
        if (limiter.IsLocked("code", ip, 10)) return new Failure(429, "locked", "Too many attempts");
        var state = await repo.GetStateAsync();
        var me = FindStaffByCode(state, code);
        if (me == null) { limiter.Fail("code", ip); return new Failure(404, "badcode", "Unknown code"); }
        var id = me.Id ?? "";
        var mine = new JsonArray();
        var all = state.Assignments!.OfType<Assignment>().ToList();
        var names = state.Staff!.OfType<Staff>().ToDictionary(p => p.Id ?? "", p => p.Name ?? "");
        var mySessions = new HashSet<string>();
        foreach (var a in all.Where(a => (a.StaffId ?? "") == id))
        {
            var row = new JsonObject { ["sessionId"] = a.SessionId ?? "", ["role"] = a.Role ?? "", ["room"] = Raw(a.Room), ["cls"] = Raw(a.Cls) };
            // Filled as a substitute: the member sees that and when — never whom they replace or why.
            if (a.Source == SubstitutePlanner.Source) { row["substitute"] = true; row["assignedAt"] = a.AssignedAt ?? ""; }
            mine.Add(row);
            mySessions.Add(a.SessionId ?? "");
        }
        // Everyone else assigned to the same exams (head, room colleagues, reserves) so the member sees the full committee.
        var team = new JsonArray();
        foreach (var a in all.Where(a => mySessions.Contains(a.SessionId ?? "")))
            team.Add(new JsonObject
            {
                ["sessionId"] = a.SessionId ?? "", ["role"] = a.Role ?? "", ["room"] = Raw(a.Room), ["cls"] = Raw(a.Cls),
                ["name"] = names.GetValueOrDefault(a.StaffId ?? "", ""), ["me"] = (a.StaffId ?? "") == id,
            });
        var reqs = new JsonArray();
        foreach (var r in state.Requests!.OfType<AbsenceRequest>().Where(r => (r.StaffId ?? "") == id)) reqs.Add(Request(r));
        return new JsonObject
        {
            ["staff"] = new JsonObject { ["name"] = me.Name ?? "", ["title"] = me.Title ?? "" },
            ["assignments"] = mine, ["team"] = team, ["requests"] = reqs, ["today"] = clock.EgyptToday(),
        };
    }
}
