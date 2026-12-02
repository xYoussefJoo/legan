using Legan.Domain.Requests;
using Legan.Domain.Serialization;

namespace Legan.Domain.Schedule;

// The whole schedule document (State row 1). Section lists are nullable so a missing section stays detectable.
public sealed class ScheduleState : JsonEntity
{
    public int? Rev { get; set; }
    public ScheduleSettings? Settings { get; set; }
    public List<Staff?>? Staff { get; set; }
    public List<Room?>? Rooms { get; set; }
    public List<Session?>? Sessions { get; set; }
    public List<Assignment?>? Assignments { get; set; }
    public List<BusyBlock?>? Busy { get; set; }
    public List<AbsenceRequest?>? Requests { get; set; }
    public List<Subject?>? Subjects { get; set; }
    public string? UpdatedBy { get; set; }
    public string? UpdatedAt { get; set; }
}
