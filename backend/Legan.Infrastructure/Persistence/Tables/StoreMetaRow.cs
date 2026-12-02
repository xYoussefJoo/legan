namespace Legan.Infrastructure.Persistence.Tables;

// The archive or audit store object itself (Key = "archive" / "audit"). Sections covers "items".
public sealed class StoreMetaRow : ItemRow
{
    public string Key { get; set; } = "";
    public string Sections { get; set; } = "{}";
}
