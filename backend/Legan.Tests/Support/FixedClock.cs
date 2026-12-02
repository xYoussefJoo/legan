using Legan.Application.Abstractions;

namespace Legan.Tests.Support;

// "Today" fixed for tests (the seed's exams are in Nov 2026); UtcNow stays real.
public sealed class FixedClock(string today) : IClock
{
    public DateTime UtcNow => DateTime.UtcNow;
    public string EgyptToday() => today;
}
