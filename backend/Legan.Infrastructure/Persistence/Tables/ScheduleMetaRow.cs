namespace Legan.Infrastructure.Persistence.Tables;

// The schedule document itself (one row). Sections = section name → "list" | "object" | "null" | "missing".
public sealed class ScheduleMetaRow : ItemRow
{
    public int? Rev { get; set; }
    public string? UpdatedBy { get; set; }
    public string? UpdatedAt { get; set; }
    public string Sections { get; set; } = "{}";
}
