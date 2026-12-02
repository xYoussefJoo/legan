using System.Text.Json;
using Legan.Domain.Serialization;

namespace Legan.Domain.Schedule;

// A room used by one exam and how many proctors it needs.
public sealed class SessionRoom : JsonEntity
{
    public string? Name { get; set; }
    public string? Location { get; set; }
    public int? Proctors { get; set; }
    public JsonElement Classes { get; set; }
}
