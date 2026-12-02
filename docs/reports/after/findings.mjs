// Findings for the after-refactor Performance & Security Report (branch refactor/clean-architecture, after review fixes).
// Build: node backend/perf/health-report.mjs docs/reports/after/findings.mjs docs/reports/after
import base from '../baseline/findings.mjs';

const replace = (rows, match, row) => rows.map(r => (r.obs ?? r[1]).startsWith(match) ? row : r);

export default {
  ...base,
  date: '2026-12-02',
  stage: 'After the Clean Architecture refactor and review fixes (branch refactor/clean-architecture, PR #1)',
  compareTo: 'docs/reports/after/bench-pre-refactor-same-session.json',
  scope: 'Same checks as the baseline report, on the current head of the refactor branch (including the review fixes) run with `dotnet run -c Release` on a fresh copy of the seed data. The latency comparison is an A/B run in one session: the pre-refactor build (git tag `pre-refactor`) and the current build ran side by side on fresh databases and were benchmarked alternately, two rounds each (`backend/perf/bench.mjs`; each round is the median of 5 runs × 200 calls). Also: Lighthouse 13.6 via Edge headless (mobile with simulated Slow 4G + 4x CPU, and desktop), `curl -sI`, passive exposure checks, a byte-for-byte comparison of `/api/public/schedule` against the old build, and `dotnet list package --vulnerable`. A browser walk-through of all 16 admin tabs, a save, an archive and the member portal ran on 2026-12-01 with 0 console errors. **Not measured:** the production deployment, field data, and load beyond one sequential client (CHECK items).',
  summary: 'The refactor changed **no behaviour**: 217 automated tests pin every endpoint’s status codes and bodies, a database written by the old build is served unchanged, values the old server stored in fields it never checked are kept instead of breaking the app, and `/api/public/schedule` is byte-identical to the old build (246,322 bytes). **Latency stays within the 120% budget** and is mostly better than the old build measured in the same session: saving the schedule is 19% faster (25.9 vs 31.8 ms p50), the member portal 10% and the public schedule 8% faster; only loading the admin state is slower (13.7 vs 11.7 ms p50, 117%) because every field is typed. Every security item that was OK stays OK. The open items are unchanged from the baseline: the **High-severity SQLite advisory**, HTTPS/HSTS/forwarded headers for deployment, and the mobile first load (frontend, unchanged).',
  summaryRows: [
    ['Behaviour', '217 tests green; legacy DB served unchanged; public schedule byte-identical', 'OK'],
    ...replace(base.summaryRows, 'Reads 1–16 ms', ['Back-end latency', 'All endpoints ≤ 120% of the old build (same-session A/B); save −19%, portal −10%', 'OK']),
  ].map(r => r[0] === 'Mobile first load' ? ['Mobile first load', 'Lighthouse mobile 76: LCP 3.6 s, TBT 499 ms (frontend unchanged)', 'FIX'] : r).slice(0, 12),
  performance: replace(replace(base.performance, 'Back-end: every request', {
    obs: 'Back-end: the schedule is read into typed entities and written back in one pass; save (PUT) 25.9 ms p50 / 30.9 ms p95, still serialised by one lock.',
    impact: 'Faster than the old build in the same session (31.8 / 45.3 ms); caps saves at ≈ 38/s (calculation). Project 2 (real tables) removes the whole-document rewrite.',
    status: 'CHECK',
  }), '17 scripts', {
    obs: '17 scripts + 1 stylesheet, 718 KB raw / 291 KB compressed, unminified, no bundling (by design: no build step). Lighthouse: ~80 KB unused JS, ~48 KB unused CSS.',
    impact: 'Main cause of TBT 499 ms and LCP 3.6 s on throttled mobile (unchanged frontend).',
    status: 'FIX',
  }),
  perfRecs: [
    ...base.perfRecs.slice(0, 4),
    '**Keep `backend/perf/bench.mjs` and the A/B method** for Projects 2 and 3: run the old and new builds side by side and compare in one session; runs on different days differ by up to 2× (today’s save: 26–32 ms; yesterday’s: 55–66 ms).',
  ],
  security: [
    { obs: 'Regression check: headers and CSP (`SmokeTests`), cookie flags and lockouts (`AdminAuthTests`, `PublicApiTests`), dean-only actions and `SameOrigin` (all characterisation tests) are pinned and pass; served headers re-checked with `curl -sI`.', impact: 'No baseline OK item regressed.', status: 'OK' },
    { obs: 'Malformed or unusual payloads: values in fields the old server never checked are kept raw (`LeganJson.ReadTolerant`); non-finite numbers (`"NaN"`) are rejected; malformed JSON → bare 400.', impact: 'No payload reachable by an admin can produce a 500 or make the stored schedule unloadable.', status: 'OK' },
    ...base.security,
  ],
  capacityWhy: 'No load test was run: the benchmark used one sequential client. The model uses the measured first-load request count and page weight from Lighthouse. Back-end note (also a calculation): saves are serialised by one lock at 25.9 ms each, so at most ≈ 38 schedule saves per second; reads are not locked.',
  limitations: 'findings come from a local run of the refactored build on 2026-12-02; no production deployment was available; no intrusive or active security testing was performed. Share a PageSpeed run, `curl -sI` output from the real host, and the k6 summary to update this report.',
};
