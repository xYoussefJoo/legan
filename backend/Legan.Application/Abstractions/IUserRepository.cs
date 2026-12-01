using Legan.Domain.Users;

namespace Legan.Application.Abstractions;

public interface IUserRepository
{
    Task<bool> AnyAsync();
    Task<AdminUser?> FindByUsernameAsync(string username);
    Task<AdminUser?> FindAsync(int id);
    Task<List<AdminUser>> ListAsync();
    Task<bool> ExistsAsync(string username);
    Task<int> CountDeansAsync();
    void Add(AdminUser user);
    void Remove(AdminUser user);
    Task SaveChangesAsync();
}
