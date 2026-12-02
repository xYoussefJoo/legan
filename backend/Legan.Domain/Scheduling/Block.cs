using System.Globalization;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;

namespace Legan.Domain.Scheduling;

// Time helpers with the exact behaviour of scheduler.js (toMin, dur, overlap, weekday).
public static class Clock
{
    // "HH:mm" → minutes; a part that is not a number counts as 0, like JS Number(x) || 0.
    public static double ToMin(string? t)
    {
        var p = (t ?? "").Split(':');
        return Part(p[0]) * 60 + (p.Length > 1 ? Part(p[1]) : 0);
        static double Part(string s) => double.TryParse(s.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) && !double.IsNaN(v) ? v : 0;
    }

    public static double Dur(Session s) => Math.Max(0, ToMin(s.End) - ToMin(s.Start));

    public static bool Overlap(double a1, double a2, double b1, double b2) => a1 < b2 && b1 < a2;

    // 0 = Sunday … 6 = Saturday; -1 for a date that does not parse (never matches a weekday list).
    public static int Weekday(string? date) =>
        DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? (int)d.DayOfWeek : -1;
}

// A period someone cannot invigilate: a busy block (teaching…) or an absence request.
// Listed dates, or weekdays (optionally within dateFrom–dateTo), or a dateFrom–dateTo range; an optional time window.
public sealed record Block(IReadOnlyList<string>? Dates, IReadOnlyList<int>? Weekdays, string? DateFrom, string? DateTo, string? Start, string? End)
{
    public static Block From(BusyBlock b) => new(b.Dates, b.Weekdays, b.DateFrom, b.DateTo, b.Start, b.End);
    public static Block From(AbsenceRequest r) => new(r.Dates, r.Weekdays, r.DateFrom, r.DateTo, r.Start, r.End);

    // Port of scheduler.js blockHits(b, s).
    public bool Hits(Session s)
    {
        var date = s.Date ?? "";
        if (Dates is { Count: > 0 })
        {
            if (!Dates.Contains(date)) return false;
        }
        else if (Weekdays is { Count: > 0 })
        {
            if (!Weekdays.Contains(Clock.Weekday(date))) return false;
            if (!string.IsNullOrEmpty(DateFrom) && string.CompareOrdinal(date, DateFrom) < 0) return false;
            if (!string.IsNullOrEmpty(DateTo) && string.CompareOrdinal(date, DateTo) > 0) return false;
        }
        else
        {
            if (string.IsNullOrEmpty(DateFrom)) return false;
            var to = string.IsNullOrEmpty(DateTo) ? DateFrom : DateTo;
            if (string.CompareOrdinal(date, DateFrom) < 0 || string.CompareOrdinal(date, to) > 0) return false;
        }
        if (string.IsNullOrEmpty(Start) || string.IsNullOrEmpty(End)) return true; // whole day
        return Clock.Overlap(Clock.ToMin(Start), Clock.ToMin(End), Clock.ToMin(s.Start), Clock.ToMin(s.End));
    }
}
