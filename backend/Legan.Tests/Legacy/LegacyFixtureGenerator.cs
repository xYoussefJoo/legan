using System.Net;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Tests.Support;
using Microsoft.Data.Sqlite;
using Xunit;

namespace Legan.Tests.Legacy;

// Builds Legacy/Fixtures/legacy/legacy.db and the documents the old build returns for it.
// Run only at tag `pre-refactor`:  $env:LEGAN_GEN_FIXTURE=1; dotnet test backend/Legan.sln --filter Generate_legacy_fixture
public class LegacyFixtureGenerator
{
    static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true, Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    [Fact]
    public async Task Generate_legacy_fixture()
    {
        Assert.SkipUnless(Environment.GetEnvironmentVariable("LEGAN_GEN_FIXTURE") == "1", "Set LEGAN_GEN_FIXTURE=1 at tag pre-refactor to regenerate the legacy fixture.");
        string dbCopy;
        using (var f = new LeganFactory())
        {
            var admin = await f.AdminAsync();
            await f.AdminAsync("coordinator");
            Ok(await admin.Post("/api/admin/reset", new { scope = "assignments" }));

            var seed = SeedData.Load();
            var staff = seed.Arr("staff");
            string StaffId(int i) => (string)staff[i]!["id"]!;
            await admin.EditState(s =>
            {
                var st = s.Arr("staff");
                st[0]!["title"] = "أستاذ مساعد";
                st[1]!["factor"] = 1.5;
                st[2]!["active"] = false;
                st[3]!["phone"] = null;

                var sess = s.Arr("sessions");
                sess[0]!["place"] = "مدرج 1 (معدل)";
                sess[0]!["round"] = "final";
                sess[0]!["term"] = "first";
                sess[0]!["examType"] = "written";
                sess[1]!["rooms"]![0]!["futureField"] = "kept";

                var asg = s.Arr("assignments");
                foreach (var a in seed.Arr("assignments")) asg.Add(a!.DeepClone());
                var sid = (string)sess[0]!["id"]!;
                asg.Add(new JsonObject { ["id"] = "m1", ["sessionId"] = sid, ["staffId"] = StaffId(5), ["role"] = "head", ["room"] = null, ["cls"] = null, ["locked"] = true, ["source"] = "manual" });
                asg.Add(new JsonObject { ["id"] = "m2", ["sessionId"] = sid, ["staffId"] = StaffId(6), ["role"] = "proctor", ["room"] = "مدرج 1", ["cls"] = 2, ["locked"] = true, ["source"] = "manual" });
                asg.Add(new JsonObject { ["id"] = "m3", ["sessionId"] = sid, ["staffId"] = StaffId(7), ["role"] = "reserve", ["locked"] = true, ["source"] = "manual" });

                var busy = s.Arr("busy");
                busy.Add(new JsonObject { ["id"] = "b1", ["staffId"] = StaffId(8), ["type"] = "teaching", ["weekdays"] = new JsonArray(0, 2), ["dateFrom"] = "", ["dateTo"] = "", ["start"] = "09:00", ["end"] = "11:00", ["note"] = "محاضرة" });
                busy.Add(new JsonObject { ["id"] = "b2", ["staffId"] = StaffId(9), ["type"] = "other", ["dates"] = new JsonArray("2027-01-05", "2027-01-09"), ["weekdays"] = new JsonArray(), ["dateFrom"] = "2027-01-05", ["dateTo"] = "2027-01-09", ["start"] = "", ["end"] = "", ["note"] = "" });

                var subj = s.Arr("subjects");
                subj[0]!["dept"] = "علوم الحاسب";
                subj[0]!["type"] = "theory";
                subj[0]!["hours"] = 3;

                var rooms = s.Arr("rooms");
                rooms[0]!["days"] = new JsonArray(0, 1, 2, 3);

                var set = s["settings"]!.AsObject();
                set["site"] = new JsonObject { ["about"] = "عن الكلية — نص تجريبي", ["contact"] = new JsonObject { ["email"] = "info@example.test" } };
                set["deptOrder"] = new JsonArray("علوم الحاسب", "نظم المعلومات");
                set["codeHistory"] = new JsonObject { [StaffId(0)] = new JsonArray("111111") };
                set["tt"] = new JsonObject { ["slots"] = new JsonArray(new JsonObject { ["start"] = "09:00", ["end"] = "11:00" }) };
                set["examRound"] = new JsonObject { ["term"] = "first", ["kind"] = "final" };
                set["academicYear"] = "2026/2027";
                s["note"] = "تجهيز بيانات الاختبار";
            });

            var client = f.Client();
            async Task<string> Submit(int staffIndex, object extra)
            {
                var body = JsonSerializer.SerializeToNode(extra)!.AsObject();
                body["code"] = (string)staff[staffIndex]!["code"]!;
                var r = await client.PostJson("/api/public/requests", body);
                Ok(r);
                return (string)(await r.ReadJson())["id"]!;
            }
            var r1 = await Submit(10, new { kind = "leave", dateFrom = "2027-01-10", dateTo = "2027-01-12", reason = "إجازة عائلية" });
            var r2 = await Submit(11, new { kind = "teaching", weekdays = new[] { 1, 3 }, dateFrom = "2027-01-01", start = "10:00", end = "12:00", reason = "محاضرات أسبوعية" });
            await Submit(12, new { kind = "other", dates = new[] { "2027-01-20", "2027-01-15" }, reason = "مواعيد متفرقة" });
            Ok(await admin.PatchAsync($"/api/admin/requests/{r1}", System.Net.Http.Json.JsonContent.Create(new { status = "approved", note = "موافق" })));
            Ok(await admin.PatchAsync($"/api/admin/requests/{r2}", System.Net.Http.Json.JsonContent.Create(new { status = "rejected", note = "يتعارض مع الجدول" })));
            Ok(await admin.Post("/api/admin/requests", new { staffId = StaffId(13), kind = "emergency", dateFrom = "2027-01-07", reason = "حادث", note = "سُجل بواسطة العميد" }));
            Ok(await admin.Post("/api/admin/archive", new { name = "v-legacy", note = "نسخة معتمدة" }));

            Directory.CreateDirectory(Path.GetDirectoryName(LegacyScenario.Expected("x"))!);
            await Save("state", await (await admin.GetAsync("/api/admin/state")).ReadJson());
            var archive = await (await admin.GetAsync("/api/admin/archive")).ReadJson();
            await Save("archive", archive);
            var items = new JsonArray();
            foreach (var it in archive.Arr("items")) items.Add(await (await admin.GetAsync($"/api/admin/archive/{(string)it!["id"]!}")).ReadJson());
            await Save("archive-items", items);
            await Save("audit", await (await admin.GetAsync("/api/admin/audit?take=200")).ReadJson());
            dbCopy = f.DbPath + ".copy";
            SqliteConnection.ClearAllPools();
            File.Copy(f.DbPath, dbCopy, true);
        }
        File.Copy(dbCopy, LegacyScenario.Db, true);
        File.Delete(dbCopy);
    }

    static void Ok(HttpResponseMessage r) => Assert.Equal(HttpStatusCode.OK, r.StatusCode);

    static Task Save(string name, JsonNode node) => File.WriteAllTextAsync(LegacyScenario.Expected(name), node.ToJsonString(Pretty));
}
