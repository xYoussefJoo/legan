using System.Text.Json.Nodes;
using Legan.Application.Abstractions;
using Legan.Application.Common;
using Legan.Application.Contracts;
using Legan.Domain.History;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;

namespace Legan.Application.Admin;

static class AuditTrail
{
    // Adds one entry to the audit log in the current unit of work.
    public static async Task RecordAsync(IScheduleRepository repo, IClock clock, string by, string kind, string note)
    {
        var audit = await repo.GetAuditAsync();
        AuditLog.Append(audit, AuditLog.Entry(by, kind, note, clock.UtcNow));
        repo.StageAudit(audit);
    }

    public static string Cut(string? text, int max) => (text ?? "").Trim() is { Length: > 0 } n ? n[..Math.Min(n.Length, max)] : "";
}

public sealed class GetPendingSummary(IScheduleRepository repo)
{
    public async Task<JsonObject> ExecuteAsync()
    {
        var reqs = (await repo.GetStateAsync()).Requests!;
        return new JsonObject { ["pending"] = reqs.Count(r => (r?.Status ?? "") == "pending"), ["latest"] = reqs.FirstOrDefault()?.Id ?? "" };
    }
}

// The dean / coordinator records an absence directly (e.g. an accident). It is approved immediately and signed by them.
public sealed class RecordAdminRequest(IScheduleRepository repo, IWriteGate gate, IClock clock)
{
    public async Task<Result<string>> ExecuteAsync(AdminRequestInput input, string actor)
    {
        await gate.WaitAsync();
        try
        {
            var state = await repo.GetStateAsync();
            if (!state.Staff!.Any(p => (p?.Id ?? "") == input.StaffId)) return Failure.Invalid("Unknown staff member");
            var (req, error) = RequestRules.Build(new RequestDraft(input.Kind, input.DateFrom, input.DateTo, input.Start, input.End, input.Reason, input.Weekdays, input.Dates), input.StaffId ?? "", clock.UtcNow);
            if (req == null) return Failure.Invalid(error!);
            var requests = state.Requests!;
            var serial = RequestRules.NextSerial(requests);
            req.Id = RequestRules.FormatId(serial); req.Serial = serial; req.Status = "approved"; req.By = "admin"; req.Track = RequestRules.NewTrack(requests);
            req.CreatedBy = actor; req.DecidedBy = actor; req.DecidedAt = clock.UtcNow.ToString("O");
            req.DecisionNote = AuditTrail.Cut(input.Note, 500);
            requests.Insert(0, req);
            repo.StageState(state);
            await repo.SaveChangesAsync();
            return req.Id;
        }
        finally { gate.Release(); }
    }
}

public sealed class DecideRequest(IScheduleRepository repo, IWriteGate gate, IClock clock)
{
    public async Task<Result<bool>> ExecuteAsync(string id, DecisionInput input, string actor)
    {
        if (input.Status is not ("approved" or "rejected" or "pending")) return Failure.Invalid("Invalid decision");
        if (input.Status == "rejected" && string.IsNullOrWhiteSpace(input.Note)) return new Failure(400, "note", "A note is required when rejecting");
        await gate.WaitAsync();
        try
        {
            var state = await repo.GetStateAsync();
            var req = state.Requests!.OfType<AbsenceRequest>().FirstOrDefault(r => (r.Id ?? "") == id);
            if (req == null) return Failure.NotFound;
            req.Status = input.Status;
            req.DecidedBy = input.Status == "pending" ? "" : actor;
            req.DecidedAt = input.Status == "pending" ? "" : clock.UtcNow.ToString("O");
            req.DecisionNote = AuditTrail.Cut(input.Note, 500);
            var who = state.Staff!.FirstOrDefault(p => (p?.Id ?? "") == (req.StaffId ?? ""));
            var verb = input.Status == "approved" ? "موافقة على" : input.Status == "rejected" ? "رفض" : "إعادة للمراجعة";
            await AuditTrail.RecordAsync(repo, clock, actor, "request", $"{verb} طلب {id} — {who?.Name ?? ""}");
            repo.StageState(state);
            await repo.SaveChangesAsync();
            return true;
        }
        finally { gate.Release(); }
    }
}
