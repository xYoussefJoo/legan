using System.Net;
using System.Text.Json.Nodes;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Characterisation;

public class AdminStateTests
{
    static async Task AssertInvalid(HttpResponseMessage r, string? message)
    {
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        var body = await r.ReadJson();
        Assert.Equal("invalid", (string)body["code"]!);
        if (message != null) Assert.Equal(message, (string)body["error"]!);
    }

    static JsonObject Staff0(JsonObject s) => s.Arr("staff")[0]!.AsObject();
    static JsonObject Sess0(JsonObject s) => s.Arr("sessions")[0]!.AsObject();
    static JsonObject Subj0(JsonObject s) => s.Arr("subjects")[0]!.AsObject();
    static string Name(JsonObject o) => ((string)o["name"]!).Trim();

    // One mutation of the seed per ValidateState message. Shape cases are payloads the typed model cannot represent;
    // after the refactor they only need "400 + code invalid" (spec call #2).
    public record Case(Action<JsonObject> Mutate, Func<JsonObject, string> Message, bool ShapeCase = false);

    internal static readonly Dictionary<string, Case> Cases = new()
    {
        ["missing"] = new(s => s.Remove("busy"), _ => "Missing sections"),
        ["toomuch"] = new(s => { for (var i = 0; i < 490; i++) s.Arr("rooms").Add(new JsonObject { ["name"] = "R" + i }); }, _ => "Too much data"),
        ["staffnull"] = new(s => s.Arr("staff").Add(null), _ => "Invalid staff"),
        ["staffnumber"] = new(s => s.Arr("staff").Add(5), _ => "Invalid staff", ShapeCase: true),
        ["dupstaff"] = new(s => s.Arr("staff")[1]!["id"] = (string)Staff0(s)["id"]!, _ => "Invalid or duplicate staff id"),
        ["staffname"] = new(s => Staff0(s)["name"] = " ", s => "Invalid staff name: " + (string)Staff0(s)["id"]!),
        ["code"] = new(s => Staff0(s)["code"] = "12", s => "Invalid or duplicate access code: " + Name(Staff0(s))),
        ["stafflong"] = new(s => Staff0(s)["title"] = new string('t', 81), s => "Staff field too long: " + Name(Staff0(s))),
        ["factor"] = new(s => Staff0(s)["factor"] = 5, s => "Load factor must be 0.1–3: " + Name(Staff0(s))),
        ["sessionnull"] = new(s => s.Arr("sessions").Add(null), _ => "Invalid session"),
        ["dupsession"] = new(s => s.Arr("sessions")[1]!["id"] = (string)Sess0(s)["id"]!, _ => "Invalid or duplicate session id"),
        ["sessdate"] = new(s => Sess0(s)["date"] = "2026-13-01", s => "Invalid session date/time: " + (string)Sess0(s)["subject"]!),
        ["sesslong"] = new(s => Sess0(s)["place"] = new string('p', 201), _ => "Session field too long"),
        ["roomsmissing"] = new(s => Sess0(s).Remove("rooms"), _ => "Session rooms missing"),
        ["sessroom"] = new(s => Sess0(s).Arr("rooms").Add(new JsonObject { ["name"] = "", ["proctors"] = 1 }), _ => "Invalid session room"),
        ["heads"] = new(s => Sess0(s)["heads"] = 21, _ => "Invalid head/reserve count"),
        ["professor"] = new(s => Sess0(s)["professorId"] = "nobody", _ => "Unknown professor"),
        ["assignment"] = new(s => s.Arr("assignments")[0]!["role"] = "boss", _ => "Invalid assignment"),
        ["toomanysubjects"] = new(s => { for (var i = 0; i < 3000; i++) s.Arr("subjects").Add(new JsonObject { ["id"] = "x" + i, ["name"] = "S" }); }, _ => "Too many subjects"),
        ["dupsubject"] = new(s => s.Arr("subjects")[1]!["id"] = (string)Subj0(s)["id"]!, _ => "Invalid or duplicate subject id"),
        ["subjname"] = new(s => Subj0(s)["name"] = "", _ => "Invalid subject name"),
        ["subjlong"] = new(s => Subj0(s)["code"] = new string('c', 41), s => "Subject field too long: " + Name(Subj0(s))),
        ["subjprof"] = new(s => Subj0(s)["professorId"] = "nobody", s => "Unknown professor for subject: " + Name(Subj0(s))),
        ["subjectsobject"] = new(s => s["subjects"] = new JsonObject(), _ => "Invalid subjects"),
        ["busystaff"] = new(s => s.Arr("busy").Add(new JsonObject { ["staffId"] = "nobody" }), _ => "Invalid busy block"),
        ["busynodate"] = new(s => s.Arr("busy").Add(new JsonObject { ["staffId"] = (string)Staff0(s)["id"]! }), _ => "Busy block needs a date or weekdays"),
        ["busydate"] = new(s => s.Arr("busy").Add(new JsonObject { ["staffId"] = (string)Staff0(s)["id"]!, ["weekdays"] = new JsonArray(1), ["dateFrom"] = "bad" }), _ => "Invalid busy date"),
        ["busytime"] = new(s => s.Arr("busy").Add(new JsonObject { ["staffId"] = (string)Staff0(s)["id"]!, ["dateFrom"] = "2026-01-01", ["start"] = "10:00" }), _ => "Invalid busy time"),
        ["room"] = new(s => s.Arr("rooms")[0]!["name"] = "", _ => "Invalid room"),
        ["roomdays"] = new(s => s.Arr("rooms")[0]!["days"] = new JsonArray(7), _ => "Invalid room days"),
        ["roomdaysstring"] = new(s => s.Arr("rooms")[0]!["days"] = "x", _ => "Invalid room days"),
        ["maxgap"] = new(s => s["settings"]!["maxGap"] = 601, _ => "Invalid max gap"),
        ["maxperday"] = new(s => s["settings"]!["maxPerDay"] = 0, _ => "Invalid max sessions per day"),
        ["settingstext"] = new(s => s["settings"]!["title"] = new string('t', 201), _ => "Settings text too long"),
        ["deptorder"] = new(s => s["settings"]!["deptOrder"] = new JsonArray((JsonNode?)null), _ => "Invalid department order"),
        ["sitestring"] = new(s => s["settings"]!["site"] = "x", _ => "Site texts too long"),
        // Review Focus 1: 70,000 Arabic chars are 420,000 chars once escaped as \uXXXX.
        ["sitearabic"] = new(s => s["settings"]!["site"] = new JsonObject { ["about"] = new string('ع', 70000) }, _ => "Site texts too long"),
    };

    public static TheoryData<string> CaseNames => new(Cases.Keys);

    [Theory]
    [MemberData(nameof(CaseNames))]
    public async Task Put_validation_messages(string name)
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var s = await admin.GetState();
        var c = Cases[name];
        c.Mutate(s);
        // Shape cases cannot be represented by the typed model; they only need "400 + code invalid" (spec call #2).
        await AssertInvalid(await admin.PutState(s), c.ShapeCase ? null : c.Message(s));
    }

    [Fact]
    public async Task Put_valid_site_under_limit_is_accepted()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        await admin.EditState(s => s["settings"]!["site"] = new JsonObject { ["about"] = new string('a', 60000) });
    }

    // Review Focus 2.
    [Theory]
    [InlineData("staffnumber")]
    [InlineData("daysstring")]
    [InlineData("factorabc")]
    [InlineData("sessionsobject")]
    [InlineData("factornan")]
    public async Task Put_malformed_payloads_never_500(string kind)
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var s = await admin.GetState();
        switch (kind)
        {
            case "staffnumber": s.Arr("staff").Add(5); break;
            case "daysstring": s["rooms"] = new JsonArray(new JsonObject { ["name"] = "A", ["days"] = "x" }); break;
            case "factorabc": Staff0(s)["factor"] = "abc"; break;
            case "sessionsobject": s["sessions"] = new JsonObject(); break;
            case "factornan": Staff0(s)["factor"] = "NaN"; break;
        }
        await AssertInvalid(await admin.PutState(s), null);
    }

    // Responses carry Arabic as raw UTF-8 (ASP.NET's response encoder), not as \uXXXX escapes: same bytes as before, ~25% smaller.
    [Fact]
    public async Task Get_state_writes_arabic_unescaped()
    {
        using var f = new LeganFactory();
        var r = await (await f.AdminAsync()).GetAsync("/api/admin/state");
        var text = await r.Content.ReadAsStringAsync();
        Assert.Contains((string)SeedData.Load()["settings"]!["title"]!, text);
        Assert.DoesNotContain("\\u06", text);
        Assert.Equal("application/json; charset=utf-8", r.Content.Headers.ContentType!.ToString());
    }

    // The old server stored any value in fields it never validated; the same PUT must still succeed and keep the value.
    [Theory]
    [InlineData("active0")]
    [InlineData("canHeadOn")]
    [InlineData("hoursEmpty")]
    [InlineData("hoursNaN")]
    [InlineData("proctorsEmpty")]
    [InlineData("weekdaysText")]
    [InlineData("headTitlesText")]
    [InlineData("publicNames0")]
    [InlineData("relaxYes")]
    [InlineData("locked1")]
    [InlineData("roundObject")]
    [InlineData("titleObject")]
    public async Task Put_accepts_values_the_old_server_accepted(string kind)
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var s = await admin.GetState();
        switch (kind)
        {
            case "active0": Staff0(s)["active"] = 0; break;
            case "canHeadOn": Staff0(s)["canHead"] = "on"; break;
            case "hoursEmpty": Subj0(s)["hours"] = ""; break;
            case "hoursNaN": Subj0(s)["hours"] = "NaN"; break;
            case "proctorsEmpty": s.Arr("rooms")[0]!["proctors"] = ""; break;
            case "weekdaysText": s.Arr("busy").Add(new JsonObject { ["staffId"] = (string)Staff0(s)["id"]!, ["weekdays"] = new JsonArray("x", null) }); break;
            case "headTitlesText": s["settings"]!["headTitles"] = "x"; break;
            case "publicNames0": s["settings"]!["publicNames"] = 0; break;
            case "relaxYes": s["settings"]!["relax"] = "yes"; break;
            case "locked1": s.Arr("assignments")[0]!["locked"] = 1; break;
            case "roundObject": Sess0(s)["round"] = new JsonObject { ["n"] = 1 }; break;
            case "titleObject": Staff0(s)["title"] = new JsonObject { ["x"] = 1 }; break;
        }
        var r = await admin.PutState(s);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var after = await admin.GetState();
        foreach (var k in new[] { "settings", "staff", "rooms", "sessions", "assignments", "busy", "subjects" })
            JsonAssert.Equal(s[k], after[k]);
        Assert.Equal(HttpStatusCode.OK, (await f.Client().GetAsync("/api/public/schedule")).StatusCode);
    }

    // A database the old server wrote with such a value must keep working (spec anti-goal: never break an existing legan.db).
    [Fact]
    public async Task Stored_unvalidated_values_do_not_break_the_app()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var s = await admin.GetState();
        s["settings"]!["relax"] = "yes";
        Staff0(s)["active"] = "yes";
        using (var conn = new Microsoft.Data.Sqlite.SqliteConnection("Data Source=" + f.DbPath))
        {
            conn.Open();
            var cmd = conn.CreateCommand();
            cmd.CommandText = "UPDATE State SET Json = $j WHERE Id = 1";
            cmd.Parameters.AddWithValue("$j", s.ToJsonString());
            Assert.Equal(1, cmd.ExecuteNonQuery());
        }
        Assert.Equal(HttpStatusCode.OK, (await f.Client().GetAsync("/api/public/schedule")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await f.Client().Post("/api/public/me", new { code = (string)Staff0(s)["code"]! })).StatusCode);
        var stored = await admin.GetState();
        Assert.Equal("yes", (string)stored["settings"]!["relax"]!);
        Assert.Equal(HttpStatusCode.OK, (await admin.PutState(stored)).StatusCode);
        Assert.Equal("yes", (string)(await admin.GetState())["settings"]!["relax"]!);
    }

    [Fact]
    public async Task Get_state_equals_seed()
    {
        using var f = new LeganFactory();
        JsonAssert.Equal(SeedData.Load(), await (await f.AdminAsync()).GetState());
    }

    [Fact]
    public async Task Put_roundtrip_increments_rev()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var r = await admin.PutState(await admin.GetState());
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["rev"] = 2 }, await r.ReadJson());
        var after = await admin.GetState();
        Assert.Equal(2, (int)after["rev"]!);
        Assert.Equal("Dean", (string)after["updatedBy"]!);
        Assert.True(DateTime.TryParse((string)after["updatedAt"]!, null, System.Globalization.DateTimeStyles.RoundtripKind, out _));
        var seed = SeedData.Load();
        foreach (var k in new[] { "settings", "staff", "rooms", "sessions", "assignments", "busy", "requests", "subjects" })
            JsonAssert.Equal(seed[k], after[k]);
    }

    // Review Focus 5.
    [Fact]
    public async Task Put_rev_as_string_accepted()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var s = await admin.GetState();
        s["rev"] = "1";
        var r = await admin.PutState(s);
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["rev"] = 2 }, await r.ReadJson());
    }

    [Fact]
    public async Task Put_stale_rev_409()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var s = await admin.GetState();
        s["rev"] = 0;
        var r = await admin.PutState(s);
        Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["error"] = "The schedule was changed by someone else. Reload and try again.", ["code"] = "conflict", ["rev"] = 1 }, await r.ReadJson());
        s.Remove("rev");
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutState(s)).StatusCode);
    }

    // Review Focus 3.
    [Fact]
    public async Task Put_parallel_same_rev()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var s = await admin.GetState();
        var results = await Task.WhenAll(admin.PutState(s), admin.PutState(s));
        Assert.Equal([HttpStatusCode.OK, HttpStatusCode.Conflict], results.Select(r => r.StatusCode).OrderBy(x => x).ToArray());
    }

    [Fact]
    public async Task Put_only_allow_listed_keys()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        var s = await admin.GetState();
        s["requests"] = new JsonArray(new JsonObject { ["id"] = "X" });
        s["hack"] = 1;
        s["updatedBy"] = "someone";
        s.Remove("subjects");
        Assert.Equal(HttpStatusCode.OK, (await admin.PutState(s)).StatusCode);
        var after = await admin.GetState();
        Assert.Empty(after.Arr("requests"));
        Assert.False(after.ContainsKey("hack"));
        Assert.Equal("Dean", (string)after["updatedBy"]!);
        Assert.Equal(79, after.Arr("subjects").Count);
    }

    [Fact]
    public async Task Put_writes_audit_entry()
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        async Task<JsonNode> Audit() => await (await admin.GetAsync("/api/admin/audit")).ReadJson();

        var s = await admin.GetState();
        s.Arr("assignments").RemoveAt(0);
        s["note"] = "n";
        Assert.Equal(HttpStatusCode.OK, (await admin.PutState(s)).StatusCode);
        var top = (await Audit()).Arr("items")[0]!;
        Assert.Equal("assign", (string)top["kind"]!);
        Assert.Equal("n", (string)top["note"]!);
        Assert.Equal(1, (int)top["removedCount"]!);
        Assert.Equal(0, (int)top["addedCount"]!);
        Assert.Equal("Dean", (string)top["by"]!);
        Assert.Equal(["id", "at", "by", "kind", "note", "addedCount", "removedCount", "added", "removed"], top.AsObject().Select(p => p.Key).ToArray());
        Assert.Equal(["name", "role", "room", "cls", "date", "start", "end", "subject"], top.Arr("removed")[0]!.AsObject().Select(p => p.Key).ToArray());

        await admin.EditState(x => Staff0(x)["title"] = "Changed");
        top = (await Audit()).Arr("items")[0]!;
        Assert.Equal("data", (string)top["kind"]!);
        Assert.Equal("تعديل البيانات · تغيّر: الأعضاء", (string)top["note"]!);

        var total = (int)(await Audit())["total"]!;
        await admin.EditState(_ => { });
        Assert.Equal(total, (int)(await Audit())["total"]!);
    }

    [Theory]
    [InlineData("assignments", "مسح كل التكليفات")]
    [InlineData("schedule", "مسح الجدول (الامتحانات والتكليفات)")]
    [InlineData("all", "بدء موسم جديد")]
    [InlineData("fresh", "نظام فارغ تمامًا")]
    [InlineData("seed", "استرجاع البيانات الأصلية")]
    public async Task Reset_scopes(string scope, string note)
    {
        using var f = new LeganFactory();
        var admin = await f.AdminAsync();
        await admin.EditState(s => { s["settings"]!["title"] = "Kept title"; var gone = (string)Sess0(s)["id"]!; s.Arr("sessions").RemoveAt(0); foreach (var a in s.Arr("assignments").Where(a => (string)a!["sessionId"]! == gone).ToList()) s.Arr("assignments").Remove(a); s.Arr("busy").Add(new JsonObject { ["staffId"] = (string)Staff0(s)["id"]!, ["weekdays"] = new JsonArray(1) }); });
        var r = await admin.Post("/api/admin/reset", new { scope });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["rev"] = 3 }, await r.ReadJson());
        var after = await admin.GetState();
        var seed = SeedData.Load();
        int Count(string k) => after.Arr(k).Count;
        switch (scope)
        {
            case "assignments": Assert.Equal(0, Count("assignments")); Assert.Equal(90, Count("sessions")); Assert.Equal(1, Count("busy")); break;
            case "schedule": Assert.Equal(0, Count("assignments")); Assert.Equal(0, Count("sessions")); Assert.Equal(12, Count("rooms")); break;
            case "all": Assert.Equal(0, Count("sessions")); Assert.Equal(0, Count("busy")); Assert.Equal(0, Count("rooms")); Assert.Equal(0, Count("requests")); Assert.Equal(128, Count("staff")); break;
            case "fresh": Assert.Equal(0, Count("staff")); Assert.Equal(0, Count("subjects")); Assert.Equal(0, Count("rooms")); break;
            case "seed":
                foreach (var k in new[] { "staff", "rooms", "sessions", "assignments", "busy", "requests", "subjects" }) JsonAssert.Equal(seed[k], after[k]);
                break;
        }
        Assert.Equal("Kept title", (string)after["settings"]!["title"]!);
        Assert.Equal(3, (int)after["rev"]!);
        var top = (await (await admin.GetAsync("/api/admin/audit")).ReadJson()).Arr("items")[0]!;
        Assert.Equal("reset", (string)top["kind"]!);
        Assert.Equal(note, (string)top["note"]!);
    }

    [Fact]
    public async Task Reset_invalid_scope_400_even_for_coordinator()
    {
        using var f = new LeganFactory();
        var coord = await f.AdminAsync("coordinator");
        var r = await coord.Post("/api/admin/reset", new { scope = "x" });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["error"] = "Invalid scope", ["code"] = "invalid" }, await r.ReadJson());
        Assert.Equal(HttpStatusCode.Forbidden, (await coord.Post("/api/admin/reset", new { scope = "all" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await coord.Post("/api/admin/reset", new { scope = "seed" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await coord.Post("/api/admin/reset", new { scope = "schedule" })).StatusCode);
    }
}
