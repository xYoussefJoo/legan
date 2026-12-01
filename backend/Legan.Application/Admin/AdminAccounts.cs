using System.Text.RegularExpressions;
using Legan.Application.Abstractions;
using Legan.Application.Common;
using Legan.Application.Contracts;
using Legan.Domain.Schedule;
using Legan.Domain.Users;

namespace Legan.Application.Admin;

static class AccountRules
{
    public const string UsernamePattern = @"^[a-z0-9._-]{3,32}$";
    public static string Normalise(string? username) => (username ?? "").Trim().ToLowerInvariant();
    public static readonly Failure Weak = new(400, "weak", "Password must have 10+ characters");
    public static readonly Failure BadUsername = new(400, "username", "Invalid username");
}

public sealed record UserSummary(int Id, string Username, string Name, string Role);

public sealed class NeedsSetup(IUserRepository users)
{
    public async Task<bool> ExecuteAsync() => !await users.AnyAsync();
}

// Creates the first account (the dean). The API allows it only from localhost or with the setup token.
public sealed class Setup(IUserRepository users, IPasswordHasher hasher)
{
    public async Task<Result<bool>> ExecuteAsync(UserInput u)
    {
        if (await users.AnyAsync()) return new Failure(409, "configured", "Already configured");
        var username = AccountRules.Normalise(u.Username);
        if (!Regex.IsMatch(username, AccountRules.UsernamePattern)) return AccountRules.BadUsername;
        if (u.Password == null || u.Password.Length < 10) return AccountRules.Weak;
        users.Add(new AdminUser { Username = username, Name = (u.Name ?? "").Trim() is { Length: > 0 } nm ? nm[..Math.Min(nm.Length, 80)] : "العميد", Role = "dean", Hash = hasher.Hash(u.Password) });
        await users.SaveChangesAsync();
        return true;
    }
}

// Checks the password; 5 failures from one IP lock it out for 10 minutes. The API signs the user in.
public sealed class Login(IUserRepository users, IPasswordHasher hasher, IAttemptLimiter limiter)
{
    public async Task<Result<AdminUser>> ExecuteAsync(string ip, Credentials cred)
    {
        if (limiter.IsLocked("login", ip, 5)) return new Failure(429, "locked", "Too many attempts. Try again later.");
        var user = await users.FindByUsernameAsync(AccountRules.Normalise(cred.Username));
        if (user == null || cred.Password == null || !hasher.Verify(cred.Password, user.Hash))
        {
            limiter.Fail("login", ip);
            return new Failure(401, "badpass", "Wrong username or password");
        }
        limiter.Reset("login", ip);
        return user;
    }
}

public sealed class ChangePassword(IUserRepository users, IPasswordHasher hasher)
{
    public async Task<Result<bool>> ExecuteAsync(string? username, PasswordChange input)
    {
        var user = await users.FindByUsernameAsync(username ?? "");
        if (user == null || input.Current == null || !hasher.Verify(input.Current, user.Hash)) return new Failure(400, "badpass", "Wrong password");
        if (input.Next == null || input.Next.Length < 10) return AccountRules.Weak;
        user.Hash = hasher.Hash(input.Next);
        await users.SaveChangesAsync();
        return true;
    }
}

public sealed class ListUsers(IUserRepository users)
{
    public async Task<List<UserSummary>> ExecuteAsync() => (await users.ListAsync()).Select(u => new UserSummary(u.Id, u.Username, u.Name, u.Role)).ToList();
}

// Dean only (checked by the API before this runs).
public sealed class CreateUser(IUserRepository users, IPasswordHasher hasher)
{
    public async Task<Result<bool>> ExecuteAsync(UserInput u)
    {
        var username = AccountRules.Normalise(u.Username);
        var name = (u.Name ?? "").Trim();
        if (!Regex.IsMatch(username, AccountRules.UsernamePattern)) return AccountRules.BadUsername;
        if (name.Length is 0 or > 80) return new Failure(400, "name", "Name is required");
        if (!StateConstants.UserRoles.Contains(u.Role ?? "")) return new Failure(400, "role", "Invalid role");
        if (u.Password == null || u.Password.Length < 10) return AccountRules.Weak;
        if (await users.ExistsAsync(username)) return new Failure(409, "exists", "Username exists");
        users.Add(new AdminUser { Username = username, Name = name, Role = u.Role!, Hash = hasher.Hash(u.Password) });
        await users.SaveChangesAsync();
        return true;
    }
}

// Dean only (checked by the API). Nobody deletes themselves, and at least one dean always remains.
public sealed class DeleteUser(IUserRepository users)
{
    public async Task<Result<bool>> ExecuteAsync(int id, string? currentUsername)
    {
        var user = await users.FindAsync(id);
        if (user == null) return Failure.NotFound;
        if (user.Username == currentUsername) return new Failure(400, "self", "You cannot delete yourself");
        if (user.Role == "dean" && await users.CountDeansAsync() <= 1) return new Failure(400, "lastdean", "At least one dean is required");
        users.Remove(user);
        await users.SaveChangesAsync();
        return true;
    }
}
