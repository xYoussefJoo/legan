using System.Text.Json;
using System.Text.Json.Nodes;
using Xunit;

namespace Legan.Tests.Support;

public static class JsonAssert
{
    static readonly JsonSerializerOptions Pretty = new() { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    // Deep copy with the values of the given keys (at any depth) replaced by "*", for volatile ids and timestamps.
    public static JsonNode Mask(JsonNode node, params string[] keys)
    {
        var copy = node.DeepClone();
        Walk(copy);
        return copy;
        void Walk(JsonNode? n)
        {
            if (n is JsonObject o)
            {
                foreach (var k in o.Select(p => p.Key).ToList())
                    if (keys.Contains(k)) o[k] = "*"; else Walk(o[k]);
            }
            else if (n is JsonArray a) foreach (var x in a) Walk(x);
        }
    }

    public static void Equal(JsonNode? expected, JsonNode? actual)
    {
        if (JsonNode.DeepEquals(expected, actual)) return;
        Assert.Fail("JSON differs.\nExpected:\n" + Show(expected) + "\nActual:\n" + Show(actual));
    }

    static string Show(JsonNode? n)
    {
        var s = n?.ToJsonString(Pretty) ?? "null";
        return s.Length > 4000 ? s[..4000] + "…" : s;
    }

    public static async Task<JsonNode> ReadJson(this HttpResponseMessage r) => JsonNode.Parse(await r.Content.ReadAsStringAsync())!;

    public static JsonArray Arr(this JsonNode n, string key) => n[key]!.AsArray();
}
