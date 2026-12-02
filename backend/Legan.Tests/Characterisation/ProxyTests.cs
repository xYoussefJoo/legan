using System.Net;
using System.Text.Json.Nodes;
using Legan.Tests.Support;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Legan.Tests.Characterisation;

// Behind Nginx on the same server every request arrives from 127.0.0.1. LEGAN must use the visitor's address and
// scheme from X-Forwarded-For / X-Forwarded-Proto — but only when the request really comes from the local proxy.
public class ProxyTests
{
    // A client that talks to LEGAN the way the local Nginx does: from loopback, carrying the visitor's address.
    static HttpClient ViaProxy(LeganFactory f, string visitorIp, string scheme = "http")
    {
        var c = f.Client("127.0.0.1");
        c.DefaultRequestHeaders.Add("X-Forwarded-For", visitorIp);
        c.DefaultRequestHeaders.Add("X-Forwarded-Proto", scheme);
        return c;
    }

    static string AssignedCode()
    {
        var seed = SeedData.Load();
        var assigned = seed.Arr("assignments").Select(a => (string)a!["staffId"]!).ToHashSet();
        return (string)seed.Arr("staff").First(p => assigned.Contains((string)p!["id"]!))!["code"]!;
    }

    [Fact]
    public async Task Lockout_counts_each_visitor_behind_the_proxy()
    {
        using var f = new LeganFactory();
        var attacker = ViaProxy(f, "203.0.113.5");
        for (var i = 0; i < 10; i++)
            Assert.Equal(HttpStatusCode.NotFound, (await attacker.Post("/api/public/me", new { code = "000000" })).StatusCode);
        Assert.Equal((HttpStatusCode)429, (await attacker.Post("/api/public/me", new { code = AssignedCode() })).StatusCode);
        // Another member coming through the same Nginx is not locked out.
        Assert.Equal(HttpStatusCode.OK, (await ViaProxy(f, "203.0.113.6").Post("/api/public/me", new { code = AssignedCode() })).StatusCode);
    }

    [Fact]
    public async Task Setup_through_the_proxy_is_not_local()
    {
        using var f = new LeganFactory();
        var visitor = ViaProxy(f, "203.0.113.5");
        JsonAssert.Equal(new JsonObject { ["needed"] = true, ["requiresToken"] = true }, await (await visitor.GetAsync("/api/admin/needs-setup")).ReadJson());
        Assert.Equal(HttpStatusCode.Forbidden, (await visitor.Post("/api/admin/setup", new { username = "dean", name = "x", password = "dean-pass-123" })).StatusCode);
        // Directly on the server (SSH tunnel, no forwarded header) setup still works.
        Assert.Equal(HttpStatusCode.OK, (await f.Client("127.0.0.1").Post("/api/admin/setup", new { username = "dean", name = "x", password = "dean-pass-123" })).StatusCode);
    }

    [Fact]
    public async Task Forwarded_headers_from_other_addresses_are_ignored()
    {
        using var f = new LeganFactory();
        var spoofer = f.Client("10.0.0.9");
        spoofer.DefaultRequestHeaders.Add("X-Forwarded-For", "127.0.0.1");
        JsonAssert.Equal(new JsonObject { ["needed"] = true, ["requiresToken"] = true }, await (await spoofer.GetAsync("/api/admin/needs-setup")).ReadJson());
        Assert.Equal(HttpStatusCode.Forbidden, (await spoofer.Post("/api/admin/setup", new { username = "dean", name = "x", password = "dean-pass-123" })).StatusCode);
    }

    [Fact]
    public async Task Https_at_the_proxy_marks_the_login_cookie_secure()
    {
        using var f = new LeganFactory();
        await f.AdminAsync();
        var raw = f.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        raw.DefaultRequestHeaders.Add("X-Test-Ip", "127.0.0.1");
        raw.DefaultRequestHeaders.Add("X-Forwarded-For", "203.0.113.5");
        raw.DefaultRequestHeaders.Add("X-Forwarded-Proto", "https");
        var r = await raw.Post("/api/admin/login", new { username = LeganFactory.DeanUser, password = LeganFactory.DeanPassword });
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Contains("secure", string.Join(";", r.Headers.GetValues("Set-Cookie")).ToLowerInvariant());
    }
}
