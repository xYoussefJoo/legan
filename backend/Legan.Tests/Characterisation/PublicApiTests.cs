using System.Net;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Characterisation;

public class PublicApiTests
{
    static readonly string[] RequestKeys = ["id", "kind", "dateFrom", "dateTo", "start", "end", "reason", "status", "decisionNote", "created", "weekdays", "dates", "track", "decidedAt"];

    static string[] Keys(JsonNode n) => n.AsObject().Select(p => p.Key).ToArray();

    // First seed staff member who has at least one assignment.
    static JsonObject AssignedStaff()
    {
        var seed = SeedData.Load();
        var assigned = seed.Arr("assignments").Select(a => (string)a!["staffId"]!).ToHashSet();
        return seed.Arr("staff").First(p => assigned.Contains((string)p!["id"]!))!.AsObject();
    }

    static JsonObject RangeRequest(string code) => new()
    {
        ["code"] = code, ["kind"] = "leave", ["dateFrom"] = "2026-12-10", ["dateTo"] = "2026-12-12", ["reason"] = "family matter"
    };

    static async Task AssertError(HttpResponseMessage r, HttpStatusCode status, string error, string code)
    {
        Assert.Equal(status, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["error"] = error, ["code"] = code }, await r.ReadJson());
    }

    [Fact]
    public async Task Schedule_projection_shape()
    {
        using var f = new LeganFactory();
        var body = await (await f.Client().GetAsync("/api/public/schedule")).ReadJson();
        Assert.Equal(["title", "faculty", "publicNames", "site", "deptOrder"], Keys(body["settings"]!));
        Assert.All(body.Arr("sessions"), s => Assert.Equal(["id", "date", "start", "end", "grade", "subject", "place", "professor", "rooms"], Keys(s!)));
        Assert.All(body.Arr("assignments"), a => Assert.Equal(["sessionId", "role", "room", "cls", "name", "title"], Keys(a!)));
        Assert.Equal(["settings", "sessions", "assignments"], Keys(body));
    }

    [Fact]
    public async Task Schedule_never_leaks_private_fields()
    {
        using var f = new LeganFactory();
        var text = await (await f.Client().GetAsync("/api/public/schedule")).Content.ReadAsStringAsync();
        foreach (var p in SeedData.Load().Arr("staff"))
        {
            var phone = (string?)p!["phone"] ?? "";
            if (phone.Trim().Length > 0) Assert.DoesNotContain(phone, text);
            Assert.DoesNotContain("\"" + (string)p["code"]! + "\"", text);
        }
    }

    [Fact]
    public async Task Schedule_hides_names_when_publicNames_false()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        await admin.EditState(s => s["settings"]!["publicNames"] = false);
        var body = await (await f.Client().GetAsync("/api/public/schedule")).ReadJson();
        Assert.Empty(body.Arr("assignments"));
        Assert.False(body["settings"]!["publicNames"]!.GetValue<bool>());
        Assert.Equal(91, body.Arr("sessions").Count);
    }

    [Fact]
    public async Task Me_unknown_code_404()
    {
        using var f = new LeganFactory();
        await AssertError(await f.Client().Post("/api/public/me", new { code = "000000" }), HttpStatusCode.NotFound, "Unknown code", "badcode");
    }

    [Fact]
    public async Task Me_returns_member_view()
    {
        using var f = new LeganFactory();
        var staff = AssignedStaff();
        var r = await f.Client().Post("/api/public/me", new { code = (string)staff["code"]! });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var body = await r.ReadJson();
        Assert.Equal(["staff", "assignments", "team", "requests", "today"], Keys(body));
        Assert.Equal(["name", "title"], Keys(body["staff"]!));
        Assert.Equal((string)staff["name"]!, (string)body["staff"]!["name"]!);
        Assert.Matches(@"^\d{4}-\d{2}-\d{2}$", (string)body["today"]!);
        Assert.NotEmpty(body.Arr("assignments"));
        Assert.All(body.Arr("assignments"), a => Assert.Equal(["sessionId", "role", "room", "cls"], Keys(a!)));
        Assert.All(body.Arr("team"), a => Assert.Equal(["sessionId", "role", "room", "cls", "name", "me"], Keys(a!)));
        Assert.Equal(body.Arr("assignments").Count, body.Arr("team").Count(t => t!["me"]!.GetValue<bool>()));
        Assert.Empty(body.Arr("requests"));
    }

    [Fact]
    public async Task Me_inactive_staff_is_unknown()
    {
        using var f = new LeganFactory();
        var staff = AssignedStaff();
        var admin = await f.AdminAsync();
        await admin.EditState(s => s.Arr("staff").First(p => (string)p!["id"]! == (string)staff["id"]!)!["active"] = false);
        await AssertError(await f.Client().Post("/api/public/me", new { code = (string)staff["code"]! }), HttpStatusCode.NotFound, "Unknown code", "badcode");
    }

    [Fact]
    public async Task Code_lockout_after_10_failures()
    {
        using var f = new LeganFactory();
        var code = (string)AssignedStaff()["code"]!;
        var c = f.Client("10.0.0.9");
        for (var i = 0; i < 10; i++)
            Assert.Equal(HttpStatusCode.NotFound, (await c.Post("/api/public/me", new { code = "000000" })).StatusCode);
        await AssertError(await c.Post("/api/public/me", new { code }), HttpStatusCode.TooManyRequests, "Too many attempts", "locked");
        Assert.Equal(HttpStatusCode.OK, (await f.Client("10.0.0.10").Post("/api/public/me", new { code })).StatusCode);
    }

    [Fact]
    public async Task Track_unknown_404()
    {
        using var f = new LeganFactory();
        await AssertError(await f.Client().Post("/api/public/track", new { code = "abc" }), HttpStatusCode.NotFound, "Unknown tracking code", "badtrack");
    }

    [Fact]
    public async Task Submit_and_track_request()
    {
        using var f = new LeganFactory();
        var staff = AssignedStaff();
        var c = f.Client();
        var r = await c.PostJson("/api/public/requests", RangeRequest((string)staff["code"]!));
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var created = await r.ReadJson();
        Assert.Equal(["id", "track"], Keys(created));
        Assert.Equal("RQ-0001", (string)created["id"]!);
        var track = (string)created["track"]!;
        Assert.Matches("^[A-HJ-NP-Z2-9]{8}$", track);

        var t = await c.Post("/api/public/track", new { code = track.ToLowerInvariant() + " " });
        Assert.Equal(HttpStatusCode.OK, t.StatusCode);
        var body = await t.ReadJson();
        Assert.Equal([.. RequestKeys, "staffName"], Keys(body));
        Assert.Equal("pending", (string)body["status"]!);
        Assert.Equal(((string)staff["name"]!).Split(' ', StringSplitOptions.RemoveEmptyEntries)[0], (string)body["staffName"]!);
        Assert.Equal("2026-12-10", (string)body["dateFrom"]!);
        Assert.Equal("family matter", (string)body["reason"]!);

        var me = await (await c.Post("/api/public/me", new { code = (string)staff["code"]! })).ReadJson();
        Assert.Single(me.Arr("requests"));
        Assert.Equal(RequestKeys, Keys(me.Arr("requests")[0]!));
    }

    [Theory]
    [InlineData("kind", "Invalid request type")]
    [InlineData("weekday", "Invalid weekdays")]
    [InlineData("dates61", "Invalid dates")]
    [InlineData("range", "Period is too long")]
    [InlineData("time", "Invalid time range")]
    [InlineData("reason", "Reason is required")]
    public async Task Submit_validation_messages(string mutation, string message)
    {
        using var f = new LeganFactory();
        var req = RangeRequest((string)AssignedStaff()["code"]!);
        switch (mutation)
        {
            case "kind": req["kind"] = "x"; break;
            case "weekday": req["weekdays"] = new JsonArray(7); break;
            case "dates61": req["dates"] = new JsonArray(Enumerable.Range(0, 61).Select(i => (JsonNode?)new DateOnly(2026, 1, 1).AddDays(i).ToString("yyyy-MM-dd")).ToArray()); break;
            case "range": req["dateFrom"] = "2026-01-01"; req["dateTo"] = "2026-06-01"; break;
            case "time": req["start"] = "10:00"; req["end"] = "09:00"; break;
            case "reason": req["reason"] = "ab"; break;
        }
        await AssertError(await f.Client().PostJson("/api/public/requests", req), HttpStatusCode.BadRequest, message, "invalid");
    }

    [Fact]
    public async Task Submit_eleventh_pending_is_rejected()
    {
        using var f = new LeganFactory();
        var c = f.Client();
        var req = RangeRequest((string)AssignedStaff()["code"]!);
        for (var i = 0; i < 10; i++) Assert.Equal(HttpStatusCode.OK, (await c.PostJson("/api/public/requests", req)).StatusCode);
        await AssertError(await c.PostJson("/api/public/requests", req), HttpStatusCode.TooManyRequests, "Too many pending requests", "toomany");
    }

    [Fact]
    public async Task Submit_cross_origin_403()
    {
        using var f = new LeganFactory();
        var c = f.Client();
        var msg = new HttpRequestMessage(HttpMethod.Post, "/api/public/requests") { Content = new StringContent(RangeRequest((string)AssignedStaff()["code"]!).ToJsonString(), System.Text.Encoding.UTF8, "application/json") };
        msg.Headers.Add("Origin", "http://evil.test");
        var r = await c.SendAsync(msg);
        Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
        Assert.Equal("", await r.Content.ReadAsStringAsync());
    }
}
