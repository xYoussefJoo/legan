using System.Net;
using System.Text.Json.Nodes;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Characterisation;

// Today is fixed at 2026-11-20 so the seed's exams (21–26 Nov) are upcoming.
// s24 (معيد) has 6 committees on 2026-11-22; RQ-0001 is their pending leave for that day.
public class SubstitutesApiTests
{
    const string Today = "2026-11-20", Day = "2026-11-22", Excused = "s24";

    static string CodeOf(string staffId) => (string)SeedData.Load().Arr("staff").First(p => (string)p!["id"]! == staffId)!["code"]!;

    static async Task<(LeganFactory F, HttpClient Admin)> Scenario()
    {
        var f = new LeganFactory(today: Today);
        var admin = await f.AdminAsync();
        var r = await f.Client().Post("/api/public/requests", new { code = CodeOf(Excused), kind = "leave", dateFrom = Day, reason = "family matter" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        return (f, admin);
    }

    static async Task<JsonNode> Preview(HttpClient admin, params string[] ids)
    {
        var r = await admin.PostJson("/api/admin/substitutes/preview", new JsonObject { ["requestIds"] = new JsonArray(ids.Select(i => (JsonNode?)i).ToArray()) });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        return await r.ReadJson();
    }

    // The apply body the browser sends: exactly what the dean saw.
    static JsonObject ApplyBody(JsonNode preview) => new()
    {
        ["rev"] = preview["rev"]!.DeepClone(),
        ["requests"] = new JsonArray(preview.Arr("requests").Select(q => (JsonNode?)new JsonObject { ["id"] = q!["id"]!.DeepClone(), ["status"] = q["status"]!.DeepClone() }).ToArray()),
        ["decisions"] = new JsonArray(preview.Arr("items").Select(i => (JsonNode?)new JsonObject
        {
            ["assignmentId"] = i!["assignmentId"]!.DeepClone(),
            ["substituteId"] = i["substitute"] is JsonObject s ? s["staffId"]!.DeepClone() : null,
            ["swapAssignmentId"] = i["swap"] is JsonObject w ? w["assignmentId"]!.DeepClone() : null,
            ["swapToId"] = i["swap"] is JsonObject w2 ? w2["toStaffId"]!.DeepClone() : null,
        }).ToArray()),
    };

    static Task<HttpResponseMessage> Apply(HttpClient admin, JsonNode body) => admin.PostJson("/api/admin/substitutes/apply", body);

    static async Task<string> Raw(HttpClient admin) => (await admin.GetState()).ToJsonString();

    [Fact]
    public async Task Preview_is_read_only_and_covers_exactly_the_excused_seats()
    {
        var (f, admin) = await Scenario(); using var _ = f;
        var before = await Raw(admin);
        var p = await Preview(admin, "RQ-0001");
        Assert.Equal(before, await Raw(admin));
        var seats = SeedData.Load().Arr("assignments").Where(a => (string)a!["staffId"]! == Excused)
            .Select(a => (string)a!["id"]!).Where(id => SessionDate(id) == Day).Order().ToArray();
        Assert.Equal(seats, p.Arr("items").Select(i => (string)i!["assignmentId"]!).Order().ToArray());
        Assert.All(p.Arr("items"), i => Assert.Equal(Excused, (string)i!["excusedStaffId"]!));
        Assert.Equal(1, (int)p["rev"]!);
        Assert.Equal("pending", (string)p.Arr("requests")[0]!["status"]!);
        Assert.Equal(seats.Length, (int)p["summary"]!["seats"]!);
        var first = p.Arr("items")[0]!;
        Assert.Equal(["assignmentId", "sessionId", "date", "start", "end", "subject", "grade", "role", "room", "cls", "excusedStaffId", "excusedName", "substitute", "swap", "warning"],
            first.AsObject().Select(x => x.Key).ToArray());
    }

    static string SessionDate(string assignmentId)
    {
        var seed = SeedData.Load();
        var sid = (string)seed.Arr("assignments").First(a => (string)a!["id"]! == assignmentId)!["sessionId"]!;
        return (string)seed.Arr("sessions").First(s => (string)s!["id"]! == sid)!["date"]!;
    }

    [Fact]
    public async Task Apply_approves_substitutes_and_audits()
    {
        var (f, admin) = await Scenario(); using var _ = f;
        var p = await Preview(admin, "RQ-0001");
        var r = await Apply(admin, ApplyBody(p));
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["rev"] = 2 }, await r.ReadJson());

        var s = await admin.GetState();
        var req = s.Arr("requests")[0]!;
        Assert.Equal(("approved", "Dean"), ((string)req["status"]!, (string)req["decidedBy"]!));
        var sessionsOnDay = s.Arr("sessions").Where(x => (string)x!["date"]! == Day).Select(x => (string)x!["id"]!).ToHashSet();
        Assert.DoesNotContain(s.Arr("assignments"), a => (string)a!["staffId"]! == Excused && sessionsOnDay.Contains((string)a["sessionId"]!));
        var filled = p.Arr("items").Count(i => i!["substitute"] is JsonObject);
        Assert.True(filled > 0);
        Assert.Equal(filled, s.Arr("assignments").Count(a => (string?)a!["source"] == "substitute" && (string?)a["substituteFor"] == Excused));

        var audit = (await (await admin.GetAsync("/api/admin/audit")).ReadJson()).Arr("items");
        Assert.Equal("assign", (string)audit[0]!["kind"]!);
        Assert.StartsWith("بدلاء لعذر RQ-0001 — ", (string)audit[0]!["note"]!);
        Assert.Equal("request", (string)audit[1]!["kind"]!);
        Assert.StartsWith("موافقة على طلب RQ-0001 — ", (string)audit[1]!["note"]!);
    }

    [Fact]
    public async Task Apply_changes_nobody_else()
    {
        var (f, admin) = await Scenario(); using var _ = f;
        var before = (await admin.GetState()).Arr("assignments").ToDictionary(a => (string)a!["id"]!, a => a!.ToJsonString());
        var p = await Preview(admin, "RQ-0001");
        Assert.Equal(HttpStatusCode.OK, (await Apply(admin, ApplyBody(p))).StatusCode);
        var excusedSeats = p.Arr("items").Select(i => (string)i!["assignmentId"]!).ToHashSet();
        var swapped = p.Arr("items").Where(i => i!["swap"] is JsonObject).Select(i => (string)i!["swap"]!["assignmentId"]!).ToHashSet();
        var after = (await admin.GetState()).Arr("assignments").ToDictionary(a => (string)a!["id"]!, a => a!.ToJsonString());
        foreach (var (id, json) in before)
        {
            if (excusedSeats.Contains(id)) Assert.False(after.ContainsKey(id), "excused seat still there: " + id);
            else if (swapped.Contains(id)) Assert.NotEqual(json, after[id]);
            else Assert.Equal(json, after[id]);
        }
        var added = after.Keys.Except(before.Keys).ToList();
        Assert.Equal(p.Arr("items").Count(i => i!["substitute"] is JsonObject), added.Count);
    }

    // Review Focus 3.
    [Fact]
    public async Task Stale_rev_409()
    {
        var (f, admin) = await Scenario(); using var _ = f;
        var p = await Preview(admin, "RQ-0001");
        Assert.Equal(HttpStatusCode.OK, (await admin.PutState(await admin.GetState())).StatusCode);
        var before = await Raw(admin);
        var r = await Apply(admin, ApplyBody(p));
        Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);
        Assert.Equal("conflict", (string)(await r.ReadJson())["code"]!);
        Assert.Equal(before, await Raw(admin));
    }

    // Review Focus 4: approving or rejecting does not change rev, so the status check must catch it.
    [Theory]
    [InlineData("approved")]
    [InlineData("rejected")]
    public async Task Request_changed_409(string status)
    {
        var (f, admin) = await Scenario(); using var _ = f;
        var p = await Preview(admin, "RQ-0001");
        var patch = await admin.PatchAsync("/api/admin/requests/RQ-0001", System.Net.Http.Json.JsonContent.Create(new { status, note = "x" }));
        Assert.Equal(HttpStatusCode.OK, patch.StatusCode);
        var before = await Raw(admin);
        var r = await Apply(admin, ApplyBody(p));
        Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);
        Assert.Equal("changed", (string)(await r.ReadJson())["code"]!);
        Assert.Equal(before, await Raw(admin));
    }

    [Fact]
    public async Task Tampered_decision_409()
    {
        var (f, admin) = await Scenario(); using var _ = f;
        var body = ApplyBody(await Preview(admin, "RQ-0001"));
        body.Arr("decisions")[0]!["substituteId"] = "s1";
        var r = await Apply(admin, body);
        Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);
        Assert.Equal("changed", (string)(await r.ReadJson())["code"]!);
    }

    [Fact]
    public async Task Approved_request_can_be_previewed_and_applied()
    {
        using var f = new LeganFactory(today: Today);
        var admin = await f.AdminAsync();
        var r = await admin.Post("/api/admin/requests", new { staffId = Excused, kind = "emergency", dateFrom = Day, reason = "accident" });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var p = await Preview(admin, "RQ-0001");
        Assert.Equal("approved", (string)p.Arr("requests")[0]!["status"]!);
        Assert.NotEmpty(p.Arr("items"));
        Assert.Equal(HttpStatusCode.OK, (await Apply(admin, ApplyBody(p))).StatusCode);
        var audit = (await (await admin.GetAsync("/api/admin/audit")).ReadJson()).Arr("items");
        Assert.Equal("assign", (string)audit[0]!["kind"]!);
        Assert.DoesNotContain(audit, e => (string)e!["kind"]! == "request"); // nothing newly approved
    }

    [Fact]
    public async Task Rejected_unknown_and_empty_requests()
    {
        var (f, admin) = await Scenario(); using var _ = f;
        await admin.PatchAsync("/api/admin/requests/RQ-0001", System.Net.Http.Json.JsonContent.Create(new { status = "rejected", note = "no" }));
        var r = await admin.PostJson("/api/admin/substitutes/preview", new JsonObject { ["requestIds"] = new JsonArray("RQ-0001") });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Equal("invalid", (string)(await r.ReadJson())["code"]!);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PostJson("/api/admin/substitutes/preview", new JsonObject { ["requestIds"] = new JsonArray("RQ-9999") })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostJson("/api/admin/substitutes/preview", new JsonObject { ["requestIds"] = new JsonArray() })).StatusCode);
    }

    [Fact]
    public async Task Portal_marks_substitute_without_naming_the_excused_member()
    {
        var (f, admin) = await Scenario(); using var _ = f;
        var p = await Preview(admin, "RQ-0001");
        Assert.Equal(HttpStatusCode.OK, (await Apply(admin, ApplyBody(p))).StatusCode);
        var item = p.Arr("items").First(i => i!["substitute"] is JsonObject)!;
        var subId = (string)item["substitute"]!["staffId"]!;

        var r = await f.Client("10.7.7.7").Post("/api/public/me", new { code = CodeOf(subId) });
        var text = await r.Content.ReadAsStringAsync();
        var me = JsonNode.Parse(text)!;
        var row = me.Arr("assignments").First(a => (string)a!["sessionId"]! == (string)item["sessionId"]!)!;
        Assert.True(row["substitute"]!.GetValue<bool>());
        Assert.True(DateTime.TryParse((string)row["assignedAt"]!, null, System.Globalization.DateTimeStyles.RoundtripKind, out var assignedAt) && assignedAt.Year > 2000);
        Assert.Equal(["sessionId", "role", "room", "cls", "substitute", "assignedAt"], row.AsObject().Select(x => x.Key).ToArray());
        Assert.All(me.Arr("assignments").Where(a => a!["substitute"] is null), a => Assert.Equal(["sessionId", "role", "room", "cls"], a!.AsObject().Select(x => x.Key).ToArray()));
        Assert.DoesNotContain((string)item["excusedName"]!, text);
        Assert.DoesNotContain("family matter", text);
        Assert.DoesNotContain("substituteFor", text);
    }

    [Fact]
    public async Task Anonymous_401_and_cross_origin_403()
    {
        var (f, admin) = await Scenario(); using var _ = f;
        var anon = f.Client("10.5.5.5");
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostJson("/api/admin/substitutes/preview", new JsonObject { ["requestIds"] = new JsonArray("RQ-0001") })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostJson("/api/admin/substitutes/apply", new JsonObject())).StatusCode);
        foreach (var path in new[] { "/api/admin/substitutes/preview", "/api/admin/substitutes/apply" })
        {
            var msg = new HttpRequestMessage(HttpMethod.Post, path) { Content = new StringContent("{\"requestIds\":[\"RQ-0001\"]}", System.Text.Encoding.UTF8, "application/json") };
            msg.Headers.Add("Origin", "http://evil.test");
            Assert.Equal(HttpStatusCode.Forbidden, (await admin.SendAsync(msg)).StatusCode);
        }
    }
}
