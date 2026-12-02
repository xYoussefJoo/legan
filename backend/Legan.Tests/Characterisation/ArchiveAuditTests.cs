using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Characterisation;

public class ArchiveAuditTests
{
    static readonly string[] SummaryKeys = ["id", "name", "note", "at", "by", "title", "faculty", "baseline", "sessions", "assignments"];

    static async Task<JsonArray> Archive(HttpClient admin) => (await (await admin.GetAsync("/api/admin/archive")).ReadJson()).Arr("items");

    [Fact]
    public async Task Archive_starts_with_baseline()
    {
        using var f = new LeganFactory();
        var items = await Archive(await f.AdminAsync());
        var b = Assert.Single(items)!;
        Assert.Equal(SummaryKeys, b.AsObject().Select(p => p.Key).ToArray());
        Assert.True(b["baseline"]!.GetValue<bool>());
        Assert.Equal("الجدول اليدوي الأصلي (شيت Excel)", (string)b["name"]!);
        Assert.Equal("النظام", (string)b["by"]!);
        Assert.Equal(91, (int)b["sessions"]!);
        Assert.Equal(1453, (int)b["assignments"]!);
    }

    [Fact]
    public async Task Archive_create_get_delete()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var r = await admin.Post("/api/admin/archive", new { name = " v1 ", note = "first" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var summary = await r.ReadJson();
        Assert.Equal(SummaryKeys, summary.AsObject().Select(p => p.Key).ToArray());
        Assert.Equal("v1", (string)summary["name"]!);
        Assert.False(summary["baseline"]!.GetValue<bool>());
        Assert.Equal("Dean", (string)summary["by"]!);
        var id = (string)summary["id"]!;
        Assert.Matches("^AR-[0-9a-f]{8}$", id);

        var full = await (await admin.GetAsync($"/api/admin/archive/{id}")).ReadJson();
        Assert.Equal(["id", "name", "note", "at", "by", "title", "faculty", "sessions", "assignments"], full.AsObject().Select(p => p.Key).ToArray());
        Assert.Equal(1453, full.Arr("assignments").Count);
        Assert.All(full.Arr("assignments"), a =>
        {
            Assert.Equal(["sessionId", "staffId", "name", "title", "dept", "role", "room", "cls"], a!.AsObject().Select(p => p.Key).ToArray());
            Assert.Equal(JsonValueKind.String, a["room"]!.GetValueKind());
            Assert.Equal(JsonValueKind.String, a["cls"]!.GetValueKind());
        });
        Assert.Equal(["id", "date", "start", "end", "subject", "grade", "place"], full.Arr("sessions")[0]!.AsObject().Select(p => p.Key).ToArray());
        Assert.Equal(2, (await Archive(admin)).Count);
        Assert.Equal("v1", (string)(await Archive(admin))[0]!["name"]!);

        var coord = await f.AdminAsync("coordinator");
        Assert.Equal(HttpStatusCode.Forbidden, (await coord.DeleteAsync($"/api/admin/archive/{id}")).StatusCode);
        var del = await admin.DeleteAsync($"/api/admin/archive/{id}");
        Assert.Equal(HttpStatusCode.OK, del.StatusCode);
        JsonAssert.Equal(new JsonObject { ["ok"] = true }, await del.ReadJson());
        Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync($"/api/admin/archive/{id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/api/admin/archive/{id}")).StatusCode);

        var audit = (await (await admin.GetAsync("/api/admin/audit")).ReadJson()).Arr("items");
        Assert.Equal("حذف نسخة من الأرشيف: v1", (string)audit[0]!["note"]!);
        Assert.Equal("اعتماد وأرشفة الجدول: v1", (string)audit[1]!["note"]!);
        Assert.Equal("archive", (string)audit[0]!["kind"]!);
    }

    [Fact]
    public async Task Archive_validation()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var r = await admin.Post("/api/admin/archive", new { name = " " });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["error"] = "Invalid name", ["code"] = "invalid" }, await r.ReadJson());
        await admin.Post("/api/admin/reset", new { scope = "assignments" });
        r = await admin.Post("/api/admin/archive", new { name = "v" });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["error"] = "Nothing to archive", ["code"] = "empty" }, await r.ReadJson());
    }

    [Fact]
    public async Task Archive_cap_40_keeps_baseline()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        // Keep snapshots small: one session, one assignment.
        await admin.EditState(s =>
        {
            var a0 = s.Arr("assignments")[0]!.DeepClone();
            s["assignments"] = new JsonArray(a0);
        });
        for (var i = 1; i <= 41; i++) Assert.Equal(HttpStatusCode.OK, (await admin.Post("/api/admin/archive", new { name = "v" + i })).StatusCode);
        var items = await Archive(admin);
        Assert.Equal(40, items.Count);
        Assert.Equal("v41", (string)items[0]!["name"]!);
        Assert.True(items[^1]!["baseline"]!.GetValue<bool>());
        Assert.Equal("v3", (string)items[^2]!["name"]!);
    }

    [Fact]
    public async Task Audit_paging()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        await admin.Post("/api/admin/archive", new { name = "a" });
        await admin.Post("/api/admin/archive", new { name = "b" });
        var all = await (await admin.GetAsync("/api/admin/audit")).ReadJson();
        Assert.Equal(["total", "items"], all.AsObject().Select(p => p.Key).ToArray());
        Assert.Equal(2, (int)all["total"]!);
        var page = await (await admin.GetAsync("/api/admin/audit?skip=-5&take=0")).ReadJson();
        Assert.Equal(2, (int)page["total"]!);
        JsonAssert.Equal(new JsonArray(all.Arr("items")[0]!.DeepClone()), page["items"]);
        page = await (await admin.GetAsync("/api/admin/audit?skip=1&take=999")).ReadJson();
        JsonAssert.Equal(new JsonArray(all.Arr("items")[1]!.DeepClone()), page["items"]);
    }
}
