namespace Legan.Application.Abstractions;

// Per-IP failure counters with a 10-minute window. Buckets: "login" and "code".
public interface IAttemptLimiter
{
    bool IsLocked(string bucket, string ip, int max);
    void Fail(string bucket, string ip);
    void Reset(string bucket, string ip);
}
