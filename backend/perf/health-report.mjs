// Builds the Performance & Security Report (HTML → PDF via Edge headless).
// Usage: node backend/perf/health-report.mjs <findings.mjs> <report dir>
// The report dir must hold bench.json and lighthouse-summary.json (written by bench.mjs and the Lighthouse run).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [findingsPath, dir] = process.argv.slice(2).map(p => resolve(p));
const F = (await import(pathToFileURL(findingsPath))).default;
const bench = JSON.parse(readFileSync(join(dir, 'bench.json'), 'utf8'));
const lh = JSON.parse(readFileSync(join(dir, 'lighthouse-summary.json'), 'utf8'));
const baseline = F.compareTo && existsSync(F.compareTo) ? JSON.parse(readFileSync(F.compareTo, 'utf8')) : null;

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
const status = s => `<b class="st ${s}">${s}</b>`;
const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const obsTable = items => table(['Observation', 'Impact / risk', 'Status'], items.map(i => [md(i.obs), md(i.impact), status(i.status)]));

// ---- Capacity model (calculation, not measurement) ----
const typicalReq = lh.mobile.requests;
const firstMB = lh.mobile.bytes / 1024 / 1024;
const scenarios = [
  { name: 'Light', req: typicalReq * 0.6, read: 8, why: 'Cached assets (304s), member checks one schedule' },
  { name: 'Typical', req: typicalReq, read: 5, why: `Measured first-load request count (${typicalReq}); normal browsing` },
  { name: 'Heavy', req: typicalReq * 1.6, read: 3, why: 'Cold cache, admin switching tabs and saving' },
];
const users = [25, 100, 250, 500, 1000, 2500];
const rps = (u, s) => (u / s.read) * s.req;
const fmt = (n, d = 1) => n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const capRows = users.map(u => [u.toLocaleString('en-US'), ...scenarios.map(s => fmt(rps(u, s)))]);
const typical = scenarios[1];
const bwRows = [100, 500, 1000].map(u => { const vps = u / typical.read; return [u.toLocaleString('en-US'), fmt(vps), fmt(vps * firstMB * 8), fmt(vps * 3600 * firstMB / 1024, 2)]; });

function chart() {
  const W = 640, H = 260, L = 60, B = 36, T = 16, R = 110;
  const maxY = Math.max(...users.map(u => rps(u, scenarios[2])));
  const x = u => L + (W - L - R) * (users.indexOf(u) / (users.length - 1));
  const y = v => T + (H - T - B) * (1 - v / maxY);
  const colors = ['#2e7d32', '#b0182e', '#1f4e9a'];
  const lines = scenarios.map((s, i) => `<polyline fill="none" stroke="${colors[i]}" stroke-width="2.5" points="${users.map(u => `${x(u)},${y(rps(u, s))}`).join(' ')}"/><text x="${W - R + 8}" y="${y(rps(2500, s)) + 4}" fill="${colors[i]}" font-size="12">${s.name}</text>`).join('');
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(maxY * f)}" y2="${y(maxY * f)}" stroke="#ddd"/><text x="${L - 6}" y="${y(maxY * f) + 4}" font-size="11" text-anchor="end">${Math.round(maxY * f).toLocaleString('en-US')}</text>`).join('');
  const xt = users.map(u => `<text x="${x(u)}" y="${H - B + 16}" font-size="11" text-anchor="middle">${u.toLocaleString('en-US')}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="100%"><text x="${L}" y="11" font-size="12" font-weight="600">Requests / second vs concurrent users (calculation, not measured)</text>${ticks}${xt}<text x="${(W - R + L) / 2}" y="${H - 4}" font-size="11" text-anchor="middle">concurrent users</text>${lines}</svg>`;
}

// ---- Measured tables ----
const ms = v => fmt(v, 0) + ' ms';
const lhRows = [
  ['LCP', '2.5 s or less', ms(lh.mobile.LCP), ms(lh.desktop.LCP)],
  ['TBT (lab proxy for INP)', '200 ms or less', ms(lh.mobile.TBT), ms(lh.desktop.TBT)],
  ['CLS', '0.1 or less', fmt(lh.mobile.CLS, 2), fmt(lh.desktop.CLS, 2)],
  ['FCP', '1.8 s or less', ms(lh.mobile.FCP), ms(lh.desktop.FCP)],
  ['Total page weight (first load)', 'under 1.5 MB', fmt(lh.mobile.bytes / 1024, 0) + ' KiB', fmt(lh.desktop.bytes / 1024, 0) + ' KiB'],
  ['Requests (first load)', '—', String(lh.mobile.requests), String(lh.desktop.requests)],
  ['Lighthouse performance / a11y / best practices / SEO', '90+', ['performance', 'accessibility', 'best-practices', 'seo'].map(k => lh.mobile.scores[k]).join(' / '), ['performance', 'accessibility', 'best-practices', 'seo'].map(k => lh.desktop.scores[k]).join(' / ')],
];
const benchHead = ['Endpoint', 'p50', 'p95', 'p99', ...(baseline ? ['Baseline p50', 'Baseline p95', 'p95 vs baseline'] : [])];
const benchRows = Object.entries(bench.results).map(([k, v]) => {
  const row = [`<code>${esc(k)}</code>`, ms(v.p50), ms(v.p95), ms(v.p99)];
  if (baseline) { const b = baseline.results[k]; row.push(ms(b.p50), ms(b.p95), fmt(100 * v.p95 / b.p95, 0) + ' %'); }
  return row;
});

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(F.project)} – Performance & Security Report</title><style>
@page { size: A4; margin: 18mm 16mm 18mm 16mm; }
body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10.5pt; color: #1b1b1b; line-height: 1.42; }
.rule { border-top: 3px solid #b0182e; margin-bottom: 10px; }
h1 { font-size: 22pt; margin: 4px 0 2px; } h2 { font-size: 14pt; margin: 18px 0 6px; border-bottom: 1px solid #eee; padding-bottom: 3px; }
h3 { font-size: 11.5pt; margin: 12px 0 4px; } .url { color: #b0182e; font-weight: 600; font-size: 12pt; } .muted { color: #666; font-size: 9pt; }
table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; page-break-inside: auto; } tr { page-break-inside: avoid; }
th { background: #1c1c1c; color: #fff; text-align: left; padding: 5px 7px; font-size: 9.5pt; } td { padding: 5px 7px; border-bottom: 1px solid #eee; vertical-align: top; font-size: 9.5pt; }
tbody tr:nth-child(even) td { background: #f7f7f7; }
code, pre { font-family: Consolas, monospace; font-size: 8.8pt; } code { background: #f1f1f1; padding: 0 3px; border-radius: 3px; }
pre { background: #f3f3f3; border: 1px solid #e4e4e4; padding: 8px 10px; white-space: pre-wrap; page-break-inside: avoid; }
.st { font-weight: 700; } .OK { color: #2e7d32; } .CHECK { color: #b7791f; } .FIX { color: #c0392b; }
.newpage { page-break-before: always; } ul { margin: 4px 0 8px 18px; padding: 0; } li { margin: 2px 0; } ol li { margin: 4px 0; }
.foot { position: fixed; bottom: -12mm; left: 0; right: 0; font-size: 8pt; color: #888; text-align: center; }
</style></head><body>
<div class="foot">${esc(F.client)} - Performance &amp; Security Review - ${esc(F.host)}</div>
<div class="rule"></div>
<h1>Performance &amp; Security Report</h1>
<div class="url">${esc(F.project)} — ${esc(F.host)}</div>
<div class="muted">Prepared ${esc(F.date)} · ${esc(F.stage)}</div>
<h3>Scope and method</h3><p>${md(F.scope)}</p>
<p class="muted">Status key: ${status('OK')} observed and sound · ${status('CHECK')} cannot be confirmed from here (tool listed in Section 4) · ${status('FIX')} issue visible in the code or response. Section 6 is a modelled calculation.</p>
<h3>Summary</h3><p>${md(F.summary)}</p>
${table(['Area', 'Finding', 'Status'], F.summaryRows.map(r => [esc(r[0]), md(r[1]), status(r[2])]))}

<h2 class="newpage">1. Performance</h2>
${obsTable(F.performance)}
<h3>Measured (Lighthouse, ${esc(lh.tool)})</h3>
${table(['Metric', 'Good', 'Measured – mobile', 'Measured – desktop'], lhRows)}
<h3>Back-end latency (measured, ${bench.runs} runs × ${bench.calls} sequential calls after ${bench.warmup} warm-ups; median run)</h3>
${table(benchHead, benchRows)}
<h3>Recommendations</h3><ul>${F.perfRecs.map(r => `<li>${md(r)}</li>`).join('')}</ul>

<h2 class="newpage">2. Security</h2>
${obsTable(F.security)}
<h3>Recommended additions for ASP.NET Core (<code>Program.cs</code>)</h3>
<pre>${esc(F.headersBlock)}</pre>
<h3>Public forms and endpoints hardening</h3><ul>${F.formRecs.map(r => `<li>${md(r)}</li>`).join('')}</ul>
<h3>Deployment hygiene</h3><ul>${F.deployRecs.map(r => `<li>${md(r)}</li>`).join('')}</ul>

<h2>3. SEO, sharing and accessibility (quick check)</h2>
${obsTable(F.seo)}

<h2 class="newpage">4. How to verify the CHECK items</h2>
${table(['Goal', 'Tool / command'], F.verify.map(r => [md(r[0]), md(r[1])]))}

<h2>5. Priority action list</h2>
<ol>${F.actions.map(a => `<li>${md(a)}</li>`).join('')}</ol>

<h2 class="newpage">6. Capacity estimate (modelled)</h2>
<p><b>This section is a calculation, not a measurement.</b> ${md(F.capacityWhy)}</p>
<pre>requests/sec = (concurrent users / read time in seconds) x requests per visit
visits/sec   = concurrent users / read time (typical scenario)
bandwidth    = visits/sec x first-visit MB x 8   (Mbps)
transfer/hr  = visits/sec x 3600 x first-visit MB   (GB, /1024)</pre>
${table(['Scenario', 'Requests per visit', 'Read time', 'Reasoning'], scenarios.map(s => [s.name, fmt(s.req), s.read + ' s', esc(s.why)]))}
${chart()}
${table(['Concurrent users', ...scenarios.map(s => s.name + ' req/s')], capRows)}
<h3>Bandwidth check (typical scenario, first-visit size ${fmt(firstMB, 2)} MB measured by Lighthouse)</h3>
${table(['Concurrent users', 'Visits/sec', 'Bandwidth (Mbps)', 'Transfer / hour (GB)'], bwRows)}
<h3>How to read this</h3><ul>${F.howToRead.map(r => `<li>${md(r)}</li>`).join('')}</ul>
<p class="muted"><b>Assumptions:</b> ${md(F.assumptions)}<br><b>Limitations:</b> ${md(F.limitations)}</p>
</body></html>`;

const htmlPath = join(dir, F.file.replace(/\.pdf$/, '.html'));
writeFileSync(htmlPath, html);
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
execFileSync(edge, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${join(dir, F.file)}`, pathToFileURL(htmlPath).href], { stdio: 'ignore' });
console.log('wrote', join(dir, F.file));
