using System.Text.Json;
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

// The schedule is kept in memory between requests (report docs/reports/predeploy, action 4): reads skip the 9-table load,
// every reader gets its own copy, a save refreshes it, and a slow read can never replace a newer save.
public sealed class ScheduleCacheTests : IDisposable
{
    readonly string _db = Path.Combine(Path.GetTempPath(), "legan-cache-" + Guid.NewGuid().ToString("N") + ".db");
    readonly FileSeedSource _seed = new(Paths.Api);
    readonly ScheduleCache _cache = new();
    readonly CommandCounter _commands = new();
    readonly SaveCounter _saves = new();

    static string W<T>(T x) => LeganJson.Write(x);

    AppDb Db() => new(new DbContextOptionsBuilder<AppDb>().UseSqlite("Data Source=" + _db).AddInterceptors(_commands, _saves).Options);
    TablesScheduleRepository Repo(AppDb db, ScheduleCache? cache) => new(db, _seed, new SystemClock(), cache);

    async Task Seed(ScheduleState? state = null)
    {
        using var db = Db();
        await DbInitializer.InitializeAsync(db, _seed, new SystemClock());
        if (state == null) return;
        var repo = Repo(db, null);
        repo.StageState(state);
        await repo.SaveChangesAsync();
    }

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try { File.Delete(_db); } catch (IOException) { }
    }

    [Fact]
    public async Task Second_read_comes_from_memory()
    {
        await Seed();
        string first;
        using (var db = Db()) first = W(await Repo(db, _cache).GetStateAsync());
        using var other = Db();
        _commands.Reset();
        var second = W(await Repo(other, _cache).GetStateAsync());
        Assert.Equal(0, _commands.Reads);
        Assert.Equal(first, second);
    }

    [Fact]
    public async Task Cached_read_is_byte_identical_to_the_database()
    {
        var s = LeganJson.ReadTolerant<ScheduleState>(File.ReadAllText(Path.Combine(Paths.Tests, "Fixtures", "all-fields.json")));
        var expected = W(s);
        await Seed(s);
        using var a = Db();
        using var b = Db();
        using var c = Db();
        Assert.Equal(expected, W(await Repo(a, null).GetStateAsync()));
        Assert.Equal(expected, W(await Repo(b, _cache).GetStateAsync()));   // fills the cache
        Assert.Equal(expected, W(await Repo(c, _cache).GetStateAsync()));   // served from it
    }

    [Fact]
    public async Task Each_read_is_a_private_copy()
    {
        await Seed();
        using var a = Db();
        var mine = await Repo(a, _cache).GetStateAsync();
        var name = mine.Staff![0]!.Name;
        mine.UpdatedBy = "changed in memory";
        mine.Staff[0]!.Name = "changed in memory";
        using var b = Db();
        var theirs = await Repo(b, _cache).GetStateAsync();
        Assert.NotEqual("changed in memory", theirs.UpdatedBy);
        Assert.Equal(name, theirs.Staff![0]!.Name);
    }

    [Fact]
    public async Task Save_refreshes_the_cache()
    {
        await Seed();
        using (var db = Db())
        {
            var repo = Repo(db, _cache);
            var s = await repo.GetStateAsync();
            s.Assignments![3]!.Room = JsonSerializer.SerializeToElement("Z-99");
            repo.StageState(s);
            await repo.SaveChangesAsync();
        }
        using var other = Db();
        _commands.Reset();
        var after = await Repo(other, _cache).GetStateAsync();
        Assert.Equal(0, _commands.Reads);
        Assert.Equal("Z-99", after.Assignments![3]!.Room.GetString());
        using var fresh = Db();
        Assert.Equal(W(after), W(await Repo(fresh, null).GetStateAsync()));   // the database agrees
    }

    [Fact]
    public async Task Save_after_a_cached_read_writes_only_the_changed_row()
    {
        await Seed();
        using (var warm = Db()) await Repo(warm, _cache).GetStateAsync();
        using var db = Db();
        var repo = Repo(db, _cache);
        var s = await repo.GetStateAsync();
        s.Assignments![5]!.Room = JsonSerializer.SerializeToElement("Y-1");
        repo.StageState(s);
        _saves.Reset();
        await repo.SaveChangesAsync();
        Assert.Equal(1, _saves.LastSaved);
        Assert.Equal(["Assignments.Room"], _saves.Modified);
    }

    [Fact]
    public async Task A_slow_read_never_replaces_a_newer_save()
    {
        await Seed();
        ScheduleRows older, newer;
        using (var db = Db())
        {
            var c = new ScheduleCache();
            await Repo(db, c).GetStateAsync();
            older = c.Current!;
        }
        using (var db = Db())
        {
            var c = new ScheduleCache();
            var repo = Repo(db, c);
            var s = await repo.GetStateAsync();
            s.UpdatedBy = "newer";
            repo.StageState(s);
            await repo.SaveChangesAsync();
            newer = c.Current!;
        }
        var seen = _cache.Current;          // a reader starts: nothing cached yet
        _cache.Set(newer);                  // meanwhile a save lands
        _cache.Fill(seen, older);           // the reader finishes with what it loaded before the save
        Assert.Same(newer, _cache.Current);
    }

    [Fact]
    public async Task Without_a_cache_every_read_queries_the_database()
    {
        await Seed();
        using (var db = Db()) await Repo(db, null).GetStateAsync();
        using var other = Db();
        _commands.Reset();
        await Repo(other, null).GetStateAsync();
        Assert.True(_commands.Reads > 0);
    }
}
