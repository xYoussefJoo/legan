using Legan.Domain.Serialization;

namespace Legan.Domain.History;

// An added or removed assignment as shown in the audit log.
public sealed class AuditRow : JsonEntity
{
    public string? Name { get; set; }
    public string? Role { get; set; }
    public string? Room { get; set; }
    public string? Cls { get; set; }
    public string? Date { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? Subject { get; set; }
}
