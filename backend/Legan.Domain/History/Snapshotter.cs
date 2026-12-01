using System.Text.Json.Nodes;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;

namespace Legan.Domain.History;

// Archive snapshots: frozen copies of an approved schedule, with names copied so later staff edits don't change history.
public static class Snapshotter
{
    public const int MaxItems = 40;

    public static ArchiveSnapshot Create(ScheduleState state, string name, string note, string by, DateTime utcNow)
    {
        var staff = (state.Staff ?? []).OfType<Staff>().GroupBy(p => p.Id ?? "").ToDictionary(g => g.Key, g => g.First());
        return new ArchiveSnapshot
        {
            Id = "AR-" + Guid.NewGuid().ToString("N")[..8], Name = name, Note = note, At = utcNow.ToString("O"), By = by,
            Title = state.Settings?.Title ?? "", Faculty = state.Settings?.Faculty ?? "",
            Sessions = (state.Sessions ?? []).OfType<Session>().Select(x => (SnapshotSession?)new SnapshotSession
            {
                Id = x.Id ?? "", Date = x.Date ?? "", Start = x.Start ?? "", End = x.End ?? "",
                Subject = x.Subject ?? "", Grade = x.Grade ?? "", Place = x.Place ?? "",
            }).ToList(),
            Assignments = (state.Assignments ?? []).OfType<Assignment>().Select(a =>
            {
                staff.TryGetValue(a.StaffId ?? "", out var p);
                return (SnapshotAssignment?)new SnapshotAssignment
                {
                    SessionId = a.SessionId ?? "", StaffId = a.StaffId ?? "", Name = p?.Name ?? "", Title = p?.Title ?? "",
                    Dept = p?.Dept ?? "", Role = a.Role ?? "", Room = LeganJson.JsonText(a.Room), Cls = LeganJson.JsonText(a.Cls),
                };
            }).ToList(),
        };
    }

    // The original manual schedule from seed.json, kept as the reference for the first fairness comparison.
    public static ArchiveSnapshot Baseline(ScheduleState seed, DateTime utcNow)
    {
        var snap = Create(seed, "الجدول اليدوي الأصلي (شيت Excel)", "التوزيع اليدوي قبل المنظومة — مرجع للمقارنة", "النظام", utcNow);
        snap.Baseline = true;
        return snap;
    }

    public static JsonObject Summary(ArchiveSnapshot? x) => new()
    {
        ["id"] = x?.Id ?? "", ["name"] = x?.Name ?? "", ["note"] = x?.Note ?? "", ["at"] = x?.At ?? "", ["by"] = x?.By ?? "",
        ["title"] = x?.Title ?? "", ["faculty"] = x?.Faculty ?? "", ["baseline"] = x?.Baseline ?? false,
        ["sessions"] = x?.Sessions?.Count ?? 0, ["assignments"] = x?.Assignments?.Count ?? 0,
    };

    // Newest first; at most 40 snapshots, the oldest non-baseline ones go first.
    public static void Add(ArchiveStore store, ArchiveSnapshot snap)
    {
        var items = store.Items ??= [];
        items.Insert(0, snap);
        while (items.Count > MaxItems)
        {
            var drop = items.LastOrDefault(x => !(x?.Baseline ?? false)) ?? items[^1];
            items.Remove(drop);
        }
    }
}
