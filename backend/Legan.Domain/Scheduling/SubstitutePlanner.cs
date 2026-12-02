using Legan.Domain.Requests;
using Legan.Domain.Schedule;

namespace Legan.Domain.Scheduling;

// Finds substitutes for an excused member's upcoming seats: like for like, academic first, and nobody else moves
// except at most one same-day swap per seat. Plan() never changes the state; Apply() writes a plan into it.
public static class SubstitutePlanner
{
    public const string Source = "substitute";
    static readonly string[] AcademicCategories = ["assistant", "teacher", "doctor"];

    static bool IsAcademic(Staff? p) => AcademicCategories.Contains(p?.Category ?? "");
    static string Title(Staff? p) => (p?.Title ?? "").Trim();

    public static SubstitutePlan Plan(ScheduleState state, IReadOnlyList<AbsenceRequest> requests, string today)
    {
        var rules = ScheduleRules.Create(state, requests.Where(r => r.Status != "approved"));
        var touched = new HashSet<string>();           // assignment ids this plan already uses — swaps never chain
        var planned = new HashSet<Assignment>();
        var seats = new List<SeatPlan>();
        foreach (var request in requests)
        {
            var excusedId = request.StaffId ?? "";
            var block = Block.From(request);
            var mine = rules.Of(excusedId)
                .Select(a => (a, s: rules.SessionOf(a.SessionId ?? "")))
                .Where(x => x.s is not null && string.CompareOrdinal(x.s.Date, today) >= 0 && block.Hits(x.s) && !planned.Contains(x.a))
                .OrderBy(x => x.s!.Date, StringComparer.Ordinal).ThenBy(x => Clock.ToMin(x.s!.Start)).ThenBy(x => Clock.ToMin(x.s!.End))
                .ThenBy(x => x.a.Id, StringComparer.Ordinal)
                .ToList();
            foreach (var (seat, session) in mine)
            {
                planned.Add(seat);
                rules.Remove(seat);
                seats.Add(PlanSeat(rules, seat, session!, excusedId, request.Id ?? "", touched));
            }
        }
        return new SubstitutePlan(seats);
    }

    static SeatPlan PlanSeat(ScheduleRules rules, Assignment seat, Session s, string excusedId, string requestId, HashSet<string> touched)
    {
        var role = seat.Role ?? "";
        var tiers = Ladder(rules, rules.StaffOf(excusedId), exclude: [excusedId]);
        var excusedAcademic = IsAcademic(rules.StaffOf(excusedId));
        SeatPlan Seat(string? sub, int? tier, SwapPlan? swap) => new(seat.Id ?? "", s.Id ?? "", excusedId, requestId, sub, tier, swap,
            sub is null ? SeatWarning.Empty : excusedAcademic && tier == 4 ? SeatWarning.NonAcademic : null);

        // 1. A free candidate, tier by tier.
        if (Best(rules, tiers, s, role) is { } direct)
        {
            rules.Add(Shadow(seat, direct.Id));
            touched.Add(seat.Id ?? "");
            return Seat(direct.Id, direct.Tier, null);
        }

        // 2. One swap: Q is blocked only by one of their own unlocked committees B that day; R takes B, Q takes the seat.
        foreach (var (q, qTier) in Ordered(rules, tiers, s, role))
        {
            var sameDay = rules.Of(q).Where(b => b.Locked != true && !touched.Contains(b.Id ?? "") && b.SessionId != s.Id
                && rules.SessionOf(b.SessionId ?? "")?.Date == s.Date).ToList();
            foreach (var b in sameDay)
            {
                if (rules.Reasons(q, s, role, ignore: b).Count > 0) continue;
                var sb = rules.SessionOf(b.SessionId ?? "")!;
                rules.Remove(b);
                var forB = Best(rules, Ladder(rules, rules.StaffOf(q), exclude: [excusedId, q]), sb, b.Role ?? "");
                if (forB is null) { rules.Add(b); continue; }
                rules.Add(Shadow(b, forB.Value.Id));
                rules.Add(Shadow(seat, q));
                touched.Add(b.Id ?? ""); touched.Add(seat.Id ?? "");
                return Seat(q, qTier, new SwapPlan(b.Id ?? "", q, forB.Value.Id));
            }
        }
        return Seat(null, null, null);
    }

    // The ladder relative to `like`: each tier is a filter over the other staff (first matching tier wins).
    static List<(int Tier, Func<Staff, bool> In)> Ladder(ScheduleRules rules, Staff? like, string[] exclude)
    {
        var title = Title(like); var category = like?.Category ?? "";
        bool Ok(Staff p) => !exclude.Contains(p.Id ?? "");
        var list = new List<(int, Func<Staff, bool>)>
        {
            (1, p => Ok(p) && title.Length > 0 && Title(p) == title),
            (2, p => Ok(p) && category.Length > 0 && (p.Category ?? "") == category),
        };
        if (IsAcademic(like))
        {
            list.Add((3, p => Ok(p) && IsAcademic(p)));
            list.Add((4, p => Ok(p) && !IsAcademic(p)));
        }
        else list.Add((3, p => Ok(p) && IsAcademic(p)));
        return list;
    }

    // Every candidate in ladder order: tier, then fairness score, then staff id.
    static IEnumerable<(string Id, int Tier)> Ordered(ScheduleRules rules, List<(int Tier, Func<Staff, bool> In)> tiers, Session s, string role)
    {
        var seen = new HashSet<string>();
        foreach (var (tier, isIn) in tiers)
        {
            var members = rules.Staff.Where(p => isIn(p) && seen.Add(p.Id ?? "")).Select(p => p.Id ?? "")
                .OrderBy(id => rules.Score(id, s, role)).ThenBy(id => id, StringComparer.Ordinal).ToList();
            foreach (var id in members) yield return (id, tier);
        }
    }

    static (string Id, int Tier)? Best(ScheduleRules rules, List<(int Tier, Func<Staff, bool> In)> tiers, Session s, string role)
    {
        foreach (var c in Ordered(rules, tiers, s, role))
            if (rules.Reasons(c.Id, s, role).Count == 0) return c;
        return null;
    }

    // A planning-only copy of an assignment held by someone else (the state is never changed by Plan).
    static Assignment Shadow(Assignment a, string staffId) => new() { Id = a.Id, SessionId = a.SessionId, StaffId = staffId, Role = a.Role, Locked = a.Locked };

    // Writes a plan: each excused seat is removed; its substitute gets a new assignment in the same place; a swap moves B.
    public static void Apply(ScheduleState state, SubstitutePlan plan, DateTime utcNow, Func<string> newId)
    {
        var list = state.Assignments ??= [];
        var at = utcNow.ToString("O");
        foreach (var seat in plan.Seats)
        {
            var old = list.FirstOrDefault(a => a?.Id == seat.AssignmentId && a.StaffId == seat.ExcusedStaffId && a.SessionId == seat.SessionId);
            if (old is null) continue;
            list.Remove(old);
            if (seat.SubstituteId is null) continue;
            list.Add(new Assignment
            {
                Id = newId(), SessionId = old.SessionId, StaffId = seat.SubstituteId, Role = old.Role, Room = old.Room, Cls = old.Cls,
                Locked = old.Locked, Source = Source, SubstituteFor = seat.ExcusedStaffId, RequestId = seat.RequestId, AssignedAt = at,
            });
            if (seat.Swap is { } swap && list.FirstOrDefault(a => a?.Id == swap.MovedAssignmentId && a.StaffId == swap.FromStaffId) is { } moved)
            {
                moved.StaffId = swap.ToStaffId;
                moved.Source = Source;
                moved.SubstituteFor = swap.FromStaffId;
                moved.AssignedAt = at;
            }
        }
    }
}
