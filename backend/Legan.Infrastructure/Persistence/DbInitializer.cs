using Legan.Application.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Legan.Infrastructure.Persistence;

public static class DbInitializer
{
    // The first migration: exactly the State + Users tables the pre-migration build made with EnsureCreated.
    public const string BaselineMigrationId = "20261202210255_Baseline";

    // Brings any database up to date at startup: records Baseline on a pre-migration database, applies the
    // migrations, then fills row 1 from seed.json when the State table is empty.
    public static async Task InitializeAsync(AppDb db, ISeedSource seed, IClock clock)
    {
        await RecordBaselineIfOldFormatAsync(db);
        await db.Database.MigrateAsync();
        if (!await db.State.AnyAsync())
            db.State.Add(new StateRow { Id = 1, Json = seed.ReadSeedJson() });
        await db.SaveChangesAsync();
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
}
