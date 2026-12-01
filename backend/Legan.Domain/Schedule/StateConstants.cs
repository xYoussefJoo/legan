namespace Legan.Domain.Schedule;

public static class StateConstants
{
    public static readonly string[] Roles = ["head", "proctor", "reserve"];
    public static readonly string[] RequestKinds = ["emergency", "leave", "teaching", "mission", "other"];
    public static readonly string[] UserRoles = ["dean", "coordinator"];
    public static readonly string[] ResetScopes = ["assignments", "schedule", "all", "fresh", "seed"];
    public const string CodePattern = @"^\d{6}$";
}
