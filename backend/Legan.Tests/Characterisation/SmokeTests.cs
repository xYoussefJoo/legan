using System.Net;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests.Characterisation;

public class SmokeTests
{
    [Fact]
    public async Task Public_schedule_returns_seed_sessions()
    {
        using var f = new LeganFactory();
        var r = await f.Client().GetAsync("/api/public/schedule");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var body = await r.ReadJson();
        Assert.Equal(91, body.Arr("sessions").Count);
        Assert.Equal(1453, body.Arr("assignments").Count);
    }

    [Fact]
    public async Task Security_and_cache_headers()
    {
        using var f = new LeganFactory();
        var c = f.Client();
        var r = await c.GetAsync("/");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("nosniff", Header(r, "X-Content-Type-Options"));
        Assert.Equal("DENY", Header(r, "X-Frame-Options"));
        Assert.Equal("strict-origin-when-cross-origin", Header(r, "Referrer-Policy"));
        Assert.Equal("camera=(), microphone=(), geolocation=()", Header(r, "Permissions-Policy"));
        Assert.Equal("default-src 'self'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; " +
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
            "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'", Header(r, "Content-Security-Policy"));
        Assert.Equal("no-cache", Header(r, "Cache-Control"));

        var asset = await c.GetAsync("/assets/mark.svg");
        Assert.Equal("public,max-age=604800", Header(asset, "Cache-Control").Replace(" ", ""));

        var gz = new HttpRequestMessage(HttpMethod.Get, "/api/public/schedule");
        gz.Headers.Add("Accept-Encoding", "gzip");
        var compressed = await c.SendAsync(gz);
        Assert.Contains("gzip", compressed.Content.Headers.ContentEncoding);
    }

    static string Header(HttpResponseMessage m, string name) =>
        m.Headers.TryGetValues(name, out var v) ? string.Join(",", v)
        : m.Content.Headers.TryGetValues(name, out var cv) ? string.Join(",", cv) : "";
}
