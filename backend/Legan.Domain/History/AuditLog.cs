namespace Legan.Domain.History;

public static class AuditLog
{
    public static AuditEntry Entry(string by, string kind, string note, DateTime utcNow, List<AuditRow?>? added = null, List<AuditRow?>? removed = null) => new()
    {
        Id = "LG-" + Guid.NewGuid().ToString("N")[..10], At = utcNow.ToString("O"), By = by, Kind = kind, Note = note,
        AddedCount = added?.Count ?? 0, RemovedCount = removed?.Count ?? 0, Added = added ?? [], Removed = removed ?? [],
    };

    // Newest first. Keep the log bounded: at most 400 entries and about 60k assignment rows in total.
    public static void Append(AuditStore store, AuditEntry entry)
    {
        var items = store.Items ??= [];
        items.Insert(0, entry);
        var rows = 0; var keep = 0;
        foreach (var e in items)
        {
            rows += e?.Added?.Count ?? 0; rows += e?.Removed?.Count ?? 0; keep++;
            if (keep >= 400 || rows > 60000) break;
        }
        while (items.Count > keep) items.RemoveAt(items.Count - 1);
    }
}
