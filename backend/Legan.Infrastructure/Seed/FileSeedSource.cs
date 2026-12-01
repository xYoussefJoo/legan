using System.Text.Json.Nodes;
using Legan.Application.Abstractions;
using Legan.Domain.Schedule;
using Legan.Domain.Serialization;

namespace Legan.Infrastructure.Seed;

// Reads <content root>/seed.json on every call, as the original server did.
public sealed class FileSeedSource(string contentRoot) : ISeedSource
{
    public string ReadSeedJson() => File.ReadAllText(Path.Combine(contentRoot, "seed.json"));

    public ScheduleState ReadSeed() => LeganJson.Read<ScheduleState>(JsonNode.Parse(ReadSeedJson())!);
}
