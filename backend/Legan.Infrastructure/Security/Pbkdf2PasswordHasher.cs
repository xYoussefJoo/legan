using System.Security.Cryptography;
using Legan.Application.Abstractions;

namespace Legan.Infrastructure.Security;

// PBKDF2-SHA256, 210,000 iterations, 16-byte salt, 32-byte key, stored as "base64(salt):base64(key)".
public sealed class Pbkdf2PasswordHasher : IPasswordHasher
{
    const int Iterations = 210000;

    public string Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, 32);
        return Convert.ToBase64String(salt) + ":" + Convert.ToBase64String(hash);
    }

    public bool Verify(string password, string stored)
    {
        try
        {
            var parts = stored.Split(':');
            var salt = Convert.FromBase64String(parts[0]);
            var expected = Convert.FromBase64String(parts[1]);
            var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, 32);
            return CryptographicOperations.FixedTimeEquals(actual, expected);
        }
        catch { return false; }
    }
}
