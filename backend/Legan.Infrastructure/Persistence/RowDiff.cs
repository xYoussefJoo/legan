using System.Text.Json;
using Legan.Infrastructure.Persistence.Tables;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;

namespace Legan.Infrastructure.Persistence;

// Stages, in the change tracker, the inserts / updates / deletes that turn the loaded rows into the wanted rows.
// Pairing, in order: same Position and same content (nothing to write); same content at a new Position (only
// Position is updated, so a list growing at the front never rewrites its JSON payloads); same Position with new
// content (only the changed columns are updated). What is left is inserted or deleted.
// Loaded rows are never tracked themselves: a fresh instance stands in for each update and delete.
public static class RowDiff
{
    public static void Apply<TRow>(AppDb db, IReadOnlyList<TRow> loaded, IReadOnlyList<TRow> wanted) where TRow : ItemRow, new()
    {
        var content = ContentProperties(db, typeof(TRow));
        string Key(TRow r) => JsonSerializer.Serialize(content.Select(p => p.GetGetter().GetClrValue(r)));

        var free = loaded.ToDictionary(r => r.Position);
        var freeKeys = new Dictionary<TRow, string>();
        foreach (var l in loaded) freeKeys[l] = Key(l);
        var pending = new List<(TRow Wanted, string Key)>();

        foreach (var w in wanted)
        {
            var key = Key(w);
            if (free.TryGetValue(w.Position, out var l) && freeKeys[l] == key) { Match(db, l, w, update: false); free.Remove(w.Position); }
            else pending.Add((w, key));
        }

        var byContent = free.Values.GroupBy(l => freeKeys[l]).ToDictionary(g => g.Key, g => new Queue<TRow>(g));
        var unmatched = new List<TRow>();
        foreach (var (w, key) in pending)
        {
            if (byContent.TryGetValue(key, out var queue) && queue.Count > 0)
            {
                var l = queue.Dequeue();
                free.Remove(l.Position);
                Match(db, l, w, update: true);
            }
            else unmatched.Add(w);
        }

        foreach (var w in unmatched)
        {
            if (free.Remove(w.Position, out var l)) Match(db, l, w, update: true);
            else db.Add(w); // a new SessionRow brings its Rooms along
        }

        foreach (var l in free.Values) Delete(db, l);
    }

    // Columns that hold the item itself: not the RowId key, the parent key, or the Position (compared separately).
    static List<IProperty> ContentProperties(AppDb db, Type type) =>
        db.Model.FindEntityType(type)!.GetProperties().Where(p => !p.IsPrimaryKey() && !p.IsForeignKey() && p.Name != nameof(ItemRow.Position)).ToList();

    static void Match<TRow>(AppDb db, TRow loaded, TRow wanted, bool update) where TRow : ItemRow, new()
    {
        wanted.RowId = loaded.RowId;
        if (update)
        {
            var entry = db.Entry(new TRow());
            entry.CurrentValues.SetValues(loaded);
            entry.State = EntityState.Unchanged;
            entry.CurrentValues.SetValues(wanted); // marks only the columns whose value differs
        }
        if (loaded is SessionRow ls && wanted is SessionRow ws)
        {
            foreach (var room in ws.Rooms) room.SessionRowId = ls.RowId;
            Apply(db, ls.Rooms, ws.Rooms);
        }
    }

    static void Delete<TRow>(AppDb db, TRow loaded) where TRow : ItemRow, new()
    {
        if (loaded is SessionRow s)
            foreach (var room in s.Rooms) db.Entry(new SessionRoomRow { RowId = room.RowId, SessionRowId = s.RowId }).State = EntityState.Deleted;
        db.Entry(new TRow { RowId = loaded.RowId }).State = EntityState.Deleted;
    }
}
