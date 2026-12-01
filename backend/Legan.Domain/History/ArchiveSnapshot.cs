using Legan.Domain.Serialization;

namespace Legan.Domain.History;

// A frozen copy of an approved schedule; Baseline marks the original manual schedule from seed.json.
public sealed class ArchiveSnapshot : JsonEntity
{
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string? Note { get; set; }
    public string? At { get; set; }
    public string? By { get; set; }
    public string? Title { get; set; }
    public string? Faculty { get; set; }
    public bool? Baseline { get; set; }
    public List<SnapshotSession?>? Sessions { get; set; }
    public List<SnapshotAssignment?>? Assignments { get; set; }
}
