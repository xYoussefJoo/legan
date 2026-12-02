using System.Net;
using System.Text.Json.Nodes;
using Legan.Tests.Support;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Legan.Tests.Characterisation;

public class AdminAuthTests
{
    static async Task AssertError(HttpResponseMessage r, HttpStatusCode status, string error, string code)
    {
        Assert.Equal(status, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["error"] = error, ["code"] = code }, await r.ReadJson());
    }

    static async Task AssertOk(HttpResponseMessage r)
    {
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        JsonAssert.Equal(new JsonObject { ["ok"] = true }, await r.ReadJson());
    }

    static object Dean(string? name = "Dean", string password = LeganFactory.DeanPassword) =>
        new { username = LeganFactory.DeanUser, name, password };

    [Fact]
    public async Task Session_anonymous()
    {
        using var f = new LeganFactory();
        var body = await (await f.Client().GetAsync("/api/admin/session")).ReadJson();
        JsonAssert.Equal(new JsonObject { ["authenticated"] = false, ["username"] = null, ["name"] = "", ["role"] = null }, body);
    }

    [Fact]
    public async Task NeedsSetup_before_and_after()
    {
        using var f = new LeganFactory();
        JsonAssert.Equal(new JsonObject { ["needed"] = true, ["requiresToken"] = false }, await (await f.Client().GetAsync("/api/admin/needs-setup")).ReadJson());
        JsonAssert.Equal(new JsonObject { ["needed"] = true, ["requiresToken"] = true }, await (await f.Client("10.1.1.1").GetAsync("/api/admin/needs-setup")).ReadJson());
        await AssertOk(await f.Client().Post("/api/admin/setup", Dean()));
        JsonAssert.Equal(new JsonObject { ["needed"] = false, ["requiresToken"] = false }, await (await f.Client().GetAsync("/api/admin/needs-setup")).ReadJson());
    }

    [Fact]
    public async Task Setup_from_remote_without_token_403()
    {
        using var f = new LeganFactory();
        Assert.Equal(HttpStatusCode.Forbidden, (await f.Client("10.1.1.1").Post("/api/admin/setup", Dean())).StatusCode);
    }

    [Fact]
    public async Task Setup_with_token_header_ok()
    {
        Environment.SetEnvironmentVariable("LEGAN_SETUP_TOKEN", "t0k");
        try
        {
            using var f = new LeganFactory();
            var c = f.Client("10.1.1.1");
            var wrong = new HttpRequestMessage(HttpMethod.Post, "/api/admin/setup") { Content = JsonContent(Dean()) };
            wrong.Headers.Add("X-Setup-Token", "nope");
            Assert.Equal(HttpStatusCode.Forbidden, (await c.SendAsync(wrong)).StatusCode);
            var right = new HttpRequestMessage(HttpMethod.Post, "/api/admin/setup") { Content = JsonContent(Dean()) };
            right.Headers.Add("X-Setup-Token", "t0k");
            await AssertOk(await c.SendAsync(right));
        }
        finally { Environment.SetEnvironmentVariable("LEGAN_SETUP_TOKEN", null); }
    }

    static HttpContent JsonContent(object o) => System.Net.Http.Json.JsonContent.Create(o);

    [Fact]
    public async Task Setup_twice_409()
    {
        using var f = new LeganFactory();
        await AssertOk(await f.Client().Post("/api/admin/setup", Dean()));
        await AssertError(await f.Client().Post("/api/admin/setup", Dean()), HttpStatusCode.Conflict, "Already configured", "configured");
    }

    [Fact]
    public async Task Setup_validation()
    {
        using var f = new LeganFactory();
        var c = f.Client();
        await AssertError(await c.Post("/api/admin/setup", new { username = "A!", name = "x", password = LeganFactory.DeanPassword }), HttpStatusCode.BadRequest, "Invalid username", "username");
        await AssertError(await c.Post("/api/admin/setup", new { username = "dean", name = "x", password = "123456789" }), HttpStatusCode.BadRequest, "Password must have 10+ characters", "weak");
        await AssertOk(await c.Post("/api/admin/setup", new { username = "  Dean ", name = "  ", password = LeganFactory.DeanPassword }));
        await AssertOk(await c.Post("/api/admin/login", new { username = "DEAN", password = LeganFactory.DeanPassword }));
        var users = await (await c.GetAsync("/api/admin/users")).ReadJson();
        Assert.Equal("dean", (string)users[0]!["username"]!);
        Assert.Equal("العميد", (string)users[0]!["name"]!);
        Assert.Equal("dean", (string)users[0]!["role"]!);
    }

    [Fact]
    public async Task Login_bad_then_lockout()
    {
        using var f = new LeganFactory();
        await AssertOk(await f.Client().Post("/api/admin/setup", Dean()));
        var c = f.Client("10.2.2.2");
        for (var i = 0; i < 5; i++)
            await AssertError(await c.Post("/api/admin/login", new { username = "dean", password = "wrong-password" }), HttpStatusCode.Unauthorized, "Wrong username or password", "badpass");
        await AssertError(await c.Post("/api/admin/login", new { username = "dean", password = LeganFactory.DeanPassword }), (HttpStatusCode)429, "Too many attempts. Try again later.", "locked");
        await AssertOk(await f.Client("10.2.2.3").Post("/api/admin/login", new { username = "dean", password = LeganFactory.DeanPassword }));
    }

    [Fact]
    public async Task Login_sets_cookie_and_session()
    {
        using var f = new LeganFactory();
        await AssertOk(await f.Client().Post("/api/admin/setup", Dean()));
        var raw = f.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var r = await raw.Post("/api/admin/login", new { username = "dean", password = LeganFactory.DeanPassword });
        var cookie = string.Join(";", r.Headers.GetValues("Set-Cookie")).ToLowerInvariant();
        Assert.Contains("legan_admin=", cookie);
        Assert.Contains("httponly", cookie);
        Assert.Contains("samesite=strict", cookie);
        Assert.DoesNotContain("secure", cookie); // SameAsRequest over plain http

        var c = f.Client();
        await c.Post("/api/admin/login", new { username = "dean", password = LeganFactory.DeanPassword });
        JsonAssert.Equal(new JsonObject { ["authenticated"] = true, ["username"] = "dean", ["name"] = "Dean", ["role"] = "dean" }, await (await c.GetAsync("/api/admin/session")).ReadJson());
    }

    [Fact]
    public async Task Unauthenticated_admin_401()
    {
        using var f = new LeganFactory();
        var c = f.Client();
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/admin/state")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/admin/users")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/admin/audit")).StatusCode);
    }

    [Fact]
    public async Task Password_change()
    {
        using var f = new LeganFactory();
        var c = await f.AdminAsync();
        await AssertError(await c.Post("/api/admin/password", new { current = "nope-nope-nope", next = "new-pass-12345" }), HttpStatusCode.BadRequest, "Wrong password", "badpass");
        await AssertError(await c.Post("/api/admin/password", new { current = LeganFactory.DeanPassword, next = "short" }), HttpStatusCode.BadRequest, "Password must have 10+ characters", "weak");
        await AssertOk(await c.Post("/api/admin/password", new { current = LeganFactory.DeanPassword, next = "new-pass-12345" }));
        await AssertOk(await f.Client("10.3.3.3").Post("/api/admin/login", new { username = "dean", password = "new-pass-12345" }));
        Assert.Equal(HttpStatusCode.Unauthorized, (await f.Client("10.3.3.4").Post("/api/admin/login", new { username = "dean", password = LeganFactory.DeanPassword })).StatusCode);
    }

    [Fact]
    public async Task Users_crud_and_rules()
    {
        using var f = new LeganFactory();
        var dean = await f.AdminAsync();
        var coord = await f.AdminAsync("coordinator");
        var newUser = new { username = "sara", name = "Sara", role = "coordinator", password = "sara-pass-123" };
        Assert.Equal(HttpStatusCode.Forbidden, (await coord.Post("/api/admin/users", newUser)).StatusCode);
        await AssertOk(await dean.Post("/api/admin/users", newUser));
        await AssertError(await dean.Post("/api/admin/users", newUser), HttpStatusCode.Conflict, "Username exists", "exists");
        await AssertError(await dean.Post("/api/admin/users", new { username = "bad!", name = "B", role = "coordinator", password = "xxxxxxxxxxxx" }), HttpStatusCode.BadRequest, "Invalid username", "username");
        await AssertError(await dean.Post("/api/admin/users", new { username = "omar", name = "Omar", role = "x", password = "xxxxxxxxxxxx" }), HttpStatusCode.BadRequest, "Invalid role", "role");
        await AssertError(await dean.Post("/api/admin/users", new { username = "omar", name = " ", role = "dean", password = "xxxxxxxxxxxx" }), HttpStatusCode.BadRequest, "Name is required", "name");
        await AssertError(await dean.Post("/api/admin/users", new { username = "omar", name = "Omar", role = "dean", password = "short" }), HttpStatusCode.BadRequest, "Password must have 10+ characters", "weak");

        var users = (await (await dean.GetAsync("/api/admin/users")).ReadJson()).AsArray();
        Assert.Equal(["dean", "coord", "sara"], users.Select(u => (string)u!["username"]!).ToArray());
        Assert.All(users, u => Assert.Equal(["id", "username", "name", "role"], u!.AsObject().Select(p => p.Key).ToArray()));
        int Id(string name) => (int)users.First(u => (string)u!["username"]! == name)!["id"]!;

        Assert.Equal(HttpStatusCode.Forbidden, (await coord.DeleteAsync($"/api/admin/users/{Id("sara")}")).StatusCode);
        await AssertError(await dean.DeleteAsync($"/api/admin/users/{Id("dean")}"), HttpStatusCode.BadRequest, "You cannot delete yourself", "self");
        Assert.Equal(HttpStatusCode.NotFound, (await dean.DeleteAsync("/api/admin/users/999")).StatusCode);
        await AssertOk(await dean.DeleteAsync($"/api/admin/users/{Id("sara")}"));

        // A second dean whose account is deleted keeps a dean cookie; with one dean left, deleting it is refused.
        await AssertOk(await dean.Post("/api/admin/users", new { username = "dean2", name = "Dean 2", role = "dean", password = "dean2-pass-123" }));
        var dean2 = f.Client();
        await AssertOk(await dean2.Post("/api/admin/login", new { username = "dean2", password = "dean2-pass-123" }));
        var all = (await (await dean.GetAsync("/api/admin/users")).ReadJson()).AsArray();
        var dean2Id = (int)all.First(u => (string)u!["username"]! == "dean2")!["id"]!;
        await AssertOk(await dean.DeleteAsync($"/api/admin/users/{dean2Id}"));
        await AssertError(await dean2.DeleteAsync($"/api/admin/users/{Id("dean")}"), HttpStatusCode.BadRequest, "At least one dean is required", "lastdean");
    }

    [Fact]
    public async Task Cross_origin_login_403()
    {
        using var f = new LeganFactory();
        var msg = new HttpRequestMessage(HttpMethod.Post, "/api/admin/login") { Content = JsonContent(new { username = "dean", password = "x" }) };
        msg.Headers.Add("Origin", "http://evil.test");
        Assert.Equal(HttpStatusCode.Forbidden, (await f.Client().SendAsync(msg)).StatusCode);
    }

    [Fact]
    public async Task Logout()
    {
        using var f = new LeganFactory();
        var c = await f.AdminAsync();
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsync("/api/admin/logout", null)).StatusCode);
        Assert.False((await (await c.GetAsync("/api/admin/session")).ReadJson())["authenticated"]!.GetValue<bool>());
    }
}
