using Legan.Domain.Schedule;

namespace Legan.Application.Abstractions;

// The original data set (seed.json).
public interface ISeedSource
{
    string ReadSeedJson();
    ScheduleState ReadSeed();
}
