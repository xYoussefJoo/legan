using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Legan.Domain.Serialization;
using static Legan.Domain.Schedule.DateText;

namespace Legan.Domain.Schedule;

// Validates the editable part of the state. Returns the first error message, or null when everything is fine.
// Same checks, limits, messages and order as the original single-file server.
public static class ScheduleValidator
{
    public static string? Validate(ScheduleState s)
    {
        if (s.Staff is not { } staff || s.Sessions is not { } sessions || s.Assignments is not { } assignments
            || s.Rooms is not { } rooms || s.Busy is not { } busy || s.Settings is not { } settings)
            return "Missing sections";
        if (staff.Count > 3000 || sessions.Count > 5000 || assignments.Count > 60000 || busy.Count > 20000 || rooms.Count > 500) return "Too much data";
        var staffIds = new HashSet<string>(); var codes = new HashSet<string>();
        foreach (var p in staff)
        {
            if (p is null) return "Invalid staff";
            var id = p.Id ?? ""; var name = (p.Name ?? "").Trim(); var code = p.Code ?? "";
            if (id.Length is 0 or > 40 || !staffIds.Add(id)) return "Invalid or duplicate staff id";
            if (name.Length is 0 or > 160) return "Invalid staff name: " + id;
            if (!Regex.IsMatch(code, StateConstants.CodePattern) || !codes.Add(code)) return "Invalid or duplicate access code: " + name;
            if ((p.Title ?? "").Length > 80 || (p.Dept ?? "").Length > 120 || (p.Phone ?? "").Length > 30) return "Staff field too long: " + name;
            if (p.Factor is not { } f || f < 0.1 || f > 3) return "Load factor must be 0.1–3: " + name;
        }
        var sessionIds = new HashSet<string>();
        foreach (var x in sessions)
        {
            if (x is null) return "Invalid session";
            var id = x.Id ?? "";
            if (id.Length is 0 or > 40 || !sessionIds.Add(id)) return "Invalid or duplicate session id";
            var st = x.Start ?? ""; var en = x.End ?? "";
            if (!IsDate(x.Date ?? "") || !IsTime(st) || !IsTime(en) || string.CompareOrdinal(st, en) >= 0) return "Invalid session date/time: " + (x.Subject ?? "");
            if ((x.Subject ?? "").Length > 200 || (x.Grade ?? "").Length > 120 || (x.Place ?? "").Length > 200) return "Session field too long";
            if (x.Rooms is not { } rs) return "Session rooms missing";
            foreach (var r in rs)
                if (r is null || (r.Name ?? "").Trim().Length is 0 or > 120 || r.Proctors is not { } pc || pc < 0 || pc > 200) return "Invalid session room";
            if (x.Heads is not { } hc || hc < 0 || hc > 20 || x.Reserves is not { } rc || rc < 0 || rc > 50) return "Invalid head/reserve count";
            var prof = x.ProfessorId ?? "";
            if (prof.Length > 0 && !staffIds.Contains(prof)) return "Unknown professor";
        }
        foreach (var a in assignments)
        {
            if (a is null) return "Invalid assignment";
            if (!sessionIds.Contains(a.SessionId ?? "") || !staffIds.Contains(a.StaffId ?? "") || !StateConstants.Roles.Contains(a.Role ?? "") || (a.Id ?? "").Length is 0 or > 40)
                return "Invalid assignment";
        }
        // Subjects catalogue (optional section): name, grade, academic year/term and the professor who teaches it.
        if (s.Subjects is { } subjects)
        {
            if (subjects.Count > 3000) return "Too many subjects";
            var subjectIds = new HashSet<string>();
            foreach (var x in subjects)
            {
                if (x is null) return "Invalid subject";
                var id = x.Id ?? ""; var name = (x.Name ?? "").Trim();
                if (id.Length is 0 or > 40 || !subjectIds.Add(id)) return "Invalid or duplicate subject id";
                if (name.Length is 0 or > 200) return "Invalid subject name";
                if ((x.Code ?? "").Length > 40 || (x.Grade ?? "").Length > 120 || (x.Year ?? "").Length > 40 || (x.Term ?? "").Length > 40 || (x.Dept ?? "").Length > 120) return "Subject field too long: " + name;
                var prof = x.ProfessorId ?? "";
                if (prof.Length > 0 && !staffIds.Contains(prof)) return "Unknown professor for subject: " + name;
            }
        }
        // A subjects value kept raw by ReadTolerant is not an array.
        else if (Kept(s, "subjects") is { ValueKind: not JsonValueKind.Null }) return "Invalid subjects";
        foreach (var b in busy)
        {
            if (b is null || !staffIds.Contains(b.StaffId ?? "")) return "Invalid busy block";
            var from = b.DateFrom ?? ""; var to = b.DateTo ?? "";
            // Only the list length was ever checked, so a kept raw array (e.g. ["x"]) still counts.
            var weekly = b.Weekdays is { Count: > 0 } || Kept(b, "weekdays") is { ValueKind: JsonValueKind.Array } w && w.GetArrayLength() > 0;
            var listed = b.Dates is { Count: > 0 } || Kept(b, "dates") is { ValueKind: JsonValueKind.Array } d && d.GetArrayLength() > 0;
            if (!weekly && !listed && !IsDate(from)) return "Busy block needs a date or weekdays";
            if (from.Length > 0 && !IsDate(from) || to.Length > 0 && !IsDate(to)) return "Invalid busy date";
            var st = b.Start ?? ""; var en = b.End ?? "";
            if ((st.Length > 0 || en.Length > 0) && (!IsTime(st) || !IsTime(en) || string.CompareOrdinal(st, en) >= 0)) return "Invalid busy time";
        }
        foreach (var r in rooms)
        {
            if (r is null || (r.Name ?? "").Trim().Length is 0 or > 120) return "Invalid room";
            if (Present(r.Days) && (r.Days.ValueKind != JsonValueKind.Array || r.Days.GetArrayLength() > 7
                || r.Days.EnumerateArray().Any(x => !int.TryParse(NodeText(x), out var wd) || wd < 0 || wd > 6))) return "Invalid room days";
        }
        if (settings.MaxGap is not { } gap || gap < 0 || gap > 600) return "Invalid max gap";
        if (settings.MaxPerDay is not { } mpd || mpd < 1 || mpd > 12) return "Invalid max sessions per day";
        if ((settings.Title ?? "").Length > 200 || (settings.Faculty ?? "").Length > 200) return "Settings text too long";
        var dord = settings.DeptOrder;
        if (Present(dord) && (dord.ValueKind != JsonValueKind.Array || dord.GetArrayLength() > 50
            || dord.EnumerateArray().Any(x => x.ValueKind == JsonValueKind.Null || NodeText(x).Length > 80))) return "Invalid department order";
        // The limit is measured on the escaped JSON text (non-ASCII as \uXXXX), as the original server measured it.
        var site = settings.Site;
        if (Present(site) && (site.ValueKind != JsonValueKind.Object || JsonNode.Parse(site.GetRawText())!.ToJsonString().Length > 400000)) return "Site texts too long";
        return null;
    }

    // The raw value LeganJson.ReadTolerant kept for a modelled field that did not fit its type, if any.
    static JsonElement? Kept(JsonEntity e, string key) => e.Extra?.TryGetValue(key, out var raw) == true ? raw : null;

    static bool Present(JsonElement e) => e.ValueKind is not (JsonValueKind.Undefined or JsonValueKind.Null);

    // JsonNode.ToString() of a value: scalars as text, objects and arrays as indented JSON.
    static string NodeText(JsonElement e) => e.ValueKind is JsonValueKind.Object or JsonValueKind.Array
        ? JsonNode.Parse(e.GetRawText())!.ToString()
        : LeganJson.JsonText(e);
}
