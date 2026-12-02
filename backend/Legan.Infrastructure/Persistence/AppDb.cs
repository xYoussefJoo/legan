using Legan.Domain.Users;
using Microsoft.EntityFrameworkCore;

namespace Legan.Infrastructure.Persistence;

// Same tables as the original server: State (Id, Json) and Users.
public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<StateRow> State => Set<StateRow>();
    public DbSet<AdminUser> Users => Set<AdminUser>();
}
