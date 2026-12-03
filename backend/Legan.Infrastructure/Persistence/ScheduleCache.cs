using Legan.Infrastructure.Persistence.Tables;

namespace Legan.Infrastructure.Persistence;

// The schedule rows as last read or saved, shared by every request (singleton). This process is the only writer and
// every write passes through IWriteGate, so after a save they are the database's current content. The rows are never
// changed once cached: each reader maps its own copy from them (ScheduleMapper.ToState), and RowDiff only reads them
// as the base of the next save.
public sealed class ScheduleCache
{
    ScheduleRows? _rows;

    public ScheduleRows? Current => Volatile.Read(ref _rows);

    // After a successful save.
    public void Set(ScheduleRows rows) => Volatile.Write(ref _rows, rows);

    // After a read from the database that started when the cache held `seen`: kept only if no save landed meanwhile.
    public void Fill(ScheduleRows? seen, ScheduleRows loaded) => Interlocked.CompareExchange(ref _rows, loaded, seen);
}
