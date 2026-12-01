namespace Legan.Application.Contracts;

// Request bodies, unchanged from the original server (same names and properties, bound from camelCase JSON).
public record Credentials(string? Username, string? Password);
public record UserInput(string? Username, string? Name, string? Role, string? Password);
public record PasswordChange(string? Current, string? Next);
public record CodeInput(string? Code);
public record RequestInput(string? Code, string? Kind, string? DateFrom, string? DateTo, string? Start, string? End, string? Reason, int[]? Weekdays = null, string[]? Dates = null);
public record AdminRequestInput(string? StaffId, string? Kind, string? DateFrom, string? DateTo, string? Start, string? End, string? Reason, string? Note, int[]? Weekdays = null, string[]? Dates = null);
public record DecisionInput(string? Status, string? Note);
public record ResetInput(string? Scope);
public record ArchiveInput(string? Name, string? Note);
