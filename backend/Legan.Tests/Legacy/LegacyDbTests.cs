using System.Net;
using System.Text.Json.Nodes;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Legacy;

// The new build opens a database written by the pre-refactor build and returns the same documents it did.
public class LegacyDbTests
{
    static JsonNode Expected(string name) => JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected(name)))!;

    [Fact]
    public async Task Legacy_database_is_served_unchanged()
    {
        Assert.SkipUnless(File.Exists(LegacyScenario.Db), "legacy.db missing: run the generator at tag pre-refactor");
        using var f = new LeganFactory(LegacyScenario.Db);

        var coord = f.Client("10.9.9.2");
        Assert.Equal(HttpStatusCode.OK, (await coord.Post("/api/admin/login", new { username = LegacyScenario.CoordUser, password = LegacyScenario.CoordPassword })).StatusCode);
        var dean = f.Client("10.9.9.1");
        Assert.Equal(HttpStatusCode.OK, (await dean.Post("/api/admin/login", new { username = LegacyScenario.DeanUser, password = LegacyScenario.DeanPassword })).StatusCode);

        JsonAssert.Equal(Expected("state"), await (await dean.GetAsync("/api/admin/state")).ReadJson());
        var archive = await (await dean.GetAsync("/api/admin/archive")).ReadJson();
        JsonAssert.Equal(Expected("archive"), archive);
        var items = new JsonArray();
        foreach (var it in archive.Arr("items")) items.Add(await (await dean.GetAsync($"/api/admin/archive/{(string)it!["id"]!}")).ReadJson());
        JsonAssert.Equal(Expected("archive-items"), items);
        JsonAssert.Equal(Expected("audit"), await (await dean.GetAsync("/api/admin/audit?take=200")).ReadJson());
        Assert.Equal("coordinator", (string)(await (await coord.GetAsync("/api/admin/session")).ReadJson())["role"]!);
    }

    [Fact]
    public async Task Legacy_database_accepts_a_save()
    {
        Assert.SkipUnless(File.Exists(LegacyScenario.Db), "legacy.db missing: run the generator at tag pre-refactor");
        using var f = new LeganFactory(LegacyScenario.Db);
        var dean = f.Client();
        await dean.Post("/api/admin/login", new { username = LegacyScenario.DeanUser, password = LegacyScenario.DeanPassword });
        var state = await dean.GetState();
        var r = await dean.PutState(state);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var after = await dean.GetState();
        foreach (var k in new[] { "settings", "staff", "rooms", "sessions", "assignments", "busy", "requests", "subjects" })
            JsonAssert.Equal(Expected("state")[k], after[k]);
        Assert.Equal((int)Expected("state")["rev"]! + 1, (int)after["rev"]!);
    }
}
