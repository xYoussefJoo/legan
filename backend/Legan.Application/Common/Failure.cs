namespace Legan.Application.Common;

// A use case's failure, mapped to HTTP by the API. With no Code, the response has no body.
public sealed record Failure(int Status, string? Code = null, string? Message = null, int? Rev = null)
{
    public static Failure Invalid(string message) => new(400, "invalid", message);
    public static readonly Failure Forbidden = new(403);
    public static readonly Failure NotFound = new(404);
}
