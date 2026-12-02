using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Application.Abstractions;
using Legan.Application.Common;
using Legan.Domain.History;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;

namespace Legan.Application.Admin;

// The full editable state, as the admin screens load it. Serialise it with LeganJson.Options.
public sealed class GetAdminState(IScheduleRepository repo)
{
    public Task<ScheduleState> ExecuteAsync() => repo.GetStateAsync();
}

// Saves the admin's edited state: validate → rev check → audit diff → save. Only the editable sections are copied;
// requests are never written here.
public sealed class SaveAdminState(IScheduleRepository repo, IWriteGate gate, IClock clock)
{
    public async Task<Result<int>> ExecuteAsync(JsonObject body, string actor)
    {
        ScheduleState incoming;
        try { incoming = LeganJson.ReadTolerant<ScheduleState>(body); }
        catch (JsonException) { return Failure.Invalid("Invalid data"); }
        var problem = ScheduleValidator.Validate(incoming);
        if (problem != null) return Failure.Invalid(problem);
        await gate.WaitAsync();
        try
        {
            var state = await repo.GetStateAsync();
            var rev = state.Rev ?? 0;
            // Optimistic concurrency: two people editing at once must not overwrite each other silently.
            if (incoming.Rev != rev)
                return new Failure(409, "conflict", "The schedule was changed by someone else. Reload and try again.", rev);
            var before = new ScheduleState
            {
                Settings = state.Settings, Staff = state.Staff, Rooms = state.Rooms, Sessions = state.Sessions,
                Assignments = state.Assignments, Busy = state.Busy, Subjects = state.Subjects,
            };
            state.Settings = incoming.Settings; state.Staff = incoming.Staff; state.Rooms = incoming.Rooms;
            state.Sessions = incoming.Sessions; state.Assignments = incoming.Assignments; state.Busy = incoming.Busy;
            if (incoming.Subjects is not null) state.Subjects = incoming.Subjects;
            var note = incoming.Extra?.TryGetValue("note", out var n) == true ? LeganJson.JsonText(n).Trim() : "";
            var change = AssignmentDiff.Compare(before, state, note.Length > 200 ? note[..200] : note);
            if (change != null)
            {
                var audit = await repo.GetAuditAsync();
                AuditLog.Append(audit, AuditLog.Entry(actor, change.Kind, change.Text, clock.UtcNow, change.Added, change.Removed));
                repo.StageAudit(audit);
            }
            state.Rev = rev + 1;
            state.UpdatedBy = actor;
            state.UpdatedAt = clock.UtcNow.ToString("O");
            repo.StageState(state);
            await repo.SaveChangesAsync();
            return rev + 1;
        }
        finally { gate.Release(); }
    }
}

// assignments: remove every assignment (exams stay) · schedule: exams + assignments · all: + requests, busy blocks, rooms
// fresh: + staff and subjects (empty system; settings and admin accounts stay) · seed: restore seed.json, keeping settings.
public sealed class ResetState(IScheduleRepository repo, ISeedSource seed, IWriteGate gate, IClock clock)
{
    public async Task<Result<int>> ExecuteAsync(string? scope, bool isDean, string actor)
    {
        var s = scope ?? "";
        if (!StateConstants.ResetScopes.Contains(s)) return Failure.Invalid("Invalid scope");
        if (s is "all" or "fresh" or "seed" && !isDean) return Failure.Forbidden;
        await gate.WaitAsync();
        try
        {
            var state = await repo.GetStateAsync();
            var rev = state.Rev ?? 0;
            if (s == "seed")
            {
                var fromSeed = seed.ReadSeed();
                fromSeed.Settings = state.Settings;
                state = fromSeed;
            }
            else
            {
                state.Assignments = [];
                if (s is "schedule" or "all" or "fresh") state.Sessions = [];
                if (s is "all" or "fresh") { state.Requests = []; state.Busy = []; state.Rooms = []; }
                if (s == "fresh") { state.Staff = []; state.Subjects = []; }
            }
            var audit = await repo.GetAuditAsync();
            AuditLog.Append(audit, AuditLog.Entry(actor, "reset", StateConstants.ResetNote(s), clock.UtcNow));
            repo.StageAudit(audit);
            state.Rev = rev + 1;
            state.UpdatedBy = actor;
            state.UpdatedAt = clock.UtcNow.ToString("O");
            repo.StageState(state);
            await repo.SaveChangesAsync();
            return rev + 1;
        }
        finally { gate.Release(); }
    }
}
