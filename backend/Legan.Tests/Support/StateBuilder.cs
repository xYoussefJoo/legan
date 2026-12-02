using System.Text.Json;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;

namespace Legan.Tests.Support;

// Small hand-built schedules for scheduling-rule tests. One room "R1" per session.
public sealed class StateBuilder
{
    readonly ScheduleState _s = new()
    {
        Rev = 1,
        Settings = new ScheduleSettings { MaxGap = 30, MaxPerDay = 5, HeadTitles = ["مدرس مساعد"] },
        Staff = [], Rooms = [], Sessions = [], Assignments = [], Busy = [], Requests = [], Subjects = [],
    };

    public StateBuilder Staff(string id, string title = "معيد", string category = "assistant",
        bool head = false, bool proctor = true, bool reserve = true, double? factor = 1, bool? active = null)
    {
        _s.Staff!.Add(new Staff { Id = id, Name = "Name " + id, Title = title, Category = category, Code = (100000 + _s.Staff.Count).ToString(),
            CanHead = head, CanProctor = proctor, CanReserve = reserve, Factor = factor, Active = active });
        return this;
    }

    public StateBuilder Session(string id, string date, string start = "09:00", string end = "11:00",
        int heads = 1, int proctors = 2, int reserves = 1, string? professorId = null)
    {
        _s.Sessions!.Add(new Session { Id = id, Date = date, Start = start, End = end, Subject = "Subject " + id, Grade = "G1",
            ProfessorId = professorId ?? "", Heads = heads, Reserves = reserves,
            Rooms = [new SessionRoom { Name = "R1", Proctors = proctors }] });
        return this;
    }

    public StateBuilder Assign(string id, string sessionId, string staffId, string role = "proctor", bool locked = false)
    {
        _s.Assignments!.Add(new Assignment { Id = id, SessionId = sessionId, StaffId = staffId, Role = role, Locked = locked, Source = "auto",
            Room = role == "proctor" ? JsonSerializer.SerializeToElement("R1") : JsonSerializer.SerializeToElement<string?>(null),
            Cls = JsonSerializer.SerializeToElement<int?>(null) });
        return this;
    }

    public StateBuilder Busy(string staffId, string[]? dates = null, int[]? weekdays = null, string? from = null, string? to = null, string? start = null, string? end = null)
    {
        _s.Busy!.Add(new BusyBlock { Id = "b" + _s.Busy.Count, StaffId = staffId, Type = "other", Dates = dates?.ToList(), Weekdays = weekdays?.ToList(),
            DateFrom = from ?? "", DateTo = to ?? "", Start = start ?? "", End = end ?? "" });
        return this;
    }

    public StateBuilder Request(string id, string staffId, string status, string[]? dates = null, int[]? weekdays = null,
        string? from = null, string? to = null, string? start = null, string? end = null, string kind = "leave")
    {
        _s.Requests!.Add(new AbsenceRequest { Id = id, StaffId = staffId, Status = status, Kind = kind, Reason = "test",
            Dates = (dates ?? []).ToList(), Weekdays = (weekdays ?? []).ToList(), DateFrom = from ?? dates?.FirstOrDefault() ?? "", DateTo = to ?? from ?? dates?.LastOrDefault() ?? "",
            Start = start ?? "", End = end ?? "", Created = "2027-01-01T00:00:00.0000000Z" });
        return this;
    }

    public StateBuilder Settings(Action<ScheduleSettings> change) { change(_s.Settings!); return this; }

    public ScheduleState Build() => _s;
}
