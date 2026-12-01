using Legan.Domain.Serialization;

namespace Legan.Domain.History;

// An assignment as stored in an archive snapshot (names copied, room and class as text).
public sealed class SnapshotAssignment : JsonEntity
{
    public string? SessionId { get; set; }
    public string? StaffId { get; set; }
    public string? Name { get; set; }
    public string? Title { get; set; }
    public string? Dept { get; set; }
    public string? Role { get; set; }
    public string? Room { get; set; }
    public string? Cls { get; set; }
}
