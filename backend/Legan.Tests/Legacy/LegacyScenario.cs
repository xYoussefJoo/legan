using Legan.Tests.Support;

namespace Legan.Tests.Legacy;

// The accounts and files of the legacy database fixture, built once by the pre-refactor code (git tag `pre-refactor`).
public static class LegacyScenario
{
    public const string DeanUser = LeganFactory.DeanUser, DeanPassword = LeganFactory.DeanPassword;
    public const string CoordUser = LeganFactory.CoordUser, CoordPassword = LeganFactory.CoordPassword;

    public static string FixtureDir => Path.Combine(Paths.Tests, "Legacy", "Fixtures", "legacy");
    public static string Db => Path.Combine(FixtureDir, "legacy.db");
    public static string Expected(string name) => Path.Combine(FixtureDir, "expected", name + ".json");
}
