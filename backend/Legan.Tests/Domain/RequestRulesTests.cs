using Legan.Domain.Requests;
using Xunit;

namespace Legan.Tests.Domain;

public class RequestRulesTests
{
    static readonly DateTime Now = new(2026, 12, 1, 10, 0, 0, DateTimeKind.Utc);

    static RequestDraft Range(string from = "2026-12-10", string? to = "2026-12-12") =>
        new("leave", from, to, null, null, "family matter", null, null);

    static string? Error(RequestDraft d) => RequestRules.Build(d, "s1", Now).Error;

    [Fact]
    public void Range_request_is_normalised()
    {
        var (r, error) = RequestRules.Build(Range() with { Reason = "  family matter  " }, "s1", Now);
        Assert.Null(error);
        Assert.Equal("s1", r!.StaffId);
        Assert.Equal("leave", r.Kind);
        Assert.Equal("2026-12-10", r.DateFrom);
        Assert.Equal("2026-12-12", r.DateTo);
        Assert.Equal("", r.Start);
        Assert.Equal("", r.End);
        Assert.Equal("family matter", r.Reason);
        Assert.Equal("2026-12-01T10:00:00.0000000Z", r.Created);
        Assert.Empty(r.Weekdays!);
        Assert.Empty(r.Dates!);
    }

    [Fact]
    public void Missing_dateTo_means_one_day() => Assert.Equal("2026-12-10", RequestRules.Build(Range(to: " "), "s1", Now).Request!.DateTo);

    [Theory]
    [InlineData("kind", "Invalid request type")]
    [InlineData("weekday", "Invalid weekdays")]
    [InlineData("dates61", "Invalid dates")]
    [InlineData("baddate", "Invalid dates")]
    [InlineData("reversed", "Invalid dates")]
    [InlineData("range", "Period is too long")]
    [InlineData("time", "Invalid time range")]
    [InlineData("halftime", "Invalid time range")]
    [InlineData("reason", "Reason is required")]
    [InlineData("longreason", "Reason is required")]
    public void Validation_messages(string mutation, string message)
    {
        var d = Range();
        d = mutation switch
        {
            "kind" => d with { Kind = "x" },
            "weekday" => d with { Weekdays = [7] },
            "dates61" => d with { Dates = Enumerable.Range(0, 61).Select(i => new DateOnly(2026, 1, 1).AddDays(i).ToString("yyyy-MM-dd")).ToArray() },
            "baddate" => d with { DateFrom = "2026-02-30" },
            "reversed" => d with { DateFrom = "2026-12-12", DateTo = "2026-12-10" },
            "range" => d with { DateFrom = "2026-01-01", DateTo = "2026-06-01" },
            "time" => d with { Start = "10:00", End = "09:00" },
            "halftime" => d with { Start = "10:00" },
            "reason" => d with { Reason = " ab " },
            "longreason" => d with { Reason = new string('r', 1001) },
            _ => d,
        };
        Assert.Equal(message, Error(d));
    }

    [Fact]
    public void Range_limit_is_120_days()
    {
        Assert.Null(Error(Range("2026-01-01", "2026-05-01")));               // 120 days
        Assert.Equal("Period is too long", Error(Range("2026-01-01", "2026-05-02")));
    }

    [Fact]
    public void Dates_shape_sorts_dedupes_and_clears_weekdays()
    {
        var r = RequestRules.Build(Range() with { Dates = ["2027-01-20", " ", "2027-01-15", "2027-01-20"], Weekdays = [1] }, "s1", Now).Request!;
        Assert.Equal(["2027-01-15", "2027-01-20"], r.Dates!);
        Assert.Equal("2027-01-15", r.DateFrom);
        Assert.Equal("2027-01-20", r.DateTo);
        Assert.Empty(r.Weekdays!);
    }

    [Fact]
    public void Weekday_shape_allows_open_dates()
    {
        var r = RequestRules.Build(new RequestDraft("teaching", "", null, "10:00", "12:00", "lectures", [1, 3, 1], null), "s1", Now).Request!;
        Assert.Equal([1, 3], r.Weekdays!);
        Assert.Equal("", r.DateFrom);
        Assert.Equal("", r.DateTo);
    }

    [Fact]
    public void NewTrack_is_unique_and_unambiguous()
    {
        var existing = Enumerable.Range(0, 1000).Select(_ => new AbsenceRequest { Track = RequestRules.NewTrack([]) }).ToList();
        var used = existing.Select(r => r.Track).ToHashSet();
        for (var i = 0; i < 200; i++)
        {
            var t = RequestRules.NewTrack(existing);
            Assert.Matches("^[A-HJ-NP-Z2-9]{8}$", t);
            Assert.DoesNotContain(t, used);
        }
    }

    [Fact]
    public void NextSerial_and_FormatId()
    {
        Assert.Equal(8, RequestRules.NextSerial([new AbsenceRequest { Serial = 3 }, null, new AbsenceRequest(), new AbsenceRequest { Serial = 7 }]));
        Assert.Equal(1, RequestRules.NextSerial([]));
        Assert.Equal("RQ-0008", RequestRules.FormatId(8));
        Assert.Equal("RQ-12345", RequestRules.FormatId(12345));
    }
}
