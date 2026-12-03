using System.Text.Json.Nodes;
using Legan.Domain.History;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;
using Legan.Infrastructure.Persistence.Tables;
using Legan.Tests.Legacy;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Infrastructure;

// Domain → rows → Domain must write the same bytes as the original (spec 7.2), with no database involved.
public sealed class ScheduleMapperTests
{
    static string W<T>(T x) => LeganJson.Write(x);
    static ScheduleState State(string json) => LeganJson.ReadTolerant<ScheduleState>(json);
    static string Fixture(string name) => File.ReadAllText(Path.Combine(Paths.Tests, "Fixtures", name));

    static void AssertStateRoundtrips(ScheduleState s) => Assert.Equal(W(s), W(ScheduleMapper.ToState(ScheduleMapper.ToRows(s))));

    [Fact]
    public void All_fields_fixture_roundtrips() => AssertStateRoundtrips(State(Fixture("all-fields.json")));

    [Fact]
    public void Seed_roundtrips() => AssertStateRoundtrips(State(SeedData.Load().ToJsonString()));

    [Fact]
    public void Null_list_entries_survive()
    {
        var s = State("""{"rev":3,"staff":[{"id":"a","name":"A"},null,{"id":"b"}],"rooms":[null],"assignments":[null,{"id":"x","room":"R1","cls":null}]}""");
        var rows = ScheduleMapper.ToRows(s);
        Assert.Equal("null", rows.Staff[1].Raw);
        AssertStateRoundtrips(s);
        Assert.Contains("\"staff\":[{\"id\":\"a\",\"name\":\"A\"},null,{\"id\":\"b\"}]", W(ScheduleMapper.ToState(rows)));
    }

    [Fact]
    public void Session_rooms_shapes_survive()
    {
        var s = State("""
            {"sessions":[
              {"id":"s1","rooms":[]},
              {"id":"s2","rooms":null},
              {"id":"s3"},
              {"id":"s4","rooms":[{"name":"R1","proctors":2,"classes":["1A",2]},null,{"name":"R2","extraKey":true}]}
            ]}
            """);
        AssertStateRoundtrips(s);
        Assert.Contains("{\"id\":\"s1\",\"rooms\":[]},{\"id\":\"s2\",\"rooms\":null},{\"id\":\"s3\"}", W(ScheduleMapper.ToState(ScheduleMapper.ToRows(s))));
    }

    [Fact]
    public void Missing_and_null_sections_survive()
    {
        var s = State("""{"rev":1,"staff":[],"subjects":null,"rooms":[{"id":"r"}],"updatedBy":"Dean"}""");
        AssertStateRoundtrips(s);
        var back = W(ScheduleMapper.ToState(ScheduleMapper.ToRows(s)));
        Assert.DoesNotContain("busy", back);
        Assert.DoesNotContain("settings", back);
        Assert.Contains("\"subjects\":null", back);
        Assert.Contains("\"staff\":[]", back);
    }

    [Fact]
    public void Settings_null_survives() => AssertStateRoundtrips(State("""{"settings":null,"staff":[]}"""));

    [Fact]
    public void Raw_tolerant_values_survive()
    {
        var s = State("""{"settings":{"title":"T","relax":"yes","maxGap":2,"site":{"a":[1,2]},"headTitles":["x"]},"staff":[{"id":"a","active":"yes","factor":1.5,"note":"kept"}]}""");
        Assert.Null(s.Settings!.Relax);
        AssertStateRoundtrips(s);
    }

    [Fact]
    public void Payload_raw_values_survive()
    {
        var archive = LeganJson.ReadTolerant<ArchiveStore>("""{"items":[{"id":"AR-1","baseline":true,"sessions":[{"id":"s1","date":"2026-01-01"}],"assignments":[{"sessionId":"s1","role":5},null]}]}""");
        Assert.Equal(W(archive), W(ScheduleMapper.ToArchive(ScheduleMapper.ToRows(archive))));
        var audit = LeganJson.ReadTolerant<AuditStore>("""{"items":[{"id":"LG-1","addedCount":1,"added":[{"name":"A","cls":{}}],"removed":null}],"total":1}""");
        Assert.Equal(W(audit), W(ScheduleMapper.ToAudit(ScheduleMapper.ToRows(audit))));
    }

    [Fact]
    public void Archive_and_audit_roundtrip()
    {
        var archive = LeganJson.ReadTolerant<ArchiveStore>(new JsonObject { ["items"] = JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("archive-items"))) });
        Assert.Equal(W(archive), W(ScheduleMapper.ToArchive(ScheduleMapper.ToRows(archive))));
        var audit = LeganJson.ReadTolerant<AuditStore>(new JsonObject { ["items"] = JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("audit")))!["items"]!.DeepClone() });
        Assert.Equal(W(audit), W(ScheduleMapper.ToAudit(ScheduleMapper.ToRows(audit))));
        Assert.Equal(W(new AuditStore()), W(ScheduleMapper.ToAudit(ScheduleMapper.ToRows(new AuditStore()))));
    }

    [Fact]
    public void Archive_positions_are_reversed()
    {
        var archive = new ArchiveStore { Items = [new ArchiveSnapshot { Id = "c" }, new ArchiveSnapshot { Id = "b" }, new ArchiveSnapshot { Id = "a" }] };
        var rows = ScheduleMapper.ToRows(archive);
        Assert.Equal([2, 1, 0], rows.Items.Select(r => r.Position));
        Assert.Equal(["c", "b", "a"], rows.Items.Select(r => r.Id));
        rows.Items.Reverse(); // the mapper orders by Position itself
        Assert.Equal(W(archive), W(ScheduleMapper.ToArchive(rows)));
    }
}
