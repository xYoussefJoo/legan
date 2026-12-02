namespace Legan.Infrastructure.Persistence.Tables;

// A room inside one session; Position is its index in that session's rooms list. Classes is JSON text.
public sealed class SessionRoomRow : ItemRow
{
    public long SessionRowId { get; set; }
    public string? Name { get; set; }
    public string? Location { get; set; }
    public int? Proctors { get; set; }
    public string? Classes { get; set; }
}
