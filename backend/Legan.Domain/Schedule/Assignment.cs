using System.Text.Json;
using Legan.Domain.Serialization;

namespace Legan.Domain.Schedule;

// A staff member's role in one exam. Room and Cls are raw: the data mixes strings, numbers and null.
public sealed class Assignment : JsonEntity
{
    public string? Id { get; set; }
    public string? SessionId { get; set; }
    public string? StaffId { get; set; }
    public string? Role { get; set; }
    public string? Source { get; set; }
    public bool? Locked { get; set; }
    public JsonElement Room { get; set; }
    public JsonElement Cls { get; set; }
}
