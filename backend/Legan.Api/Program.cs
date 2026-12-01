using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Claims;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Legan.Api.Endpoints;
using static Legan.Api.Http.HttpHelpers;
using Legan.Application;
using Legan.Application.Abstractions;
using Legan.Application.Contracts;
using Legan.Domain.Users;
using Legan.Infrastructure;
using Legan.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;

// LEGAN — university exam invigilation scheduler (same stack as WEFT v13).
// The whole schedule lives in one JSON row (staff, rooms, sessions, assignments, busy blocks, settings, requests).
// The distribution engine runs in the admin browser (wwwroot/scheduler.js); the server validates and stores.

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseWebRoot("wwwroot");
builder.Services.AddLeganApplication();
builder.Services.AddLeganInfrastructure(builder.Environment.ContentRootPath);
builder.Services.AddResponseCompression(o => { o.EnableForHttps = true; });
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "legan_admin";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
    o.ExpireTimeSpan = TimeSpan.FromHours(10);
    o.SlidingExpiration = true;
    o.LoginPath = "/";
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
});
builder.Services.AddAuthorization();

var app = builder.Build();

// ---------- Pipeline ----------
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "DENY";
    h["Referrer-Policy"] = "strict-origin-when-cross-origin";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    h["Content-Security-Policy"] =
        "default-src 'self'; img-src 'self' data: blob:; script-src 'self'; " +
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    await next();
});
app.UseResponseCompression();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        var path = ctx.Context.Request.Path.Value ?? "";
        ctx.Context.Response.Headers.CacheControl = path.StartsWith("/assets/") ? "public,max-age=604800" : "no-cache";
    }
});
app.UseAuthentication();
app.UseAuthorization();

using (var scope = app.Services.CreateScope())
{
    DbInitializer.EnsureSeeded(scope.ServiceProvider.GetRequiredService<AppDb>(), scope.ServiceProvider.GetRequiredService<ISeedSource>());
}

// ---------- Helpers ----------
static JsonObject Parse(string json) => JsonNode.Parse(json)!.AsObject();
static string S(JsonNode? n) => n?.ToString() ?? "";
static bool IsDate(string s) => DateOnly.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
static bool IsTime(string s) => TimeOnly.TryParseExact(s, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
string[] Kinds = { "emergency", "leave", "teaching", "mission", "other" };

// Validates an absence request and returns a normalised JSON object, or an error.
(JsonObject? req, string? error) BuildRequest(RequestInput i, string staffId)
{
    var kind = i.Kind ?? "";
    if (!Kinds.Contains(kind)) return (null, "Invalid request type");
    // Three shapes: specific (non-consecutive) dates, weekly weekdays (optionally bounded), or a from–to range.
    var weekdays = (i.Weekdays ?? Array.Empty<int>()).Distinct().ToArray();
    var dates = (i.Dates ?? Array.Empty<string>()).Where(d => !string.IsNullOrWhiteSpace(d)).Distinct().OrderBy(d => d, StringComparer.Ordinal).ToArray();
    if (weekdays.Any(w => w < 0 || w > 6) || weekdays.Length > 7) return (null, "Invalid weekdays");
    if (dates.Length > 60 || dates.Any(d => !IsDate(d))) return (null, "Invalid dates");
    var from = i.DateFrom ?? ""; var to = string.IsNullOrWhiteSpace(i.DateTo) ? from : i.DateTo!;
    if (dates.Length > 0) { from = dates[0]; to = dates[^1]; weekdays = Array.Empty<int>(); }
    else if (weekdays.Length > 0)
    {
        if (from.Length > 0 && !IsDate(from) || to.Length > 0 && !IsDate(to) || from.Length > 0 && to.Length > 0 && string.CompareOrdinal(from, to) > 0) return (null, "Invalid dates");
    }
    else
    {
        if (!IsDate(from) || !IsDate(to) || string.CompareOrdinal(from, to) > 0) return (null, "Invalid dates");
        if (DateOnly.ParseExact(to, "yyyy-MM-dd", CultureInfo.InvariantCulture).DayNumber - DateOnly.ParseExact(from, "yyyy-MM-dd", CultureInfo.InvariantCulture).DayNumber > 120)
            return (null, "Period is too long");
    }
    var st = i.Start ?? ""; var en = i.End ?? "";
    if ((st.Length > 0 || en.Length > 0) && (!IsTime(st) || !IsTime(en) || string.CompareOrdinal(st, en) >= 0)) return (null, "Invalid time range");
    var reason = (i.Reason ?? "").Trim();
    if (reason.Length < 3 || reason.Length > 1000) return (null, "Reason is required");
    return (new JsonObject
    {
        ["staffId"] = staffId, ["kind"] = kind, ["dateFrom"] = from, ["dateTo"] = to,
        ["start"] = st, ["end"] = en, ["reason"] = reason, ["created"] = DateTime.UtcNow.ToString("O"),
        ["weekdays"] = new JsonArray(weekdays.Select(w => (JsonNode?)JsonValue.Create(w)).ToArray()),
        ["dates"] = new JsonArray(dates.Select(d => (JsonNode?)JsonValue.Create(d)).ToArray())
    }, null);
}
// Short tracking code the member keeps to follow the request (no ambiguous characters like 0/O, 1/I).
string NewTrack(JsonArray requests)
{
    const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var used = new HashSet<string>(requests.Select(r => S(r?["track"])));
    while (true)
    {
        var t = new string(Enumerable.Range(0, 8).Select(_ => alphabet[System.Security.Cryptography.RandomNumberGenerator.GetInt32(alphabet.Length)]).ToArray());
        if (used.Add(t)) return t;
    }
}
int NextSerial(JsonArray requests) => requests.Select(r => int.TryParse(S(r?["serial"]), out var n) ? n : 0).DefaultIfEmpty(0).Max() + 1;

var gate = app.Services.GetRequiredService<IWriteGate>(); // serialises every write to the single state row

app.MapPublicEndpoints();

app.MapAdminAuthEndpoints();

app.MapAdminStateEndpoints();

// ---------- Admin: absence requests ----------
app.MapGet("/api/admin/requests/pending", async (AppDb db) =>
{
    var reqs = Parse((await db.State.FindAsync(1))!.Json)["requests"]!.AsArray();
    return Results.Json(new { pending = reqs.Count(r => S(r?["status"]) == "pending"), latest = S(reqs.FirstOrDefault()?["id"]) });
}).RequireAuthorization();

// The dean / coordinator records an absence directly (e.g. an accident). It is approved immediately and signed by them.
app.MapPost("/api/admin/requests", async (HttpContext c, AppDb db, AdminRequestInput input) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    await gate.WaitAsync();
    try
    {
        var row = (await db.State.FindAsync(1))!;
        var state = Parse(row.Json);
        if (!state["staff"]!.AsArray().Any(p => S(p?["id"]) == input.StaffId)) return Results.BadRequest(new { error = "Unknown staff member", code = "invalid" });
        var (req, error) = BuildRequest(new RequestInput(null, input.Kind, input.DateFrom, input.DateTo, input.Start, input.End, input.Reason, input.Weekdays, input.Dates), input.StaffId ?? "");
        if (req == null) return Results.BadRequest(new { error, code = "invalid" });
        var requests = state["requests"]!.AsArray();
        var serial = NextSerial(requests);
        req["id"] = "RQ-" + serial.ToString("D4"); req["serial"] = serial; req["status"] = "approved"; req["by"] = "admin"; req["track"] = NewTrack(requests);
        req["createdBy"] = UserName(c); req["decidedBy"] = UserName(c); req["decidedAt"] = DateTime.UtcNow.ToString("O");
        req["decisionNote"] = (input.Note ?? "").Trim() is { Length: > 0 } n ? n[..Math.Min(n.Length, 500)] : "";
        requests.Insert(0, req);
        row.Json = state.ToJsonString();
        await db.SaveChangesAsync();
        return Results.Ok(new { id = S(req["id"]) });
    }
    finally { gate.Release(); }
}).RequireAuthorization();

app.MapPatch("/api/admin/requests/{id}", async (HttpContext c, AppDb db, string id, DecisionInput input) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    if (input.Status is not ("approved" or "rejected" or "pending")) return Results.BadRequest(new { error = "Invalid decision", code = "invalid" });
    if (input.Status == "rejected" && string.IsNullOrWhiteSpace(input.Note)) return Results.BadRequest(new { error = "A note is required when rejecting", code = "note" });
    await gate.WaitAsync();
    try
    {
        var row = (await db.State.FindAsync(1))!;
        var state = Parse(row.Json);
        var req = state["requests"]!.AsArray().OfType<JsonObject>().FirstOrDefault(r => S(r["id"]) == id);
        if (req == null) return Results.NotFound();
        req["status"] = input.Status;
        req["decidedBy"] = input.Status == "pending" ? "" : UserName(c);
        req["decidedAt"] = input.Status == "pending" ? "" : DateTime.UtcNow.ToString("O");
        req["decisionNote"] = (input.Note ?? "").Trim() is { Length: > 0 } n ? n[..Math.Min(n.Length, 500)] : "";
        var who = state["staff"]!.AsArray().FirstOrDefault(p => S(p?["id"]) == S(req["staffId"]));
        await Audit(db, c, "request", $"{(input.Status == "approved" ? "موافقة على" : input.Status == "rejected" ? "رفض" : "إعادة للمراجعة")} طلب {id} — {S(who?["name"])}");
        row.Json = state.ToJsonString();
        await db.SaveChangesAsync();
        return Results.Ok(new { ok = true });
    }
    finally { gate.Release(); }
}).RequireAuthorization();

// ---------- Archive of approved schedules (row 2) & audit log (row 3) ----------
// Each lives in its own row so the live schedule stays small. The archive starts with the original manual
// schedule from seed.json so the first fairness comparison ("before / after") works out of the box.
async Task<JsonObject> LoadStore(AppDb db, int id)
{
    var row = await db.State.FindAsync(id);
    if (row == null)
    {
        var items = new JsonArray();
        if (id == 2) items.Add(BaselineFromSeed());
        row = new StateRow { Id = id, Json = new JsonObject { ["items"] = items }.ToJsonString() };
        db.State.Add(row);
        await db.SaveChangesAsync();
    }
    return Parse(row.Json);
}
async Task StoreSave(AppDb db, int id, JsonObject store) => (await db.State.FindAsync(id))!.Json = store.ToJsonString();

JsonObject Snapshot(JsonObject state, string name, string note, string by)
{
    var staff = state["staff"]!.AsArray().OfType<JsonObject>().GroupBy(p => S(p["id"])).ToDictionary(g => g.Key, g => g.First());
    var sessions = new JsonArray(state["sessions"]!.AsArray().OfType<JsonObject>().Select(x => (JsonNode?)new JsonObject
    {
        ["id"] = S(x["id"]), ["date"] = S(x["date"]), ["start"] = S(x["start"]), ["end"] = S(x["end"]),
        ["subject"] = S(x["subject"]), ["grade"] = S(x["grade"]), ["place"] = S(x["place"])
    }).ToArray());
    var asg = new JsonArray(state["assignments"]!.AsArray().OfType<JsonObject>().Select(a =>
    {
        staff.TryGetValue(S(a["staffId"]), out var p);
        return (JsonNode?)new JsonObject
        {
            ["sessionId"] = S(a["sessionId"]), ["staffId"] = S(a["staffId"]), ["name"] = S(p?["name"]), ["title"] = S(p?["title"]),
            ["dept"] = S(p?["dept"]), ["role"] = S(a["role"]), ["room"] = S(a["room"]), ["cls"] = S(a["cls"])
        };
    }).ToArray());
    return new JsonObject
    {
        ["id"] = "AR-" + Guid.NewGuid().ToString("N")[..8], ["name"] = name, ["note"] = note, ["at"] = DateTime.UtcNow.ToString("O"), ["by"] = by,
        ["title"] = S(state["settings"]?["title"]), ["faculty"] = S(state["settings"]?["faculty"]), ["sessions"] = sessions, ["assignments"] = asg
    };
}
JsonObject BaselineFromSeed()
{
    var seed = Parse(File.ReadAllText(Path.Combine(app.Environment.ContentRootPath, "seed.json")));
    var snap = Snapshot(seed, "الجدول اليدوي الأصلي (شيت Excel)", "التوزيع اليدوي قبل المنظومة — مرجع للمقارنة", "النظام");
    snap["baseline"] = true;
    return snap;
}
JsonObject Summary(JsonNode? x) => new()
{
    ["id"] = S(x?["id"]), ["name"] = S(x?["name"]), ["note"] = S(x?["note"]), ["at"] = S(x?["at"]), ["by"] = S(x?["by"]),
    ["title"] = S(x?["title"]), ["faculty"] = S(x?["faculty"]), ["baseline"] = x?["baseline"]?.GetValue<bool>() ?? false,
    ["sessions"] = x?["sessions"]?.AsArray().Count ?? 0, ["assignments"] = x?["assignments"]?.AsArray().Count ?? 0
};

// One audit entry per save: who, when, why (note) and exactly which assignments were added / removed.
async Task Audit(AppDb db, HttpContext c, string kind, string note, JsonArray? added = null, JsonArray? removed = null)
{
    var store = await LoadStore(db, 3);
    var items = store["items"]!.AsArray();
    items.Insert(0, new JsonObject
    {
        ["id"] = "LG-" + Guid.NewGuid().ToString("N")[..10], ["at"] = DateTime.UtcNow.ToString("O"), ["by"] = UserName(c), ["kind"] = kind, ["note"] = note,
        ["addedCount"] = added?.Count ?? 0, ["removedCount"] = removed?.Count ?? 0, ["added"] = added ?? new JsonArray(), ["removed"] = removed ?? new JsonArray()
    });
    // Keep the log bounded: at most 400 entries and about 60k assignment rows in total.
    var rows = 0; var keep = 0;
    foreach (var e in items) { rows += e?["added"]?.AsArray().Count ?? 0; rows += e?["removed"]?.AsArray().Count ?? 0; keep++; if (keep >= 400 || rows > 60000) break; }
    while (items.Count > keep) items.RemoveAt(items.Count - 1);
    await StoreSave(db, 3, store);
}
app.MapGet("/api/admin/archive", async (AppDb db) =>
{
    var store = await LoadStore(db, 2);
    return Results.Json(new { items = new JsonArray(store["items"]!.AsArray().Select(x => (JsonNode?)Summary(x)).ToArray()) });
}).RequireAuthorization();

app.MapGet("/api/admin/archive/{id}", async (AppDb db, string id) =>
{
    var store = await LoadStore(db, 2);
    var item = store["items"]!.AsArray().FirstOrDefault(x => S(x?["id"]) == id);
    return item == null ? Results.NotFound() : Results.Json(item);
}).RequireAuthorization();

app.MapPost("/api/admin/archive", async (HttpContext c, AppDb db, ArchiveInput input) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    var name = (input.Name ?? "").Trim(); var note = (input.Note ?? "").Trim();
    if (name.Length is 0 or > 150 || note.Length > 500) return Results.BadRequest(new { error = "Invalid name", code = "invalid" });
    await gate.WaitAsync();
    try
    {
        var state = Parse((await db.State.FindAsync(1))!.Json);
        if (state["assignments"]!.AsArray().Count == 0) return Results.BadRequest(new { error = "Nothing to archive", code = "empty" });
        var store = await LoadStore(db, 2);
        var items = store["items"]!.AsArray();
        var snap = Snapshot(state, name, note, UserName(c));
        items.Insert(0, snap);
        // At most 40 snapshots; the oldest non-baseline ones go first.
        while (items.Count > 40) { var drop = items.LastOrDefault(x => !(x?["baseline"]?.GetValue<bool>() ?? false)) ?? items[^1]; items.Remove(drop); }
        await StoreSave(db, 2, store);
        await Audit(db, c, "archive", "اعتماد وأرشفة الجدول: " + name);
        await db.SaveChangesAsync();
        return Results.Ok(Summary(snap));
    }
    finally { gate.Release(); }
}).RequireAuthorization();

app.MapDelete("/api/admin/archive/{id}", async (HttpContext c, AppDb db, string id) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    if (!c.User.IsInRole("dean")) return Results.StatusCode(403);
    await gate.WaitAsync();
    try
    {
        var store = await LoadStore(db, 2);
        var items = store["items"]!.AsArray();
        var item = items.FirstOrDefault(x => S(x?["id"]) == id);
        if (item == null) return Results.NotFound();
        items.Remove(item);
        await StoreSave(db, 2, store);
        await Audit(db, c, "archive", "حذف نسخة من الأرشيف: " + S(item["name"]));
        await db.SaveChangesAsync();
        return Results.Ok(new { ok = true });
    }
    finally { gate.Release(); }
}).RequireAuthorization();

app.MapGet("/api/admin/audit", async (AppDb db, int? skip, int? take) =>
{
    var items = (await LoadStore(db, 3))["items"]!.AsArray();
    var s0 = Math.Max(0, skip ?? 0); var t0 = Math.Clamp(take ?? 50, 1, 200);
    return Results.Json(new { total = items.Count, items = new JsonArray(items.Skip(s0).Take(t0).Select(x => x?.DeepClone()).ToArray()) });
}).RequireAuthorization();

app.Run();

// ---------- Types ----------
public partial class Program;
