using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Domain;

// The old server stored any value in fields it never checked. ReadTolerant keeps such a value raw instead of failing.
public class TolerantReadTests
{
    static JsonObject WithOddValues()
    {
        var s = SeedData.Load();
        s.Arr("staff")[0]!["active"] = "yes";
        s.Arr("staff")[1]!["canHead"] = "on";
        s.Arr("staff")[2]!["title"] = new JsonObject { ["x"] = 1 };
        s["settings"]!["relax"] = "yes";
        s["settings"]!["headTitles"] = "x";
        s.Arr("subjects")[0]!["hours"] = "";
        s.Arr("subjects")[1]!["hours"] = "NaN";
        s.Arr("sessions")[0]!["round"] = new JsonObject { ["n"] = 1 };
        s.Arr("busy").Add(new JsonObject { ["staffId"] = "s1", ["weekdays"] = new JsonArray("x") });
        return s;
    }

    [Fact]
    public void Strict_read_rejects_these_values() =>
        Assert.ThrowsAny<JsonException>(() => LeganJson.Read<ScheduleState>(WithOddValues()));

    [Fact]
    public void Odd_values_round_trip_unchanged()
    {
        var src = WithOddValues();
        var s = LeganJson.ReadTolerant<ScheduleState>(src.ToJsonString());
        JsonAssert.Equal(src, LeganJson.ToNode(s));
        Assert.Null(s.Staff![0]!.Active);
        Assert.Null(s.Settings!.Relax);
        Assert.Null(s.Subjects![1]!.Hours);
        Assert.Null(s.Busy![^1]!.Weekdays);
        Assert.Equal(s.Staff[3]!.Name, LeganJson.Read<ScheduleState>(SeedData.Load()).Staff![3]!.Name);
    }

    [Fact]
    public void A_value_set_later_replaces_the_kept_one()
    {
        var src = WithOddValues();
        src.Arr("requests").Add(new JsonObject { ["id"] = "RQ-0001", ["status"] = new JsonObject() });
        var s = LeganJson.ReadTolerant<ScheduleState>(src.ToJsonString());
        s.Requests![0]!.Status = "approved";
        s.Settings!.Relax = true;
        var back = LeganJson.ToNode(s);
        Assert.Equal("approved", (string)back["requests"]![0]!["status"]!);
        Assert.True(back["settings"]!["relax"]!.GetValue<bool>());
        Assert.Contains("\"relax\":true", LeganJson.Write(s));
        Assert.DoesNotContain("\"relax\":\"yes\"", LeganJson.Write(s));
    }

    [Fact]
    public void Non_finite_numbers_are_not_read_as_numbers()
    {
        Assert.ThrowsAny<JsonException>(() => LeganJson.Read<ScheduleState>(JsonNode.Parse("""{ "staff": [ { "factor": "NaN" } ] }""")!));
        Assert.ThrowsAny<JsonException>(() => LeganJson.Read<ScheduleState>(JsonNode.Parse("""{ "staff": [ { "factor": "Infinity" } ] }""")!));
    }

    [Fact]
    public void Invalid_json_text_still_throws() =>
        Assert.ThrowsAny<JsonException>(() => LeganJson.ReadTolerant<ScheduleState>("{ not json"));
}
