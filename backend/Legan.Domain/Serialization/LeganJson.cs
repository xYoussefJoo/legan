using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;

namespace Legan.Domain.Serialization;

// The one way stored documents are read into entities and written back.
public static class LeganJson
{
    public static JsonSerializerOptions Options { get; } = Build();

    static JsonSerializerOptions Build()
    {
        var o = new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.Never,
            TypeInfoResolver = new DefaultJsonTypeInfoResolver { Modifiers = { TrackNulls } },
        };
        o.Converters.Add(new LenientStringConverter());
        o.Converters.Add(new LenientIntConverter());
        o.Converters.Add(new LenientDoubleConverter());
        o.Converters.Add(new LenientBoolConverter());
        o.Converters.Add(new SharedScalarElementConverter());
        o.MakeReadOnly();
        return o;
    }

    // Absent stays absent, null stays null: a null-valued property is written only if it arrived as an explicit null.
    static void TrackNulls(JsonTypeInfo info)
    {
        if (info.Kind != JsonTypeInfoKind.Object || !typeof(JsonEntity).IsAssignableFrom(info.Type)) return;
        foreach (var p in info.Properties)
        {
            if (p.IsExtensionData || p.Set is not { } set) continue;
            var name = p.Name;
            p.Set = (obj, value) =>
            {
                if (value is null) ((JsonEntity)obj).NullKeys.Add(name);
                set(obj, value);
            };
            p.ShouldSerialize = (obj, value) =>
            {
                var entity = (JsonEntity)obj;
                var write = value is JsonElement e ? e.ValueKind != JsonValueKind.Undefined : value is not null || entity.IsExplicitNull(name);
                // A raw value kept by ReadTolerant gives way to a value set since (extension data is written last).
                if (write) entity.Extra?.Remove(name);
                return write;
            };
        }
    }

    // Throws JsonException when the document does not fit the entity's shape.
    public static T Read<T>(JsonNode node)
    {
        try { return node.Deserialize<T>(Options) ?? throw new JsonException("Expected an object"); }
        catch (InvalidOperationException ex) { throw new JsonException(ex.Message, ex); }
    }

    // Same as Read<T>(JsonNode), straight from stored text (one parse instead of two).
    public static T Read<T>(string json)
    {
        try { return JsonSerializer.Deserialize<T>(json, Options) ?? throw new JsonException("Expected an object"); }
        catch (InvalidOperationException ex) { throw new JsonException(ex.Message, ex); }
    }

    // Like Read<T>, but a value that does not fit its modelled field is kept raw (field reads as missing, value written
    // back unchanged) instead of failing — the original server stored such values. Throws only on invalid JSON text
    // or a document whose root does not fit.
    public static T ReadTolerant<T>(string json) => TolerantReader.Read<T>(json);
    public static T ReadTolerant<T>(JsonNode node) => TolerantReader.Read<T>(node);

    // Stored text of a document (same text as ToNode(value).ToJsonString(), in one pass).
    public static string Write<T>(T value) => JsonSerializer.Serialize(value, Options);

    public static JsonObject ToNode<T>(T value) => JsonSerializer.SerializeToNode(value, Options)!.AsObject();

    public static JsonNode? ToNodeOrNull<T>(T value) => JsonSerializer.SerializeToNode(value, Options);

    // Text of a raw value, as the old server's S() helper produced it for scalars.
    public static string JsonText(JsonElement e) => e.ValueKind switch
    {
        JsonValueKind.Undefined or JsonValueKind.Null => "",
        JsonValueKind.String => e.GetString()!,
        _ => e.GetRawText(),
    };
}
