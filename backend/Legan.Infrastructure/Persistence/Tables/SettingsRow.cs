namespace Legan.Infrastructure.Persistence.Tables;

// Schedule settings (one row). The raw JsonElement fields and HeadTitles are JSON text.
public sealed class SettingsRow : ItemRow
{
    public string? Title { get; set; }
    public string? Faculty { get; set; }
    public string? AcademicYear { get; set; }
    public int? MaxGap { get; set; }
    public int? MaxPerDay { get; set; }
    public bool? Relax { get; set; }
    public bool? PublicNames { get; set; }
    public string? HeadTitles { get; set; }
    public string? Site { get; set; }
    public string? DeptOrder { get; set; }
    public string? CodeHistory { get; set; }
    public string? Tt { get; set; }
    public string? ExamRound { get; set; }
}
