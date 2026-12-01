using Legan.Domain.Serialization;

namespace Legan.Domain.Schedule;

// One exam: a subject on a date and time, with its rooms and head / reserve counts.
public sealed class Session : JsonEntity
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
    public List<SessionRoom?>? Rooms { get; set; }
}
