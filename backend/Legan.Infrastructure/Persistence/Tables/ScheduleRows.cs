namespace Legan.Infrastructure.Persistence.Tables;

// The schedule as table rows. Settings is null when the document has no settings object.
public sealed record ScheduleRows(ScheduleMetaRow Meta, SettingsRow? Settings, List<StaffRow> Staff, List<RoomRow> Rooms,
    List<SessionRow> Sessions, List<AssignmentRow> Assignments, List<BusyRow> Busy, List<RequestRow> Requests, List<SubjectRow> Subjects);

// The archive or audit store as table rows.
public sealed record StoreRows<TRow>(StoreMetaRow Meta, List<TRow> Items) where TRow : ItemRow;
