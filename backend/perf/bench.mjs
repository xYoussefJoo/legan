// Latency benchmark for the LEGAN back-end (Node 18+, no packages).
// Usage: node backend/perf/bench.mjs http://localhost:5190 <out.json>
// The server must run on a fresh copy of the seed DB with no admin yet; the script creates the dean itself.
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5190';
const OUT = process.argv[3] || 'bench.json';
const WARMUP = 20, RUNS = 5, CALLS = 200;

const seed = JSON.parse(readFileSync(new URL('../Legan.Api/seed.json', import.meta.url), 'utf8'));
const assigned = new Set(seed.assignments.map(a => a.staffId));
const code = seed.staff.find(p => assigned.has(p.id)).code;

let cookie = '';
async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip', cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const needs = await call('GET', '/api/admin/needs-setup');
if (needs.needed) await call('POST', '/api/admin/setup', { username: 'bench', name: 'Bench', password: 'bench-pass-123' });
await call('POST', '/api/admin/login', { username: 'bench', password: 'bench-pass-123' });

let state = await call('GET', '/api/admin/state');
const endpoints = {
  'GET /api/public/schedule': () => call('GET', '/api/public/schedule'),
  'POST /api/public/me': () => call('POST', '/api/public/me', { code }),
  'GET /api/admin/state': () => call('GET', '/api/admin/state'),
  'PUT /api/admin/state': async () => { const r = await call('PUT', '/api/admin/state', state); state.rev = r.rev; },
  'GET /api/admin/audit': () => call('GET', '/api/admin/audit'),
};

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil(p / 100 * sorted.length) - 1)];
const results = {};
for (const [name, fn] of Object.entries(endpoints)) {
  for (let i = 0; i < WARMUP; i++) await fn();
  const runs = [];
  for (let r = 0; r < RUNS; r++) {
    const t = [];
    for (let i = 0; i < CALLS; i++) { const s = performance.now(); await fn(); t.push(performance.now() - s); }
    t.sort((a, b) => a - b);
    runs.push({ p50: pct(t, 50), p95: pct(t, 95), p99: pct(t, 99) });
  }
  runs.sort((a, b) => a.p50 - b.p50);
  const median = runs[Math.floor(RUNS / 2)];
  results[name] = Object.fromEntries(Object.entries(median).map(([k, v]) => [k, +v.toFixed(2)]));
  console.log(name.padEnd(28), `p50 ${results[name].p50} ms  p95 ${results[name].p95} ms  p99 ${results[name].p99} ms`);
}
writeFileSync(OUT, JSON.stringify({ base: BASE, at: new Date().toISOString(), warmup: WARMUP, runs: RUNS, calls: CALLS, results }, null, 2));
