using System.Text.Json;
using System.Text.Json.Serialization;

namespace Legan.Domain.Serialization;

// Base of every stored JSON object. Fields the server does not model ride in Extra and are written back unchanged.
// NullKeys remembers modelled fields that arrived as an explicit null, so "null" and "missing" both survive a round trip.
public abstract class JsonEntity
{
    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Extra { get; set; }

    [JsonIgnore]
    public HashSet<string> NullKeys { get; } = new();
}
