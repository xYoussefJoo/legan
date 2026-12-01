using System.Security.Cryptography;
using Legan.Infrastructure.Security;
using Xunit;

namespace Legan.Tests.Infrastructure;

public class PasswordHasherTests
{
    readonly Pbkdf2PasswordHasher _h = new();

    [Fact]
    public void Hash_format_is_salt_and_hash_in_base64()
    {
        var stored = _h.Hash("correct horse battery");
        Assert.Matches("^[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]{43}=$", stored);
        Assert.NotEqual(stored, _h.Hash("correct horse battery"));   // random salt
    }

    [Fact]
    public void Verify_accepts_only_the_right_password()
    {
        var stored = _h.Hash("correct horse battery");
        Assert.True(_h.Verify("correct horse battery", stored));
        Assert.False(_h.Verify("wrong", stored));
    }

    // Existing accounts must keep working: PBKDF2-SHA256, 210,000 iterations, 16-byte salt, 32-byte key.
    [Fact]
    public void Verifies_hashes_in_the_original_format()
    {
        var salt = Enumerable.Range(1, 16).Select(i => (byte)i).ToArray();
        var key = Rfc2898DeriveBytes.Pbkdf2("dean-pass-123", salt, 210000, HashAlgorithmName.SHA256, 32);
        Assert.True(_h.Verify("dean-pass-123", Convert.ToBase64String(salt) + ":" + Convert.ToBase64String(key)));
    }

    [Theory]
    [InlineData("")]
    [InlineData("nocolon")]
    [InlineData("!!:??")]
    public void Garbage_stored_value_is_rejected(string stored) => Assert.False(_h.Verify("x", stored));
}

public class AttemptLimiterTests
{
    [Fact]
    public void Locks_after_max_failures_per_bucket_and_ip()
    {
        var l = new InMemoryAttemptLimiter();
        for (var i = 0; i < 4; i++) l.Fail("login", "1.1.1.1");
        Assert.False(l.IsLocked("login", "1.1.1.1", 5));
        l.Fail("login", "1.1.1.1");
        Assert.True(l.IsLocked("login", "1.1.1.1", 5));
        Assert.False(l.IsLocked("login", "2.2.2.2", 5));
        Assert.False(l.IsLocked("code", "1.1.1.1", 5));
        l.Reset("login", "1.1.1.1");
        Assert.False(l.IsLocked("login", "1.1.1.1", 5));
    }
}
