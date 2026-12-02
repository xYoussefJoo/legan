using System.Globalization;
using System.Security.Cryptography;
using Legan.Domain.Schedule;
using static Legan.Domain.Schedule.DateText;

namespace Legan.Domain.Requests;

public static class RequestRules
{
    // Validates an absence request and returns it normalised, or an error message.
    public static (AbsenceRequest? Request, string? Error) Build(RequestDraft i, string staffId, DateTime utcNow)
    {
        var kind = i.Kind ?? "";
        if (!StateConstants.RequestKinds.Contains(kind)) return (null, "Invalid request type");
        // Three shapes: specific (non-consecutive) dates, weekly weekdays (optionally bounded), or a from–to range.
        var weekdays = (i.Weekdays ?? []).Distinct().ToArray();
        var dates = (i.Dates ?? []).Where(d => !string.IsNullOrWhiteSpace(d)).Distinct().OrderBy(d => d, StringComparer.Ordinal).ToArray();
        if (weekdays.Any(w => w < 0 || w > 6) || weekdays.Length > 7) return (null, "Invalid weekdays");
        if (dates.Length > 60 || dates.Any(d => !IsDate(d))) return (null, "Invalid dates");
        var from = i.DateFrom ?? ""; var to = string.IsNullOrWhiteSpace(i.DateTo) ? from : i.DateTo!;
        if (dates.Length > 0) { from = dates[0]; to = dates[^1]; weekdays = []; }
        else if (weekdays.Length > 0)
        {
            if (from.Length > 0 && !IsDate(from) || to.Length > 0 && !IsDate(to) || from.Length > 0 && to.Length > 0 && string.CompareOrdinal(from, to) > 0) return (null, "Invalid dates");
        }
        else
        {
            if (!IsDate(from) || !IsDate(to) || string.CompareOrdinal(from, to) > 0) return (null, "Invalid dates");
            if (DayNumber(to) - DayNumber(from) > 120) return (null, "Period is too long");
        }
        var st = i.Start ?? ""; var en = i.End ?? "";
        if ((st.Length > 0 || en.Length > 0) && (!IsTime(st) || !IsTime(en) || string.CompareOrdinal(st, en) >= 0)) return (null, "Invalid time range");
        var reason = (i.Reason ?? "").Trim();
        if (reason.Length < 3 || reason.Length > 1000) return (null, "Reason is required");
        return (new AbsenceRequest
        {
            StaffId = staffId, Kind = kind, DateFrom = from, DateTo = to, Start = st, End = en, Reason = reason,
            Created = utcNow.ToString("O"), Weekdays = [.. weekdays], Dates = [.. dates],
        }, null);
    }

    // Short tracking code the member keeps to follow the request (no ambiguous characters like 0/O, 1/I).
    public static string NewTrack(IEnumerable<AbsenceRequest?> existing)
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var used = new HashSet<string>(existing.Select(r => r?.Track ?? ""));
        while (true)
        {
            var t = new string(Enumerable.Range(0, 8).Select(_ => alphabet[RandomNumberGenerator.GetInt32(alphabet.Length)]).ToArray());
            if (used.Add(t)) return t;
        }
    }

    public static int NextSerial(IEnumerable<AbsenceRequest?> existing) => existing.Select(r => r?.Serial ?? 0).DefaultIfEmpty(0).Max() + 1;

    public static string FormatId(int serial) => "RQ-" + serial.ToString("D4", CultureInfo.InvariantCulture);
}
