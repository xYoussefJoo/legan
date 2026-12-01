namespace Legan.Application.Common;

public sealed record Result<T>(T? Value, Failure? Error)
{
    public bool Ok => Error is null;

    public static Result<T> Success(T value) => new(value, null);
    public static Result<T> Fail(Failure error) => new(default, error);

    public static implicit operator Result<T>(T value) => Success(value);
    public static implicit operator Result<T>(Failure error) => Fail(error);
}
