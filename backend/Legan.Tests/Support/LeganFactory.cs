using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Legan.Application.Abstractions;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;

namespace Legan.Tests.Support;

// One app instance per test: its own temp SQLite file (optionally copied from a fixture), its own lockout counters.
public sealed class LeganFactory : WebApplicationFactory<Program>
{
    public const string DeanUser = "dean", DeanPassword = "dean-pass-123";
    public const string CoordUser = "coord", CoordPassword = "coord-pass-123";

    public string DbPath { get; }
    readonly string? _today;

    // today: a fixed Egypt date for IClock (null = the real clock).
    public LeganFactory(string? sourceDb = null, string? today = null)
    {
        _today = today;
        DbPath = Path.Combine(Path.GetTempPath(), "legan-test-" + Guid.NewGuid().ToString("N") + ".db");
        if (sourceDb != null) File.Copy(sourceDb, DbPath);
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:Legan", "Data Source=" + DbPath);
        builder.ConfigureServices(s => s.AddSingleton<IStartupFilter, FakeIpStartupFilter>());
        if (_today != null) builder.ConfigureTestServices(s => s.AddSingleton<IClock>(new FixedClock(_today)));
    }

    public HttpClient Client(string ip = "127.0.0.1")
    {
        var c = CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        c.DefaultRequestHeaders.Add("X-Test-Ip", ip);
        return c;
    }

    // Logs in as the dean or the coordinator, creating both accounts on first use.
    public async Task<HttpClient> AdminAsync(string role = "dean")
    {
        var dean = Client();
        var needs = await (await dean.GetAsync("/api/admin/needs-setup")).ReadJson();
        if (needs["needed"]!.GetValue<bool>())
            (await dean.PostAsJsonAsync("/api/admin/setup", new { username = DeanUser, name = "Dean", password = DeanPassword })).EnsureSuccessStatusCode();
        (await dean.PostAsJsonAsync("/api/admin/login", new { username = DeanUser, password = DeanPassword })).EnsureSuccessStatusCode();
        var users = await (await dean.GetAsync("/api/admin/users")).ReadJson();
        if (!users.AsArray().Any(u => (string?)u!["username"] == CoordUser))
            (await dean.PostAsJsonAsync("/api/admin/users", new { username = CoordUser, name = "Coordinator", role = "coordinator", password = CoordPassword })).EnsureSuccessStatusCode();
        if (role == "dean") return dean;
        var coord = Client();
        (await coord.PostAsJsonAsync("/api/admin/login", new { username = CoordUser, password = CoordPassword })).EnsureSuccessStatusCode();
        return coord;
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        SqliteConnection.ClearAllPools();
        // The database and any .bak-v1 backup the first start made of an old-format copy.
        foreach (var file in Directory.GetFiles(Path.GetDirectoryName(DbPath)!, Path.GetFileName(DbPath) + "*"))
            try { File.Delete(file); } catch (IOException) { }
    }
}
