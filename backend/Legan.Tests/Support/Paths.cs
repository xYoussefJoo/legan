namespace Legan.Tests.Support;

public static class Paths
{
    // backend/ folder of the source tree, found by walking up from the test binaries.
    public static string Backend { get; } = Find();

    public static string Api => Path.Combine(Backend, "Legan.Api");
    public static string Tests => Path.Combine(Backend, "Legan.Tests");

    static string Find()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, "Legan.sln"))) dir = dir.Parent;
        return dir?.FullName ?? throw new InvalidOperationException("Legan.sln not found above " + AppContext.BaseDirectory);
    }
}
