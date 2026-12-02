namespace Legan.Infrastructure.Persistence.Tables;

// Classes and Days are JSON text.
public sealed class RoomRow : ItemRow
{
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string? Location { get; set; }
    public int? Proctors { get; set; }
    public string? Classes { get; set; }
    public string? Days { get; set; }
}
