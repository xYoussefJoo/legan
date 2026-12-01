using System.Buffers;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Legan.Domain.Serialization;

// Readers that accept what the old server accepted (it read every value through ToString()):
// numbers or numeric strings for numbers, "true"/"false" strings for booleans, numbers or booleans for strings.
// Values are always written back in their declared type.

public sealed class LenientStringConverter : JsonConverter<string>
{
    public override string Read(ref Utf8JsonReader r, Type t, JsonSerializerOptions o) => r.TokenType switch
    {
        JsonTokenType.String => r.GetString()!,
        JsonTokenType.Number => Encoding.UTF8.GetString(r.HasValueSequence ? r.ValueSequence.ToArray() : r.ValueSpan.ToArray()),
        JsonTokenType.True => "true",
        JsonTokenType.False => "false",
        _ => throw new JsonException("Expected a string"),
    };

    public override void Write(Utf8JsonWriter w, string value, JsonSerializerOptions o) => w.WriteStringValue(value);
}

public sealed class LenientIntConverter : JsonConverter<int>
{
    public override int Read(ref Utf8JsonReader r, Type t, JsonSerializerOptions o)
    {
        if (r.TokenType == JsonTokenType.Number && r.TryGetInt32(out var n)) return n;
        if (r.TokenType == JsonTokenType.String && int.TryParse(r.GetString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out n)) return n;
        throw new JsonException("Expected an integer");
    }

    public override void Write(Utf8JsonWriter w, int value, JsonSerializerOptions o) => w.WriteNumberValue(value);
}

public sealed class LenientDoubleConverter : JsonConverter<double>
{
    public override double Read(ref Utf8JsonReader r, Type t, JsonSerializerOptions o)
    {
        if (r.TokenType == JsonTokenType.Number) return r.GetDouble();
        if (r.TokenType == JsonTokenType.String && double.TryParse(r.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var d)) return d;
        throw new JsonException("Expected a number");
    }

    public override void Write(Utf8JsonWriter w, double value, JsonSerializerOptions o) => w.WriteNumberValue(value);
}

public sealed class LenientBoolConverter : JsonConverter<bool>
{
    public override bool Read(ref Utf8JsonReader r, Type t, JsonSerializerOptions o) => r.TokenType switch
    {
        JsonTokenType.True => true,
        JsonTokenType.False => false,
        JsonTokenType.String when r.ValueTextEquals("true") => true,
        JsonTokenType.String when r.ValueTextEquals("false") => false,
        _ => throw new JsonException("Expected true or false"),
    };

    public override void Write(Utf8JsonWriter w, bool value, JsonSerializerOptions o) => w.WriteBooleanValue(value);
}
