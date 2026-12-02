using System.Text.Json;
using Legan.Domain.Serialization;

namespace Legan.Domain.Schedule;

// An exam room; Days lists the weekdays (0 = Sunday) it is available, when set.
public sealed class Room : JsonEntity
{
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string? Location { get; set; }
    public int? Proctors { get; set; }
    public JsonElement Classes { get; set; }
    public JsonElement Days { get; set; }
}
