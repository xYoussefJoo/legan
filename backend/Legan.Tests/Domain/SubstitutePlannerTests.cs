using System.Text.Json.Nodes;
using Legan.Domain.Requests;
using Legan.Domain.Schedule;
using Legan.Domain.Scheduling;
using Legan.Domain.Serialization;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Domain;

// Today is 2027-01-10 (Sunday). The excused member "e" (معيد, assistant) has a proctor seat on Tuesday 2027-01-12.
public class SubstitutePlannerTests
{
    const string Today = "2027-01-10", Tue = "2027-01-12";

    static StateBuilder Excused(string title = "معيد", string category = "assistant") =>
        new StateBuilder().Staff("e", title, category).Session("x1", Tue).Assign("s1", "x1", "e").Request("RQ-1", "e", "pending", dates: [Tue]);

    static SubstitutePlan Plan(ScheduleState s, params string[] requestIds) =>
        SubstitutePlanner.Plan(s, (requestIds.Length == 0 ? ["RQ-1"] : requestIds).Select(id => s.Requests!.First(r => r!.Id == id)!).ToList(), Today);

    static SeatPlan Only(SubstitutePlan p) => Assert.Single(p.Seats);

    [Fact]
    public void Same_title_first()
    {
        // m1 (same title) has more hours than s1 (other title) — title wins over hours.
        var s = Excused().Staff("m1").Staff("s1", "مدرس مساعد", head: true).Session("p1", "2027-01-05", "09:00", "13:00").Assign("old", "p1", "m1").Build();
        var seat = Only(Plan(s));
        Assert.Equal("m1", seat.SubstituteId);
        Assert.Equal(1, seat.Tier);
        Assert.Null(seat.Warning);
    }

    [Fact]
    public void Same_category_second()
    {
        var s = Excused().Staff("m1").Busy("m1", dates: [Tue]).Staff("s1", "مدرس مساعد").Staff("t1", "معلم", "teacher").Build();
        var seat = Only(Plan(s));
        Assert.Equal(("s1", 2), (seat.SubstituteId, seat.Tier));
    }

    [Fact]
    public void Other_academic_third()
    {
        var s = Excused().Staff("t1", "معلم", "teacher").Staff("a1", "محاسب و مراجع", "admin").Build();
        Assert.Equal(("t1", 3), (Only(Plan(s)).SubstituteId, Only(Plan(s)).Tier));
    }

    [Fact]
    public void Non_academic_last_is_flagged()
    {
        var seat = Only(Plan(Excused().Staff("a1", "محاسب و مراجع", "admin").Build()));
        Assert.Equal(("a1", 4, "nonAcademic"), (seat.SubstituteId, seat.Tier, seat.Warning));
    }

    [Fact]
    public void Admin_excused_prefers_admin_then_academic()
    {
        var s = Excused("محاسب و مراجع", "admin").Staff("f1", "فني شبكات", "admin").Staff("m1").Build();
        Assert.Equal(("f1", 2), (Only(Plan(s)).SubstituteId, Only(Plan(s)).Tier));
        s = Excused("محاسب و مراجع", "admin").Staff("f1", "فني شبكات", "admin").Busy("f1", dates: [Tue]).Staff("m1").Build();
        var seat = Only(Plan(s));
        Assert.Equal(("m1", 3), (seat.SubstituteId, seat.Tier));
        Assert.Null(seat.Warning);
    }

    [Fact]
    public void Head_seat_only_head_titles()
    {
        var s = new StateBuilder().Staff("e", "مدرس مساعد", head: true).Session("x1", Tue).Assign("s1", "x1", "e", "head").Request("RQ-1", "e", "pending", dates: [Tue])
            .Staff("m1", "معيد", head: true).Staff("h2", "مدرس مساعد", head: true).Session("p1", "2027-01-05").Assign("old", "p1", "h2", "head").Build();
        Assert.Equal("h2", Only(Plan(s)).SubstituteId);
    }

    [Fact]
    public void Only_covered_upcoming_seats()
    {
        var s = Excused().Staff("m1")
            .Session("past", "2027-01-05").Assign("sp", "past", "e")
            .Session("later", "2027-01-14").Assign("sl", "later", "e")
            .Request("RQ-2", "e", "pending", from: "2027-01-01", to: "2027-01-12").Build();
        var p = Plan(s, "RQ-2");
        Assert.Equal(["s1"], p.Seats.Select(x => x.AssignmentId));
    }

    [Fact]
    public void Approved_request_works_and_the_excused_member_is_never_chosen()
    {
        var s = Excused().Staff("m1").Build();
        s.Requests![0]!.Status = "approved";
        var seat = Only(Plan(s));
        Assert.Equal("m1", seat.SubstituteId);
        Assert.Equal("RQ-1", seat.RequestId);
        Assert.Equal("e", seat.ExcusedStaffId);
    }

    // Review Focus 2: an excuse by weekday with no dates covers every Tuesday; two seats per Tuesday; one committee a day each.
    [Fact]
    public void Sequential_no_double_booking()
    {
        var b = new StateBuilder().Staff("e").Staff("m1").Staff("m2").Settings(x => x.MaxPerDay = 1)
            .Request("RQ-1", "e", "pending", weekdays: [2]);
        foreach (var d in new[] { "2027-01-12", "2027-01-19", "2027-01-26" })
            b.Session("a" + d, d, "09:00", "10:00").Assign("sa" + d, "a" + d, "e")
             .Session("b" + d, d, "10:00", "11:00").Assign("sb" + d, "b" + d, "e");
        var p = Plan(b.Build());
        Assert.Equal(6, p.Seats.Count);
        Assert.All(p.Seats, x => Assert.NotNull(x.SubstituteId));
        foreach (var day in p.Seats.GroupBy(x => x.SessionId[1..]))
            Assert.Equal(day.Count(), day.Select(x => x.SubstituteId).Distinct().Count());
    }

    [Fact]
    public void Two_excused_in_the_same_exam_get_different_substitutes()
    {
        var s = new StateBuilder().Staff("e").Staff("f").Staff("m1").Staff("m2").Session("x1", Tue)
            .Assign("s1", "x1", "e").Assign("s2", "x1", "f")
            .Request("RQ-1", "e", "pending", dates: [Tue]).Request("RQ-2", "f", "pending", dates: [Tue]).Build();
        var p = Plan(s, "RQ-1", "RQ-2");
        Assert.Equal(2, p.Seats.Count);
        Assert.NotEqual(p.Seats[0].SubstituteId, p.Seats[1].SubstituteId);
        Assert.All(p.Seats, x => Assert.Contains(x.SubstituteId, new[] { "m1", "m2" }));
    }

    // q is free for the seat except for their own 10:00 committee y1; r is busy 9–10 but free for y1.
    static StateBuilder SwapCase(bool lockedB = false) => Excused().Staff("q").Staff("r")
        .Session("y1", Tue, "10:00", "12:00").Assign("B", "y1", "q", locked: lockedB).Busy("r", dates: [Tue], start: "09:00", end: "10:00");

    [Fact]
    public void One_swap_when_nobody_is_free()
    {
        var seat = Only(Plan(SwapCase().Build()));
        Assert.Equal("q", seat.SubstituteId);
        Assert.Equal(new SwapPlan("B", "q", "r"), seat.Swap);
    }

    [Fact]
    public void Locked_assignment_is_never_swapped()
    {
        var seat = Only(Plan(SwapCase(lockedB: true).Build()));
        Assert.Null(seat.SubstituteId);
        Assert.Null(seat.Swap);
        Assert.Equal("empty", seat.Warning);
    }

    [Fact]
    public void Empty_when_no_swap_works()
    {
        var s = Excused().Staff("q").Session("y1", Tue, "10:00", "12:00").Assign("B", "y1", "q").Build();
        var seat = Only(Plan(s));
        Assert.Equal((null, null, "empty"), (seat.SubstituteId, (SwapPlan?)seat.Swap, seat.Warning));
    }

    [Fact]
    public void Deterministic()
    {
        var b = new StateBuilder().Staff("e");
        for (var i = 0; i < 8; i++) b.Staff("m" + i);
        for (var i = 0; i < 6; i++) b.Session("x" + i, Tue, $"{9 + i:00}:00", $"{10 + i:00}:00").Assign("s" + i, "x" + i, "e");
        var s = b.Request("RQ-1", "e", "pending", dates: [Tue]).Build();
        Assert.Equal(Plan(s).Seats, Plan(s).Seats);
        Assert.Equal(s.Assignments!.Count, 6); // planning never changes the state
    }

    // Review Focus 1: values the old server stored in unchecked fields (kept raw by ReadTolerant).
    [Fact]
    public void Odd_values_do_not_crash()
    {
        var node = LeganJson.ToNode(Excused().Staff("m1").Staff("m2").Build());
        node["staff"]![1]!["canProctor"] = "on";
        node["staff"]![2]!["factor"] = "";
        var s = LeganJson.ReadTolerant<ScheduleState>(node);
        Assert.Equal("m2", Only(Plan(s)).SubstituteId); // m1's raw "on" reads as missing → not allowed (conservative)
    }

    [Fact]
    public void Apply_changes_only_excused_and_swap_partner()
    {
        var s = SwapCase().Staff("by").Session("z1", Tue, "13:00", "14:00").Assign("bz", "z1", "by").Assign("bx", "x1", "by").Build();
        s.Assignments!.First(a => a!.Id == "s1")!.Locked = true;
        var before = s.Assignments!.Where(a => a!.Id is "bz" or "bx").Select(a => LeganJson.ToNode(a!).ToJsonString()).ToList();
        var plan = SubstitutePlanner.Plan(s, [s.Requests![0]!], Today);
        var at = new DateTime(2027, 1, 10, 8, 0, 0, DateTimeKind.Utc);
        SubstitutePlanner.Apply(s, plan, at, () => "new1");

        Assert.Equal(before, s.Assignments!.Where(a => a!.Id is "bz" or "bx").Select(a => LeganJson.ToNode(a!).ToJsonString()));
        Assert.DoesNotContain(s.Assignments!, a => a!.Id == "s1");
        var sub = Assert.Single(s.Assignments!, a => a!.Id == "new1")!;
        Assert.Equal(("x1", "q", "proctor", true), (sub.SessionId, sub.StaffId, sub.Role, sub.Locked));
        Assert.Equal(("substitute", "e", "RQ-1", at.ToString("O")), (sub.Source, sub.SubstituteFor, sub.RequestId, sub.AssignedAt));
        Assert.Equal("R1", LeganJson.JsonText(sub.Room));
        var moved = s.Assignments!.First(a => a!.Id == "B")!;
        Assert.Equal(("r", "substitute", "q"), (moved.StaffId, moved.Source, moved.SubstituteFor));
        Assert.Equal(4, s.Assignments!.Count); // B, bz, bx + the new seat (s1 removed)
    }

    [Fact]
    public void Apply_empty_seat_only_removes_it()
    {
        var s = Excused().Build();
        SubstitutePlanner.Apply(s, Plan(s), DateTime.UtcNow, () => "new1");
        Assert.Empty(s.Assignments!);
    }
}
