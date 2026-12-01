using Legan.Domain.Serialization;

namespace Legan.Domain.History;

// One audit log entry: who, when, why, and which assignments were added or removed.
public sealed class AuditEntry : JsonEntity
{
    public string? Id { get; set; }
    public string? At { get; set; }
    public string? By { get; set; }
    public string? Kind { get; set; }
    public string? Note { get; set; }
    public int? AddedCount { get; set; }
    public int? RemovedCount { get; set; }
    public List<AuditRow?>? Added { get; set; }
    public List<AuditRow?>? Removed { get; set; }
}
