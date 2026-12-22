// Grafana k6 load script for LearnSphere (read-heavy learner workload).
//
// Usage (k6 must be installed separately; it was NOT available in the authoring environment, so this
// script has not been executed there):
//   k6 run -e BASE_URL=http://localhost:5000 -e LEVEL=smoke  load-tests/k6/learner-workload.js
//   k6 run -e BASE_URL=https://staging.example.test -e LEVEL=1k load-tests/k6/learner-workload.js
//
// LEVEL: smoke | 1k | 5k | 10k | 25k | 50k   (peak virtual users; these are DESIGN/TEST TARGETS, not measured capacity)
// Optional env: HOLD (default 5m), RAMP (default 3m), USERS_JSON (JSON array of {email,password}),
//               THINK_MIN / THINK_MAX seconds, P95_MS (default 800), ERROR_RATE (default 0.01)
//
// IMPORTANT: run only against an environment you own. The API's per-IP rate limiter will throttle a single
// load-generator IP; for load tests raise RATE_LIMIT_MAX_REQUESTS / AUTH_RATE_LIMIT_MAX on the TARGET
// (never in production) or distribute generators across IPs. Login uses bcrypt (CPU heavy): each VU logs in
// once and reuses its session cookie.
import { check, group, sleep } from 'k6';
import http from 'k6/http';
import { Counter, Rate } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:5000';
const API = `${BASE}/api/v1`;
const LEVEL = (__ENV.LEVEL || 'smoke').toLowerCase();
const HOLD = __ENV.HOLD || '5m';
const RAMP = __ENV.RAMP || '3m';
const THINK_MIN = Number(__ENV.THINK_MIN || 1);
const THINK_MAX = Number(__ENV.THINK_MAX || 4);

const PEAKS = { smoke: 5, '1k': 1000, '5k': 5000, '10k': 10000, '25k': 25000, '50k': 50000 };
if (!(LEVEL in PEAKS)) {
  throw new Error(`Unknown LEVEL "${LEVEL}". Use one of: ${Object.keys(PEAKS).join(', ')}`);
}
const PEAK = PEAKS[LEVEL];

// Dev-seed accounts only (see docs/agent-handover.md). Override with USERS_JSON for other environments.
const DEFAULT_USERS = [
  { email: 'student5@queenmary.edu', password: 'Student1234!' },
  { email: 'student@gmail.com', password: 'Student1234!' },
];
const USERS = __ENV.USERS_JSON ? JSON.parse(__ENV.USERS_JSON) : DEFAULT_USERS;

const loginFailures = new Counter('learnsphere_login_failures');
const apiErrors = new Rate('learnsphere_api_errors');

export const options = {
  scenarios: {
    learners: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages:
        LEVEL === 'smoke'
          ? [
              { duration: '20s', target: PEAK },
              { duration: '30s', target: PEAK },
              { duration: '10s', target: 0 },
            ]
          : [
              { duration: RAMP, target: PEAK },
              { duration: HOLD, target: PEAK },
              { duration: '2m', target: 0 },
            ],
      gracefulRampDown: '30s',
    },
  },
  // Thresholds encode the PASS CRITERIA for a run; they are targets, not evidence of capacity.
  thresholds: {
    http_req_failed: [`rate<${__ENV.ERROR_RATE || 0.01}`],
    http_req_duration: [`p(95)<${__ENV.P95_MS || 800}`],
    learnsphere_api_errors: [`rate<${__ENV.ERROR_RATE || 0.01}`],
  },
  tags: { level: LEVEL },
};

let loggedIn = false;

function ensureLogin() {
  if (loggedIn) return true;
  const u = USERS[(__VU - 1) % USERS.length];
  const res = http.post(`${API}/auth/login`, JSON.stringify(u), {
    headers: { 'Content-Type': 'application/json' },
    tags: { name: 'login' },
  });
  const ok = check(res, { 'login 200': (r) => r.status === 200 });
  if (!ok) loginFailures.add(1);
  loggedIn = ok;
  return ok;
}

function get(path, name) {
  const res = http.get(`${API}${path}`, { tags: { name } });
  const ok = check(res, { [`${name} 200`]: (r) => r.status === 200 });
  apiErrors.add(!ok);
  return res;
}

export default function () {
  group('probes', () => {
    get('/health', 'health');
  });

  if (!ensureLogin()) {
    sleep(5); // back off instead of hammering a failing login
    return;
  }

  group('learner browse', () => {
    get('/tenants/my', 'tenants_my');
    get('/courses?limit=20', 'courses_list');
    get('/notifications', 'notifications');
  });

  sleep(THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN));
}
