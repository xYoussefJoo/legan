using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Domain.History;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;
using Legan.Tests.Legacy;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Domain;

// Frontend fields found by grepping wwwroot (2026-12-01) and modelled in Domain: see the entity classes.
// Fields not modelled ride in JsonEntity.Extra; Fixtures/all-fields.json carries an unknown "future*" key at every level.
public class RoundTripTests
{
    static JsonObject Fixture(string name) => JsonNode.Parse(File.ReadAllText(Path.Combine(Paths.Tests, "Fixtures", name)))!.AsObject();

    static JsonObject RoundTrip<T>(JsonNode source) => LeganJson.ToNode(LeganJson.Read<T>(source));

    [Fact]
    public void Seed_roundtrips_by_value() => JsonAssert.Equal(SeedData.Load(), RoundTrip<ScheduleState>(SeedData.Load()));

    [Fact]
    public void All_fields_fixture_roundtrips() => JsonAssert.Equal(Fixture("all-fields.json"), RoundTrip<ScheduleState>(Fixture("all-fields.json")));

    [Fact]
    public void Modelled_fields_are_typed()
    {
        var s = LeganJson.Read<ScheduleState>(Fixture("all-fields.json"));
        Assert.Equal(7, s.Rev);
        Assert.Equal(1.5, s.Staff![0]!.Factor);
        Assert.False(s.Staff[1]!.Active);
        Assert.Equal(2, s.Settings!.MaxPerDay);
        Assert.Equal(["أستاذ", "أستاذ مساعد"], s.Settings.HeadTitles!);
        Assert.Equal("x1", s.Sessions![0]!.Id);
        Assert.Equal(2, s.Sessions[0]!.Rooms![0]!.Proctors);
        Assert.Equal("final", s.Sessions[0]!.Round);
        Assert.True(s.Assignments![0]!.Locked);
        Assert.Equal("2", LeganJson.JsonText(s.Assignments[0]!.Cls));
        Assert.Equal("", LeganJson.JsonText(s.Assignments[1]!.Room));
        Assert.Equal([0, 2], s.Busy![0]!.Weekdays!);
        Assert.Equal(3, s.Subjects![0]!.Hours);
        Assert.Equal(1, s.Requests![0]!.Serial);
        Assert.True(s.Staff[0]!.Extra!.ContainsKey("futureStaff"));
        Assert.Equal(JsonValueKind.Array, s.Rooms![0]!.Days.ValueKind);
        Assert.Equal(JsonValueKind.Undefined, s.Rooms[1]!.Days.ValueKind);
    }

    // Review Focus 4.
    [Fact]
    public void Null_and_absent_are_preserved()
    {
        var src = JsonNode.Parse("""
            { "assignments": [ { "id": "a", "room": null, "title": null }, { "id": "b" } ],
              "staff": [ { "id": "s", "title": null, "factor": null } ] }
            """)!;
        var back = RoundTrip<ScheduleState>(src);
        JsonAssert.Equal(src, back);
        Assert.True(back["assignments"]![0]!.AsObject().ContainsKey("room"));
        Assert.False(back["assignments"]![1]!.AsObject().ContainsKey("room"));
        Assert.True(back["staff"]![0]!.AsObject().ContainsKey("title"));
        Assert.False(back.ContainsKey("settings"));
    }

    [Fact]
    public void Lenient_values_normalise()
    {
        var src = JsonNode.Parse("""
            { "rev": "4", "staff": [ { "factor": "1.5", "active": "false", "code": 123456, "canHead": "true" } ],
              "sessions": [ { "heads": "2", "rooms": [ { "proctors": "3" } ] } ] }
            """)!;
        var s = LeganJson.Read<ScheduleState>(src);
        Assert.Equal(4, s.Rev);
        Assert.Equal(1.5, s.Staff![0]!.Factor);
        Assert.False(s.Staff[0]!.Active);
        Assert.True(s.Staff[0]!.CanHead);
        Assert.Equal("123456", s.Staff[0]!.Code);
        Assert.Equal(2, s.Sessions![0]!.Heads);
        var back = LeganJson.ToNode(s);
        Assert.Equal(JsonValueKind.Number, back["rev"]!.GetValueKind());
        Assert.Equal(JsonValueKind.String, back["staff"]![0]!["code"]!.GetValueKind());
        Assert.Equal(JsonValueKind.False, back["staff"]![0]!["active"]!.GetValueKind());
        Assert.Equal(1.5, back["staff"]![0]!["factor"]!.GetValue<double>());
    }

    [Theory]
    [InlineData("""{ "staff": [5] }""")]
    [InlineData("""{ "subjects": {} }""")]
    [InlineData("""{ "sessions": [ { "heads": "x" } ] }""")]
    [InlineData("""{ "staff": [ { "factor": "abc" } ] }""")]
    [InlineData("""{ "staff": [ { "active": "yes" } ] }""")]
    [InlineData("""{ "sessions": [ { "heads": 2.5 } ] }""")]
    [InlineData("""{ "busy": [ { "weekdays": "1" } ] }""")]
    public void Bad_shape_throws_JsonException(string json) =>
        Assert.ThrowsAny<JsonException>(() => LeganJson.Read<ScheduleState>(JsonNode.Parse(json)!));

    [Fact]
    public void Legacy_expected_documents_roundtrip()
    {
        var state = JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("state")))!;
        JsonAssert.Equal(state, RoundTrip<ScheduleState>(state));
        var audit = JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("audit")))!;
        var store = new JsonObject { ["items"] = audit["items"]!.DeepClone() };
        JsonAssert.Equal(store, RoundTrip<AuditStore>(store));
        var archive = new JsonObject { ["items"] = JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("archive-items")))! };
        JsonAssert.Equal(archive, RoundTrip<ArchiveStore>(archive));
        Assert.True(LeganJson.Read<ArchiveStore>(archive).Items![^1]!.Baseline);
    }
}
