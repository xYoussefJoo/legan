using Legan.Api.Http;
using Legan.Application.Admin;
using Legan.Application.Contracts;

namespace Legan.Api.Endpoints;

// Archive of approved schedules and the audit log.
public static class ArchiveAuditEndpoints
{
    public static void MapArchiveAuditEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/admin/archive", async (ListArchive uc) => Results.Json(await uc.ExecuteAsync())).RequireAuthorization();

        app.MapGet("/api/admin/archive/{id}", async (GetArchiveItem uc, string id) =>
            await uc.ExecuteAsync(id) is { } item ? Results.Json(item) : Results.NotFound()).RequireAuthorization();

        app.MapPost("/api/admin/archive", async (HttpContext c, CreateArchive uc, ArchiveInput input) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(input, HttpHelpers.UserName(c))).ToHttp(summary => Results.Ok(summary));
        }).RequireAuthorization();

        app.MapDelete("/api/admin/archive/{id}", async (HttpContext c, DeleteArchive uc, string id) =>
        {
            if (!HttpHelpers.SameOrigin(c)) return Results.StatusCode(403);
            if (!HttpHelpers.IsDean(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(id, HttpHelpers.UserName(c))).ToHttp(_ => Results.Ok(new { ok = true }));
        }).RequireAuthorization();

        app.MapGet("/api/admin/audit", async (GetAuditLog uc, int? skip, int? take) => Results.Json(await uc.ExecuteAsync(skip, take))).RequireAuthorization();
    }
}
