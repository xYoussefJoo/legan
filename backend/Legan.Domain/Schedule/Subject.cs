using Legan.Domain.Serialization;

namespace Legan.Domain.Schedule;

// A course in the subjects catalogue.
public sealed class Subject : JsonEntity
{
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string? Code { get; set; }
    public string? Grade { get; set; }
    public string? Year { get; set; }
    public string? Term { get; set; }
    public string? ProfessorId { get; set; }
    public string? Dept { get; set; }
    public string? Type { get; set; }
    public double? Hours { get; set; }
}
