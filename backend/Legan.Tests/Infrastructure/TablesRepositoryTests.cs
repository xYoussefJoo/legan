using System.Text.Json;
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

// The tables repository reads back what it was given and writes only the rows that changed (spec 7.4).
public sealed class TablesRepositoryTests : IDisposable
{
    readonly string _db = Path.Combine(Path.GetTempPath(), "legan-tables-" + Guid.NewGuid().ToString("N") + ".db");
    readonly FileSeedSource _seed = new(Paths.Api);
    readonly SaveCounter _counter = new();

    static string W<T>(T x) => LeganJson.Write(x);

    AppDb Db() => new(new DbContextOptionsBuilder<AppDb>().UseSqlite("Data Source=" + _db).AddInterceptors(_counter).Options);
    TablesScheduleRepository Repo(AppDb db) => new(db, _seed, new SystemClock());

    // Task 4 wires seeding into InitializeAsync; until then the schedule is written through the repository.
    async Task Seed(ScheduleState? state = null)
    {
        using var db = Db();
        await DbInitializer.InitializeAsync(db, _seed, new SystemClock());
        var repo = Repo(db);
        repo.StageState(state ?? _seed.ReadSeed());
        await repo.SaveChangesAsync();
    }

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try { File.Delete(_db); } catch (IOException) { }
    }

    [Fact]
    public async Task State_roundtrips_through_tables()
    {
        var s = LeganJson.ReadTolerant<ScheduleState>(File.ReadAllText(Path.Combine(Paths.Tests, "Fixtures", "all-fields.json")));
        var expected = W(s);
        await Seed(s);
        using var db = Db();
        Assert.Equal(expected, W(await Repo(db).GetStateAsync()));
    }

    [Fact]
    public async Task Seed_roundtrips_through_tables()
    {
        await Seed();
        using var db = Db();
        Assert.Equal(W(_seed.ReadSeed()), W(await Repo(db).GetStateAsync()));
    }

    [Fact]
    public async Task Unchanged_save_writes_nothing()
    {
        await Seed();
        using var db = Db();
        var repo = Repo(db);
        repo.StageState(await repo.GetStateAsync());
        _counter.Reset();
        await repo.SaveChangesAsync();
        Assert.Equal(0, _counter.LastSaved);
    }

    [Fact]
    public async Task One_assignment_change_writes_one_row()
    {
        await Seed();
        using (var db = Db())
        {
            var repo = Repo(db);
            var s = await repo.GetStateAsync();
            s.Assignments![3]!.Room = JsonSerializer.SerializeToElement("Z-99");
            repo.StageState(s);
            _counter.Reset();
            await repo.SaveChangesAsync();
            Assert.Equal(1, _counter.LastSaved);
            Assert.Equal(["Assignments.Room"], _counter.Modified);
        }
        using var other = Db();
        Assert.Equal("Z-99", (await Repo(other).GetStateAsync()).Assignments![3]!.Room.GetString());
    }

    [Fact]
    public async Task Adding_an_archive_item_is_one_insert()
    {
        await Seed();
        ArchiveStore a;
        using (var db = Db())
        {
            var repo = Repo(db);
            a = await repo.GetArchiveAsync();
            Snapshotter.Add(a, Snapshotter.Create(await repo.GetStateAsync(), "v1", "", "Dean", DateTime.UtcNow));
            repo.StageArchive(a);
            _counter.Reset();
            await repo.SaveChangesAsync();
            Assert.Equal(1, _counter.LastSaved);
        }
        using var other = Db();
        Assert.Equal(W(a), W(await Repo(other).GetArchiveAsync()));
    }

    [Fact]
    public async Task Audit_at_cap_renumbers_positions_only()
    {
        await Seed();
        static List<AuditRow?> Rows(int i) => [new AuditRow { Name = "Staff " + i, Role = "proctor", Room = "R" + i }];
        using (var db = Db())
        {
            var repo = Repo(db);
            var log = await repo.GetAuditAsync();
            for (var i = 0; i < 400; i++) AuditLog.Append(log, AuditLog.Entry("Dean", "save", "n" + i, DateTime.UtcNow, Rows(i)));
            repo.StageAudit(log);
            await repo.SaveChangesAsync();
        }
        AuditStore full;
        using (var db = Db())
        {
            var repo = Repo(db);
            full = await repo.GetAuditAsync();
            Assert.Equal(400, full.Items!.Count);
            AuditLog.Append(full, AuditLog.Entry("Dean", "save", "one more", DateTime.UtcNow, Rows(400)));
            repo.StageAudit(full);
            _counter.Reset();
            await repo.SaveChangesAsync();
            Assert.Equal(["AuditEntries.Position"], _counter.Modified);
            Assert.Equal(1 + 1 + 399, _counter.LastSaved); // the new entry, the dropped oldest, the shifted rest
        }
        using var other = Db();
        Assert.Equal(W(full), W(await Repo(other).GetAuditAsync()));
    }

    [Fact]
    public async Task Removing_a_session_removes_its_rooms()
    {
        await Seed();
        int before, removed;
        ScheduleState s;
        using (var db = Db())
        {
            before = await db.Set<SessionRoomRow>().CountAsync();
            var repo = Repo(db);
            s = await repo.GetStateAsync();
            var k = s.Sessions!.FindIndex(x => x?.Rooms is { Count: > 0 });
            removed = s.Sessions[k]!.Rooms!.Count;
            s.Sessions.RemoveAt(k);
            repo.StageState(s);
            await repo.SaveChangesAsync();
        }
        using var other = Db();
        Assert.Equal(before - removed, await other.Set<SessionRoomRow>().CountAsync());
        Assert.Equal(W(s), W(await Repo(other).GetStateAsync()));
    }

    [Fact]
    public async Task Stage_without_save_changes_nothing()
    {
        await Seed();
        using var db = Db();
        var repo = Repo(db);
        var s = await repo.GetStateAsync();
        s.UpdatedBy = "staged";
        repo.StageState(s);
        using (var other = Db()) Assert.NotEqual("staged", (await Repo(other).GetStateAsync()).UpdatedBy);
        await repo.SaveChangesAsync();
        using (var other = Db()) Assert.Equal("staged", (await Repo(other).GetStateAsync()).UpdatedBy);
    }

    [Fact]
    public async Task Archive_baseline_created_once()
    {
        await Seed();
        using (var db = Db())
        {
            var a = await Repo(db).GetArchiveAsync();
            Assert.True(Assert.Single(a.Items!)!.Baseline);
        }
        using (var db = Db())
        {
            Assert.Equal(1, await db.Set<ArchiveSnapshotRow>().CountAsync());
            Assert.Single(await db.Set<StoreMetaRow>().Where(m => m.Key == "archive").ToListAsync());
            _counter.Reset();
            Assert.Single((await Repo(db).GetArchiveAsync()).Items!);
            Assert.Equal(0, _counter.LastSaved);
        }
    }

    [Fact]
    public async Task Empty_tables_have_no_schedule()
    {
        using var db = Db();
        await db.Database.MigrateAsync(); // tables only: InitializeAsync would seed them
        await Assert.ThrowsAsync<InvalidOperationException>(() => Repo(db).GetStateAsync());
    }
}
