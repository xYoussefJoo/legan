using System.Globalization;
using Legan.Application.Abstractions;

namespace Legan.Infrastructure.Time;

public sealed class SystemClock : IClock
{
    public DateTime UtcNow => DateTime.UtcNow;

    public string EgyptToday() => TimeZoneInfo.ConvertTimeBySystemTimeZoneId(DateTime.UtcNow, OperatingSystem.IsWindows() ? "Egypt Standard Time" : "Africa/Cairo")
        .ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
