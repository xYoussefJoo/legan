using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Legan.Tests.Support;

// Counts what the last SaveChanges wrote: rows (EF's result) and every modified "Table.Column".
public sealed class SaveCounter : SaveChangesInterceptor
{
    public int LastSaved { get; private set; }
    public HashSet<string> Modified { get; } = [];

    public void Reset() { LastSaved = 0; Modified.Clear(); }

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        Modified.Clear();
        var tracker = eventData.Context!.ChangeTracker;
        tracker.DetectChanges();
        foreach (var entry in tracker.Entries().Where(e => e.State == EntityState.Modified))
            foreach (var p in entry.Properties.Where(p => p.IsModified))
                Modified.Add(entry.Metadata.GetTableName() + "." + p.Metadata.Name);
        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }

    public override ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result, CancellationToken cancellationToken = default)
    {
        LastSaved = result;
        return base.SavedChangesAsync(eventData, result, cancellationToken);
    }
}
