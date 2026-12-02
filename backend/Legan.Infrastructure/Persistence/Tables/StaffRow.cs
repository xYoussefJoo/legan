namespace Legan.Infrastructure.Persistence.Tables;

public sealed class StaffRow : ItemRow
{
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string? Title { get; set; }
    public string? Category { get; set; }
    public string? Dept { get; set; }
    public string? Phone { get; set; }
    public string? Code { get; set; }
    public bool? CanProctor { get; set; }
    public bool? CanHead { get; set; }
    public bool? CanReserve { get; set; }
    public double? Factor { get; set; }
    public bool? Active { get; set; }
}
