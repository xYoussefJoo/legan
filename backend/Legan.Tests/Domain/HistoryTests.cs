using System.Text.Json.Nodes;
using Legan.Domain.History;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Domain;

public class HistoryTests
{
    static readonly DateTime Now = new(2026, 12, 1, 10, 0, 0, DateTimeKind.Utc);
    static ScheduleState Seed() => LeganJson.Read<ScheduleState>(SeedData.Load());

    [Fact]
    public void Baseline_summary_of_seed()
    {
        var b = Snapshotter.Baseline(Seed(), Now);
        var summary = Snapshotter.Summary(b);
        Assert.Equal(["id", "name", "note", "at", "by", "title", "faculty", "baseline", "sessions", "assignments"], summary.Select(p => p.Key).ToArray());
        Assert.True(summary["baseline"]!.GetValue<bool>());
        Assert.Equal(91, (int)summary["sessions"]!);
        Assert.Equal(1453, (int)summary["assignments"]!);
        Assert.Equal("الجدول اليدوي الأصلي (شيت Excel)", (string)summary["name"]!);
        Assert.Equal("التوزيع اليدوي قبل المنظومة — مرجع للمقارنة", (string)summary["note"]!);
        Assert.Equal("النظام", (string)summary["by"]!);
        Assert.Matches("^AR-[0-9a-f]{8}$", (string)summary["id"]!);
        Assert.Equal("2026-12-01T10:00:00.0000000Z", (string)summary["at"]!);
    }

    [Fact]
    public void Snapshot_stringifies_room_and_cls_and_copies_names()
    {
        var seed = Seed();
        var snap = Snapshotter.Create(seed, "v1", "n", "Dean", Now);
        Assert.Null(snap.Baseline);
        var a0 = seed.Assignments![0]!;
        var s0 = snap.Assignments![0]!;
        Assert.Equal(LeganJson.JsonText(a0.Room), s0.Room);
        Assert.Equal(LeganJson.JsonText(a0.Cls), s0.Cls);
        Assert.Equal(seed.Staff!.First(p => p!.Id == a0.StaffId)!.Name, s0.Name);
        var node = LeganJson.ToNode(snap);
        Assert.Equal(new[] { "assignments", "at", "by", "faculty", "id", "name", "note", "sessions", "title" }, node.Select(p => p.Key).Order(StringComparer.Ordinal).ToArray());
    }

    [Fact]
    public void Add_caps_at_40_and_keeps_baseline()
    {
        var store = new ArchiveStore { Items = [Snapshotter.Baseline(Seed(), Now)] };
        for (var i = 1; i <= 41; i++) Snapshotter.Add(store, new ArchiveSnapshot { Id = "AR-" + i, Name = "v" + i });
        Assert.Equal(40, store.Items!.Count);
        Assert.Equal("v41", store.Items[0]!.Name);
        Assert.True(store.Items[^1]!.Baseline);
        Assert.Equal("v3", store.Items[^2]!.Name);
    }

    [Fact]
    public void Append_inserts_first_and_trims_to_400()
    {
        var store = new AuditStore { Items = [] };
        for (var i = 0; i < 405; i++) AuditLog.Append(store, AuditLog.Entry("Dean", "data", "n" + i, Now));
        Assert.Equal(400, store.Items!.Count);
        Assert.Equal("n404", store.Items[0]!.Note);
        var e = store.Items[0]!;
        Assert.Matches("^LG-[0-9a-f]{10}$", e.Id);
        Assert.Equal(0, e.AddedCount);
        Assert.Empty(e.Added!);
        Assert.Empty(e.Removed!);
    }

    [Fact]
    public void Append_trims_by_row_count()
    {
        var store = new AuditStore { Items = [] };
        List<AuditRow?> Rows(int n) => Enumerable.Range(0, n).Select(_ => (AuditRow?)new AuditRow()).ToList();
        for (var i = 0; i < 3; i++) AuditLog.Append(store, AuditLog.Entry("Dean", "assign", "n" + i, Now, Rows(25000)));
        // rows: 25k, 50k, 75k → stop after the entry that crosses 60k; it is kept.
        Assert.Equal(3, store.Items!.Count);
        AuditLog.Append(store, AuditLog.Entry("Dean", "assign", "n3", Now, Rows(25000)));
        Assert.Equal(3, store.Items.Count);
        Assert.Equal(25000, store.Items[0]!.AddedCount);
    }

    [Fact]
    public void Compare_removed_assignment()
    {
        var before = Seed();
        var after = Seed();
        after.Assignments!.RemoveAt(0);
        var c = AssignmentDiff.Compare(before, after, "")!;
        Assert.Equal("assign", c.Kind);
        Assert.Equal("تعديل التكليفات", c.Text);
        Assert.Empty(c.Added);
        var row = Assert.Single(c.Removed)!;
        var a0 = before.Assignments![0]!;
        var sess = before.Sessions!.First(s => s!.Id == a0.SessionId)!;
        Assert.Equal(sess.Subject, row.Subject);
        Assert.Equal(sess.Date, row.Date);
        Assert.Equal(a0.Role, row.Role);
    }

    [Fact]
    public void Compare_data_only_change()
    {
        var after = Seed();
        after.Staff![0]!.Title = "Changed";
        after.Busy!.Add(new BusyBlock { StaffId = after.Staff[0]!.Id, Weekdays = [1] });
        var c = AssignmentDiff.Compare(Seed(), after, "")!;
        Assert.Equal("data", c.Kind);
        Assert.Equal("تعديل البيانات · تغيّر: الأعضاء، الانشغالات", c.Text);
        c = AssignmentDiff.Compare(Seed(), after, "ملاحظة")!;
        Assert.Equal("ملاحظة · تغيّر: الأعضاء، الانشغالات", c.Text);
    }

    [Fact]
    public void Compare_identical_or_type_only_is_null()
    {
        Assert.Null(AssignmentDiff.Compare(Seed(), Seed(), "note"));
        var src = SeedData.Load();
        src.Arr("staff")[0]!["factor"] = "1";
        src.Arr("sessions")[0]!["heads"] = "1";
        var typeOnly = LeganJson.Read<ScheduleState>(src);
        var plain = SeedData.Load();
        plain.Arr("staff")[0]!["factor"] = 1;
        plain.Arr("sessions")[0]!["heads"] = 1;
        Assert.Null(AssignmentDiff.Compare(LeganJson.Read<ScheduleState>(plain), typeOnly, ""));
    }

    [Fact]
    public void Compare_ignores_key_order_of_unknown_fields()
    {
        var a = SeedData.Load(); var b = SeedData.Load();
        a.Arr("staff")[0]!["x1"] = 1; a.Arr("staff")[0]!["x2"] = 2;
        b.Arr("staff")[0]!["x2"] = 2; b.Arr("staff")[0]!["x1"] = 1;
        Assert.Null(AssignmentDiff.Compare(LeganJson.Read<ScheduleState>(a), LeganJson.Read<ScheduleState>(b), ""));
        b.Arr("staff")[0]!["x1"] = 3;
        Assert.Equal("تعديل البيانات · تغيّر: الأعضاء", AssignmentDiff.Compare(LeganJson.Read<ScheduleState>(a), LeganJson.Read<ScheduleState>(b), "")!.Text);
    }

    [Fact]
    public void Compare_counts_duplicates_as_a_multiset()
    {
        var after = Seed();
        after.Assignments!.Add(LeganJson.Read<Assignment>(LeganJson.ToNode(after.Assignments[0]!)));
        var c = AssignmentDiff.Compare(Seed(), after, "")!;
        Assert.Single(c.Added);
        Assert.Empty(c.Removed);
    }

    [Theory]
    [InlineData("assignments", "مسح كل التكليفات")]
    [InlineData("schedule", "مسح الجدول (الامتحانات والتكليفات)")]
    [InlineData("all", "بدء موسم جديد")]
    [InlineData("fresh", "نظام فارغ تمامًا")]
    [InlineData("seed", "استرجاع البيانات الأصلية")]
    public void Reset_notes(string scope, string note) => Assert.Equal(note, StateConstants.ResetNote(scope));
}
