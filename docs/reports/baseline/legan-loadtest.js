// k6 load test for LEGAN. Run ONLY against a deployment you own (ideally staging), outside peak hours:
//   k6 run -e BASE_URL=https://staging.example -e MEMBER_CODE=123456 legan-loadtest.js
// MEMBER_CODE must be a test member's code. Each wrong code counts toward that IP's 10-failure lockout,
// so the member scenario uses one valid code at a low rate. No absence requests are submitted.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:5190';
const CODE = __ENV.MEMBER_CODE || '';

export const options = {
  scenarios: {
    browse: {
      executor: 'ramping-vus', exec: 'browse', startVUs: 0,
      stages: [{ duration: '1m', target: 25 }, { duration: '2m', target: 100 }, { duration: '1m', target: 0 }],
    },
    member: {
      executor: 'constant-arrival-rate', exec: 'member', rate: 2, timeUnit: '1s',
      duration: '4m', preAllocatedVUs: 5,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{scenario:browse}': ['p(95)<800'],
    'http_req_duration{scenario:member}': ['p(95)<500'],
  },
};

export function browse() {
  const page = http.get(`${BASE}/`);
  check(page, { 'page 200': (r) => r.status === 200 });
  const api = http.get(`${BASE}/api/public/schedule`, { headers: { 'Accept-Encoding': 'br, gzip' } });
  check(api, { 'schedule 200': (r) => r.status === 200 });
  sleep(5); // typical read time
}

export function member() {
  if (!CODE) return;
  const r = http.post(`${BASE}/api/public/me`, JSON.stringify({ code: CODE }), { headers: { 'Content-Type': 'application/json' } });
  check(r, { 'me 200': (x) => x.status === 200 });
}
