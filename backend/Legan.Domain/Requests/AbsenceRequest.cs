using Legan.Domain.Serialization;

namespace Legan.Domain.Requests;

// An absence (excuse) request from a member, or recorded by an admin.
public sealed class AbsenceRequest : JsonEntity
{
    public string? Id { get; set; }
    public int? Serial { get; set; }
    public string? StaffId { get; set; }
    public string? Kind { get; set; }
    public string? DateFrom { get; set; }
    public string? DateTo { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? Reason { get; set; }
    public string? Created { get; set; }
    public List<int>? Weekdays { get; set; }
    public List<string>? Dates { get; set; }
    public string? Status { get; set; }
    public string? By { get; set; }
    public string? Track { get; set; }
    public string? CreatedBy { get; set; }
    public string? DecidedBy { get; set; }
    public string? DecidedAt { get; set; }
    public string? DecisionNote { get; set; }
}
