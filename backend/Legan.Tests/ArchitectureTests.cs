using System.Reflection;
using System.Xml.Linq;
using Legan.Tests.Support;
using Xunit;

namespace Legan.Tests;

// The dependency rule: Domain ← Application ← Infrastructure ← Api.
// Checked twice: on the declared project references (what the compiler allows) and on the compiled assemblies (what is used).
public class ArchitectureTests
{
    static string[] Refs(Assembly a) => a.GetReferencedAssemblies().Select(r => r.Name!).ToArray();

    static string[] ProjectRefs(string project) =>
        XDocument.Load(Path.Combine(Paths.Backend, project, project + ".csproj")).Descendants("ProjectReference")
            .Select(e => Path.GetFileNameWithoutExtension(e.Attribute("Include")!.Value.Replace('\\', '/'))).OrderBy(x => x).ToArray();

    static string[] Packages(string project) =>
        XDocument.Load(Path.Combine(Paths.Backend, project, project + ".csproj")).Descendants("PackageReference")
            .Select(e => e.Attribute("Include")!.Value).ToArray();

    static readonly Assembly Domain = typeof(Legan.Domain.AssemblyMarker).Assembly;
    static readonly Assembly Application = typeof(Legan.Application.AssemblyMarker).Assembly;
    static readonly Assembly Infrastructure = typeof(Legan.Infrastructure.AssemblyMarker).Assembly;

    static bool Framework(string n) => n.StartsWith("Microsoft.EntityFrameworkCore") || n.StartsWith("Microsoft.AspNetCore");

    [Fact]
    public void Dependency_rule_holds()
    {
        Assert.Empty(ProjectRefs("Legan.Domain"));
        Assert.Empty(Packages("Legan.Domain"));
        Assert.Equal(["Legan.Domain"], ProjectRefs("Legan.Application"));
        Assert.DoesNotContain(Packages("Legan.Application"), Framework);
        Assert.Equal(["Legan.Application", "Legan.Domain"], ProjectRefs("Legan.Infrastructure"));
        Assert.Equal(["Legan.Application", "Legan.Infrastructure"], ProjectRefs("Legan.Api"));

        Assert.DoesNotContain(Refs(Domain), n => n.StartsWith("Legan.") || Framework(n));
        Assert.All(Refs(Application).Where(n => n.StartsWith("Legan.")), n => Assert.Equal("Legan.Domain", n));
        Assert.DoesNotContain(Refs(Application), Framework);
        Assert.DoesNotContain("Legan.Api", Refs(Infrastructure));
    }
}
