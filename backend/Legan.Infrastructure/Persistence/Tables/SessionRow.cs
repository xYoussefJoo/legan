namespace Legan.Infrastructure.Persistence.Tables;

// HasRoomsList tells [] apart from a null or missing rooms list (NullKeys in Extra tells null from missing).
public sealed class SessionRow : ItemRow
{
    public string? Id { get; set; }
    public string? Date { get; set; }
    public string? Start { get; set; }
    public string? End { get; set; }
    public string? Grade { get; set; }
    public string? Subject { get; set; }
    public string? ProfessorId { get; set; }
    public string? Place { get; set; }
    public string? SubjectId { get; set; }
    public string? Round { get; set; }
    public string? Term { get; set; }
    public string? ExamType { get; set; }
    public int? Heads { get; set; }
    public int? Reserves { get; set; }
    public bool HasRoomsList { get; set; }
    public List<SessionRoomRow> Rooms { get; set; } = [];
}
