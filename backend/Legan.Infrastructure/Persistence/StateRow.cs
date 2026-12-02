namespace Legan.Infrastructure.Persistence;

// One JSON document per row: 1 = schedule, 2 = archive of approved schedules, 3 = audit log.
public class StateRow
{
    public int Id { get; set; }
    public string Json { get; set; } = "{}";
}
