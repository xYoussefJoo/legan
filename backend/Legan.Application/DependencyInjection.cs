using Legan.Application.Admin;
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
        services.AddScoped<NeedsSetup>();
        services.AddScoped<Setup>();
        services.AddScoped<Login>();
        services.AddScoped<ChangePassword>();
        services.AddScoped<ListUsers>();
        services.AddScoped<CreateUser>();
        services.AddScoped<DeleteUser>();
        services.AddScoped<GetAdminState>();
        services.AddScoped<SaveAdminState>();
        services.AddScoped<ResetState>();
        services.AddScoped<GetPendingSummary>();
        services.AddScoped<RecordAdminRequest>();
        services.AddScoped<DecideRequest>();
        services.AddScoped<ListArchive>();
        services.AddScoped<GetArchiveItem>();
        services.AddScoped<CreateArchive>();
        services.AddScoped<DeleteArchive>();
        services.AddScoped<GetAuditLog>();
        services.AddScoped<PreviewSubstitutes>();
        services.AddScoped<ApplySubstitutes>();
        return services;
    }
}
