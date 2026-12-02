using System.Globalization;

namespace Legan.Domain.Schedule;

// Dates are "yyyy-MM-dd" and times "HH:mm" everywhere in the stored document.
public static class DateText
{
    public static bool IsDate(string s) => DateOnly.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
    public static bool IsTime(string s) => TimeOnly.TryParseExact(s, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
    public static int DayNumber(string date) => DateOnly.ParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture).DayNumber;
}
