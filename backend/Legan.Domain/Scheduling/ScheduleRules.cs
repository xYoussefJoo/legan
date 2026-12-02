using System.Text.Json;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;

namespace Legan.Domain.Scheduling;

// Why someone cannot take a role in a session — the same names as scheduler.js.
public static class Reason
{
    public const string Inactive = "inactive", Role = "role", HeadTitle = "headTitle", Busy = "busy", Professor = "professor",
        Same = "same", Overlap = "overlap", PerDay = "perday", Gap = "gap";
}

// Lower is better, compared field by field (scheduler.js score() without its random tie-break).
// Heads and reserves: same-role count first. Proctors: SameRole is always 0, so the hour band leads.
public readonly record struct ScoreKey(int SameRole, int HourBand, int NotToday, double Minutes, double Count) : IComparable<ScoreKey>
{
    public int CompareTo(ScoreKey o)
    {
        var c = SameRole.CompareTo(o.SameRole); if (c != 0) return c;
        c = HourBand.CompareTo(o.HourBand); if (c != 0) return c;
        c = NotToday.CompareTo(o.NotToday); if (c != 0) return c;
        c = Minutes.CompareTo(o.Minutes); if (c != 0) return c;
        return Count.CompareTo(o.Count);
    }
}

// C# port of the browser engine's rules (scheduler.js createContext / reasons / score) over a working copy of the
// assignments. Must stay equal to scheduler.js: RulesParityTests compares both on real data.
public sealed class ScheduleRules
{
    static readonly string[] DefaultHeadTitles = ["مدرس مساعد"];

    readonly Dictionary<string, Session> _sessions = new();
    readonly Dictionary<string, Staff> _staff = new();
    readonly List<string> _staffOrder = new();
    readonly Dictionary<string, List<Block>> _blocks = new();
    readonly Dictionary<string, List<Session>> _teaches = new();
    readonly Dictionary<string, List<Assignment>> _byStaff = new();
    readonly Dictionary<string, (double Min, int Count)> _load = new();
    readonly double _maxGap, _maxPerDay;
    readonly string[] _headTitles;

    ScheduleRules(ScheduleState state, IEnumerable<AbsenceRequest>? alsoApproved)
    {
        var settings = state.Settings;
        _maxGap = settings?.MaxGap ?? 30;
        _maxPerDay = settings?.MaxPerDay ?? 5;
        _headTitles = HeadTitles(settings);
        foreach (var s in (state.Sessions ?? []).OfType<Session>()) _sessions[s.Id ?? ""] = s;
        foreach (var p in (state.Staff ?? []).OfType<Staff>())
        {
            var id = p.Id ?? "";
            if (!_staff.ContainsKey(id)) _staffOrder.Add(id);
            _staff[id] = p;
        }
        foreach (var b in (state.Busy ?? []).OfType<BusyBlock>()) Push(_blocks, b.StaffId ?? "", Block.From(b));
        foreach (var r in (state.Requests ?? []).OfType<AbsenceRequest>()) if (r.Status == "approved") Push(_blocks, r.StaffId ?? "", Block.From(r));
        foreach (var r in alsoApproved ?? []) Push(_blocks, r.StaffId ?? "", Block.From(r));
        foreach (var s in _sessions.Values) if (!string.IsNullOrEmpty(s.ProfessorId)) Push(_teaches, s.ProfessorId, s);
        foreach (var a in (state.Assignments ?? []).OfType<Assignment>()) Add(a);
    }

    // Rules over the state's assignments. `alsoApproved`: requests to treat as approved (e.g. one being approved now).
    public static ScheduleRules Create(ScheduleState state, IEnumerable<AbsenceRequest>? alsoApproved = null) => new(state, alsoApproved);

    // Absent → the default; an explicit null or empty list → no limit; a "a, b" / "a، b" string kept raw is split (as JS).
    static string[] HeadTitles(ScheduleSettings? settings)
    {
        if (settings is null) return DefaultHeadTitles;
        if (settings.HeadTitles is { } list) return Clean(list);
        if (settings.Extra?.TryGetValue("headTitles", out var raw) == true)
            return raw.ValueKind == JsonValueKind.String ? Clean(raw.GetString()!.Split([',', '،'])) : [];
        return settings.NullKeys.Contains("headTitles") ? [] : DefaultHeadTitles;
        static string[] Clean(IEnumerable<string?> xs) => xs.Select(t => (t ?? "").Trim()).Where(t => t.Length > 0).ToArray();
    }

    static void Push<T>(Dictionary<string, List<T>> m, string key, T value)
    {
        if (!m.TryGetValue(key, out var list)) m[key] = list = [];
        list.Add(value);
    }

    // Staff in the order the browser engine iterates them (first appearance of each id).
    public IReadOnlyList<Staff> Staff => _staffOrder.Select(id => _staff[id]).ToList();
    public Staff? StaffOf(string id) => _staff.GetValueOrDefault(id);
    public Session? SessionOf(string id) => _sessions.GetValueOrDefault(id);
    public IReadOnlyCollection<Assignment> Of(string staffId) => _byStaff.TryGetValue(staffId, out var l) ? l : [];
    public double Minutes(string staffId) => _load.GetValueOrDefault(staffId).Min;

    public void Add(Assignment a)
    {
        if (!_sessions.TryGetValue(a.SessionId ?? "", out var s)) return;
        Push(_byStaff, a.StaffId ?? "", a);
        var l = _load.GetValueOrDefault(a.StaffId ?? "");
        _load[a.StaffId ?? ""] = (l.Min + Clock.Dur(s), l.Count + 1);
    }

    public void Remove(Assignment a)
    {
        if (!_sessions.TryGetValue(a.SessionId ?? "", out var s)) return;
        if (!_byStaff.TryGetValue(a.StaffId ?? "", out var list) || !list.Remove(a)) return;
        var l = _load.GetValueOrDefault(a.StaffId ?? "");
        _load[a.StaffId ?? ""] = (l.Min - Clock.Dur(s), l.Count - 1);
    }

    // Every reason why staffId cannot take role in session s (empty = allowed). `ignore` = an assignment to leave out.
    public IReadOnlyList<string> Reasons(string staffId, Session s, string role, Assignment? ignore = null)
    {
        var p = StaffOf(staffId);
        if (p is null || p.Active == false) return [Reason.Inactive];
        var outList = new List<string>();
        var flag = role switch { "head" => p.CanHead, "proctor" => p.CanProctor, "reserve" => p.CanReserve, _ => null };
        if (flag != true) outList.Add(Reason.Role);
        if (role == "head" && _headTitles.Length > 0 && !_headTitles.Contains((p.Title ?? "").Trim())) outList.Add(Reason.HeadTitle);
        if (_blocks.TryGetValue(staffId, out var blocks) && blocks.Any(b => b.Hits(s))) outList.Add(Reason.Busy);
        if (_teaches.TryGetValue(staffId, out var teaches)
            && teaches.Any(t => t.Date == s.Date && Clock.Overlap(Clock.ToMin(t.Start), Clock.ToMin(t.End), Clock.ToMin(s.Start), Clock.ToMin(s.End))))
            outList.Add(Reason.Professor);
        var day = new List<(double Start, double End)>();
        foreach (var a in Of(staffId))
        {
            if (ReferenceEquals(a, ignore)) continue;
            var o = SessionOf(a.SessionId ?? "");
            if (o is null || o.Date != s.Date) continue;
            if (o.Id == s.Id) { if (!outList.Contains(Reason.Same)) outList.Add(Reason.Same); continue; }
            if (Clock.Overlap(Clock.ToMin(o.Start), Clock.ToMin(o.End), Clock.ToMin(s.Start), Clock.ToMin(s.End)) && !outList.Contains(Reason.Overlap))
                outList.Add(Reason.Overlap);
            day.Add((Clock.ToMin(o.Start), Clock.ToMin(o.End)));
        }
        if (day.Count + 1 > _maxPerDay) outList.Add(Reason.PerDay);
        if (day.Count > 0)
        {
            day.Add((Clock.ToMin(s.Start), Clock.ToMin(s.End)));
            day.Sort((x, y) => x.Start.CompareTo(y.Start));
            var end = day[0].End;
            for (var i = 1; i < day.Count; i++)
            {
                if (day[i].Start - end > _maxGap) { outList.Add(Reason.Gap); break; }
                end = Math.Max(end, day[i].End);
            }
        }
        return outList;
    }

    // Fairness: hours and count weighted by the member's load factor (missing or ≤ 0 → 1).
    public ScoreKey Score(string staffId, Session s, string role)
    {
        var p = StaffOf(staffId);
        var f = p?.Factor is > 0 ? p.Factor.Value : 1;
        var l = _load.GetValueOrDefault(staffId);
        double min = l.Min / f, count = l.Count / f;
        int sameDay = 0, sameRole = 0;
        foreach (var a in Of(staffId))
        {
            if (SessionOf(a.SessionId ?? "")?.Date == s.Date) sameDay++;
            if (a.Role == role) sameRole++;
        }
        var band = (int)Math.Floor(min / 60);
        return new ScoreKey(role is "head" or "reserve" ? sameRole : 0, band, sameDay > 0 ? 0 : 1, min, count);
    }
}
