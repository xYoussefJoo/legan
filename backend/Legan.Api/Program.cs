using Legan.Api.Endpoints;
using Legan.Application;
using Legan.Application.Abstractions;
using Legan.Infrastructure;
using Legan.Infrastructure.Persistence;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.HttpOverrides;

// LEGAN — university exam invigilation scheduler.
// Composition root: rules live in Legan.Domain, use cases in Legan.Application, storage in Legan.Infrastructure.
// The whole schedule is still one JSON document (State row 1); the distribution engine runs in the admin browser
// (wwwroot/scheduler.js) and the server validates and stores.

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseWebRoot("wwwroot");
builder.WebHost.ConfigureKestrel(o => o.AddServerHeader = false);   // no "Server: Kestrel" banner
builder.Services.AddLeganApplication();
builder.Services.AddLeganInfrastructure(builder.Environment.ContentRootPath);
builder.Services.AddResponseCompression(o => { o.EnableForHttps = true; });
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "legan_admin";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
    o.ExpireTimeSpan = TimeSpan.FromHours(10);
    o.SlidingExpiration = true;
    o.LoginPath = "/";
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
});
builder.Services.AddAuthorization();

var app = builder.Build();

// ---------- Pipeline ----------
// Behind Nginx every request comes from 127.0.0.1: take the visitor's address and scheme from the proxy's headers,
// so lockouts are per visitor, setup is local-only for real, and https cookies are Secure.
// Only loopback is trusted by default, so these headers are ignored from anywhere else.
app.UseForwardedHeaders(new ForwardedHeadersOptions
{
    ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,
});
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "DENY";
    h["Referrer-Policy"] = "strict-origin-when-cross-origin";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    h["Content-Security-Policy"] =
        // Next.js static export emits inline bootstrap/hydration scripts; hashes would change with every build,
        // so scripts from this origin plus inline scripts are allowed. Everything else stays self-only.
        "default-src 'self'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; " +
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
    await next();
});
app.UseResponseCompression();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        var path = ctx.Context.Request.Path.Value ?? "";
        // Next.js puts a content hash in every /_next/static/ file name, so a new build always gets new URLs.
        ctx.Context.Response.Headers.CacheControl =
            path.StartsWith("/_next/static/") ? "public,max-age=31536000,immutable"
            : path.StartsWith("/assets/") ? "public,max-age=604800"
            : "no-cache";
    }
});
app.UseAuthentication();
app.UseAuthorization();

using (var scope = app.Services.CreateScope())
{
    await DbInitializer.InitializeAsync(scope.ServiceProvider.GetRequiredService<AppDb>(), scope.ServiceProvider.GetRequiredService<ISeedSource>(), scope.ServiceProvider.GetRequiredService<IClock>());
}

// ---------- Endpoints ----------
app.MapPublicEndpoints();
app.MapAdminAuthEndpoints();
app.MapAdminStateEndpoints();
app.MapAdminRequestEndpoints();
app.MapArchiveAuditEndpoints();

app.Run();

public partial class Program;
