using Legan.Domain.Serialization;

namespace Legan.Domain.History;

// An exam as stored in an archive snapshot.
public sealed class SnapshotSession : JsonEntity
{
    public string? Id { get; set; }
    public string? Date { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? Subject { get; set; }
    public string? Grade { get; set; }
    public string? Place { get; set; }
}
