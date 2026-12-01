using Legan.Application.Abstractions;
using Legan.Application.Common;
using Legan.Application.Contracts;
using Legan.Domain.Requests;
using static Legan.Application.Public.PublicProjections;

namespace Legan.Application.Public;

public sealed record SubmittedRequest(string Id, string Track);

// A member submits an absence request with their access code; it waits for a decision ("pending").
public sealed class SubmitRequest(IScheduleRepository repo, IAttemptLimiter limiter, IWriteGate gate, IClock clock)
{
    public async Task<Result<SubmittedRequest>> ExecuteAsync(string ip, RequestInput input)
    {
        if (limiter.IsLocked("code", ip, 10)) return new Failure(429, "locked", "Too many attempts");
        await gate.WaitAsync();
        try
        {
            var state = await repo.GetStateAsync();
            var me = FindStaffByCode(state, input.Code);
            if (me == null) { limiter.Fail("code", ip); return new Failure(404, "badcode", "Unknown code"); }
            var requests = state.Requests!;
            var myPending = requests.Count(r => (r?.StaffId ?? "") == (me.Id ?? "") && (r?.Status ?? "") == "pending");
            if (myPending >= 10) return new Failure(429, "toomany", "Too many pending requests");
            var (req, error) = RequestRules.Build(new RequestDraft(input.Kind, input.DateFrom, input.DateTo, input.Start, input.End, input.Reason, input.Weekdays, input.Dates), me.Id ?? "", clock.UtcNow);
            if (req == null) return Failure.Invalid(error!);
            var serial = RequestRules.NextSerial(requests);
            req.Id = RequestRules.FormatId(serial); req.Serial = serial; req.Status = "pending"; req.By = "staff"; req.Track = RequestRules.NewTrack(requests);
            requests.Insert(0, req);
            repo.StageState(state);
            await repo.SaveChangesAsync();
            return new SubmittedRequest(req.Id, req.Track);
        }
        finally { gate.Release(); }
    }
}
