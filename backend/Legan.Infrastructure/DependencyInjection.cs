using Legan.Application.Abstractions;
using Legan.Infrastructure.Concurrency;
using Legan.Infrastructure.Persistence;
using Legan.Infrastructure.Security;
using Legan.Infrastructure.Seed;
using Legan.Infrastructure.Time;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace Legan.Infrastructure;

public static class DependencyInjection
{
    // contentRoot holds seed.json; the database is ConnectionStrings:Legan, or legan.db in the working directory.
    public static IServiceCollection AddLeganInfrastructure(this IServiceCollection services, string contentRoot)
    {
        services.AddDbContext<AppDb>((sp, o) => o.UseSqlite(sp.GetRequiredService<IConfiguration>().GetConnectionString("Legan") ?? "Data Source=legan.db"));
        services.AddSingleton<ScheduleCache>();
        services.AddScoped<IScheduleRepository, TablesScheduleRepository>();
        services.AddScoped<IUserRepository, UserRepository>();
        services.AddSingleton<IPasswordHasher, Pbkdf2PasswordHasher>();
        services.AddSingleton<IAttemptLimiter, InMemoryAttemptLimiter>();
        services.AddSingleton<IClock, SystemClock>();
        services.AddSingleton<ISeedSource>(new FileSeedSource(contentRoot));
        services.AddSingleton<IWriteGate, WriteGate>();
        return services;
    }
}
