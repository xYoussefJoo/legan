namespace Legan.Infrastructure.Persistence.Tables;

// An archived schedule: summary columns plus the Sessions / Assignments payloads as JSON text.
// Position is reversed (newest = highest), so adding one at the front is one insert.
public sealed class ArchiveSnapshotRow : ItemRow
{
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string? Note { get; set; }
    public string? At { get; set; }
    public string? By { get; set; }
    public string? Title { get; set; }
    public string? Faculty { get; set; }
    public bool? Baseline { get; set; }
    public string? Sessions { get; set; }
    public string? Assignments { get; set; }
}
