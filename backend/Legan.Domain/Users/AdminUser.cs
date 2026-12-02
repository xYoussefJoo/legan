namespace Legan.Domain.Users;

// An admin account (Users table): role "dean" or "coordinator"; Hash is "base64(salt):base64(pbkdf2)".
public class AdminUser
{
    public int Id { get; set; }
    public string Username { get; set; } = "";
    public string Name { get; set; } = "";
    public string Role { get; set; } = "coordinator";
    public string Hash { get; set; } = "";
}
