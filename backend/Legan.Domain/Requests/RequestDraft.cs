namespace Legan.Domain.Requests;

// What a member or an admin typed into the absence-request form, before validation.
public sealed record RequestDraft(string? Kind, string? DateFrom, string? DateTo, string? Start, string? End, string? Reason, int[]? Weekdays, string[]? Dates);
