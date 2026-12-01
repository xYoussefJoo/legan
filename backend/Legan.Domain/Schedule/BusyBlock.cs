using Legan.Domain.Serialization;

namespace Legan.Domain.Schedule;

// A time a staff member cannot invigilate (teaching or other duty): weekly weekdays, listed dates, or a date range.
public sealed class BusyBlock : JsonEntity
{
    public string? Id { get; set; }
    public string? StaffId { get; set; }
    public string? Type { get; set; }
    public string? DateFrom { get; set; }
    public string? DateTo { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? Note { get; set; }
    public List<int>? Weekdays { get; set; }
    public List<string>? Dates { get; set; }
}
