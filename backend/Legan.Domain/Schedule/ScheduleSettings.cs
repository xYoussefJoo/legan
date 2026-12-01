using System.Text.Json;
using Legan.Domain.Serialization;

namespace Legan.Domain.Schedule;

// Schedule-wide settings. Site, DeptOrder, CodeHistory, Tt and ExamRound are frontend documents kept raw.
public sealed class ScheduleSettings : JsonEntity
{
    public string? Title { get; set; }
    public string? Faculty { get; set; }
    public string? AcademicYear { get; set; }
    public int? MaxGap { get; set; }
    public int? MaxPerDay { get; set; }
    public bool? Relax { get; set; }
    public bool? PublicNames { get; set; }
    public List<string>? HeadTitles { get; set; }
    public JsonElement Site { get; set; }
    public JsonElement DeptOrder { get; set; }
    public JsonElement CodeHistory { get; set; }
    public JsonElement Tt { get; set; }
    public JsonElement ExamRound { get; set; }
}
