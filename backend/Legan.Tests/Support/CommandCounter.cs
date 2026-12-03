using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace Legan.Tests.Support;

// Counts the queries (data readers) a DbContext sends to SQLite.
public sealed class CommandCounter : DbCommandInterceptor
{
    int _reads;
    public int Reads => _reads;
    public void Reset() => _reads = 0;

    public override InterceptionResult<DbDataReader> ReaderExecuting(DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result)
    {
        Interlocked.Increment(ref _reads);
        return base.ReaderExecuting(command, eventData, result);
    }

    public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default)
    {
        Interlocked.Increment(ref _reads);
        return base.ReaderExecutingAsync(command, eventData, result, cancellationToken);
    }
}
