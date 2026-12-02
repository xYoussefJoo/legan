namespace Legan.Application.Abstractions;

public interface IClock
{
    DateTime UtcNow { get; }

    // Today's date in Egypt, "yyyy-MM-dd".
    string EgyptToday();
}
