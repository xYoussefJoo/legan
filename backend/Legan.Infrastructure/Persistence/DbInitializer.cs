using Legan.Application.Abstractions;
using Legan.Domain.History;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;
using Legan.Infrastructure.Persistence.Tables;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Legan.Infrastructure.Persistence;

public static class DbInitializer
{
    // The first migration: exactly the State + Users tables the pre-migration build made with EnsureCreated.
    public const string BaselineMigrationId = "20261202210255_Baseline";

    // Tests only: rewrites the read-back text before the conversion check, to prove a mismatch rolls back.
    // AsyncLocal so a test sets it for its own flow, never for tests running in parallel.
    internal static readonly AsyncLocal<Func<string, string>?> VerifyHook = new();

    // Brings any database up to date at startup (spec 7.5): records Baseline on a pre-migration database, applies the
    // migrations, converts the old JSON rows into the tables once, and seeds a fresh database from seed.json.
    public static async Task InitializeAsync(AppDb db, ISeedSource seed, IClock clock)
    {
        await RecordBaselineIfOldFormatAsync(db);
        await db.Database.MigrateAsync();

        var hasOld = await db.State.AnyAsync();
        if (hasOld && await db.Set<ScheduleMetaRow>().AnyAsync())
            throw new InvalidOperationException($"{DataSource(db)} holds a schedule in both the old State rows and the new tables. " +
                "Nothing was changed: keep one copy (the .bak-v1 backup holds the converted original) and remove the other.");
        if (hasOld) await ConvertAsync(db, seed, clock);

        if (!await db.Set<ScheduleMetaRow>().AnyAsync())
        {
            var repo = new TablesScheduleRepository(db, seed, clock);
            repo.StageState(LeganJson.ReadTolerant<ScheduleState>(seed.ReadSeedJson()));
            await repo.SaveChangesAsync();
        }
    }

    // A database made by EnsureCreated has the Baseline tables but no history: mark Baseline as applied so it is not re-run.
    static async Task RecordBaselineIfOldFormatAsync(AppDb db)
    {
        var history = db.GetService<IHistoryRepository>();
        if (await history.ExistsAsync()) return;
        var stateTables = await db.Database.SqlQueryRaw<int>("SELECT COUNT(*) AS Value FROM sqlite_master WHERE type = 'table' AND name = 'State'").SingleAsync();
        if (stateTables == 0) return;
        await db.Database.ExecuteSqlRawAsync(history.GetCreateScript());
        await db.Database.ExecuteSqlRawAsync(history.GetInsertScript(new HistoryRow(BaselineMigrationId, ProductInfo.GetVersion())));
    }

    // Spec 7.6: backup first, then copy rows 1/2/3 into the tables and read them back in one transaction. The State rows
    // are deleted only when every document reads back byte-for-byte as the old repository returned it.
    static async Task ConvertAsync(AppDb db, ISeedSource seed, IClock clock)
    {
        await BackupAsync(db, clock);

        await using var tx = await db.Database.BeginTransactionAsync();
        var rows = await db.State.AsNoTracking().OrderBy(r => r.Id).ToListAsync();
        if (rows.FirstOrDefault(r => r.Id is < 1 or > 3) is { } unknown)
            throw new InvalidOperationException($"{DataSource(db)} has an unknown State row {unknown.Id}; nothing was converted.");

        var repo = new TablesScheduleRepository(db, seed, clock);
        var expected = new Dictionary<string, string>();
        foreach (var row in rows)
        {
            switch (row.Id)
            {
                case 1: var s = LeganJson.ReadTolerant<ScheduleState>(row.Json); expected["state"] = LeganJson.Write(s); repo.StageState(s); break;
                case 2: var a = LeganJson.ReadTolerant<ArchiveStore>(row.Json); expected["archive"] = LeganJson.Write(a); repo.StageArchive(a); break;
                case 3: var l = LeganJson.ReadTolerant<AuditStore>(row.Json); expected["audit"] = LeganJson.Write(l); repo.StageAudit(l); break;
            }
        }
        await repo.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var check = new TablesScheduleRepository(db, seed, clock);
        foreach (var (name, text) in expected)
        {
            var actual = name switch
            {
                "state" => LeganJson.Write(await check.GetStateAsync()),
                "archive" => LeganJson.Write(await check.GetArchiveAsync()),
                _ => LeganJson.Write(await check.GetAuditAsync()),
            };
            if (VerifyHook.Value is { } hook) actual = hook(actual);
            if (actual != text) throw new InvalidOperationException($"Conversion check failed: {name} in {DataSource(db)} did not read back the same. Nothing was changed.");
        }

        await db.Database.ExecuteSqlRawAsync("DELETE FROM State");
        await tx.CommitAsync();
    }

    // VACUUM INTO writes a consistent copy (also under WAL). An existing backup is never overwritten.
    static async Task BackupAsync(AppDb db, IClock clock)
    {
        var path = DataSource(db) + ".bak-v1";
        if (File.Exists(path)) path += "-" + clock.UtcNow.ToString("yyyyMMddHHmmss");
        await db.Database.ExecuteSqlRawAsync("VACUUM INTO {0}", path);
    }

    // The database file's full path (SQLite reports it once the connection is open).
    static string DataSource(AppDb db)
    {
        db.Database.OpenConnection();
        return db.Database.GetDbConnection().DataSource;
    }
}
