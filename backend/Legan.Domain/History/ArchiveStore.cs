using Legan.Domain.Serialization;

namespace Legan.Domain.History;

// Archive of approved schedules (State row 2).
public sealed class ArchiveStore : JsonEntity
{
    public List<ArchiveSnapshot?>? Items { get; set; }
}
