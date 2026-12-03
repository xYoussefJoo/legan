namespace Legan.Infrastructure.Persistence.Tables;

// An audit entry: summary columns plus the Added / Removed payloads as JSON text. Position is reversed like the archive.
public sealed class AuditEntryRow : ItemRow
{
    public string? Id { get; set; }
    public string? At { get; set; }
    public string? By { get; set; }
    public string? Kind { get; set; }
    public string? Note { get; set; }
    public int? AddedCount { get; set; }
    public int? RemovedCount { get; set; }
    public string? Added { get; set; }
    public string? Removed { get; set; }
}
