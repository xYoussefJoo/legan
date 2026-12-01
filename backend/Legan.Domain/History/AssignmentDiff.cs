using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;

namespace Legan.Domain.History;

public sealed record AuditChange(string Kind, string Text, List<AuditRow?> Added, List<AuditRow?> Removed);

// What one save changed: which assignments were added / removed, and which other sections changed.
// Both states are compared after normalisation, so a type-only difference ("1" vs 1) is not a change.
public static class AssignmentDiff
{
    const int MaxRows = 1500;

    static readonly (string Key, Func<ScheduleState, object?> Get, string Label)[] Sections =
    [
        ("settings", s => s.Settings, "الإعدادات"), ("staff", s => s.Staff, "الأعضاء"), ("rooms", s => s.Rooms, "القاعات"),
        ("sessions", s => s.Sessions, "الامتحانات"), ("busy", s => s.Busy, "الانشغالات"), ("subjects", s => s.Subjects, "المواد"),
    ];

    public static AuditChange? Compare(ScheduleState before, ScheduleState after, string note)
    {
        var oldList = before.Assignments ?? [];
        var newList = after.Assignments ?? [];
        var oldCount = oldList.GroupBy(Key).ToDictionary(g => g.Key, g => g.Count());
        var newCount = newList.GroupBy(Key).ToDictionary(g => g.Key, g => g.Count());
        var added = new List<Assignment?>(); var removed = new List<Assignment?>();
        var seen = new Dictionary<string, int>();
        foreach (var a in newList) { var k = Key(a); seen[k] = seen.GetValueOrDefault(k) + 1; if (seen[k] > oldCount.GetValueOrDefault(k)) added.Add(a); }
        seen.Clear();
        foreach (var a in oldList) { var k = Key(a); seen[k] = seen.GetValueOrDefault(k) + 1; if (seen[k] > newCount.GetValueOrDefault(k)) removed.Add(a); }
        var other = Sections.Where(x => !SameSection(x.Get(before), x.Get(after))).ToList();
        if (added.Count == 0 && removed.Count == 0 && other.Count == 0) return null;
        var text = note.Length > 0 ? note : added.Count + removed.Count > 0 ? "تعديل التكليفات" : "تعديل البيانات";
        if (other.Count > 0) text += " · تغيّر: " + string.Join("، ", other.Select(x => x.Label));
        return new AuditChange(added.Count + removed.Count > 0 ? "assign" : "data", text, Rows(after, added), Rows(before, removed));
    }

    // Identical serialised bytes mean equal (the common case on a save); otherwise compare by value, ignoring key order.
    static bool SameSection(object? before, object? after)
    {
        if (ReferenceEquals(before, after)) return true;
        var a = JsonSerializer.SerializeToUtf8Bytes(before, LeganJson.Options);
        var b = JsonSerializer.SerializeToUtf8Bytes(after, LeganJson.Options);
        return a.AsSpan().SequenceEqual(b) || JsonNode.DeepEquals(JsonNode.Parse(a), JsonNode.Parse(b));
    }

    static string Key(Assignment? a) => $"{a?.SessionId ?? ""}|{a?.StaffId ?? ""}|{a?.Role ?? ""}|{Text(a?.Room)}|{Text(a?.Cls)}";

    static string Text(System.Text.Json.JsonElement? e) => e is { } v ? LeganJson.JsonText(v) : "";

    static List<AuditRow?> Rows(ScheduleState st, List<Assignment?> list)
    {
        var staff = (st.Staff ?? []).OfType<Staff>().GroupBy(p => p.Id ?? "").ToDictionary(g => g.Key, g => g.First());
        var sess = (st.Sessions ?? []).OfType<Session>().GroupBy(x => x.Id ?? "").ToDictionary(g => g.Key, g => g.First());
        return list.Take(MaxRows).Select(a =>
        {
            staff.TryGetValue(a?.StaffId ?? "", out var p); sess.TryGetValue(a?.SessionId ?? "", out var x);
            return (AuditRow?)new AuditRow
            {
                Name = p?.Name ?? "", Role = a?.Role ?? "", Room = Text(a?.Room), Cls = Text(a?.Cls),
                Date = x?.Date ?? "", Start = x?.Start ?? "", End = x?.End ?? "", Subject = x?.Subject ?? "",
            };
        }).ToList();
    }
}
