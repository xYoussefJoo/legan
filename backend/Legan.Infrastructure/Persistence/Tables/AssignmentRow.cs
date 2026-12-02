namespace Legan.Infrastructure.Persistence.Tables;

// Room and Cls are JSON text (the data mixes strings, numbers and null).
public sealed class AssignmentRow : ItemRow
{
    public string? Id { get; set; }
    public string? SessionId { get; set; }
    public string? StaffId { get; set; }
    public string? Role { get; set; }
    public string? Source { get; set; }
    public bool? Locked { get; set; }
    public string? Room { get; set; }
    public string? Cls { get; set; }
    public string? SubstituteFor { get; set; }
    public string? RequestId { get; set; }
    public string? AssignedAt { get; set; }
}
