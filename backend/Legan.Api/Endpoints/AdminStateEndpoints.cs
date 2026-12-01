using System.Text.Json.Nodes;
using Legan.Api.Http;
using Legan.Application.Admin;
using Legan.Application.Contracts;

namespace Legan.Api.Endpoints;

public static class AdminStateEndpoints
{
    public static void MapAdminStateEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/admin/state", async (GetAdminState uc) => Results.Json(await uc.ExecuteAsync())).RequireAuthorization();

        // The body stays a JsonObject so non-JSON bodies are rejected by the framework exactly as before.
        app.MapPut("/api/admin/state", async (HttpContext c, SaveAdminState uc, JsonObject incoming) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(incoming, HttpHelpers.UserName(c))).ToHttp(rev => Results.Ok(new { rev }));
        }).RequireAuthorization();

        app.MapPost("/api/admin/reset", async (HttpContext c, ResetState uc, ResetInput input) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(input.Scope, HttpHelpers.IsDean(c), HttpHelpers.UserName(c))).ToHttp(rev => Results.Ok(new { rev }));
        }).RequireAuthorization();
    }
}
