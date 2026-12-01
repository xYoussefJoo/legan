using System.Text.Json;
using System.Text.Json.Serialization;

namespace Legan.Domain.Serialization;

// Base of every stored JSON object. Fields the server does not model ride in Extra and are written back unchanged.
// NullKeys remembers modelled fields that arrived as an explicit null, so "null" and "missing" both survive a round trip.
public abstract class JsonEntity
{
    HashSet<string>? _nullKeys;

    [JsonExtensionData]
    public Dictionary<string, JsonElement>? Extra { get; set; }

    // Created on first use: most entities have no explicit nulls.
    [JsonIgnore]
    public HashSet<string> NullKeys => _nullKeys ??= new();

    internal bool IsExplicitNull(string name) => _nullKeys?.Contains(name) == true;
}
