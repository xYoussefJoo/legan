using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;

namespace Legan.Tests.Support;

// TestServer has no remote IP. Tests pick one with the X-Test-Ip header (localhost, remote, per-test lockout buckets).
public sealed class FakeIpStartupFilter : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(async (ctx, nxt) =>
        {
            if (IPAddress.TryParse(ctx.Request.Headers["X-Test-Ip"].ToString(), out var ip)) ctx.Connection.RemoteIpAddress = ip;
            await nxt();
        });
        next(app);
    };
}
