using System.Security.Claims;
using Legan.Application.Common;

namespace Legan.Api.Http;

public static class HttpHelpers
{
    public static bool IsLocal(HttpContext c) => c.Connection.RemoteIpAddress is { } ip && System.Net.IPAddress.IsLoopback(ip);

    // Writes must come from this site: no Origin header (same-origin form posts, tools) or an Origin with our host and port.
    public static bool SameOrigin(HttpContext c)
    {
        var origin = c.Request.Headers.Origin.ToString();
        if (string.IsNullOrEmpty(origin)) return true;
        return Uri.TryCreate(origin, UriKind.Absolute, out var u)
            && string.Equals(u.Host, c.Request.Host.Host, StringComparison.OrdinalIgnoreCase)
            && u.Port == (c.Request.Host.Port ?? (u.Scheme == "https" ? 443 : 80));
    }

    public static string Ip(HttpContext c) => c.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    // The signed-in admin's display name (falls back to the username).
    public static string UserName(HttpContext c) => c.User.FindFirst("display")?.Value ?? c.User.Identity?.Name ?? "";

    public static bool IsDean(HttpContext c) => c.User.IsInRole("dean");

    public static string? Role(HttpContext c) => c.User.FindFirst(ClaimTypes.Role)?.Value;

    // A failure with a code has an { error, code } body (plus rev for conflicts); without a code, the status alone.
    public static IResult ToHttp(this Failure f) =>
        f.Code is null ? Results.StatusCode(f.Status)
        : f.Rev is { } rev ? Results.Json(new { error = f.Message, code = f.Code, rev }, statusCode: f.Status)
        : Results.Json(new { error = f.Message, code = f.Code }, statusCode: f.Status);

    public static IResult ToHttp<T>(this Result<T> r, Func<T, IResult> ok) => r.Ok ? ok(r.Value!) : r.Error!.ToHttp();
}
