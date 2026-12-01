using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Claims;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;

// LEGAN — university exam invigilation scheduler (same stack as WEFT v13).
// The whole schedule lives in one JSON row (staff, rooms, sessions, assignments, busy blocks, settings, requests).
// The distribution engine runs in the admin browser (wwwroot/scheduler.js); the server validates and stores.

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseWebRoot("wwwroot");
builder.Services.AddDbContext<AppDb>((sp, o) => o.UseSqlite(sp.GetRequiredService<IConfiguration>().GetConnectionString("Legan") ?? "Data Source=legan.db"));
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
    var db = scope.ServiceProvider.GetRequiredService<AppDb>();
    db.Database.EnsureCreated();
    if (!db.State.Any())
        db.State.Add(new StateRow { Id = 1, Json = File.ReadAllText(Path.Combine(app.Environment.ContentRootPath, "seed.json")) });
    db.SaveChanges();
}

// ---------- Helpers ----------
static JsonObject Parse(string json) => JsonNode.Parse(json)!.AsObject();
static string S(JsonNode? n) => n?.ToString() ?? "";
static bool IsLocal(HttpContext c) => c.Connection.RemoteIpAddress is { } ip && System.Net.IPAddress.IsLoopback(ip);
static bool SameOrigin(HttpContext c)
{
    var origin = c.Request.Headers.Origin.ToString();
    if (string.IsNullOrEmpty(origin)) return true;
    return Uri.TryCreate(origin, UriKind.Absolute, out var u)
        && string.Equals(u.Host, c.Request.Host.Host, StringComparison.OrdinalIgnoreCase)
        && u.Port == (c.Request.Host.Port ?? (u.Scheme == "https" ? 443 : 80));
}
static bool IsDate(string s) => DateOnly.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
static bool IsTime(string s) => TimeOnly.TryParseExact(s, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
static string Today() => TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow, OperatingSystem.IsWindows() ? "Egypt Standard Time" : "Africa/Cairo").ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
static string UserName(HttpContext c) => c.User.FindFirst("display")?.Value ?? c.User.Identity?.Name ?? "";
string[] Kinds = { "emergency", "leave", "teaching", "mission", "other" };
string[] Roles = { "head", "proctor", "reserve" };
string[] UserRoles = { "dean", "coordinator" };

// Validates the editable part of the state. Returns an error message, or null when everything is fine.
string? ValidateState(JsonObject s)
{
    if (s["staff"] is not JsonArray staff || s["sessions"] is not JsonArray sessions || s["assignments"] is not JsonArray assignments
        || s["rooms"] is not JsonArray rooms || s["busy"] is not JsonArray busy || s["settings"] is not JsonObject settings)
        return "Missing sections";
    if (staff.Count > 3000 || sessions.Count > 5000 || assignments.Count > 60000 || busy.Count > 20000 || rooms.Count > 500) return "Too much data";
    var staffIds = new HashSet<string>(); var codes = new HashSet<string>();
    foreach (var n in staff)
    {
        if (n is not JsonObject p) return "Invalid staff";
        var id = S(p["id"]); var name = S(p["name"]).Trim(); var code = S(p["code"]);
        if (id.Length is 0 or > 40 || !staffIds.Add(id)) return "Invalid or duplicate staff id";
        if (name.Length is 0 or > 160) return "Invalid staff name: " + id;
        if (!Regex.IsMatch(code, @"^\d{6}$") || !codes.Add(code)) return "Invalid or duplicate access code: " + name;
        if (S(p["title"]).Length > 80 || S(p["dept"]).Length > 120 || S(p["phone"]).Length > 30) return "Staff field too long: " + name;
        if (!double.TryParse(S(p["factor"]), NumberStyles.Float, CultureInfo.InvariantCulture, out var f) || f < 0.1 || f > 3) return "Load factor must be 0.1–3: " + name;
    }
    var sessionIds = new HashSet<string>();
    foreach (var n in sessions)
    {
        if (n is not JsonObject x) return "Invalid session";
        var id = S(x["id"]);
        if (id.Length is 0 or > 40 || !sessionIds.Add(id)) return "Invalid or duplicate session id";
        var st = S(x["start"]); var en = S(x["end"]);
        if (!IsDate(S(x["date"])) || !IsTime(st) || !IsTime(en) || string.CompareOrdinal(st, en) >= 0) return "Invalid session date/time: " + S(x["subject"]);
        if (S(x["subject"]).Length > 200 || S(x["grade"]).Length > 120 || S(x["place"]).Length > 200) return "Session field too long";
        if (x["rooms"] is not JsonArray rs) return "Session rooms missing";
        foreach (var r in rs)
            if (r is not JsonObject ro || S(ro["name"]).Trim().Length is 0 or > 120 || !int.TryParse(S(ro["proctors"]), out var pc) || pc < 0 || pc > 200) return "Invalid session room";
        if (!int.TryParse(S(x["heads"]), out var hc) || hc < 0 || hc > 20 || !int.TryParse(S(x["reserves"]), out var rc) || rc < 0 || rc > 50) return "Invalid head/reserve count";
        var prof = S(x["professorId"]);
        if (prof.Length > 0 && !staffIds.Contains(prof)) return "Unknown professor";
    }
    foreach (var n in assignments)
    {
        if (n is not JsonObject a) return "Invalid assignment";
        if (!sessionIds.Contains(S(a["sessionId"])) || !staffIds.Contains(S(a["staffId"])) || !Roles.Contains(S(a["role"])) || S(a["id"]).Length is 0 or > 40)
            return "Invalid assignment";
    }
    // Subjects catalogue (optional section): name, grade, academic year/term and the professor who teaches it.
    if (s["subjects"] is JsonArray subjects)
    {
        if (subjects.Count > 3000) return "Too many subjects";
        var subjectIds = new HashSet<string>();
        foreach (var n in subjects)
        {
            if (n is not JsonObject x) return "Invalid subject";
            var id = S(x["id"]); var name = S(x["name"]).Trim();
            if (id.Length is 0 or > 40 || !subjectIds.Add(id)) return "Invalid or duplicate subject id";
            if (name.Length is 0 or > 200) return "Invalid subject name";
            if (S(x["code"]).Length > 40 || S(x["grade"]).Length > 120 || S(x["year"]).Length > 40 || S(x["term"]).Length > 40 || S(x["dept"]).Length > 120) return "Subject field too long: " + name;
            var prof = S(x["professorId"]);
            if (prof.Length > 0 && !staffIds.Contains(prof)) return "Unknown professor for subject: " + name;
        }
    }
    else if (s["subjects"] != null) return "Invalid subjects";
    foreach (var n in busy)
    {
        if (n is not JsonObject b || !staffIds.Contains(S(b["staffId"]))) return "Invalid busy block";
        var from = S(b["dateFrom"]); var to = S(b["dateTo"]);
        var weekly = b["weekdays"] is JsonArray w && w.Count > 0;
        var listed = b["dates"] is JsonArray dl && dl.Count > 0;
        if (!weekly && !listed && !IsDate(from)) return "Busy block needs a date or weekdays";
        if (from.Length > 0 && !IsDate(from) || to.Length > 0 && !IsDate(to)) return "Invalid busy date";
        var st = S(b["start"]); var en = S(b["end"]);
        if ((st.Length > 0 || en.Length > 0) && (!IsTime(st) || !IsTime(en) || string.CompareOrdinal(st, en) >= 0)) return "Invalid busy time";
    }
    foreach (var r in rooms)
    {
        if (r is not JsonObject ro || S(ro["name"]).Trim().Length is 0 or > 120) return "Invalid room";
        if (ro["days"] is JsonNode rd && (rd is not JsonArray rda || rda.Count > 7 || rda.Any(x => !int.TryParse(S(x), out var wd) || wd < 0 || wd > 6))) return "Invalid room days";
    }
    if (!int.TryParse(S(settings["maxGap"]), out var gap) || gap < 0 || gap > 600) return "Invalid max gap";
    if (!int.TryParse(S(settings["maxPerDay"]), out var mpd) || mpd < 1 || mpd > 12) return "Invalid max sessions per day";
    if (S(settings["title"]).Length > 200 || S(settings["faculty"]).Length > 200) return "Settings text too long";
    if (settings["deptOrder"] is JsonNode dord && (dord is not JsonArray da || da.Count > 50 || da.Any(x => x is null || S(x).Length > 80))) return "Invalid department order";
    if (settings["site"] is JsonNode site && (site is not JsonObject || site.ToJsonString().Length > 400000)) return "Site texts too long";
    return null;
}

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

var loginFailures = new ConcurrentDictionary<string, (int Count, DateTime Until)>();
var codeFailures = new ConcurrentDictionary<string, (int Count, DateTime Until)>();
bool Locked(ConcurrentDictionary<string, (int Count, DateTime Until)> d, string ip, int max) => d.TryGetValue(ip, out var f) && f.Count >= max && f.Until > DateTime.UtcNow;
void Fail(ConcurrentDictionary<string, (int Count, DateTime Until)> d, string ip) =>
    d.AddOrUpdate(ip, (1, DateTime.UtcNow.AddMinutes(10)), (_, old) => (old.Until > DateTime.UtcNow ? old.Count + 1 : 1, DateTime.UtcNow.AddMinutes(10)));
string Ip(HttpContext c) => c.Connection.RemoteIpAddress?.ToString() ?? "unknown";
var gate = new SemaphoreSlim(1, 1); // serialises every write to the single state row

JsonObject? FindStaffByCode(JsonObject state, string? code)
{
    if (code == null || !Regex.IsMatch(code, @"^\d{6}$")) return null;
    return state["staff"]!.AsArray().OfType<JsonObject>().FirstOrDefault(p => S(p["code"]) == code && S(p["active"]) != "false");
}
JsonObject PublicRequest(JsonNode r) => new()
{
    ["id"] = S(r["id"]), ["kind"] = S(r["kind"]), ["dateFrom"] = S(r["dateFrom"]), ["dateTo"] = S(r["dateTo"]),
    ["start"] = S(r["start"]), ["end"] = S(r["end"]), ["reason"] = S(r["reason"]), ["status"] = S(r["status"]),
    ["decisionNote"] = S(r["decisionNote"]), ["created"] = S(r["created"]),
    ["weekdays"] = r["weekdays"]?.DeepClone() ?? new JsonArray(), ["dates"] = r["dates"]?.DeepClone() ?? new JsonArray(),
    ["track"] = S(r["track"]), ["decidedAt"] = S(r["decidedAt"])
};

// ---------- Public API ----------
app.MapGet("/api/public/schedule", async (AppDb db) =>
{
    var state = Parse((await db.State.FindAsync(1))!.Json);
    var settings = state["settings"]!.AsObject();
    var showNames = S(settings["publicNames"]) != "false";
    var staff = state["staff"]!.AsArray().OfType<JsonObject>().ToDictionary(p => S(p["id"]), p => p);
    var sessions = new JsonArray();
    foreach (var x in state["sessions"]!.AsArray().OfType<JsonObject>())
    {
        var prof = staff.GetValueOrDefault(S(x["professorId"]));
        sessions.Add(new JsonObject
        {
            ["id"] = S(x["id"]), ["date"] = S(x["date"]), ["start"] = S(x["start"]), ["end"] = S(x["end"]),
            ["grade"] = S(x["grade"]), ["subject"] = S(x["subject"]), ["place"] = S(x["place"]),
            ["professor"] = prof == null ? "" : S(prof["name"]), ["rooms"] = x["rooms"]!.DeepClone()
        });
    }
    var assignments = new JsonArray();
    if (showNames)
        foreach (var a in state["assignments"]!.AsArray().OfType<JsonObject>())
        {
            var p = staff.GetValueOrDefault(S(a["staffId"]));
            if (p == null) continue;
            assignments.Add(new JsonObject { ["sessionId"] = S(a["sessionId"]), ["role"] = S(a["role"]), ["room"] = a["room"]?.DeepClone(), ["cls"] = a["cls"]?.DeepClone(), ["name"] = S(p["name"]), ["title"] = S(p["title"]) });
        }
    return Results.Json(new JsonObject
    {
        ["settings"] = new JsonObject { ["title"] = S(settings["title"]), ["faculty"] = S(settings["faculty"]), ["publicNames"] = showNames, ["site"] = settings["site"]?.DeepClone() ?? new JsonObject(), ["deptOrder"] = settings["deptOrder"] is JsonArray dOrd ? dOrd.DeepClone() : new JsonArray() },
        ["sessions"] = sessions, ["assignments"] = assignments
    });
});

app.MapPost("/api/public/me", async (HttpContext c, AppDb db, CodeInput input) =>
{
    var ip = Ip(c);
    if (Locked(codeFailures, ip, 10)) return Results.Json(new { error = "Too many attempts", code = "locked" }, statusCode: 429);
    var state = Parse((await db.State.FindAsync(1))!.Json);
    var me = FindStaffByCode(state, input.Code);
    if (me == null) { Fail(codeFailures, ip); return Results.Json(new { error = "Unknown code", code = "badcode" }, statusCode: 404); }
    var id = S(me["id"]);
    var mine = new JsonArray();
    var all = state["assignments"]!.AsArray().OfType<JsonObject>().ToList();
    var names = state["staff"]!.AsArray().OfType<JsonObject>().ToDictionary(p => S(p["id"]), p => S(p["name"]));
    var mySessions = new HashSet<string>();
    foreach (var a in all.Where(a => S(a["staffId"]) == id))
    {
        mine.Add(new JsonObject { ["sessionId"] = S(a["sessionId"]), ["role"] = S(a["role"]), ["room"] = a["room"]?.DeepClone(), ["cls"] = a["cls"]?.DeepClone() });
        mySessions.Add(S(a["sessionId"]));
    }
    // Everyone else assigned to the same exams (head, room colleagues, reserves) so the member sees the full committee.
    var team = new JsonArray();
    foreach (var a in all.Where(a => mySessions.Contains(S(a["sessionId"]))))
        team.Add(new JsonObject { ["sessionId"] = S(a["sessionId"]), ["role"] = S(a["role"]), ["room"] = a["room"]?.DeepClone(), ["cls"] = a["cls"]?.DeepClone(), ["name"] = names.GetValueOrDefault(S(a["staffId"]), ""), ["me"] = S(a["staffId"]) == id });
    var reqs = new JsonArray();
    foreach (var r in state["requests"]!.AsArray().OfType<JsonObject>().Where(r => S(r["staffId"]) == id)) reqs.Add(PublicRequest(r));
    return Results.Json(new JsonObject
    {
        ["staff"] = new JsonObject { ["name"] = S(me["name"]), ["title"] = S(me["title"]) },
        ["assignments"] = mine, ["team"] = team, ["requests"] = reqs, ["today"] = Today()
    });
});

// Follow a request with its tracking code (no login needed). Returns only that request, with the member's first name.
app.MapPost("/api/public/track", async (HttpContext c, AppDb db, CodeInput input) =>
{
    var ip = Ip(c);
    if (Locked(codeFailures, ip, 10)) return Results.Json(new { error = "Too many attempts", code = "locked" }, statusCode: 429);
    var t = (input.Code ?? "").Trim().ToUpperInvariant();
    var state = Parse((await db.State.FindAsync(1))!.Json);
    var req = Regex.IsMatch(t, "^[A-Z0-9]{8}$") ? state["requests"]!.AsArray().OfType<JsonObject>().FirstOrDefault(r => S(r["track"]) == t) : null;
    if (req == null) { Fail(codeFailures, ip); return Results.Json(new { error = "Unknown tracking code", code = "badtrack" }, statusCode: 404); }
    var staffName = state["staff"]!.AsArray().OfType<JsonObject>().Where(p => S(p["id"]) == S(req["staffId"])).Select(p => S(p["name"])).FirstOrDefault() ?? "";
    var result = PublicRequest(req);
    result["staffName"] = staffName.Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "";
    return Results.Json(result);
});

app.MapPost("/api/public/requests", async (HttpContext c, AppDb db, RequestInput input) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    var ip = Ip(c);
    if (Locked(codeFailures, ip, 10)) return Results.Json(new { error = "Too many attempts", code = "locked" }, statusCode: 429);
    await gate.WaitAsync();
    try
    {
        var row = (await db.State.FindAsync(1))!;
        var state = Parse(row.Json);
        var me = FindStaffByCode(state, input.Code);
        if (me == null) { Fail(codeFailures, ip); return Results.Json(new { error = "Unknown code", code = "badcode" }, statusCode: 404); }
        var requests = state["requests"]!.AsArray();
        var myPending = requests.Count(r => S(r?["staffId"]) == S(me["id"]) && S(r?["status"]) == "pending");
        if (myPending >= 10) return Results.Json(new { error = "Too many pending requests", code = "toomany" }, statusCode: 429);
        var (req, error) = BuildRequest(input, S(me["id"]));
        if (req == null) return Results.BadRequest(new { error, code = "invalid" });
        var serial = NextSerial(requests);
        req["id"] = "RQ-" + serial.ToString("D4"); req["serial"] = serial; req["status"] = "pending"; req["by"] = "staff"; req["track"] = NewTrack(requests);
        requests.Insert(0, req);
        row.Json = state.ToJsonString();
        await db.SaveChangesAsync();
        return Results.Ok(new { id = S(req["id"]), track = S(req["track"]) });
    }
    finally { gate.Release(); }
});

// ---------- Admin: session & users ----------
app.MapGet("/api/admin/session", (HttpContext c) => Results.Json(new
{
    authenticated = c.User.Identity?.IsAuthenticated == true,
    username = c.User.Identity?.Name, name = UserName(c), role = c.User.FindFirst(ClaimTypes.Role)?.Value
}));

app.MapGet("/api/admin/needs-setup", async (HttpContext c, AppDb db) =>
    Results.Json(new { needed = !await db.Users.AnyAsync(), requiresToken = !IsLocal(c) }));

app.MapPost("/api/admin/setup", async (HttpContext c, AppDb db, UserInput u) =>
{
    var token = Environment.GetEnvironmentVariable("LEGAN_SETUP_TOKEN");
    var remoteOk = !string.IsNullOrEmpty(token) && c.Request.Headers["X-Setup-Token"].ToString() == token;
    if (!SameOrigin(c) || !(IsLocal(c) || remoteOk)) return Results.StatusCode(403);
    if (await db.Users.AnyAsync()) return Results.Conflict(new { error = "Already configured", code = "configured" });
    var username = (u.Username ?? "").Trim().ToLowerInvariant();
    if (!Regex.IsMatch(username, @"^[a-z0-9._-]{3,32}$")) return Results.BadRequest(new { error = "Invalid username", code = "username" });
    if (u.Password == null || u.Password.Length < 10) return Results.BadRequest(new { error = "Password must have 10+ characters", code = "weak" });
    db.Users.Add(new AdminUser { Username = username, Name = (u.Name ?? "").Trim() is { Length: > 0 } nm ? nm[..Math.Min(nm.Length, 80)] : "العميد", Role = "dean", Hash = PasswordUtil.Hash(u.Password) });
    await db.SaveChangesAsync();
    return Results.Ok(new { ok = true });
});

app.MapPost("/api/admin/login", async (HttpContext c, AppDb db, Credentials cred) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    var ip = Ip(c);
    if (Locked(loginFailures, ip, 5)) return Results.Json(new { error = "Too many attempts. Try again later.", code = "locked" }, statusCode: 429);
    var username = (cred.Username ?? "").Trim().ToLowerInvariant();
    var user = await db.Users.FirstOrDefaultAsync(x => x.Username == username);
    if (user == null || cred.Password == null || !PasswordUtil.Verify(cred.Password, user.Hash))
    {
        Fail(loginFailures, ip);
        return Results.Json(new { error = "Wrong username or password", code = "badpass" }, statusCode: 401);
    }
    loginFailures.TryRemove(ip, out _);
    var claims = new[] { new Claim(ClaimTypes.Name, user.Username), new Claim(ClaimTypes.Role, user.Role), new Claim("display", user.Name) };
    await c.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)));
    return Results.Ok(new { ok = true });
});

app.MapPost("/api/admin/logout", async (HttpContext c) => { await c.SignOutAsync(); return Results.Ok(); }).RequireAuthorization();

app.MapPost("/api/admin/password", async (HttpContext c, AppDb db, PasswordChange input) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    var user = await db.Users.FirstOrDefaultAsync(x => x.Username == c.User.Identity!.Name);
    if (user == null || input.Current == null || !PasswordUtil.Verify(input.Current, user.Hash)) return Results.Json(new { error = "Wrong password", code = "badpass" }, statusCode: 400);
    if (input.Next == null || input.Next.Length < 10) return Results.BadRequest(new { error = "Password must have 10+ characters", code = "weak" });
    user.Hash = PasswordUtil.Hash(input.Next);
    await db.SaveChangesAsync();
    return Results.Ok(new { ok = true });
}).RequireAuthorization();

app.MapGet("/api/admin/users", async (AppDb db) =>
    Results.Json(await db.Users.OrderBy(u => u.Id).Select(u => new { u.Id, u.Username, u.Name, u.Role }).ToListAsync())).RequireAuthorization();

app.MapPost("/api/admin/users", async (HttpContext c, AppDb db, UserInput u) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    if (!c.User.IsInRole("dean")) return Results.StatusCode(403);
    var username = (u.Username ?? "").Trim().ToLowerInvariant();
    var name = (u.Name ?? "").Trim();
    if (!Regex.IsMatch(username, @"^[a-z0-9._-]{3,32}$")) return Results.BadRequest(new { error = "Invalid username", code = "username" });
    if (name.Length is 0 or > 80) return Results.BadRequest(new { error = "Name is required", code = "name" });
    if (!UserRoles.Contains(u.Role ?? "")) return Results.BadRequest(new { error = "Invalid role", code = "role" });
    if (u.Password == null || u.Password.Length < 10) return Results.BadRequest(new { error = "Password must have 10+ characters", code = "weak" });
    if (await db.Users.AnyAsync(x => x.Username == username)) return Results.Conflict(new { error = "Username exists", code = "exists" });
    db.Users.Add(new AdminUser { Username = username, Name = name, Role = u.Role!, Hash = PasswordUtil.Hash(u.Password) });
    await db.SaveChangesAsync();
    return Results.Ok(new { ok = true });
}).RequireAuthorization();

app.MapDelete("/api/admin/users/{id:int}", async (HttpContext c, AppDb db, int id) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    if (!c.User.IsInRole("dean")) return Results.StatusCode(403);
    var user = await db.Users.FindAsync(id);
    if (user == null) return Results.NotFound();
    if (user.Username == c.User.Identity!.Name) return Results.BadRequest(new { error = "You cannot delete yourself", code = "self" });
    if (user.Role == "dean" && await db.Users.CountAsync(x => x.Role == "dean") <= 1) return Results.BadRequest(new { error = "At least one dean is required", code = "lastdean" });
    db.Users.Remove(user);
    await db.SaveChangesAsync();
    return Results.Ok(new { ok = true });
}).RequireAuthorization();

// ---------- Admin: schedule state ----------
app.MapGet("/api/admin/state", async (AppDb db) => Results.Json(Parse((await db.State.FindAsync(1))!.Json))).RequireAuthorization();

app.MapPut("/api/admin/state", async (HttpContext c, AppDb db, JsonObject incoming) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    var problem = ValidateState(incoming);
    if (problem != null) return Results.BadRequest(new { error = problem, code = "invalid" });
    await gate.WaitAsync();
    try
    {
        var row = (await db.State.FindAsync(1))!;
        var state = Parse(row.Json);
        int.TryParse(S(state["rev"]), out var rev);
        // Optimistic concurrency: two people editing at once must not overwrite each other silently.
        if (S(incoming["rev"]) != rev.ToString(CultureInfo.InvariantCulture))
            return Results.Json(new { error = "The schedule was changed by someone else. Reload and try again.", code = "conflict", rev }, statusCode: 409);
        var before = state.DeepClone().AsObject();
        foreach (var key in new[] { "settings", "staff", "rooms", "sessions", "assignments", "busy" })
            state[key] = incoming[key]!.DeepClone();
        if (incoming["subjects"] is JsonArray subj) state["subjects"] = subj.DeepClone();
        var note = S(incoming["note"]).Trim();
        await AuditDiff(db, c, before, state, note.Length > 200 ? note[..200] : note);
        state["rev"] = rev + 1;
        state["updatedBy"] = UserName(c);
        state["updatedAt"] = DateTime.UtcNow.ToString("O");
        row.Json = state.ToJsonString();
        await db.SaveChangesAsync();
        return Results.Ok(new { rev = rev + 1 });
    }
    finally { gate.Release(); }
}).RequireAuthorization();

// ---------- Admin: reset / start over ----------
// assignments: remove every assignment (exams stay) · schedule: exams + assignments · all: + requests, busy blocks, rooms
// fresh: + staff (empty system; settings and admin accounts stay) · seed: restore the original sample data from seed.json.
app.MapPost("/api/admin/reset", async (HttpContext c, AppDb db, ResetInput input) =>
{
    if (!SameOrigin(c)) return Results.StatusCode(403);
    var scope = input.Scope ?? "";
    if (scope is not ("assignments" or "schedule" or "all" or "fresh" or "seed")) return Results.BadRequest(new { error = "Invalid scope", code = "invalid" });
    if (scope is "all" or "fresh" or "seed" && !c.User.IsInRole("dean")) return Results.StatusCode(403);
    await gate.WaitAsync();
    try
    {
        var row = (await db.State.FindAsync(1))!;
        var state = Parse(row.Json);
        int.TryParse(S(state["rev"]), out var rev);
        if (scope == "seed")
        {
            var seed = Parse(File.ReadAllText(Path.Combine(app.Environment.ContentRootPath, "seed.json")));
            seed["settings"] = state["settings"]!.DeepClone();
            state = seed;
        }
        else
        {
            state["assignments"] = new JsonArray();
            if (scope is "schedule" or "all" or "fresh") state["sessions"] = new JsonArray();
            if (scope is "all" or "fresh") { state["requests"] = new JsonArray(); state["busy"] = new JsonArray(); state["rooms"] = new JsonArray(); }
            if (scope == "fresh") { state["staff"] = new JsonArray(); state["subjects"] = new JsonArray(); }
        }
        await Audit(db, c, "reset", scope switch { "assignments" => "مسح كل التكليفات", "schedule" => "مسح الجدول (الامتحانات والتكليفات)", "all" => "بدء موسم جديد", "fresh" => "نظام فارغ تمامًا", _ => "استرجاع البيانات الأصلية" });
        state["rev"] = rev + 1;
        state["updatedBy"] = UserName(c);
        state["updatedAt"] = DateTime.UtcNow.ToString("O");
        row.Json = state.ToJsonString();
        await db.SaveChangesAsync();
        return Results.Ok(new { rev = rev + 1 });
    }
    finally { gate.Release(); }
}).RequireAuthorization();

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
async Task AuditDiff(AppDb db, HttpContext c, JsonObject before, JsonObject after, string note)
{
    static string Key(JsonNode? a) => $"{S(a?["sessionId"])}|{S(a?["staffId"])}|{S(a?["role"])}|{S(a?["room"])}|{S(a?["cls"])}";
    JsonArray Rows(JsonObject st, IEnumerable<JsonNode?> list)
    {
        var staff = st["staff"]!.AsArray().OfType<JsonObject>().GroupBy(p => S(p["id"])).ToDictionary(g => g.Key, g => g.First());
        var sess = st["sessions"]!.AsArray().OfType<JsonObject>().GroupBy(x => S(x["id"])).ToDictionary(g => g.Key, g => g.First());
        return new JsonArray(list.Take(1500).Select(a =>
        {
            staff.TryGetValue(S(a?["staffId"]), out var p); sess.TryGetValue(S(a?["sessionId"]), out var x);
            return (JsonNode?)new JsonObject
            {
                ["name"] = S(p?["name"]), ["role"] = S(a?["role"]), ["room"] = S(a?["room"]), ["cls"] = S(a?["cls"]),
                ["date"] = S(x?["date"]), ["start"] = S(x?["start"]), ["end"] = S(x?["end"]), ["subject"] = S(x?["subject"])
            };
        }).ToArray());
    }
    var oldList = before["assignments"]!.AsArray().ToList();
    var newList = after["assignments"]!.AsArray().ToList();
    var oldCount = oldList.GroupBy(Key).ToDictionary(g => g.Key, g => g.Count());
    var newCount = newList.GroupBy(Key).ToDictionary(g => g.Key, g => g.Count());
    var added = new List<JsonNode?>(); var removed = new List<JsonNode?>();
    var seen = new Dictionary<string, int>();
    foreach (var a in newList) { var k = Key(a); seen[k] = seen.GetValueOrDefault(k) + 1; if (seen[k] > oldCount.GetValueOrDefault(k)) added.Add(a); }
    seen.Clear();
    foreach (var a in oldList) { var k = Key(a); seen[k] = seen.GetValueOrDefault(k) + 1; if (seen[k] > newCount.GetValueOrDefault(k)) removed.Add(a); }
    var other = new[] { "settings", "staff", "rooms", "sessions", "busy", "subjects" }.Where(k => !JsonNode.DeepEquals(before[k], after[k])).ToList();
    if (added.Count == 0 && removed.Count == 0 && other.Count == 0) return;
    var parts = other.Select(k => k switch { "settings" => "الإعدادات", "staff" => "الأعضاء", "rooms" => "القاعات", "sessions" => "الامتحانات", "subjects" => "المواد", _ => "الانشغالات" });
    var text = note.Length > 0 ? note : added.Count + removed.Count > 0 ? "تعديل التكليفات" : "تعديل البيانات";
    if (other.Count > 0) text += " · تغيّر: " + string.Join("، ", parts);
    await Audit(db, c, added.Count + removed.Count > 0 ? "assign" : "data", text, Rows(after, added), Rows(before, removed));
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

record Credentials(string? Username, string? Password);
record UserInput(string? Username, string? Name, string? Role, string? Password);
record PasswordChange(string? Current, string? Next);
record CodeInput(string? Code);
record RequestInput(string? Code, string? Kind, string? DateFrom, string? DateTo, string? Start, string? End, string? Reason, int[]? Weekdays = null, string[]? Dates = null);
record AdminRequestInput(string? StaffId, string? Kind, string? DateFrom, string? DateTo, string? Start, string? End, string? Reason, string? Note, int[]? Weekdays = null, string[]? Dates = null);
record DecisionInput(string? Status, string? Note);
record ResetInput(string? Scope);
record ArchiveInput(string? Name, string? Note);

class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<StateRow> State => Set<StateRow>();
    public DbSet<AdminUser> Users => Set<AdminUser>();
}
class StateRow { public int Id { get; set; } public string Json { get; set; } = "{}"; }
class AdminUser
{
    public int Id { get; set; }
    public string Username { get; set; } = "";
    public string Name { get; set; } = "";
    public string Role { get; set; } = "coordinator";
    public string Hash { get; set; } = "";
}

static class PasswordUtil
{
    const int Iterations = 210000;
    public static string Hash(string password)
    {
        var salt = System.Security.Cryptography.RandomNumberGenerator.GetBytes(16);
        var hash = System.Security.Cryptography.Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, System.Security.Cryptography.HashAlgorithmName.SHA256, 32);
        return Convert.ToBase64String(salt) + ":" + Convert.ToBase64String(hash);
    }
    public static bool Verify(string password, string stored)
    {
        try
        {
            var parts = stored.Split(':');
            var salt = Convert.FromBase64String(parts[0]);
            var expected = Convert.FromBase64String(parts[1]);
            var actual = System.Security.Cryptography.Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, System.Security.Cryptography.HashAlgorithmName.SHA256, 32);
            return System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch { return false; }
    }
}
