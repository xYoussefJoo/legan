#pragma warning disable EF1001 // the model differ is EF's internal API; it is the only pending-changes check in EF 8
using Legan.Infrastructure.Persistence;
using Legan.Infrastructure.Seed;
using Legan.Infrastructure.Time;
using Legan.Tests.Support;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;
using Xunit;

namespace Legan.Tests.Infrastructure;

// The schema is owned by EF Core migrations; a database from the pre-migration build gets Baseline recorded, not run.
public sealed class MigrationTests : IDisposable
{
    readonly string _db = Path.Combine(Path.GetTempPath(), "legan-mig-" + Guid.NewGuid().ToString("N") + ".db");
    readonly string _old = Path.Combine(Path.GetTempPath(), "legan-mig-old-" + Guid.NewGuid().ToString("N") + ".db");

    AppDb Db(string path) => new(new DbContextOptionsBuilder<AppDb>().UseSqlite("Data Source=" + path).Options);
    Task Init(AppDb db) => DbInitializer.InitializeAsync(db, new FileSeedSource(Paths.Api), new SystemClock());

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        foreach (var f in new[] { _db, _old, _old + ".bak-v1" }) try { File.Delete(f); } catch (IOException) { }
    }

    static List<string> Query(string path, string sql)
    {
        using var conn = new SqliteConnection("Data Source=" + path + ";Pooling=False");
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        using var r = cmd.ExecuteReader();
        var rows = new List<string>();
        while (r.Read()) rows.Add(string.Join("|", Enumerable.Range(0, r.FieldCount).Select(i => r.IsDBNull(i) ? "<null>" : r.GetValue(i).ToString())));
        return rows;
    }

    [Fact]
    public async Task Fresh_db_records_Baseline()
    {
        using (var db = Db(_db)) await Init(db);
        Assert.Contains(DbInitializer.BaselineMigrationId, Query(_db, "SELECT MigrationId FROM __EFMigrationsHistory"));
    }

    [Fact]
    public async Task Old_format_db_gets_Baseline_recorded_not_run()
    {
        var json = SeedData.Load().ToJsonString();
        OldFormatDb.Create(_old, json);
        using (var db = Db(_old)) await Init(db);
        Assert.Contains(DbInitializer.BaselineMigrationId, Query(_old, "SELECT MigrationId FROM __EFMigrationsHistory"));
        // The data was not lost by a re-run Baseline: it was converted into the tables, the backup keeps the original row.
        Assert.Equal(["1"], Query(_old, "SELECT COUNT(*) FROM ScheduleMeta"));
        Assert.Equal([json], Query(_old + ".bak-v1", "SELECT Json FROM State WHERE Id = 1"));
        Assert.Equal(["0"], Query(_old, "SELECT COUNT(*) FROM Users"));
    }

    [Fact]
    public async Task Baseline_schema_matches_old_EnsureCreated_schema()
    {
        using (var db = Db(_db)) await Init(db);
        OldFormatDb.Create(_old, null);
        foreach (var table in new[] { "State", "Users" })
            Assert.Equal(Query(_old, $"PRAGMA table_info({table})"), Query(_db, $"PRAGMA table_info({table})"));
    }

    [Fact]
    public void Model_has_no_pending_changes()
    {
        using var db = Db(_db);
        var snapshot = db.GetService<IMigrationsAssembly>().ModelSnapshot?.Model;
        Assert.NotNull(snapshot);
        if (snapshot is IMutableModel mutable) snapshot = mutable.FinalizeModel();
        snapshot = db.GetService<IModelRuntimeInitializer>().Initialize(snapshot);
        var current = db.GetService<IDesignTimeModel>().Model;
        Assert.False(db.GetService<IMigrationsModelDiffer>().HasDifferences(snapshot.GetRelationalModel(), current.GetRelationalModel()));
    }
}
