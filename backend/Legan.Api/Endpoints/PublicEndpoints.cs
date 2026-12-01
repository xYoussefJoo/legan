using Legan.Application.Contracts;
using Legan.Application.Public;
using static Legan.Api.Http.HttpHelpers;

namespace Legan.Api.Endpoints;

public static class PublicEndpoints
{
    public static void MapPublicEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/public/schedule", async (GetPublicSchedule uc) => Results.Json(await uc.ExecuteAsync()));

        app.MapPost("/api/public/me", async (HttpContext c, GetMemberSchedule uc, CodeInput input) =>
            (await uc.ExecuteAsync(Ip(c), input.Code)).ToHttp(body => Results.Json(body)));

        app.MapPost("/api/public/track", async (HttpContext c, TrackRequest uc, CodeInput input) =>
            (await uc.ExecuteAsync(Ip(c), input.Code)).ToHttp(body => Results.Json(body)));

        app.MapPost("/api/public/requests", async (HttpContext c, SubmitRequest uc, RequestInput input) =>
        {
            if (!SameOrigin(c)) return Results.StatusCode(403);
            return (await uc.ExecuteAsync(Ip(c), input)).ToHttp(r => Results.Ok(new { id = r.Id, track = r.Track }));
        });
    }
}
