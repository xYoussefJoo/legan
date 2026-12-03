using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Domain.History;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;

namespace Legan.Infrastructure.Persistence.Tables;

// Domain documents ⇄ table rows, with no database involved. Rows → Domain must write the same bytes as the original:
// Extra keeps unknown fields and explicit nulls, Sections keeps [] apart from null/missing, Raw keeps null list entries.
public static class ScheduleMapper
{
    static readonly string[] ScheduleLists = ["staff", "rooms", "sessions", "assignments", "busy", "requests", "subjects"];

    // ---------- schedule

    public static ScheduleRows ToRows(ScheduleState s)
    {
        var sections = new JsonObject { ["settings"] = Shape(s.Settings, s, "settings", "object") };
        object?[] lists = [s.Staff, s.Rooms, s.Sessions, s.Assignments, s.Busy, s.Requests, s.Subjects];
        for (var i = 0; i < ScheduleLists.Length; i++) sections[ScheduleLists[i]] = Shape(lists[i], s, ScheduleLists[i], "list");

        var meta = new ScheduleMetaRow { Rev = s.Rev, UpdatedBy = s.UpdatedBy, UpdatedAt = s.UpdatedAt, Sections = sections.ToJsonString(), Extra = EncodeExtra(s) };
        var settings = s.Settings is { } st ? Map(st) : null;
        if (settings != null) settings.Extra = EncodeExtra(s.Settings!);
        return new ScheduleRows(meta, settings, Rows(s.Staff, Map), Rows(s.Rooms, Map), Rows(s.Sessions, Map),
            Rows(s.Assignments, Map), Rows(s.Busy, Map), Rows(s.Requests, Map), Rows(s.Subjects, Map));
    }

    public static ScheduleState ToState(ScheduleRows rows)
    {
        var sections = JsonNode.Parse(rows.Meta.Sections)!.AsObject();
        bool Is(string name, string shape) => sections[name]?.GetValue<string>() == shape;

        var s = new ScheduleState
        {
            Rev = rows.Meta.Rev,
            UpdatedBy = rows.Meta.UpdatedBy,
            UpdatedAt = rows.Meta.UpdatedAt,
            Settings = Is("settings", "object") && rows.Settings is { } st ? Decoded(Map(st), st.Extra) : null,
            Staff = Is("staff", "list") ? Items(rows.Staff, Map) : null,
            Rooms = Is("rooms", "list") ? Items(rows.Rooms, Map) : null,
            Sessions = Is("sessions", "list") ? Items(rows.Sessions, Map) : null,
            Assignments = Is("assignments", "list") ? Items(rows.Assignments, Map) : null,
            Busy = Is("busy", "list") ? Items(rows.Busy, Map) : null,
            Requests = Is("requests", "list") ? Items(rows.Requests, Map) : null,
            Subjects = Is("subjects", "list") ? Items(rows.Subjects, Map) : null,
        };
        return Decoded(s, rows.Meta.Extra);
    }

    // ---------- archive and audit (newest first in the document, so Position counts from the oldest)

    public static StoreRows<ArchiveSnapshotRow> ToRows(ArchiveStore a) => new(StoreMeta("archive", a, a.Items), Rows(a.Items, Map, reversed: true));

    public static ArchiveStore ToArchive(StoreRows<ArchiveSnapshotRow> rows) =>
        Decoded(new ArchiveStore { Items = HasItems(rows.Meta) ? Items(rows.Items, Map, reversed: true) : null }, rows.Meta.Extra);

    public static StoreRows<AuditEntryRow> ToRows(AuditStore a) => new(StoreMeta("audit", a, a.Items), Rows(a.Items, Map, reversed: true));

    public static AuditStore ToAudit(StoreRows<AuditEntryRow> rows) =>
        Decoded(new AuditStore { Items = HasItems(rows.Meta) ? Items(rows.Items, Map, reversed: true) : null }, rows.Meta.Extra);

    static StoreMetaRow StoreMeta(string key, JsonEntity store, object? items) =>
        new() { Key = key, Sections = new JsonObject { ["items"] = Shape(items, store, "items", "list") }.ToJsonString(), Extra = EncodeExtra(store) };

    static bool HasItems(StoreMetaRow meta) => JsonNode.Parse(meta.Sections)!["items"]?.GetValue<string>() == "list";

    // ---------- shared helpers

    // "list" / "object" when present; otherwise "null" or "missing" (NullKeys in Extra says the same; kept here for readability).
    static string Shape(object? value, JsonEntity owner, string name, string present) =>
        value is not null ? present : owner.NullKeys.Contains(name) ? "null" : "missing";

    static List<TRow> Rows<TEntity, TRow>(List<TEntity?>? list, Func<TEntity, TRow> map, bool reversed = false)
        where TEntity : JsonEntity where TRow : ItemRow, new()
    {
        var rows = new List<TRow>(list?.Count ?? 0);
        if (list is null) return rows;
        for (var i = 0; i < list.Count; i++)
        {
            TRow row;
            if (list[i] is { } item) { row = map(item); row.Extra = EncodeExtra(item); }
            else row = new TRow { Raw = "null" };
            row.Position = reversed ? list.Count - 1 - i : i;
            rows.Add(row);
        }
        return rows;
    }

    // Raw is only ever "null": TolerantReader keeps any other non-object entry by keeping the whole list raw in Extra.
    static List<TEntity?> Items<TRow, TEntity>(IEnumerable<TRow> rows, Func<TRow, TEntity> map, bool reversed = false)
        where TRow : ItemRow where TEntity : JsonEntity
    {
        var ordered = reversed ? rows.OrderByDescending(r => r.Position) : rows.OrderBy(r => r.Position);
        return ordered.Select(r => r.Raw is null ? Decoded(map(r), r.Extra) : null).ToList();
    }

    // Extra column = {"extra":{…},"nullKeys":[…]}; each part only when non-empty, null when both are empty.
    static string? EncodeExtra(JsonEntity e)
    {
        var hasExtra = e.Extra is { Count: > 0 };
        var hasNulls = e.NullKeys.Count > 0;
        if (!hasExtra && !hasNulls) return null;
        using var stream = new MemoryStream();
        using (var w = new Utf8JsonWriter(stream))
        {
            w.WriteStartObject();
            if (hasExtra)
            {
                w.WriteStartObject("extra");
                foreach (var (key, value) in e.Extra!) { w.WritePropertyName(key); value.WriteTo(w); }
                w.WriteEndObject();
            }
            if (hasNulls)
            {
                w.WriteStartArray("nullKeys");
                foreach (var key in e.NullKeys) w.WriteStringValue(key);
                w.WriteEndArray();
            }
            w.WriteEndObject();
        }
        return System.Text.Encoding.UTF8.GetString(stream.ToArray());
    }

    static T Decoded<T>(T e, string? extra) where T : JsonEntity
    {
        if (extra is null) return e;
        using var doc = JsonDocument.Parse(extra);
        if (doc.RootElement.TryGetProperty("extra", out var fields))
        {
            e.Extra = new();
            foreach (var p in fields.EnumerateObject()) e.Extra[p.Name] = p.Value.Clone();
        }
        if (doc.RootElement.TryGetProperty("nullKeys", out var nulls))
            foreach (var key in nulls.EnumerateArray()) e.NullKeys.Add(key.GetString()!);
        return e;
    }

    static string? Text(JsonElement e) => e.ValueKind == JsonValueKind.Undefined ? null : e.GetRawText();

    static JsonElement Element(string? text)
    {
        if (text is null) return default;
        using var doc = JsonDocument.Parse(text);
        return doc.RootElement.Clone();
    }

    static string? ListText<T>(List<T>? list) => list is null ? null : LeganJson.Write(list);

    static List<T>? ReadList<T>(string? text) => text is null ? null : LeganJson.ReadTolerant<List<T>>(text);

    // ---------- one pair per entity

    static SettingsRow Map(ScheduleSettings x) => new()
    {
        Title = x.Title, Faculty = x.Faculty, AcademicYear = x.AcademicYear, MaxGap = x.MaxGap, MaxPerDay = x.MaxPerDay,
        Relax = x.Relax, PublicNames = x.PublicNames, HeadTitles = ListText(x.HeadTitles),
        Site = Text(x.Site), DeptOrder = Text(x.DeptOrder), CodeHistory = Text(x.CodeHistory), Tt = Text(x.Tt), ExamRound = Text(x.ExamRound),
    };

    static ScheduleSettings Map(SettingsRow r) => new()
    {
        Title = r.Title, Faculty = r.Faculty, AcademicYear = r.AcademicYear, MaxGap = r.MaxGap, MaxPerDay = r.MaxPerDay,
        Relax = r.Relax, PublicNames = r.PublicNames, HeadTitles = ReadList<string>(r.HeadTitles),
        Site = Element(r.Site), DeptOrder = Element(r.DeptOrder), CodeHistory = Element(r.CodeHistory), Tt = Element(r.Tt), ExamRound = Element(r.ExamRound),
    };

    static StaffRow Map(Staff x) => new()
    {
        Id = x.Id, Name = x.Name, Title = x.Title, Category = x.Category, Dept = x.Dept, Phone = x.Phone, Code = x.Code,
        CanProctor = x.CanProctor, CanHead = x.CanHead, CanReserve = x.CanReserve, Factor = x.Factor, Active = x.Active,
    };

    static Staff Map(StaffRow r) => new()
    {
        Id = r.Id, Name = r.Name, Title = r.Title, Category = r.Category, Dept = r.Dept, Phone = r.Phone, Code = r.Code,
        CanProctor = r.CanProctor, CanHead = r.CanHead, CanReserve = r.CanReserve, Factor = r.Factor, Active = r.Active,
    };

    static RoomRow Map(Room x) => new()
        { Id = x.Id, Name = x.Name, Location = x.Location, Proctors = x.Proctors, Classes = Text(x.Classes), Days = Text(x.Days) };

    static Room Map(RoomRow r) => new()
        { Id = r.Id, Name = r.Name, Location = r.Location, Proctors = r.Proctors, Classes = Element(r.Classes), Days = Element(r.Days) };

    static SessionRow Map(Session x) => new()
    {
        Id = x.Id, Date = x.Date, Start = x.Start, End = x.End, Grade = x.Grade, Subject = x.Subject, ProfessorId = x.ProfessorId,
        Place = x.Place, SubjectId = x.SubjectId, Round = x.Round, Term = x.Term, ExamType = x.ExamType, Heads = x.Heads, Reserves = x.Reserves,
        HasRoomsList = x.Rooms is not null, Rooms = Rows(x.Rooms, Map),
    };

    static Session Map(SessionRow r) => new()
    {
        Id = r.Id, Date = r.Date, Start = r.Start, End = r.End, Grade = r.Grade, Subject = r.Subject, ProfessorId = r.ProfessorId,
        Place = r.Place, SubjectId = r.SubjectId, Round = r.Round, Term = r.Term, ExamType = r.ExamType, Heads = r.Heads, Reserves = r.Reserves,
        Rooms = r.HasRoomsList ? Items(r.Rooms, Map) : null,
    };

    static SessionRoomRow Map(SessionRoom x) => new() { Name = x.Name, Location = x.Location, Proctors = x.Proctors, Classes = Text(x.Classes) };

    static SessionRoom Map(SessionRoomRow r) => new() { Name = r.Name, Location = r.Location, Proctors = r.Proctors, Classes = Element(r.Classes) };

    static AssignmentRow Map(Assignment x) => new()
    {
        Id = x.Id, SessionId = x.SessionId, StaffId = x.StaffId, Role = x.Role, Source = x.Source, Locked = x.Locked,
        Room = Text(x.Room), Cls = Text(x.Cls), SubstituteFor = x.SubstituteFor, RequestId = x.RequestId, AssignedAt = x.AssignedAt,
    };

    static Assignment Map(AssignmentRow r) => new()
    {
        Id = r.Id, SessionId = r.SessionId, StaffId = r.StaffId, Role = r.Role, Source = r.Source, Locked = r.Locked,
        Room = Element(r.Room), Cls = Element(r.Cls), SubstituteFor = r.SubstituteFor, RequestId = r.RequestId, AssignedAt = r.AssignedAt,
    };

    static BusyRow Map(BusyBlock x) => new()
    {
        Id = x.Id, StaffId = x.StaffId, Type = x.Type, DateFrom = x.DateFrom, DateTo = x.DateTo, Start = x.Start, End = x.End,
        Note = x.Note, Weekdays = ListText(x.Weekdays), Dates = ListText(x.Dates),
    };

    static BusyBlock Map(BusyRow r) => new()
    {
        Id = r.Id, StaffId = r.StaffId, Type = r.Type, DateFrom = r.DateFrom, DateTo = r.DateTo, Start = r.Start, End = r.End,
        Note = r.Note, Weekdays = ReadList<int>(r.Weekdays), Dates = ReadList<string>(r.Dates),
    };

    static SubjectRow Map(Subject x) => new()
    {
        Id = x.Id, Name = x.Name, Code = x.Code, Grade = x.Grade, Year = x.Year, Term = x.Term, ProfessorId = x.ProfessorId,
        Dept = x.Dept, Type = x.Type, Hours = x.Hours,
    };

    static Subject Map(SubjectRow r) => new()
    {
        Id = r.Id, Name = r.Name, Code = r.Code, Grade = r.Grade, Year = r.Year, Term = r.Term, ProfessorId = r.ProfessorId,
        Dept = r.Dept, Type = r.Type, Hours = r.Hours,
    };

    static RequestRow Map(AbsenceRequest x) => new()
    {
        Id = x.Id, Serial = x.Serial, StaffId = x.StaffId, Kind = x.Kind, DateFrom = x.DateFrom, DateTo = x.DateTo, Start = x.Start,
        End = x.End, Reason = x.Reason, Created = x.Created, Weekdays = ListText(x.Weekdays), Dates = ListText(x.Dates), Status = x.Status,
        By = x.By, Track = x.Track, CreatedBy = x.CreatedBy, DecidedBy = x.DecidedBy, DecidedAt = x.DecidedAt, DecisionNote = x.DecisionNote,
    };

    static AbsenceRequest Map(RequestRow r) => new()
    {
        Id = r.Id, Serial = r.Serial, StaffId = r.StaffId, Kind = r.Kind, DateFrom = r.DateFrom, DateTo = r.DateTo, Start = r.Start,
        End = r.End, Reason = r.Reason, Created = r.Created, Weekdays = ReadList<int>(r.Weekdays), Dates = ReadList<string>(r.Dates), Status = r.Status,
        By = r.By, Track = r.Track, CreatedBy = r.CreatedBy, DecidedBy = r.DecidedBy, DecidedAt = r.DecidedAt, DecisionNote = r.DecisionNote,
    };

    static ArchiveSnapshotRow Map(ArchiveSnapshot x) => new()
    {
        Id = x.Id, Name = x.Name, Note = x.Note, At = x.At, By = x.By, Title = x.Title, Faculty = x.Faculty, Baseline = x.Baseline,
        Sessions = ListText(x.Sessions), Assignments = ListText(x.Assignments),
    };

    static ArchiveSnapshot Map(ArchiveSnapshotRow r) => new()
    {
        Id = r.Id, Name = r.Name, Note = r.Note, At = r.At, By = r.By, Title = r.Title, Faculty = r.Faculty, Baseline = r.Baseline,
        Sessions = ReadList<SnapshotSession?>(r.Sessions), Assignments = ReadList<SnapshotAssignment?>(r.Assignments),
    };

    static AuditEntryRow Map(AuditEntry x) => new()
    {
        Id = x.Id, At = x.At, By = x.By, Kind = x.Kind, Note = x.Note, AddedCount = x.AddedCount, RemovedCount = x.RemovedCount,
        Added = ListText(x.Added), Removed = ListText(x.Removed),
    };

    static AuditEntry Map(AuditEntryRow r) => new()
    {
        Id = r.Id, At = r.At, By = r.By, Kind = r.Kind, Note = r.Note, AddedCount = r.AddedCount, RemovedCount = r.RemovedCount,
        Added = ReadList<AuditRow?>(r.Added), Removed = ReadList<AuditRow?>(r.Removed),
    };
}
