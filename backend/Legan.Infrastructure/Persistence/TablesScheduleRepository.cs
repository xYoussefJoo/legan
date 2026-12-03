using Legan.Application.Abstractions;
using Legan.Domain.History;
using Legan.Domain.Schedule;
using Legan.Infrastructure.Persistence.Tables;
using Microsoft.EntityFrameworkCore;

namespace Legan.Infrastructure.Persistence;

// Stores the schedule, archive and audit log in real tables (spec 7.4). Reads keep a copy of the rows they returned;
// SaveChangesAsync diffs each staged document against that copy and writes only the changed rows, in one transaction.
// With a ScheduleCache (the app registers one) the rows are kept in memory after the first load and replaced by each
// save, so reads skip the 9-table load; every caller still gets its own document, mapped from the rows.
public sealed class TablesScheduleRepository(AppDb db, ISeedSource seed, IClock clock, ScheduleCache? cache = null) : IScheduleRepository
{
    const string ArchiveKey = "archive", AuditKey = "audit";

    // The rows as last read or saved (the diff base), and the rows staged since.
    ScheduleRows? _state, _stagedState;
    StoreRows<ArchiveSnapshotRow>? _archive, _stagedArchive;
    StoreRows<AuditEntryRow>? _audit, _stagedAudit;

    // A document staged in this unit of work reads back as staged, as the JSON-row repository's tracked row did.
    public async Task<ScheduleState> GetStateAsync()
    {
        if (_stagedState != null) return ScheduleMapper.ToState(_stagedState);
        var seen = cache?.Current;
        _state = seen ?? await LoadStateAsync() ?? throw new InvalidOperationException("The schedule tables are empty.");
        if (seen == null) cache?.Fill(null, _state);
        return ScheduleMapper.ToState(_state);
    }

    public void StageState(ScheduleState state) => _stagedState = ScheduleMapper.ToRows(state);

    // The archive starts with the original manual schedule from seed.json, so the first before/after comparison works.
    public async Task<ArchiveStore> GetArchiveAsync()
    {
        if (_stagedArchive != null) return ScheduleMapper.ToArchive(_stagedArchive);
        _archive = await LoadStoreAsync<ArchiveSnapshotRow>(ArchiveKey)
            ?? await CreateStoreAsync(ScheduleMapper.ToRows(new ArchiveStore { Items = [Snapshotter.Baseline(seed.ReadSeed(), clock.UtcNow)] }));
        return ScheduleMapper.ToArchive(_archive);
    }

    public void StageArchive(ArchiveStore store) => _stagedArchive = ScheduleMapper.ToRows(store);

    public async Task<AuditStore> GetAuditAsync()
    {
        if (_stagedAudit != null) return ScheduleMapper.ToAudit(_stagedAudit);
        _audit = await LoadStoreAsync<AuditEntryRow>(AuditKey) ?? await CreateStoreAsync(ScheduleMapper.ToRows(new AuditStore { Items = [] }));
        return ScheduleMapper.ToAudit(_audit);
    }

    public void StageAudit(AuditStore store) => _stagedAudit = ScheduleMapper.ToRows(store);

    public async Task SaveChangesAsync()
    {
        try
        {
            if (_stagedState is { } ws)
            {
                var ls = _state ?? await LoadStateAsync();
                RowDiff.Apply(db, One(ls?.Meta), [ws.Meta]);
                RowDiff.Apply(db, One(ls?.Settings), One(ws.Settings));
                RowDiff.Apply(db, ls?.Staff ?? [], ws.Staff);
                RowDiff.Apply(db, ls?.Rooms ?? [], ws.Rooms);
                RowDiff.Apply(db, ls?.Sessions ?? [], ws.Sessions);
                RowDiff.Apply(db, ls?.Assignments ?? [], ws.Assignments);
                RowDiff.Apply(db, ls?.Busy ?? [], ws.Busy);
                RowDiff.Apply(db, ls?.Requests ?? [], ws.Requests);
                RowDiff.Apply(db, ls?.Subjects ?? [], ws.Subjects);
            }
            if (_stagedArchive is { } wa) ApplyStore(_archive ?? await LoadStoreAsync<ArchiveSnapshotRow>(ArchiveKey), wa);
            if (_stagedAudit is { } wl) ApplyStore(_audit ?? await LoadStoreAsync<AuditEntryRow>(AuditKey), wl);

            await db.SaveChangesAsync();

            if (_stagedState != null)
            {
                cache?.Set(_stagedState);
                (_state, _stagedState) = (_stagedState, null);
            }
            if (_stagedArchive != null) (_archive, _stagedArchive) = (_stagedArchive, null);
            if (_stagedAudit != null) (_audit, _stagedAudit) = (_stagedAudit, null);
        }
        finally { Untrack(); }
    }

    void ApplyStore<TRow>(StoreRows<TRow>? loaded, StoreRows<TRow> wanted) where TRow : ItemRow, new()
    {
        RowDiff.Apply(db, One(loaded?.Meta), [wanted.Meta]);
        RowDiff.Apply(db, loaded?.Items ?? [], wanted.Items);
    }

    async Task<ScheduleRows?> LoadStateAsync()
    {
        var meta = await db.Set<ScheduleMetaRow>().AsNoTracking().OrderBy(r => r.RowId).FirstOrDefaultAsync();
        if (meta == null) return null;
        return new ScheduleRows(meta,
            await db.Set<SettingsRow>().AsNoTracking().OrderBy(r => r.RowId).FirstOrDefaultAsync(),
            await List<StaffRow>(), await List<RoomRow>(),
            await db.Set<SessionRow>().AsNoTracking().Include(s => s.Rooms).OrderBy(r => r.Position).ToListAsync(),
            await List<AssignmentRow>(), await List<BusyRow>(), await List<RequestRow>(), await List<SubjectRow>());
    }

    Task<List<TRow>> List<TRow>() where TRow : ItemRow => db.Set<TRow>().AsNoTracking().OrderBy(r => r.Position).ToListAsync();

    async Task<StoreRows<TRow>?> LoadStoreAsync<TRow>(string key) where TRow : ItemRow
    {
        var meta = await db.Set<StoreMetaRow>().AsNoTracking().FirstOrDefaultAsync(m => m.Key == key);
        if (meta == null) return null;
        return new StoreRows<TRow>(meta, await db.Set<TRow>().AsNoTracking().OrderByDescending(r => r.Position).ToListAsync());
    }

    // First access: the new store is written and saved at once (only its rows; staged documents stay staged).
    async Task<StoreRows<TRow>> CreateStoreAsync<TRow>(StoreRows<TRow> rows) where TRow : ItemRow
    {
        try
        {
            db.Add(rows.Meta);
            db.AddRange(rows.Items);
            await db.SaveChangesAsync();
            return rows;
        }
        finally { Untrack(); }
    }

    static List<T> One<T>(T? row) where T : class => row is null ? [] : [row];

    // Only the table rows: other entities in this AppDb (admin users) keep their tracking.
    void Untrack()
    {
        foreach (var entry in db.ChangeTracker.Entries<ItemRow>().ToList()) entry.State = EntityState.Detached;
    }
}
