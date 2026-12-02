namespace Legan.Domain.Scheduling;

// One extra move that frees a substitute: MovedAssignmentId goes from FromStaffId (who takes the seat) to ToStaffId.
public sealed record SwapPlan(string MovedAssignmentId, string FromStaffId, string ToStaffId);

// What happens to one seat of an excused member. Tier: 1 same title, 2 same category, 3 other group, 4 non-academic.
// Warning: null, "nonAcademic" (an academic replaced by admin staff) or "empty" (nobody could take it).
public sealed record SeatPlan(string AssignmentId, string SessionId, string ExcusedStaffId, string RequestId,
    string? SubstituteId, int? Tier, SwapPlan? Swap, string? Warning);

public sealed record SubstitutePlan(IReadOnlyList<SeatPlan> Seats);

public static class SeatWarning
{
    public const string NonAcademic = "nonAcademic", Empty = "empty";
}
