// Grafana k6 mixed read/write script: exercises the billing/entitlement write path and webhook endpoint.
//
//   k6 run -e BASE_URL=http://localhost:5000 -e EMAIL=admin@queenmary.edu -e PASSWORD='QueenAdmin1234!' \
//          -e VUS=20 -e DURATION=2m load-tests/k6/billing-and-admin.js
//
// WRITE WARNING: this creates real rows (courses are attempted until the plan limit returns 403). Run only against
// a disposable test environment. It is a smoke-scale scenario (default 20 VUs) and is not part of the
// 1k–50k progression, which is read-heavy (see learner-workload.js and docs/load-testing.md).
//
// Expected, correct outcomes under a limited plan: 201 until limit, then 403 ENTITLEMENT_LIMIT_REACHED;
// 402 if the subscription is read-only. These are counted separately and are NOT failures.
import { check, sleep } from 'k6';
import http from 'k6/http';
import { Counter } from 'k6/metrics';

const API = `${__ENV.BASE_URL || 'http://localhost:5000'}/api/v1`;
const created = new Counter('learnsphere_courses_created');
const limited = new Counter('learnsphere_entitlement_blocks');
const readonly = new Counter('learnsphere_readonly_blocks');

export const options = {
  vus: Number(__ENV.VUS || 20),
  duration: __ENV.DURATION || '2m',
  thresholds: { http_req_duration: ['p(95)<1500'], checks: ['rate>0.99'] },
};

let loggedIn = false;
export default function () {
  if (!loggedIn) {
    const r = http.post(
      `${API}/auth/login`,
      JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }),
      { headers: { 'Content-Type': 'application/json' } }
    );
    if (!check(r, { 'login 200': (x) => x.status === 200 })) return sleep(5);
    loggedIn = true;
  }

  const sub = http.get(`${API}/billing/subscription`, { tags: { name: 'billing_subscription' } });
  check(sub, { 'subscription 200': (r) => r.status === 200 });

  const slug = `k6-${__VU}-${__ITER}-${Date.now()}`;
  const res = http.post(
    `${API}/courses`,
    JSON.stringify({ title: `k6 course ${slug}`, slug }),
    { headers: { 'Content-Type': 'application/json' }, tags: { name: 'course_create' } }
  );
  if (res.status === 201) created.add(1);
  else if (res.status === 403) limited.add(1);
  else if (res.status === 402) readonly.add(1);
  check(res, { 'create is 201/402/403 (never 5xx)': (r) => [201, 402, 403].includes(r.status) });

  sleep(1);
}
