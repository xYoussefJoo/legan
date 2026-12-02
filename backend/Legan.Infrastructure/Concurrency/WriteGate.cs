using Legan.Application.Abstractions;

namespace Legan.Infrastructure.Concurrency;

// One lock for the whole app (registered as a singleton): writes to the schedule document never interleave.
public sealed class WriteGate : IWriteGate
{
    readonly SemaphoreSlim _gate = new(1, 1);
    public Task WaitAsync() => _gate.WaitAsync();
    public void Release() => _gate.Release();
}
