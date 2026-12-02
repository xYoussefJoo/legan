using System.Text.Json.Nodes;
using Legan.Application.Abstractions;
using Legan.Application.Common;
using Legan.Application.Contracts;
using Legan.Domain.History;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;
using Legan.Domain.Scheduling;
using Legan.Domain.Serialization;
using static Legan.Application.Public.PublicProjections;

namespace Legan.Application.Admin;

static class SubstituteRequests
{
    // The requests of a batch, in the given order: each must exist and be pending or approved.
    public static Result<List<AbsenceRequest>> Load(ScheduleState state, IEnumerable<string?> ids)
    {
        var list = new List<AbsenceRequest>();
        foreach (var id in ids)
        {
            var r = (state.Requests ?? []).OfType<AbsenceRequest>().FirstOrDefault(x => (x.Id ?? "") == id);
            if (r is null) return Failure.NotFound;
            if (r.Status is not ("pending" or "approved")) return Failure.Invalid("Request is not pending or approved");
            list.Add(r);
        }
        return list.Count == 0 ? Failure.Invalid("No requests") : list;
    }
}

// What would change if these excuses were approved now: one item per affected seat. Changes nothing.
public sealed class PreviewSubstitutes(IScheduleRepository repo, IClock clock)
{
    public async Task<Result<JsonObject>> ExecuteAsync(SubstitutesInput input)
    {
        var state = await repo.GetStateAsync();
        var loaded = SubstituteRequests.Load(state, input.RequestIds ?? []);
        if (!loaded.Ok) return loaded.Error!;
        var requests = loaded.Value!;
        var plan = SubstitutePlanner.Plan(state, requests, clock.EgyptToday());
        var rules = ScheduleRules.Create(state); // before the change: names, titles, current hours
        string Name(string? id) => rules.StaffOf(id ?? "")?.Name ?? "";
        var assignments = (state.Assignments ?? []).OfType<Assignment>().ToList();

        var items = new JsonArray();
        foreach (var seat in plan.Seats)
        {
            var a = assignments.First(x => x.Id == seat.AssignmentId && x.StaffId == seat.ExcusedStaffId);
            var s = rules.SessionOf(seat.SessionId)!;
            JsonNode? sub = null, swap = null;
            if (seat.SubstituteId is { } sid)
            {
                var p = rules.StaffOf(sid);
                sub = new JsonObject { ["staffId"] = sid, ["name"] = p?.Name ?? "", ["title"] = p?.Title ?? "", ["tier"] = seat.Tier, ["hours"] = Math.Round(rules.Minutes(sid) / 60, 2) };
            }
            if (seat.Swap is { } w)
            {
                var moved = assignments.First(x => x.Id == w.MovedAssignmentId && x.StaffId == w.FromStaffId);
                var ms = rules.SessionOf(moved.SessionId ?? "")!;
                swap = new JsonObject
                {
                    ["assignmentId"] = w.MovedAssignmentId, ["sessionId"] = ms.Id ?? "", ["date"] = ms.Date ?? "", ["start"] = ms.Start ?? "", ["end"] = ms.End ?? "",
                    ["subject"] = ms.Subject ?? "", ["fromStaffId"] = w.FromStaffId, ["fromName"] = Name(w.FromStaffId), ["toStaffId"] = w.ToStaffId, ["toName"] = Name(w.ToStaffId),
                };
            }
            items.Add(new JsonObject
            {
                ["assignmentId"] = seat.AssignmentId, ["sessionId"] = seat.SessionId, ["date"] = s.Date ?? "", ["start"] = s.Start ?? "", ["end"] = s.End ?? "",
                ["subject"] = s.Subject ?? "", ["grade"] = s.Grade ?? "", ["role"] = a.Role ?? "", ["room"] = Raw(a.Room), ["cls"] = Raw(a.Cls),
                ["excusedStaffId"] = seat.ExcusedStaffId, ["excusedName"] = Name(seat.ExcusedStaffId), ["substitute"] = sub, ["swap"] = swap, ["warning"] = seat.Warning,
            });
        }
        return new JsonObject
        {
            ["rev"] = state.Rev ?? 0,
            ["requests"] = new JsonArray(requests.Select(r => (JsonNode?)new JsonObject { ["id"] = r.Id ?? "", ["status"] = r.Status ?? "", ["staffId"] = r.StaffId ?? "", ["name"] = Name(r.StaffId) }).ToArray()),
            ["items"] = items,
            ["summary"] = new JsonObject
            {
                ["seats"] = plan.Seats.Count, ["filled"] = plan.Seats.Count(x => x.SubstituteId != null), ["swaps"] = plan.Seats.Count(x => x.Swap != null),
                ["empty"] = plan.Seats.Count(x => x.Warning == SeatWarning.Empty), ["nonAcademic"] = plan.Seats.Count(x => x.Warning == SeatWarning.NonAcademic),
            },
        };
    }
}

// Approves the excuses and writes the substitutes the dean confirmed — only if nothing changed since the preview.
public sealed class ApplySubstitutes(IScheduleRepository repo, IWriteGate gate, IClock clock)
{
    static readonly Failure Changed = new(409, "changed", "The schedule or the excuse changed since the preview. Preview the substitutes again.");

    public async Task<Result<int>> ExecuteAsync(ApplySubstitutesInput input, string actor)
    {
        var refs = input.Requests ?? [];
        if (refs.Length == 0) return Failure.Invalid("No requests");
        await gate.WaitAsync();
        try
        {
            var state = await repo.GetStateAsync();
            var rev = state.Rev ?? 0;
            if (input.Rev != rev) return new Failure(409, "conflict", "The schedule was changed by someone else. Reload and try again.", rev);
            // A request decided by someone else since the preview (this does not change rev) → "changed", before any other check.
            foreach (var r in refs)
                if ((state.Requests ?? []).OfType<AbsenceRequest>().FirstOrDefault(x => (x.Id ?? "") == r.Id) is { } stored && stored.Status != r.Status)
                    return Changed;
            var loaded = SubstituteRequests.Load(state, refs.Select(r => r.Id));
            if (!loaded.Ok) return loaded.Error!;
            var requests = loaded.Value!;

            // The plan is deterministic: recompute it and require exactly what the dean saw.
            var plan = SubstitutePlanner.Plan(state, requests, clock.EgyptToday());
            var decisions = input.Decisions ?? [];
            if (decisions.Length != plan.Seats.Count || plan.Seats.Zip(decisions).Any(x => !Same(x.First, x.Second))) return Changed;

            var now = clock.UtcNow;
            var before = new ScheduleState
            {
                Settings = state.Settings, Staff = state.Staff, Rooms = state.Rooms, Sessions = state.Sessions, Busy = state.Busy, Subjects = state.Subjects,
                Assignments = (state.Assignments ?? []).Select(a => a is null ? null : LeganJson.Read<Assignment>(LeganJson.ToNode(a))).ToList(),
            };
            var names = (state.Staff ?? []).OfType<Staff>().GroupBy(p => p.Id ?? "").ToDictionary(g => g.Key, g => g.First().Name ?? "");
            foreach (var r in requests.Where(r => r.Status == "pending"))
            {
                r.Status = "approved"; r.DecidedBy = actor; r.DecidedAt = now.ToString("O"); r.DecisionNote = "";
                await AuditTrail.RecordAsync(repo, clock, actor, "request", $"موافقة على طلب {r.Id} — {names.GetValueOrDefault(r.StaffId ?? "", "")}");
            }
            SubstitutePlanner.Apply(state, plan, now, () => "a" + Guid.NewGuid().ToString("N")[..12]);
            var note = $"بدلاء لعذر {string.Join("، ", requests.Select(r => r.Id))} — {string.Join("، ", requests.Select(r => names.GetValueOrDefault(r.StaffId ?? "", "")).Distinct())}";
            if (AssignmentDiff.Compare(before, state, note) is { } change)
            {
                var audit = await repo.GetAuditAsync();
                AuditLog.Append(audit, AuditLog.Entry(actor, change.Kind, change.Text, now, change.Added, change.Removed));
                repo.StageAudit(audit);
            }
            state.Rev = rev + 1;
            state.UpdatedBy = actor;
            state.UpdatedAt = now.ToString("O");
            repo.StageState(state);
            await repo.SaveChangesAsync();
            return rev + 1;
        }
        finally { gate.Release(); }
    }

    static bool Same(SeatPlan seat, SubstituteDecision d) =>
        seat.AssignmentId == d.AssignmentId && seat.SubstituteId == d.SubstituteId
        && seat.Swap?.MovedAssignmentId == d.SwapAssignmentId && seat.Swap?.ToStaffId == d.SwapToId;
}
