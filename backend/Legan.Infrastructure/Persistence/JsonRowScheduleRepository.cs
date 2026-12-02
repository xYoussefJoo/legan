using Legan.Application.Abstractions;
using Legan.Domain.History;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;

namespace Legan.Infrastructure.Persistence;

// Stores each document as JSON text in its State row. Project 2 replaces this class with real tables.
// Reads are tolerant: a value the original server stored in a field it never checked is kept, never fatal.
public sealed class JsonRowScheduleRepository(AppDb db, ISeedSource seed, IClock clock) : IScheduleRepository
{
    const int StateId = 1, ArchiveId = 2, AuditId = 3;

    public async Task<ScheduleState> GetStateAsync() => LeganJson.ReadTolerant<ScheduleState>((await db.State.FindAsync(StateId))!.Json);

    public void StageState(ScheduleState state) => Stage(StateId, state);

    // The archive starts with the original manual schedule from seed.json, so the first before/after comparison works.
    public Task<ArchiveStore> GetArchiveAsync() => LoadStore(ArchiveId, () => new ArchiveStore { Items = [Snapshotter.Baseline(seed.ReadSeed(), clock.UtcNow)] });

    public void StageArchive(ArchiveStore store) => Stage(ArchiveId, store);

    public Task<AuditStore> GetAuditAsync() => LoadStore(AuditId, () => new AuditStore { Items = [] });

    public void StageAudit(AuditStore store) => Stage(AuditId, store);

    public Task SaveChangesAsync() => db.SaveChangesAsync();

    async Task<T> LoadStore<T>(int id, Func<T> create)
    {
        var row = await db.State.FindAsync(id);
        if (row == null)
        {
            row = new StateRow { Id = id, Json = LeganJson.Write(create()) };
            db.State.Add(row);
            await db.SaveChangesAsync();
        }
        return LeganJson.ReadTolerant<T>(row.Json);
    }

    void Stage<T>(int id, T document) => db.State.Find(id)!.Json = LeganJson.Write(document);
}
