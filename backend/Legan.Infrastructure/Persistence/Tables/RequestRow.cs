namespace Legan.Infrastructure.Persistence.Tables;

// An absence request. Weekdays and Dates are JSON text.
public sealed class RequestRow : ItemRow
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
    public string? Weekdays { get; set; }
    public string? Dates { get; set; }
    public string? Status { get; set; }
    public string? By { get; set; }
    public string? Track { get; set; }
    public string? CreatedBy { get; set; }
    public string? DecidedBy { get; set; }
    public string? DecidedAt { get; set; }
    public string? DecisionNote { get; set; }
}
