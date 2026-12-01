using Legan.Application.Abstractions;
using Legan.Domain.Users;
using Microsoft.EntityFrameworkCore;

namespace Legan.Infrastructure.Persistence;

public sealed class UserRepository(AppDb db) : IUserRepository
{
    public Task<bool> AnyAsync() => db.Users.AnyAsync();
    public Task<AdminUser?> FindByUsernameAsync(string username) => db.Users.FirstOrDefaultAsync(x => x.Username == username);
    public async Task<AdminUser?> FindAsync(int id) => await db.Users.FindAsync(id);
    public Task<List<AdminUser>> ListAsync() => db.Users.OrderBy(u => u.Id).ToListAsync();
    public Task<bool> ExistsAsync(string username) => db.Users.AnyAsync(x => x.Username == username);
    public Task<int> CountDeansAsync() => db.Users.CountAsync(x => x.Role == "dean");
    public void Add(AdminUser user) => db.Users.Add(user);
    public void Remove(AdminUser user) => db.Users.Remove(user);
    public Task SaveChangesAsync() => db.SaveChangesAsync();
}
