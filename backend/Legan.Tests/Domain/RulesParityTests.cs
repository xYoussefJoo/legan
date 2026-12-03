using System.ComponentModel;
using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Domain.Schedule;
using Legan.Domain.Scheduling;
using Legan.Domain.Serialization;
using Legan.Tests.Legacy;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Domain;

// The scheduling rules exist twice until Project 3: in the browser (scheduler.js) and in C# (ScheduleRules).
// This test runs scheduler.js in Node and requires the same reasons for every session × role × staff member.
// Change a rule in one place → change it in the other, or this fails.
public class RulesParityTests
{
    static readonly string[] Roles = ["head", "proctor", "reserve"];

    const string Script = """
        const S = require(process.argv[2]);
        const state = JSON.parse(require('fs').readFileSync(process.argv[3], 'utf8'));
        const out = {};
        for (const s of state.sessions || []) for (const role of ['head', 'proctor', 'reserve'])
          for (const c of S.candidates(state, s.id, role)) out[s.id + '|' + role + '|' + c.id] = [...c.reasons].sort();
        process.stdout.write(JSON.stringify(out));
        """;

    public static TheoryData<string> DataSets => new("seed", "all-fields", "legacy", "seed-with-blocks");

    [Theory]
    [MemberData(nameof(DataSets))]
    public void Csharp_reasons_equal_scheduler_js(string name)
    {
        var json = Load(name).ToJsonString();
        var js = RunNode(json);
        var state = LeganJson.ReadTolerant<ScheduleState>(json);
        var rules = ScheduleRules.Create(state);
        var cs = new Dictionary<string, string[]>();
        foreach (var s in state.Sessions!.OfType<Session>())
            foreach (var role in Roles)
                foreach (var p in state.Staff!.OfType<Staff>())
                    cs[$"{s.Id}|{role}|{p.Id}"] = rules.Reasons(p.Id ?? "", s, role).OrderBy(x => x, StringComparer.Ordinal).ToArray();

        var diffs = js.Keys.Union(cs.Keys)
            .Where(k => !js.TryGetValue(k, out var a) || !cs.TryGetValue(k, out var b) || !a.SequenceEqual(b))
            .Take(20)
            .Select(k => $"{k}: js=[{string.Join(",", js.GetValueOrDefault(k) ?? ["(missing)"])}] cs=[{string.Join(",", cs.GetValueOrDefault(k) ?? ["(missing)"])}]")
            .ToList();
        Assert.True(diffs.Count == 0, $"{name}: rules differ ({js.Count} JS keys, {cs.Count} C# keys):\n" + string.Join("\n", diffs));
        // all-fields is a tiny fixture (1 exam, 2 people); the seed-based sets compare ~35,000 cases each.
        Assert.True(js.Count >= (name == "all-fields" ? 6 : 30000), $"too few cases compared: {js.Count}");
        if (name != "all-fields") Assert.Contains(js.Values, r => r.Length > 1);
    }

    static JsonNode Load(string name) => name switch
    {
        "seed" => SeedData.Load(),
        "all-fields" => JsonNode.Parse(File.ReadAllText(Path.Combine(Paths.Tests, "Fixtures", "all-fields.json")))!,
        "legacy" => JsonNode.Parse(File.ReadAllText(LegacyScenario.Expected("state")))!,
        _ => SeedWithBlocks(),
    };

    // The seed has no busy blocks or requests; add every block shape, approved and pending requests, and tighter limits.
    static JsonNode SeedWithBlocks()
    {
        var s = SeedData.Load();
        var staff = s.Arr("staff").Select(p => (string)p!["id"]!).ToList();
        var dates = s.Arr("sessions").Select(x => (string)x!["date"]!).Distinct().Order().ToList();
        var busy = s.Arr("busy");
        for (var i = 0; i < 40; i++)
        {
            var b = new JsonObject { ["id"] = "pb" + i, ["staffId"] = staff[i], ["type"] = "teaching", ["dateFrom"] = "", ["dateTo"] = "", ["start"] = "", ["end"] = "" };
            switch (i % 5)
            {
                case 0: b["dates"] = new JsonArray(dates[i % dates.Count]); break;
                case 1: b["weekdays"] = new JsonArray(i % 7, (i + 3) % 7); b["dateFrom"] = dates[0]; b["dateTo"] = dates[^2]; break;
                case 2: b["dateFrom"] = dates[1]; b["dateTo"] = dates[2]; break;
                case 3: b["dates"] = new JsonArray(dates[i % dates.Count]); b["start"] = "10:00"; b["end"] = "11:00"; break;
                case 4: b["weekdays"] = new JsonArray(i % 7); b["start"] = "12:00"; b["end"] = "14:00"; break;
            }
            busy.Add(b);
        }
        var reqs = s.Arr("requests");
        for (var i = 40; i < 60; i++)
            reqs.Add(new JsonObject
            {
                ["id"] = "RQ-" + i, ["staffId"] = staff[i], ["kind"] = "leave", ["status"] = i % 2 == 0 ? "approved" : "pending",
                ["dateFrom"] = dates[i % dates.Count], ["dateTo"] = dates[i % dates.Count], ["start"] = i % 3 == 0 ? "09:00" : "", ["end"] = i % 3 == 0 ? "10:30" : "",
                ["weekdays"] = new JsonArray(), ["dates"] = new JsonArray(), ["reason"] = "parity",
            });
        s["settings"]!["maxPerDay"] = 2;
        s["settings"]!["maxGap"] = 20;
        s["settings"]!["headTitles"] = new JsonArray("مدرس مساعد", "مدرس عملي");
        return s;
    }

    static Dictionary<string, string[]> RunNode(string stateJson)
    {
        var dir = Path.Combine(Path.GetTempPath(), "legan-parity-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        try
        {
            var script = Path.Combine(dir, "parity.js"); File.WriteAllText(script, Script);
            var state = Path.Combine(dir, "state.json"); File.WriteAllText(state, stateJson);
            // Static export serves the classic engines from wwwroot/legacy (the old layout kept them at wwwroot root).
            var engine = Path.Combine(Paths.Api, "wwwroot", "legacy", "scheduler.js");
            if (!File.Exists(engine)) engine = Path.Combine(Paths.Api, "wwwroot", "scheduler.js");
            var psi = new ProcessStartInfo("node") { RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false };
            psi.ArgumentList.Add(script); psi.ArgumentList.Add(engine); psi.ArgumentList.Add(state);
            Process p;
            try { p = Process.Start(psi)!; }
            catch (Win32Exception) { Assert.Skip("node not found on PATH — rule parity with scheduler.js was not checked"); throw; }
            var stdout = p.StandardOutput.ReadToEndAsync();
            var stderr = p.StandardError.ReadToEndAsync();
            p.WaitForExit();
            Assert.True(p.ExitCode == 0, "node failed: " + stderr.Result);
            return JsonSerializer.Deserialize<Dictionary<string, string[]>>(stdout.Result)!;
        }
        finally { try { Directory.Delete(dir, true); } catch (IOException) { } }
    }
}
