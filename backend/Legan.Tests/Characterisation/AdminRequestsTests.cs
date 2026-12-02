using System.Net;
using System.Text.Json.Nodes;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Characterisation;

public class AdminRequestsTests
{
    static JsonObject FirstStaff() => SeedData.Load().Arr("staff")[0]!.AsObject();

    static async Task<string> StaffRequest(LeganFactory f)
    {
        var r = await f.Client().Post("/api/public/requests", new { code = (string)FirstStaff()["code"]!, kind = "leave", dateFrom = "2026-12-10", reason = "family matter" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        return (string)(await r.ReadJson())["id"]!;
    }

    [Fact]
    public async Task Pending_summary()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        JsonAssert.Equal(new JsonObject { ["pending"] = 0, ["latest"] = "" }, await (await admin.GetAsync("/api/admin/requests/pending")).ReadJson());
        await StaffRequest(f);
        JsonAssert.Equal(new JsonObject { ["pending"] = 1, ["latest"] = "RQ-0001" }, await (await admin.GetAsync("/api/admin/requests/pending")).ReadJson());
    }

    [Fact]
    public async Task Admin_records_approved_request()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var staffId = (string)FirstStaff()["id"]!;
        var r = await admin.Post("/api/admin/requests", new { staffId, kind = "emergency", dateFrom = "2026-12-01", reason = "accident", note = "  " + new string('n', 600) });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["id"] = "RQ-0001" }, await r.ReadJson());
        var req = (await admin.GetState()).Arr("requests")[0]!;
        Assert.Equal("approved", (string)req["status"]!);
        Assert.Equal("admin", (string)req["by"]!);
        Assert.Equal("Dean", (string)req["createdBy"]!);
        Assert.Equal("Dean", (string)req["decidedBy"]!);
        Assert.Equal(500, ((string)req["decisionNote"]!).Length);
        Assert.Equal("2026-12-01", (string)req["dateTo"]!);
        Assert.Equal(1, (int)req["serial"]!);
        Assert.Matches("^[A-HJ-NP-Z2-9]{8}$", (string)req["track"]!);

        var bad = await admin.Post("/api/admin/requests", new { staffId = "nobody", kind = "emergency", dateFrom = "2026-12-01", reason = "accident" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        JsonAssert.Equal(new JsonObject { ["error"] = "Unknown staff member", ["code"] = "invalid" }, await bad.ReadJson());
        var invalid = await admin.Post("/api/admin/requests", new { staffId, kind = "x", dateFrom = "2026-12-01", reason = "accident" });
        JsonAssert.Equal(new JsonObject { ["error"] = "Invalid request type", ["code"] = "invalid" }, await invalid.ReadJson());
    }

    [Fact]
    public async Task Decide_rules()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var id = await StaffRequest(f);
        async Task<HttpResponseMessage> Decide(string rid, object body) => await admin.PatchAsync($"/api/admin/requests/{rid}", System.Net.Http.Json.JsonContent.Create(body));

        var r = await Decide(id, new { status = "x" });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["error"] = "Invalid decision", ["code"] = "invalid" }, await r.ReadJson());
        r = await Decide(id, new { status = "rejected", note = " " });
        JsonAssert.Equal(new JsonObject { ["error"] = "A note is required when rejecting", ["code"] = "note" }, await r.ReadJson());
        Assert.Equal(HttpStatusCode.NotFound, (await Decide("RQ-9999", new { status = "approved" })).StatusCode);

        r = await Decide(id, new { status = "approved", note = "ok" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["ok"] = true }, await r.ReadJson());
        var req = (await admin.GetState()).Arr("requests")[0]!;
        Assert.Equal("approved", (string)req["status"]!);
        Assert.Equal("Dean", (string)req["decidedBy"]!);
        Assert.Equal("ok", (string)req["decisionNote"]!);
        var top = (await (await admin.GetAsync("/api/admin/audit")).ReadJson()).Arr("items")[0]!;
        Assert.Equal("request", (string)top["kind"]!);
        Assert.Equal($"موافقة على طلب {id} — {(string)FirstStaff()["name"]!}", (string)top["note"]!);

        await Decide(id, new { status = "pending" });
        req = (await admin.GetState()).Arr("requests")[0]!;
        Assert.Equal("pending", (string)req["status"]!);
        Assert.Equal("", (string)req["decidedBy"]!);
        Assert.Equal("", (string)req["decidedAt"]!);
        Assert.Equal("", (string)req["decisionNote"]!);
        top = (await (await admin.GetAsync("/api/admin/audit")).ReadJson()).Arr("items")[0]!;
        Assert.StartsWith("إعادة للمراجعة طلب", (string)top["note"]!);
    }
}
