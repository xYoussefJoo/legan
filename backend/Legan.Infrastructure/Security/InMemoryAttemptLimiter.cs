using System.Collections.Concurrent;
using Legan.Application.Abstractions;

namespace Legan.Infrastructure.Security;

// Failure counters per bucket and IP; each failure extends the 10-minute window. Cleared on restart.
public sealed class InMemoryAttemptLimiter : IAttemptLimiter
{
    readonly ConcurrentDictionary<(string Bucket, string Ip), (int Count, DateTime Until)> _failures = new();

    public bool IsLocked(string bucket, string ip, int max) =>
        _failures.TryGetValue((bucket, ip), out var f) && f.Count >= max && f.Until > DateTime.UtcNow;

    public void Fail(string bucket, string ip) =>
        _failures.AddOrUpdate((bucket, ip), (1, DateTime.UtcNow.AddMinutes(10)),
            (_, old) => (old.Until > DateTime.UtcNow ? old.Count + 1 : 1, DateTime.UtcNow.AddMinutes(10)));

    public void Reset(string bucket, string ip) => _failures.TryRemove((bucket, ip), out _);
}
