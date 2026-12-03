namespace Legan.Infrastructure.Persistence.Tables;

// Weekdays and Dates are JSON text.
public sealed class BusyRow : ItemRow
{
    public string? Id { get; set; }
    public string? StaffId { get; set; }
    public string? Type { get; set; }
    public string? DateFrom { get; set; }
    public string? DateTo { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? Note { get; set; }
    public string? Weekdays { get; set; }
    public string? Dates { get; set; }
}
