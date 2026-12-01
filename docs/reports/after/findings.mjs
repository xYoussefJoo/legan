// Findings for the after-refactor Performance & Security Report (branch refactor/clean-architecture).
// Build: node backend/perf/health-report.mjs docs/reports/after/findings.mjs docs/reports/after
import base from '../baseline/findings.mjs';

const replace = (rows, match, row) => rows.map(r => (r.obs ?? r[1]).startsWith(match) ? row : r);

export default {
  ...base,
  stage: 'After the Clean Architecture refactor (branch refactor/clean-architecture)',
  compareTo: 'docs/reports/after/bench-pre-refactor-same-session.json',
  scope: 'Same checks as the baseline report, on the refactored build (`dotnet run -c Release`, fresh copy of the seed data). The latency comparison is an A/B run in one session: the pre-refactor build (git tag `pre-refactor`) and the new build ran side by side on fresh databases and were benchmarked alternately, two rounds each (`backend/perf/bench.mjs`; each round is the median of 5 runs × 200 calls). Also: Lighthouse 13.6 via Edge headless, `curl -sI`, a byte-for-byte comparison of `/api/public/schedule`, an end-to-end smoke run on the real server, and `dotnet list package --vulnerable`. **Not measured:** the production deployment, field data, and load beyond one sequential client (CHECK items, as before).',
  summary: 'The refactor changed **no behaviour**: 197 automated tests pin every endpoint’s status codes and bodies, a database written by the old build is served unchanged, and `/api/public/schedule` is byte-identical (246,322 bytes). **Latency stays within the 120% budget** and is mostly better: saving the schedule is 17% faster (54.6 vs 65.5 ms p50), the public schedule 15% and the member portal 12% faster; only loading the admin state is slower (13.5 vs 11.6 ms p50, 117%), because every field is now typed. Every security item that was OK stays OK (pinned by tests). The open items are the same as in the baseline: the **High-severity SQLite advisory**, HTTPS/HSTS/forwarded headers for deployment, and the mobile first load (frontend, unchanged).',
  summaryRows: [
    ['Behaviour', '197 tests green; legacy DB served unchanged; public schedule byte-identical', 'OK'],
    ...replace(base.summaryRows, 'Reads 1–16 ms', ['Back-end latency', 'All endpoints ≤ 120% of the old build in a same-session A/B; save −17%, public schedule −15%', 'OK']),
  ].map(r => r[0] === 'Mobile first load' ? ['Mobile first load', 'Lighthouse mobile 81: LCP 3.5 s, TBT 374 ms (frontend unchanged; baseline 77 / 500 ms)', 'FIX'] : r).slice(0, 12),
  performance: replace(replace(base.performance, 'Back-end: every request', {
    obs: 'Back-end: the schedule is read into typed entities and written back in one pass; save (PUT) 54.6 ms p50 / 71.1 ms p95, still serialised by one lock.',
    impact: 'Faster than before (65.5 / 85.5 ms); caps saves at ≈ 18/s (calculation). Project 2 (real tables) removes the whole-document rewrite.',
    status: 'CHECK',
  }), '17 scripts', {
    obs: '17 scripts + 1 stylesheet, 718 KB raw / 291 KB compressed, unminified, no bundling (by design: no build step). Lighthouse: ~80 KB unused JS, ~48 KB unused CSS.',
    impact: 'Main cause of TBT 374 ms and LCP 3.5 s on throttled mobile (unchanged frontend).',
    status: 'FIX',
  }),
  perfRecs: [
    ...base.perfRecs.slice(0, 4),
    '**Keep `backend/perf/bench.mjs` and the A/B method** for Projects 2 and 3: run the old and new builds side by side and compare in one session; single runs on different days differ by up to 30%.',
  ],
  security: [
    { obs: 'Regression check: headers and CSP (`SmokeTests`), cookie flags and lockouts (`AdminAuthTests`, `PublicApiTests`), dean-only actions and `SameOrigin` (all characterisation tests) are pinned and pass on the new build.', impact: 'No baseline OK item regressed.', status: 'OK' },
    ...base.security,
  ],
  capacityWhy: 'No load test was run: the benchmark used one sequential client. The model uses the measured first-load request count and page weight from Lighthouse. Back-end note (also a calculation): saves are serialised by one lock at 54.6 ms each, so at most ≈ 18 schedule saves per second; reads are not locked.',
  limitations: 'findings come from a local run of the refactored build at the time of review; no production deployment was available; no intrusive or active security testing was performed. Share a PageSpeed run, `curl -sI` output from the real host, and the k6 summary to update this report.',
};
