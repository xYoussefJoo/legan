using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Application.Abstractions;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;
using static Legan.Application.Public.PublicProjections;

namespace Legan.Application.Public;

// The public exam schedule: exams with their professor and rooms, and (unless hidden) who invigilates where.
public sealed class GetPublicSchedule(IScheduleRepository repo)
{
    public async Task<JsonObject> ExecuteAsync()
    {
        var state = await repo.GetStateAsync();
        var settings = state.Settings!;
        var showNames = settings.PublicNames != false;
        var staff = state.Staff!.OfType<Staff>().ToDictionary(p => p.Id ?? "", p => p);
        var sessions = new JsonArray();
        foreach (var x in state.Sessions!.OfType<Session>())
        {
            var prof = staff.GetValueOrDefault(x.ProfessorId ?? "");
            sessions.Add(new JsonObject
            {
                ["id"] = x.Id ?? "", ["date"] = x.Date ?? "", ["start"] = x.Start ?? "", ["end"] = x.End ?? "",
                ["grade"] = x.Grade ?? "", ["subject"] = x.Subject ?? "", ["place"] = x.Place ?? "",
                ["professor"] = prof == null ? "" : prof.Name ?? "", ["rooms"] = LeganJson.ToNodeOrNull(x.Rooms),
            });
        }
        var assignments = new JsonArray();
        if (showNames)
            foreach (var a in state.Assignments!.OfType<Assignment>())
            {
                var p = staff.GetValueOrDefault(a.StaffId ?? "");
                if (p == null) continue;
                assignments.Add(new JsonObject
                {
                    ["sessionId"] = a.SessionId ?? "", ["role"] = a.Role ?? "", ["room"] = Raw(a.Room), ["cls"] = Raw(a.Cls),
                    ["name"] = p.Name ?? "", ["title"] = p.Title ?? "",
                });
            }
        return new JsonObject
        {
            ["settings"] = new JsonObject
            {
                ["title"] = settings.Title ?? "", ["faculty"] = settings.Faculty ?? "", ["publicNames"] = showNames,
                ["site"] = Raw(settings.Site) ?? new JsonObject(),
                ["deptOrder"] = settings.DeptOrder.ValueKind == JsonValueKind.Array ? Raw(settings.DeptOrder) : new JsonArray(),
            },
            ["sessions"] = sessions, ["assignments"] = assignments,
        };
    }
}
