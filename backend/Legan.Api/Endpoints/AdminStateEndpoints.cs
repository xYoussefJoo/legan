using System.Text.Json;
using System.Text.Json.Nodes;
using Legan.Api.Http;
using Legan.Application.Admin;
using Legan.Application.Contracts;
using Legan.Domain.Serialization;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.Extensions.Options;

namespace Legan.Api.Endpoints;

public static class AdminStateEndpoints
{
    static JsonSerializerOptions? _responseOptions;

    static JsonSerializerOptions ResponseOptions(JsonOptions http) =>
        _responseOptions ??= new JsonSerializerOptions(LeganJson.Options) { Encoder = http.SerializerOptions.Encoder };

    public static void MapAdminStateEndpoints(this IEndpointRouteBuilder app)
    {
        // Entity options + ASP.NET's response encoder, so the bytes match every other response (Arabic as raw UTF-8).
        app.MapGet("/api/admin/state", async (GetAdminState uc, IOptions<JsonOptions> http) =>
            Results.Bytes(JsonSerializer.SerializeToUtf8Bytes(await uc.ExecuteAsync(), ResponseOptions(http.Value)), "application/json; charset=utf-8")).RequireAuthorization();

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
