using Legan.Application.Public;
using Microsoft.Extensions.DependencyInjection;

namespace Legan.Application;

public static class DependencyInjection
{
    // Every use case is a plain class, resolved per request.
    public static IServiceCollection AddLeganApplication(this IServiceCollection services)
    {
        services.AddScoped<GetPublicSchedule>();
        services.AddScoped<GetMemberSchedule>();
        services.AddScoped<TrackRequest>();
        services.AddScoped<SubmitRequest>();
        return services;
    }
}
