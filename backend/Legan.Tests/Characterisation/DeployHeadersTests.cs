using Legan.Infrastructure.Persistence;
using Legan.Tests.Support;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace Legan.Tests.Characterisation;

// Pre-deployment fixes from docs/reports/predeploy: cache headers per kind of file, no Server banner, schedule cache wired.
public class DeployHeadersTests
{
    static string CacheControl(HttpResponseMessage m) =>
        m.Headers.CacheControl?.ToString().Replace(" ", "") ?? "";

    [Fact]
    public async Task Hashed_next_static_files_are_cached_for_a_year()
    {
        var chunk = Directory.EnumerateFiles(Path.Combine(Paths.Api, "wwwroot", "_next", "static"), "*.js", SearchOption.AllDirectories).First();
        var url = "/" + Path.GetRelativePath(Path.Combine(Paths.Api, "wwwroot"), chunk).Replace('\\', '/');
        using var f = new LeganFactory();
        var r = await f.Client().GetAsync(url);
        r.EnsureSuccessStatusCode();
        Assert.Equal("public,max-age=31536000,immutable", CacheControl(r));
    }

    [Fact]
    public async Task Html_and_unhashed_scripts_stay_revalidated()
    {
        using var f = new LeganFactory();
        var c = f.Client();
        Assert.Equal("no-cache", CacheControl(await c.GetAsync("/")));
        Assert.Equal("no-cache", CacheControl(await c.GetAsync("/legacy/admin.js")));
        Assert.Equal("public,max-age=604800", CacheControl(await c.GetAsync("/assets/mark.svg")));
    }

    // The test host never sends a Server header, so the Kestrel setting itself is checked.
    [Fact]
    public void Kestrel_sends_no_server_banner()
    {
        using var f = new LeganFactory();
        Assert.False(f.Services.GetRequiredService<IOptions<KestrelServerOptions>>().Value.AddServerHeader);
    }

    [Fact]
    public async Task Api_reads_go_through_the_schedule_cache()
    {
        using var f = new LeganFactory();
        var cache = f.Services.GetRequiredService<ScheduleCache>();
        (await f.Client().GetAsync("/api/public/schedule")).EnsureSuccessStatusCode();
        Assert.NotNull(cache.Current);
    }
}
