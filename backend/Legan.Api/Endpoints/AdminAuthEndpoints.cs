using System.Security.Claims;
using Legan.Api.Http;
using Legan.Application.Admin;
using Legan.Application.Contracts;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace Legan.Api.Endpoints;

public static class AdminAuthEndpoints
{
    static readonly object OkBody = new { ok = true };

    public static void MapAdminAuthEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/admin/session", (HttpContext c) => Results.Json(new
        {
            authenticated = c.User.Identity?.IsAuthenticated == true,
            username = c.User.Identity?.Name, name = HttpHelpers.UserName(c), role = HttpHelpers.Role(c),
        }));

        app.MapGet("/api/admin/needs-setup", async (HttpContext c, NeedsSetup uc) =>
            Results.Json(new { needed = await uc.ExecuteAsync(), requiresToken = !HttpHelpers.IsLocal(c) }));

        // The first account can only be created from localhost, unless LEGAN_SETUP_TOKEN is set and sent as X-Setup-Token.
        app.MapPost("/api/admin/setup", async (HttpContext c, Setup uc, UserInput u) =>
        {
            var token = Environment.GetEnvironmentVariable("LEGAN_SETUP_TOKEN");
            var remoteOk = !string.IsNullOrEmpty(token) && c.Request.Headers["X-Setup-Token"].ToString() == token;
            if (!HttpHelpers.SameOrigin(c) || !(HttpHelpers.IsLocal(c) || remoteOk)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(u)).ToHttp(_ => Results.Ok(OkBody));
        });

        app.MapPost("/api/admin/login", async (HttpContext c, Login uc, Credentials cred) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            var result = await uc.ExecuteAsync(HttpHelpers.Ip(c), cred);
            if (!result.Ok) return result.Error!.ToHttp();
            var user = result.Value!;
            var claims = new[] { new Claim(ClaimTypes.Name, user.Username), new Claim(ClaimTypes.Role, user.Role), new Claim("display", user.Name) };
            await c.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme)));
            return Results.Ok(OkBody);
        });

        app.MapPost("/api/admin/logout", async (HttpContext c) => { await c.SignOutAsync(); return Results.Ok(); }).RequireAuthorization();

        app.MapPost("/api/admin/password", async (HttpContext c, ChangePassword uc, PasswordChange input) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(c.User.Identity!.Name, input)).ToHttp(_ => Results.Ok(OkBody));
        }).RequireAuthorization();

        app.MapGet("/api/admin/users", async (ListUsers uc) => Results.Json(await uc.ExecuteAsync())).RequireAuthorization();

        app.MapPost("/api/admin/users", async (HttpContext c, CreateUser uc, UserInput u) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            if (!HttpHelpers.IsDean(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(u)).ToHttp(_ => Results.Ok(OkBody));
        }).RequireAuthorization();

        app.MapDelete("/api/admin/users/{id:int}", async (HttpContext c, DeleteUser uc, int id) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            if (!HttpHelpers.IsDean(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(id, c.User.Identity!.Name)).ToHttp(_ => Results.Ok(OkBody));
        }).RequireAuthorization();
    }
}
