using Legan.Api.Http;
using Legan.Application.Admin;
using Legan.Application.Contracts;

namespace Legan.Api.Endpoints;

public static class AdminRequestEndpoints
{
    public static void MapAdminRequestEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/admin/requests/pending", async (GetPendingSummary uc) => Results.Json(await uc.ExecuteAsync())).RequireAuthorization();

        app.MapPost("/api/admin/requests", async (HttpContext c, RecordAdminRequest uc, AdminRequestInput input) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(input, HttpHelpers.UserName(c))).ToHttp(id => Results.Ok(new { id }));
        }).RequireAuthorization();

        app.MapPatch("/api/admin/requests/{id}", async (HttpContext c, DecideRequest uc, string id, DecisionInput input) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(id, input, HttpHelpers.UserName(c))).ToHttp(_ => Results.Ok(new { ok = true }));
        }).RequireAuthorization();
    }
}
