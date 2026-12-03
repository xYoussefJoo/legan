namespace Legan.Infrastructure.Persistence.Tables;

// Columns every stored item shares. Extra = {"extra":{…},"nullKeys":[…]} of the entity (null when both are empty).
// Raw = the entry's JSON when a list entry is not an object (a null entry): the other columns are then unused.
public abstract class ItemRow
{
    public long RowId { get; set; }
    public int Position { get; set; }
    public string? Extra { get; set; }
    public string? Raw { get; set; }
}
