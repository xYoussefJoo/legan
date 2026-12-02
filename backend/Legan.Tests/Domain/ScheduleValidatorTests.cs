using System.Text.Json.Nodes;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;
using Legan.Tests.Characterisation;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Domain;

public class ScheduleValidatorTests
{
    // Same mutations and messages as the HTTP-level AdminStateTests; shape cases cannot be typed, so they are skipped here.
    public static TheoryData<string> TypedCases => new(AdminStateTests.Cases.Where(c => !c.Value.ShapeCase).Select(c => c.Key));

    static string? Validate(JsonObject s) => ScheduleValidator.Validate(LeganJson.ReadTolerant<ScheduleState>(s));

    [Theory]
    [MemberData(nameof(TypedCases))]
    public void Same_message_as_today(string name)
    {
        var s = SeedData.Load();
        var c = AdminStateTests.Cases[name];
        c.Mutate(s);
        Assert.Equal(c.Message(s), Validate(s));
    }

    [Fact]
    public void Valid_seed_returns_null() => Assert.Null(Validate(SeedData.Load()));

    [Fact]
    public void All_fields_fixture_is_valid() =>
        Assert.Null(Validate(JsonNode.Parse(File.ReadAllText(Path.Combine(Paths.Tests, "Fixtures", "all-fields.json")))!.AsObject()));

    // Review Focus 1: the limit counts the escaped form, as JsonNode.ToJsonString() did.
    [Fact]
    public void Site_limit_counts_escaped_arabic()
    {
        var s = SeedData.Load();
        s["settings"]!["site"] = new JsonObject { ["about"] = new string('ع', 70000) };
        Assert.Equal("Site texts too long", Validate(s));
        s["settings"]!["site"] = new JsonObject { ["about"] = new string('a', 60000) };
        Assert.Null(Validate(s));
    }

    [Fact]
    public void Explicit_null_optional_fields_are_valid()
    {
        var s = SeedData.Load();
        s.Arr("rooms")[0]!["days"] = null;
        s["settings"]!["deptOrder"] = null;
        s["settings"]!["site"] = null;
        s["subjects"] = null;
        Assert.Null(Validate(s));
    }

    [Fact]
    public void Room_days_accept_numeric_strings()
    {
        var s = SeedData.Load();
        s.Arr("rooms")[0]!["days"] = new JsonArray("0", 6);
        Assert.Null(Validate(s));
        s.Arr("rooms")[0]!["days"] = new JsonArray(0, null);
        Assert.Equal("Invalid room days", Validate(s));
    }
}
