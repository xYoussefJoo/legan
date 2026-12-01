using Legan.Domain.Serialization;

namespace Legan.Domain.History;

// The audit log (State row 3), newest first.
public sealed class AuditStore : JsonEntity
{
    public List<AuditEntry?>? Items { get; set; }
}
