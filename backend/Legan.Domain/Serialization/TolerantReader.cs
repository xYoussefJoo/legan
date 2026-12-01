using System.Collections;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Legan.Domain.Serialization;

// The original server stored any value in fields it never checked (e.g. "relax": "yes", "hours": "").
// A strict read of such a document fails; this reader instead moves each value that does not fit its modelled
// field into the entity's Extra under the same name: the field reads as missing and the value is written back unchanged.
static class TolerantReader
{
    const int MaxRepairs = 1000;

    public static T Read<T>(string json)
    {
        try { return LeganJson.Read<T>(json); }
        catch (JsonException) { return Read<T>(JsonNode.Parse(json) ?? throw new JsonException("Expected an object")); }
    }

    public static T Read<T>(JsonNode original)
    {
        var doc = original.DeepClone();
        var kept = new List<(List<object> Parent, string Key)>();
        for (var i = 0; ; i++)
        {
            try
            {
                var result = LeganJson.Read<T>(doc);
                foreach (var (parent, key) in kept) Restore(result!, parent, key, original);
                return result;
            }
            catch (JsonException ex) when (i < MaxRepairs && Locate(doc, ex.Path, out var parent, out var key))
            {
                Navigate(doc, parent)!.AsObject().Remove(key);
                kept.Add((parent, key));
            }
        }
    }

    // The property that failed: the last property name on the error path, and the path of the object holding it.
    static bool Locate(JsonNode doc, string? path, out List<object> parent, out string key)
    {
        parent = []; key = "";
        var segments = Parse(path);
        var last = segments.FindLastIndex(s => s is string);
        if (last < 0) return false;
        parent = segments.Take(last).ToList();
        key = (string)segments[last];
        return Navigate(doc, parent) is JsonObject o && o.ContainsKey(key);
    }

    // "$.staff[0]['odd.name'].active" → ["staff", 0, "odd.name", "active"]
    static List<object> Parse(string? path)
    {
        var list = new List<object>();
        if (path is null || !path.StartsWith('$')) return list;
        var i = 1;
        while (i < path.Length)
        {
            if (path[i] == '.')
            {
                var j = i + 1;
                while (j < path.Length && path[j] != '.' && path[j] != '[') j++;
                list.Add(path[(i + 1)..j]); i = j;
            }
            else if (string.CompareOrdinal(path, i, "['", 0, 2) == 0 && path.IndexOf("']", i + 2, StringComparison.Ordinal) is var end and > 0)
            {
                list.Add(path[(i + 2)..end]); i = end + 2;
            }
            else if (path[i] == '[' && path.IndexOf(']', i) is var close and > 0 && int.TryParse(path[(i + 1)..close], out var n))
            {
                list.Add(n); i = close + 1;
            }
            else return [];
        }
        return list;
    }

    static JsonNode? Navigate(JsonNode? node, List<object> path)
    {
        foreach (var s in path)
            node = s is string k ? (node as JsonObject)?[k] : node is JsonArray a && (int)s < a.Count ? a[(int)s] : null;
        return node;
    }

    // Put the original raw value into the matching entity's Extra. If an enclosing value was kept raw too, it already holds it.
    static void Restore(object root, List<object> parent, string key, JsonNode original)
    {
        object? current = root;
        foreach (var s in parent)
        {
            if (current is null) return;
            if (s is string k)
            {
                var prop = LeganJson.Options.GetTypeInfo(current.GetType()).Properties.FirstOrDefault(p => p.Name == k && p.Get != null);
                current = prop?.Get!(current);
            }
            else current = current is IList list && (int)s < list.Count ? list[(int)s] : null;
        }
        if (current is not JsonEntity entity) return;
        var raw = (Navigate(original, parent) as JsonObject)?[key];
        (entity.Extra ??= new())[key] = JsonSerializer.SerializeToElement(raw);
    }
}
