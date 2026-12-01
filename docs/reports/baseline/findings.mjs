// Findings for the baseline Performance & Security Report (pre-refactor build, tag `pre-refactor`).
// Build: node backend/perf/health-report.mjs docs/reports/baseline/findings.mjs docs/reports/baseline
export default {
  project: 'LEGAN (لِجان)',
  client: 'LEGAN',
  host: 'localhost:5190',
  date: '2026-12-01',
  stage: 'Baseline before the Clean Architecture refactor (git tag pre-refactor)',
  file: 'legan-performance-security-report.pdf',
  scope: 'Live checks on the pre-refactor build running locally in Release mode (`dotnet run -c Release`, fresh copy of the seed data): response headers with `curl -sI`, passive exposure checks (HEAD/GET on exact paths only), page weight per file, Lighthouse 13.6 via Edge headless (mobile with simulated Slow 4G + 4x CPU, and desktop), a back-end latency benchmark (`backend/perf/bench.mjs`), and `dotnet list package --vulnerable`. Source review of `backend/Legan.Api/Program.cs` and `wwwroot/index.html`. **Not measured:** the production deployment (HTTPS, TLS, HTTP/2, reverse proxy, hosting limits) because none was available; field data (real users); load beyond one sequential client. These are CHECK items. Back-end focus: frontend findings are recorded but out of scope for the current project, which changes no behaviour.',
  summary: 'The back-end is in good shape for its size: strict security headers and CSP, HttpOnly + SameSite=Strict admin cookie, PBKDF2 passwords, per-IP lockouts on login and access codes, Brotli compression, no exposed files, and fast endpoints (all reads under 17 ms p50; a full schedule save is 62 ms p50). The **main security gap** is a **High-severity advisory in the transitive SQLite native library** (`SQLitePCLRaw.lib.e_sqlite3 2.1.6`); the next are deployment-dependent: HTTPS/HSTS/Secure cookie and, behind a reverse proxy, the real client IP. The **main performance risk** is the mobile first load (Lighthouse 77: LCP 3.5 s, TBT 500 ms) from render-blocking Google Fonts and ~290 KB of unminified JS/CSS revalidated on every visit.',
  summaryRows: [
    ['Dependencies', '`SQLitePCLRaw.lib.e_sqlite3 2.1.6` has a High advisory (GHSA-2m69-gcr7-jv3q)', 'FIX'],
    ['Security headers', 'CSP, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, Permissions-Policy all served', 'OK'],
    ['Transport', 'HSTS absent; HTTPS depends on deployment; cookie Secure = SameAsRequest', 'CHECK'],
    ['Client IP', 'No forwarded-headers handling: behind a proxy, lockouts and the localhost-only setup see the proxy IP', 'CHECK'],
    ['Rate limiting', 'Login 5 / 10 min, access/track codes 10 / 10 min per IP; 10 pending requests per member', 'OK'],
    ['Exposure', '`.git`, `.env`, `legan.db`, `seed.json`, `appsettings.json` all 404; malformed JSON → bare 400', 'OK'],
    ['Server banner', '`Server: Kestrel` on every response', 'FIX'],
    ['Back-end latency', 'Reads 1–16 ms p50; full state save 62 ms p50 (single write lock)', 'OK'],
    ['Compression', 'Brotli/gzip on HTML, JS, CSS and API (schedule 246 KB → 21 KB)', 'OK'],
    ['Mobile first load', 'Lighthouse mobile 77: LCP 3.5 s, TBT 500 ms', 'FIX'],
    ['Fonts', 'Google Fonts CSS is render-blocking; 2 families, 7 weights, third-party', 'FIX'],
    ['Accessibility', 'Admin link without a name; brand logo unsized; low-contrast small text', 'FIX'],
  ],
  performance: [
    { obs: 'Host: ASP.NET Core 8 Kestrel serving `wwwroot` and the API from one process; SQLite file DB; no CDN.', impact: 'Fine for a faculty-internal tool; a CDN would add little at this size.', status: 'OK' },
    { obs: 'Response compression enabled for every text response; Brotli served when requested (`/api/public/schedule` 246,322 → 21,246 bytes).', impact: '≈ 91% less transfer for the biggest API payload.', status: 'OK' },
    { obs: 'HTTP/2 / HTTP/3 not testable: local Kestrel serves plain HTTP/1.1.', impact: '33 requests on first load benefit from HTTP/2 multiplexing in production.', status: 'CHECK' },
    { obs: 'Static files: `Cache-Control: no-cache` + ETag; files are versioned with `?v=5.8`. Every visit revalidates all 19 files (304s).', impact: '19 extra round trips per visit on slow networks, although the version query already busts caches.', status: 'FIX' },
    { obs: 'Images: `aitu-logo.png` 31 KB, `aitu-icon.png` 7 KB, `mark.svg`; brand logo `<img class="brand-logo">` has no width/height.', impact: 'Small files; missing dimensions risk layout shift (CLS measured 0 today).', status: 'FIX' },
    { obs: '17 scripts + 1 stylesheet, 718 KB raw / 291 KB compressed, unminified, no bundling (by design: no build step). Lighthouse: ~80 KB unused JS, ~48 KB unused CSS; `app.js` 1.1 s CPU on throttled mobile.', impact: 'Main cause of TBT 500 ms and LCP 3.5 s on mobile.', status: 'FIX' },
    { obs: 'Fonts from `fonts.googleapis.com` (IBM Plex Sans Arabic 400–700, Inter 500–700, `display=swap`); render-blocking per Lighthouse (est. 380 ms on desktop).', impact: 'Blocks first paint; third-party request on every cold visit.', status: 'FIX' },
    { obs: 'No video, no third-party scripts, no analytics.', impact: 'Nothing to defer.', status: 'OK' },
    { obs: 'Back-end: every request parses the whole schedule JSON row; a save rewrites it (PUT 62 ms p50 / 71 ms p95), serialised by one lock.', impact: 'Fine today; caps saves at ≈ 16/s (calculation). Project 2 (real tables) addresses it.', status: 'CHECK' },
  ],
  perfRecs: [
    '**Self-host the two font families, subset to Arabic + Latin, keep only the weights in use**, and preload the main one; drop the `fonts.googleapis.com` and `fonts.gstatic.com` CSP sources afterwards.',
    '**Give versioned static files a long cache**: when the request has `?v=`, send `Cache-Control: public, max-age=31536000, immutable`; keep `no-cache` for `index.html`. Removes 19 revalidations per visit.',
    '**Add `width`/`height` to `.brand-logo`** to lock its box before the image loads.',
    '**Optional build step** (minify + concatenate the 17 scripts) only if the mobile score matters to users; it conflicts with the "no build step" rule, so it is the owner’s call.',
    '**Keep the latency benchmark** (`backend/perf/bench.mjs`) as the regression check for the refactor (budget: p50 and p95 ≤ 120% of this baseline).',
  ],
  security: [
    { obs: '`dotnet list package --vulnerable --include-transitive`: `SQLitePCLRaw.lib.e_sqlite3 2.1.6` — **High**, GHSA-2m69-gcr7-jv3q (via `Microsoft.EntityFrameworkCore.Sqlite 8.0.11`). No other findings.', impact: 'Known vulnerability in the native SQLite library that stores all data.', status: 'FIX' },
    { obs: 'Headers on every response: CSP (`default-src \'self\'; script-src \'self\'; frame-ancestors \'none\'; …`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.', impact: 'Strong baseline; CSP blocks inline scripts.', status: 'OK' },
    { obs: '`Strict-Transport-Security` not sent; local run is HTTP only, so HTTPS and the certificate could not be checked.', impact: 'Without HTTPS + HSTS the admin cookie and access codes travel in clear text.', status: 'CHECK' },
    { obs: 'Admin cookie `legan_admin`: HttpOnly, SameSite=Strict, 10 h sliding; `SecurePolicy = SameAsRequest` (not Secure over HTTP).', impact: 'Secure only if the site is served over HTTPS end to end.', status: 'CHECK' },
    { obs: 'No `UseForwardedHeaders`: `IsLocal()` and the lockout dictionaries use `Connection.RemoteIpAddress`.', impact: 'Behind IIS/nginx on the same machine, every visitor looks like localhost: one shared lockout bucket, and `/api/admin/setup` (only while no admin exists) is open to anyone.', status: 'CHECK' },
    { obs: 'Every write endpoint checks `SameOrigin()`; admin endpoints need the cookie (401 otherwise); dean-only actions enforced.', impact: 'CSRF and privilege checks in place.', status: 'OK' },
    { obs: 'Rate limits: login 5 failures / 10 min per IP, access and tracking codes 10 / 10 min per IP, max 10 pending requests per member. In-memory: reset on restart.', impact: 'Brute force on 6-digit codes is slowed; a restart clears counters.', status: 'OK' },
    { obs: 'Server-side validation with length caps on every field (`ValidateState`, `BuildRequest`); public projections exclude phone, access code and excuse reason.', impact: 'Input and data-exposure rules in one place.', status: 'OK' },
    { obs: 'Passive exposure: `/.git/config`, `/.env`, `/legan.db`, `/seed.json`, `/appsettings.json`, `/Program.cs` → 404; no directory listing; malformed JSON → 400 with no body or stack trace.', impact: 'Nothing sensitive is served.', status: 'OK' },
    { obs: '`Server: Kestrel` header on every response.', impact: 'Minor information disclosure.', status: 'FIX' },
    { obs: 'Secrets: none in client files; `LEGAN_SETUP_TOKEN` read from the environment.', impact: '—', status: 'OK' },
  ],
  headersBlock: `// 1) Patch the native SQLite library (csproj). Use the patched version named in GHSA-2m69-gcr7-jv3q,
//    then confirm: dotnet list backend/Legan.sln package --vulnerable --include-transitive
<PackageReference Include="SQLitePCLRaw.bundle_e_sqlite3" Version="<patched 2.1.x>" />

// 2) Hide the server banner
builder.WebHost.ConfigureKestrel(o => o.AddServerHeader = false);

// 3) Behind a reverse proxy only: trust it and use the real client IP
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.KnownProxies.Add(IPAddress.Parse("127.0.0.1"));   // the proxy's address
});
app.UseForwardedHeaders();          // first in the pipeline

// 4) Once HTTPS is in place
if (!app.Environment.IsDevelopment()) { app.UseHsts(); app.UseHttpsRedirection(); }
// and in AddCookie(...): o.Cookie.SecurePolicy = CookieSecurePolicy.Always;

// The existing CSP is already enforced; if fonts are self-hosted, tighten it to:
// "... style-src 'self' 'unsafe-inline'; font-src 'self'; ..."  (test as Content-Security-Policy-Report-Only first)`,
  formRecs: [
    '**Keep the per-IP lockouts**, and fix the client IP behind a proxy (block 3 above) so one attacker cannot lock out every member.',
    '**Persist or widen lockouts only if abuse appears**: counters live in memory and reset on restart; acceptable for an internal tool.',
    '**No CAPTCHA needed**: the absence-request form only works with a valid 6-digit member code and is capped at 10 pending requests per member.',
  ],
  deployRecs: [
    '**Serve over HTTPS only** (IIS, nginx or Kestrel with a certificate); then enable HSTS and `CookieSecurePolicy.Always`.',
    '**Set `LEGAN_SETUP_TOKEN` for remote setup**, and create the dean account before the site is reachable from the network.',
    '**Back up `legan.db`** with the server stopped, or with SQLite’s backup API; it holds staff codes, phones and password hashes.',
    '**Keep the GitHub repository private** (`seed.json` holds real access codes and phone numbers) and enable Dependabot **security updates only**.',
  ],
  seo: [
    { obs: '`<title>` and `<meta name="description">` present (Arabic).', impact: '—', status: 'OK' },
    { obs: '`viewport` and `theme-color` (#03309a) present.', impact: '—', status: 'OK' },
    { obs: 'No Open Graph / Twitter tags, no canonical, no robots.txt / sitemap.', impact: 'Internal tool: link previews in WhatsApp/Telegram show no image. Decide if the public schedule should be indexed at all.', status: 'CHECK' },
    { obs: 'Lighthouse: `<a class="btn outline sm" href="#admin">` has no accessible name.', impact: 'Screen readers announce an unnamed link.', status: 'FIX' },
    { obs: 'Brand logo `alt=""` (treated as decorative).', impact: 'Fine if the faculty name is in text next to it; otherwise needs alt text.', status: 'CHECK' },
    { obs: 'Lighthouse desktop: `<small>` text fails colour contrast.', impact: 'Hard to read on projectors and in sunlight.', status: 'FIX' },
    { obs: 'Lighthouse accessibility 96 (mobile) / 97 (desktop); SEO 100; best practices 100.', impact: '—', status: 'OK' },
  ],
  verify: [
    ['HTTPS, HSTS and headers on the real deployment', '`curl -sI https://<host>/` and securityheaders.com'],
    ['TLS and overall hardening', 'MDN HTTP Observatory (developer.mozilla.org/observatory); SSL Labs'],
    ['Cookie is Secure in production', 'Browser DevTools > Application > Cookies > `legan_admin` shows Secure'],
    ['Real client IP behind a proxy', 'From another machine: `GET /api/admin/needs-setup` must return `requiresToken: true`'],
    ['HTTP/2 in production', '`curl -sI --http2 https://<host>/` shows `HTTP/2`'],
    ['Real performance and Core Web Vitals', 'pagespeed.web.dev (mobile and desktop) on the deployed URL; WebPageTest.org'],
    ['Back-end latency regression', '`node backend/perf/bench.mjs http://localhost:5190 out.json` on a fresh seed DB'],
    ['Dependency vulnerabilities', '`dotnet list backend/Legan.sln package --vulnerable --include-transitive`; GitHub Dependabot security updates'],
    ['Open Graph previews', 'Paste the URL into a WhatsApp/Telegram chat or opengraph.xyz'],
    ['Logo alt text', 'Read the page with NVDA or Narrator; check the faculty name is announced'],
  ],
  actions: [
    'Patch `SQLitePCLRaw` to the version fixed in GHSA-2m69-gcr7-jv3q; confirm `dotnet list … --vulnerable` reports nothing.',
    'Deploy over HTTPS, then turn on HSTS and `CookieSecurePolicy.Always`; confirm with `curl -sI` and securityheaders.com.',
    'If a reverse proxy is used, configure forwarded headers with the known proxy; confirm `needs-setup` shows `requiresToken: true` remotely.',
    'Self-host and subset the fonts; confirm Lighthouse mobile no longer lists render-blocking font CSS.',
    'Send a 1-year immutable cache for `?v=`-versioned files; confirm a second visit makes no 304 requests.',
    'Name the `#admin` link, size the logo, darken `<small>` text; confirm Lighthouse accessibility 100.',
    'Remove the `Server` header; confirm with `curl -sI`.',
  ],
  capacityWhy: 'No load test was run: the benchmark used one sequential client. The model uses the measured first-load request count and page weight from Lighthouse. Back-end note (also a calculation): saves are serialised by one lock at 62 ms each, so at most ≈ 16 schedule saves per second; reads are not locked.',
  howToRead: [
    'LEGAN has ~130 staff and a handful of admins: even the Heavy line at 250 users is far beyond expected peak use (results day).',
    'Static files are cheap; with no CDN the server’s own bandwidth carries every first visit, so check the host’s upload speed.',
    'Dynamic endpoints are the real bottleneck: `PUT /api/admin/state` (whole schedule, serialised) and `POST /api/public/me` (rate-limited). Test them separately with the k6 script.',
    'Check the hosting plan’s data-transfer limits before publishing the schedule to all students.',
  ],
  assumptions: 'requests per visit = 33 (Lighthouse first load); first-visit size from Lighthouse; read times 8 / 5 / 3 s; cached repeat visits are lighter than modelled.',
  limitations: 'findings come from a local run of the pre-refactor build at the time of review; no production deployment was available; no intrusive or active security testing was performed. Share a PageSpeed run, `curl -sI` output from the real host, and the k6 summary to update this report.',
};
