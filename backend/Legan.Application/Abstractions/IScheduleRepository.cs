using Legan.Domain.History;
using Legan.Domain.Schedule;

namespace Legan.Application.Abstractions;

// The schedule document and its two companion stores (archive, audit log).
// Get* reads; Stage* records a change in the unit of work; SaveChangesAsync writes everything staged at once.
public interface IScheduleRepository
{
    Task<ScheduleState> GetStateAsync();
    void StageState(ScheduleState state);

    // Created with the seed baseline on first access, and saved immediately.
    Task<ArchiveStore> GetArchiveAsync();
    void StageArchive(ArchiveStore store);

    // Created empty on first access, and saved immediately.
    Task<AuditStore> GetAuditAsync();
    void StageAudit(AuditStore store);

    Task SaveChangesAsync();
}
