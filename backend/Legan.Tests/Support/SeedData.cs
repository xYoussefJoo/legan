using System.Text.Json.Nodes;

namespace Legan.Tests.Support;

public static class SeedData
{
    public static JsonObject Load() => JsonNode.Parse(File.ReadAllText(Path.Combine(Paths.Api, "seed.json")))!.AsObject();
}
