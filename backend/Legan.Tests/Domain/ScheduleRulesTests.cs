using System.Text.Json.Nodes;
using Legan.Domain.Schedule;
using Legan.Domain.Scheduling;
using Legan.Domain.Serialization;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Domain;

// One test per rule of scheduler.js `reasons()` / `score()`, on tiny hand-built schedules.
// 2027-01-10 is a Sunday (weekday 0).
public class ScheduleRulesTests
{
    const string Day = "2027-01-10";

    static IReadOnlyList<string> Reasons(ScheduleState s, string staff, string session, string role = "proctor") =>
        ScheduleRules.Create(s).Reasons(staff, s.Sessions!.First(x => x!.Id == session)!, role);

    static StateBuilder Base() => new StateBuilder().Staff("a").Session("x1", Day);

    [Fact]
    public void Allowed_when_nothing_blocks() => Assert.Empty(Reasons(Base().Build(), "a", "x1"));

    [Fact]
    public void Inactive_is_the_only_reason() =>
        Assert.Equal([Reason.Inactive], Reasons(new StateBuilder().Staff("a", active: false, proctor: false).Session("x1", Day).Build(), "a", "x1"));

    [Fact]
    public void Unknown_staff_is_inactive() => Assert.Equal([Reason.Inactive], Reasons(Base().Build(), "nobody", "x1"));

    [Fact]
    public void Missing_role_flag()
    {
        var s = new StateBuilder().Staff("a", proctor: false, reserve: false).Session("x1", Day).Build();
        Assert.Contains(Reason.Role, Reasons(s, "a", "x1", "proctor"));
        Assert.Contains(Reason.Role, Reasons(s, "a", "x1", "reserve"));
    }

    [Fact]
    public void Head_is_limited_to_head_titles()
    {
        var s = new StateBuilder().Staff("a", title: "معيد", head: true).Staff("b", title: "مدرس مساعد", head: true).Session("x1", Day).Build();
        Assert.Contains(Reason.HeadTitle, Reasons(s, "a", "x1", "head"));
        Assert.Empty(Reasons(s, "b", "x1", "head"));
        s.Settings!.HeadTitles = [];
        Assert.DoesNotContain(Reason.HeadTitle, Reasons(s, "a", "x1", "head"));
    }

    [Fact]
    public void Head_titles_default_when_absent_and_accept_a_comma_string()
    {
        var s = new StateBuilder().Staff("a", title: "معيد", head: true).Session("x1", Day).Build();
        s.Settings!.HeadTitles = null;
        Assert.Contains(Reason.HeadTitle, Reasons(s, "a", "x1", "head"));
        var node = LeganJson.ToNode(s);
        node["settings"]!["headTitles"] = "مدرس مساعد، معيد";
        Assert.DoesNotContain(Reason.HeadTitle, Reasons(LeganJson.ReadTolerant<ScheduleState>(node), "a", "x1", "head"));
    }

    [Theory]
    [InlineData("dates")]
    [InlineData("weekdays")]
    [InlineData("range")]
    [InlineData("time")]
    public void Busy_block_shapes(string shape)
    {
        var b = Base();
        switch (shape)
        {
            case "dates": b.Busy("a", dates: [Day]); break;
            case "weekdays": b.Busy("a", weekdays: [0], from: "2027-01-01", to: "2027-01-31"); break;
            case "range": b.Busy("a", from: "2027-01-09", to: "2027-01-11"); break;
            case "time": b.Busy("a", dates: [Day], start: "10:00", end: "12:00"); break;
        }
        Assert.Contains(Reason.Busy, Reasons(b.Build(), "a", "x1"));
    }

    [Theory]
    [InlineData("otherDate")]
    [InlineData("otherWeekday")]
    [InlineData("beforeRange")]
    [InlineData("otherTime")]
    [InlineData("emptyRange")]
    public void Busy_block_that_does_not_cover(string shape)
    {
        var b = Base();
        switch (shape)
        {
            case "otherDate": b.Busy("a", dates: ["2027-01-11"]); break;
            case "otherWeekday": b.Busy("a", weekdays: [1]); break;
            case "beforeRange": b.Busy("a", weekdays: [0], from: "2027-01-11"); break;
            case "otherTime": b.Busy("a", dates: [Day], start: "11:00", end: "12:00"); break;
            case "emptyRange": b.Busy("a"); break;
        }
        Assert.DoesNotContain(Reason.Busy, Reasons(b.Build(), "a", "x1"));
    }

    [Fact]
    public void Approved_request_blocks_pending_does_not_unless_also_approved()
    {
        var s = Base().Request("RQ-1", "a", "pending", dates: [Day]).Build();
        var session = s.Sessions![0]!;
        Assert.DoesNotContain(Reason.Busy, ScheduleRules.Create(s).Reasons("a", session, "proctor"));
        Assert.Contains(Reason.Busy, ScheduleRules.Create(s, [s.Requests![0]!]).Reasons("a", session, "proctor"));
        s.Requests[0]!.Status = "approved";
        Assert.Contains(Reason.Busy, ScheduleRules.Create(s).Reasons("a", session, "proctor"));
    }

    [Fact]
    public void Professor_of_an_overlapping_exam()
    {
        var s = new StateBuilder().Staff("a").Session("x1", Day).Session("x2", Day, "10:00", "12:00", professorId: "a").Session("x3", Day, "12:00", "13:00").Build();
        Assert.Contains(Reason.Professor, Reasons(s, "a", "x1"));
        Assert.DoesNotContain(Reason.Professor, Reasons(s, "a", "x3"));
    }

    [Fact]
    public void Same_session_and_overlap()
    {
        var s = new StateBuilder().Staff("a").Session("x1", Day).Session("x2", Day, "10:00", "12:00").Assign("a1", "x1", "a").Build();
        Assert.Contains(Reason.Same, Reasons(s, "a", "x1", "reserve"));
        Assert.Contains(Reason.Overlap, Reasons(s, "a", "x2"));
    }

    [Fact]
    public void Per_day_limit()
    {
        var s = new StateBuilder().Staff("a").Session("x1", Day).Session("x2", Day, "11:00", "12:00").Assign("a1", "x1", "a").Settings(x => x.MaxPerDay = 1).Build();
        Assert.Contains(Reason.PerDay, Reasons(s, "a", "x2"));
    }

    [Fact]
    public void Gap_above_max_gap()
    {
        var s = new StateBuilder().Staff("a").Session("x1", Day).Session("x2", Day, "11:40", "12:30").Session("x3", Day, "11:30", "12:00")
            .Assign("a1", "x1", "a").Build();
        Assert.Contains(Reason.Gap, Reasons(s, "a", "x2"));       // 40 min idle > maxGap 30
        Assert.DoesNotContain(Reason.Gap, Reasons(s, "a", "x3")); // exactly 30 is allowed (JS: gap > maxGap)
    }

    [Fact]
    public void Ignore_removes_an_assignment_from_the_day()
    {
        var s = new StateBuilder().Staff("a").Session("x1", Day).Session("x2", Day, "10:00", "12:00").Assign("a1", "x1", "a").Build();
        var rules = ScheduleRules.Create(s);
        var x2 = s.Sessions![1]!;
        Assert.Contains(Reason.Overlap, rules.Reasons("a", x2, "proctor"));
        Assert.Empty(rules.Reasons("a", x2, "proctor", ignore: s.Assignments![0]));
    }

    [Fact]
    public void Add_and_remove_update_the_working_copy()
    {
        var s = new StateBuilder().Staff("a").Session("x1", Day).Session("x2", Day, "10:00", "12:00").Build();
        var rules = ScheduleRules.Create(s);
        var a = new Assignment { Id = "n1", SessionId = "x1", StaffId = "a", Role = "proctor" };
        rules.Add(a);
        Assert.Contains(Reason.Overlap, rules.Reasons("a", s.Sessions![1]!, "proctor"));
        Assert.Equal(120, rules.Minutes("a"));
        rules.Remove(a);
        Assert.Empty(rules.Reasons("a", s.Sessions[1]!, "proctor"));
        Assert.Equal(0, rules.Minutes("a"));
    }

    [Fact]
    public void Head_score_ranks_fewer_heads_first()
    {
        var s = new StateBuilder().Staff("a", title: "مدرس مساعد", head: true).Staff("b", title: "مدرس مساعد", head: true)
            .Session("p1", "2027-01-03").Session("p2", "2027-01-04").Session("p3", "2027-01-05", "09:00", "13:00").Session("x1", Day)
            .Assign("h1", "p1", "a", "head").Assign("h2", "p2", "a", "head").Assign("q1", "p3", "b").Build();
        var rules = ScheduleRules.Create(s);
        var x1 = s.Sessions![3]!;
        Assert.True(rules.Score("b", x1, "head").CompareTo(rules.Score("a", x1, "head")) < 0); // b has more hours but no heads
    }

    [Fact]
    public void Proctor_score_ranks_hour_band_then_working_that_day()
    {
        var s = new StateBuilder().Staff("a").Staff("b").Staff("c")
            .Session("p1", "2027-01-03", "09:00", "12:00").Session("t1", Day, "12:00", "12:30").Session("x1", Day)
            .Assign("q1", "p1", "a").Assign("q2", "t1", "b").Build();
        var rules = ScheduleRules.Create(s);
        var x1 = s.Sessions![2]!;
        Assert.True(rules.Score("b", x1, "proctor").CompareTo(rules.Score("a", x1, "proctor")) < 0); // 30 min vs 3 h
        Assert.True(rules.Score("b", x1, "proctor").CompareTo(rules.Score("c", x1, "proctor")) < 0); // same band, b already works that day
    }

    // Review Focus 5.
    [Fact]
    public void Factor_zero_or_missing_counts_as_one()
    {
        var s = new StateBuilder().Staff("a", factor: 0).Staff("b", factor: null).Staff("c", factor: 1)
            .Session("p1", "2027-01-03", "09:00", "11:00").Session("x1", Day)
            .Assign("q1", "p1", "a").Assign("q2", "p1", "b").Assign("q3", "p1", "c").Build();
        var rules = ScheduleRules.Create(s);
        var x1 = s.Sessions![1]!;
        Assert.Equal(rules.Score("c", x1, "proctor"), rules.Score("a", x1, "proctor"));
        Assert.Equal(rules.Score("c", x1, "proctor"), rules.Score("b", x1, "proctor"));
    }
}
