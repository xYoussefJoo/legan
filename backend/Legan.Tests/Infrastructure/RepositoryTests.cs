using System.Text.Json.Nodes;
using Legan.Domain.Serialization;
using Legan.Infrastructure.Persistence;
using Legan.Infrastructure.Persistence.Tables;
using Legan.Infrastructure.Seed;
using Legan.Infrastructure.Time;
using Legan.Tests.Legacy;
using Legan.Tests.Support;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace Legan.Tests.Infrastructure;

public sealed class RepositoryTests : IDisposable
{
    readonly string _db = Path.Combine(Path.GetTempPath(), "legan-repo-" + Guid.NewGuid().ToString("N") + ".db");
    readonly FileSeedSource _seed = new(Paths.Api);

    AppDb Db() => new(new DbContextOptionsBuilder<AppDb>().UseSqlite("Data Source=" + _db).Options);
    TablesScheduleRepository Repo(AppDb db) => new(db, _seed, new SystemClock());

    AppDb Fresh()
    {
        var db = Db();
        DbInitializer.InitializeAsync(db, _seed, new SystemClock()).GetAwaiter().GetResult();
        return db;
    }

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        foreach (var f in Directory.GetFiles(Path.GetDirectoryName(_db)!, Path.GetFileName(_db) + "*"))
            try { File.Delete(f); } catch (IOException) { }
    }

    [Fact]
    public async Task Fresh_db_is_seeded_from_seed_json()
    {
        using var db = Fresh();
        JsonAssert.Equal(SeedData.Load(), LeganJson.ToNode(await Repo(db).GetStateAsync()));
        Assert.Equal(SeedData.Load()["staff"]!.AsArray().Count, await db.Set<StaffRow>().CountAsync());
    }

    [Fact]
    public async Task Seeding_twice_keeps_existing_state()
    {
        using (var db = Fresh())
        {
            var repo = Repo(db);
            var s = await repo.GetStateAsync();
            s.Rev = 9;
            repo.StageState(s);
            await repo.SaveChangesAsync();
        }
        using var again = Fresh();
        Assert.Equal(9, (await Repo(again).GetStateAsync()).Rev);
    }

    [Fact]
    public async Task Archive_row_is_created_once_with_the_baseline()
    {
        using (var db = Fresh())
        {
            var a = await Repo(db).GetArchiveAsync();
            Assert.True(Assert.Single(a.Items!)!.Baseline);
        }
        using (var db = Db())
        {
            Assert.True(await db.Set<StoreMetaRow>().AnyAsync(m => m.Key == "archive"));   // saved immediately, as before
            Assert.Equal(1, await db.Set<ArchiveSnapshotRow>().CountAsync());
            Assert.Single((await Repo(db).GetArchiveAsync()).Items!);
        }
    }

    [Fact]
    public async Task Audit_row_is_created_empty()
    {
        using var db = Fresh();
        Assert.Empty((await Repo(db).GetAuditAsync()).Items!);
        Assert.True(await db.Set<StoreMetaRow>().AnyAsync(m => m.Key == "audit"));
        Assert.Equal(0, await db.Set<AuditEntryRow>().CountAsync());
    }

    [Fact]
    public async Task Staged_changes_are_saved_only_by_SaveChanges()
    {
        using var db = Fresh();
        var repo = Repo(db);
        var s = await repo.GetStateAsync();
        s.UpdatedBy = "staged";
        repo.StageState(s);
        using (var other = Db()) Assert.Null((await Repo(other).GetStateAsync()).UpdatedBy);
        await repo.SaveChangesAsync();
        using (var other = Db()) Assert.Equal("staged", (await Repo(other).GetStateAsync()).UpdatedBy);
    }

    [Fact]
    public async Task Legacy_db_reads_as_the_old_build_returned_it()
    {
        Assert.SkipUnless(File.Exists(LegacyScenario.Db), "legacy.db missing: run the generator at tag pre-refactor");
        File.Copy(LegacyScenario.Db, _db);
        using var db = Fresh();
        var repo = Repo(db);
        JsonAssert.Equal(JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("state"))), LeganJson.ToNode(await repo.GetStateAsync()));
        JsonAssert.Equal(JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("audit")))!["items"], LeganJson.ToNode(await repo.GetAuditAsync())["items"]);
        JsonAssert.Equal(JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("archive-items"))), LeganJson.ToNode(await repo.GetArchiveAsync())["items"]);
        Assert.Equal(2, await db.Users.CountAsync());
    }
}
