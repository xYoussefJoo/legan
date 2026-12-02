using Legan.Domain.Users;
using Legan.Infrastructure.Persistence.Tables;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Legan.Infrastructure.Persistence;

// State (Id, Json) and Users as the original server made them, plus the real tables (spec 7.1).
public class AppDb(DbContextOptions<AppDb> options) : DbContext(options)
{
    public DbSet<StateRow> State => Set<StateRow>();
    public DbSet<AdminUser> Users => Set<AdminUser>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        Item<ScheduleMetaRow>(b, "ScheduleMeta");
        Item<SettingsRow>(b, "Settings");
        Item<StaffRow>(b, "Staff").HasIndex(r => r.Id);
        Item<RoomRow>(b, "Rooms").HasIndex(r => r.Id);
        Item<SessionRow>(b, "Sessions").HasIndex(r => r.Id);
        Item<SessionRoomRow>(b, "SessionRooms");
        Item<AssignmentRow>(b, "Assignments").HasIndex(r => r.Id);
        Item<BusyRow>(b, "Busy").HasIndex(r => r.Id);
        Item<SubjectRow>(b, "Subjects").HasIndex(r => r.Id);
        Item<RequestRow>(b, "Requests").HasIndex(r => r.Id);
        Item<ArchiveSnapshotRow>(b, "ArchiveSnapshots").HasIndex(r => r.Id);
        Item<AuditEntryRow>(b, "AuditEntries").HasIndex(r => r.Id);
        Item<StoreMetaRow>(b, "StoreMeta").HasIndex(r => r.Key).IsUnique();

        b.Entity<SessionRow>().HasMany(s => s.Rooms).WithOne().HasForeignKey(r => r.SessionRowId).OnDelete(DeleteBehavior.Cascade);
    }

    // Surrogate RowId key (old data may repeat or omit ids, so Id is indexed, never unique) and the list order.
    static EntityTypeBuilder<T> Item<T>(ModelBuilder b, string table) where T : ItemRow
    {
        var e = b.Entity<T>();
        e.ToTable(table);
        e.HasKey(r => r.RowId);
        e.HasIndex(r => r.Position);
        return e;
    }
}
