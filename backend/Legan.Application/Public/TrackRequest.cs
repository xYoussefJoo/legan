using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Legan.Application.Abstractions;
using Legan.Application.Common;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;
using static Legan.Application.Public.PublicProjections;

namespace Legan.Application.Public;

// Follow a request with its tracking code (no login needed). Returns only that request, with the member's first name.
public sealed class TrackRequest(IScheduleRepository repo, IAttemptLimiter limiter)
{
    public async Task<Result<JsonObject>> ExecuteAsync(string ip, string? code)
    {
        if (limiter.IsLocked("code", ip, 10)) return new Failure(429, "locked", "Too many attempts");
        var t = (code ?? "").Trim().ToUpperInvariant();
        var state = await repo.GetStateAsync();
        var req = Regex.IsMatch(t, "^[A-Z0-9]{8}$") ? state.Requests!.OfType<AbsenceRequest>().FirstOrDefault(r => (r.Track ?? "") == t) : null;
        if (req == null) { limiter.Fail("code", ip); return new Failure(404, "badtrack", "Unknown tracking code"); }
        var staffName = state.Staff!.OfType<Staff>().Where(p => (p.Id ?? "") == (req.StaffId ?? "")).Select(p => p.Name ?? "").FirstOrDefault() ?? "";
        var result = Request(req);
        result["staffName"] = staffName.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "";
        return result;
    }
}
