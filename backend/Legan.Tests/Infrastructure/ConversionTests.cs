using Legan.Domain.History;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;
using Legan.Infrastructure.Persistence;
using Legan.Infrastructure.Persistence.Tables;
using Legan.Infrastructure.Seed;
using Legan.Infrastructure.Time;
using Legan.Tests.Support;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Legan.Tests.Infrastructure;

// First start on a database from the JSON-row build: back up, copy into the tables, check, then clear State (spec 7.6).
public sealed class ConversionTests : IDisposable
{
    readonly string _db = Path.Combine(Path.GetTempPath(), "legan-conv-" + Guid.NewGuid().ToString("N") + ".db");
    readonly FileSeedSource _seed = new(Paths.Api);

    static string W<T>(T x) => LeganJson.Write(x);
    static string AllFields => File.ReadAllText(Path.Combine(Paths.Tests, "Fixtures", "all-fields.json"));

    AppDb Db() => new(new DbContextOptionsBuilder<AppDb>().UseSqlite("Data Source=" + _db).Options);
    TablesScheduleRepository Repo(AppDb db) => new(db, _seed, new SystemClock());

    async Task Init()
    {
        using var db = Db();
        await DbInitializer.InitializeAsync(db, _seed, new SystemClock());
    }

    string[] Backups() => Directory.GetFiles(Path.GetDirectoryName(_db)!, Path.GetFileName(_db) + ".bak-v1*");

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        foreach (var f in Backups().Append(_db)) try { File.Delete(f); } catch (IOException) { }
    }

    static List<string> Query(string path, string sql)
    {
        using var conn = new SqliteConnection("Data Source=" + path + ";Pooling=False");
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = sql;
        using var r = cmd.ExecuteReader();
        var rows = new List<string>();
        while (r.Read()) rows.Add(r.IsDBNull(0) ? "<null>" : r.GetValue(0).ToString()!);
        return rows;
    }

    static string Archive() => W(new ArchiveStore { Items = [Snapshotter.Baseline(LeganJson.ReadTolerant<ScheduleState>(AllFields), DateTime.UtcNow)] });

    static string Audit()
    {
        var log = new AuditStore { Items = [] };
        AuditLog.Append(log, AuditLog.Entry("Dean", "save", "n", DateTime.UtcNow, [new AuditRow { Name = "A", Room = "R1" }, null]));
        return W(log);
    }

    [Fact]
    public async Task Old_db_is_converted_and_reads_the_same()
    {
        string archive = Archive(), audit = Audit();
        OldFormatDb.Create(_db, AllFields, archive, audit);
        await Init();
        using var db = Db();
        var repo = Repo(db);
        Assert.Equal(W(LeganJson.ReadTolerant<ScheduleState>(AllFields)), W(await repo.GetStateAsync()));
        Assert.Equal(W(LeganJson.ReadTolerant<ArchiveStore>(archive)), W(await repo.GetArchiveAsync()));
        Assert.Equal(W(LeganJson.ReadTolerant<AuditStore>(audit)), W(await repo.GetAuditAsync()));
        Assert.Equal(["0"], Query(_db, "SELECT COUNT(*) FROM State"));
    }

    [Fact]
    public async Task Backup_is_made_before_converting()
    {
        OldFormatDb.Create(_db, AllFields);
        await Init();
        var backup = Assert.Single(Backups());
        Assert.Equal(_db + ".bak-v1", backup);
        Assert.Equal([AllFields], Query(backup, "SELECT Json FROM State WHERE Id = 1"));
    }

    [Fact]
    public async Task Existing_backup_is_not_overwritten()
    {
        OldFormatDb.Create(_db, AllFields);
        File.WriteAllText(_db + ".bak-v1", "older backup");
        await Init();
        Assert.Equal("older backup", File.ReadAllText(_db + ".bak-v1"));
        var fresh = Assert.Single(Backups(), f => f != _db + ".bak-v1");
        Assert.Matches(@"\.bak-v1-\d{14}$", fresh);
        Assert.Equal([AllFields], Query(fresh, "SELECT Json FROM State WHERE Id = 1"));
    }

    [Fact]
    public async Task Failed_check_leaves_old_db_untouched()
    {
        OldFormatDb.Create(_db, AllFields);
        DbInitializer.VerifyHook.Value = text => text + " ";
        try
        {
            var ex = await Assert.ThrowsAsync<InvalidOperationException>(Init);
            Assert.Contains("Conversion check failed: state", ex.Message);
        }
        finally { DbInitializer.VerifyHook.Value = null; }
        Assert.Equal([AllFields], Query(_db, "SELECT Json FROM State WHERE Id = 1"));
        Assert.Equal(["0"], Query(_db, "SELECT COUNT(*) FROM ScheduleMeta"));
        Assert.Equal(["0"], Query(_db, "SELECT COUNT(*) FROM Staff"));
    }

    [Fact]
    public async Task Second_start_converts_nothing()
    {
        OldFormatDb.Create(_db, AllFields);
        await Init();
        var rev = Query(_db, "SELECT Rev FROM ScheduleMeta");
        var staff = Query(_db, "SELECT COUNT(*) FROM Staff");
        await Init();
        Assert.Single(Backups());
        Assert.Equal(rev, Query(_db, "SELECT Rev FROM ScheduleMeta"));
        Assert.Equal(["1"], Query(_db, "SELECT COUNT(*) FROM ScheduleMeta"));
        Assert.Equal(staff, Query(_db, "SELECT COUNT(*) FROM Staff"));
    }

    [Fact]
    public async Task Mixed_state_refuses_to_start()
    {
        OldFormatDb.Create(_db, AllFields);
        await Init();
        using (var conn = new SqliteConnection("Data Source=" + _db + ";Pooling=False"))
        {
            conn.Open();
            using var cmd = conn.CreateCommand();
            cmd.CommandText = "INSERT INTO State (Id, Json) VALUES (1, '{}')";
            cmd.ExecuteNonQuery();
        }
        var ex = await Assert.ThrowsAsync<InvalidOperationException>(Init);
        Assert.Contains("both", ex.Message);
        Assert.Contains(Path.GetFileName(_db), ex.Message);
        Assert.Equal(["{}"], Query(_db, "SELECT Json FROM State WHERE Id = 1"));
    }

    [Fact]
    public async Task Missing_archive_row_stays_lazy()
    {
        OldFormatDb.Create(_db, AllFields);
        await Init();
        Assert.Equal(["0"], Query(_db, "SELECT COUNT(*) FROM StoreMeta"));
        using var db = Db();
        Assert.True(Assert.Single((await Repo(db).GetArchiveAsync()).Items!)!.Baseline);
    }

    [Fact]
    public async Task Fresh_db_is_seeded_into_tables()
    {
        await Init();
        Assert.Equal([SeedData.Load()["staff"]!.AsArray().Count.ToString()], Query(_db, "SELECT COUNT(*) FROM Staff"));
        Assert.Equal(["0"], Query(_db, "SELECT COUNT(*) FROM State"));
        Assert.Empty(Backups());
        using var db = Db();
        Assert.Equal(W(_seed.ReadSeed()), W(await Repo(db).GetStateAsync()));
    }
}
