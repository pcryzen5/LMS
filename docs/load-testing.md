# Load Testing Guide (Grafana k6)

This guide documents the configurable Grafana k6 load-test scripts included in [load-tests/k6/](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/load-tests/k6) and how to execute progressive concurrency tests safely.

> **Verification Honesty Notice:** Grafana `k6` is **not** installed on this local development machine (`k6: CommandNotFoundException`). The scripts in `load-tests/k6/` are syntactically complete, configurable test harnesses defining **design/test targets** (`smoke`, `1k`, `5k`, `10k`, `25k`, `50k` VUs) — they have **not** been executed at scale in this local workspace, and no unmeasured throughput or concurrency numbers are claimed as proven.

---

## 1. Included Scripts

### 1.1 Read-Heavy Learner Progression (`load-tests/k6/learner-workload.js`)
Models realistic learner browsing traffic:
1. Probes `GET /api/v1/health`.
2. Authenticates once per Virtual User (`POST /api/v1/auth/login`) and reuses the `HttpOnly` `lp_sid` session cookie across iterations (avoiding unrealistic per-request `bcrypt` password hashing).
3. Executes `GET /api/v1/tenants/my`, `GET /api/v1/courses?limit=20`, and `GET /api/v1/notifications` with randomized think time (`THINK_MIN`–`THINK_MAX` seconds).

Supported `LEVEL` stages:
- `smoke` — 5 VUs (local sanity check, 1m total)
- `1k` — 1,000 peak VUs
- `5k` — 5,000 peak VUs
- `10k` — 10,000 peak VUs
- `25k` — 25,000 peak VUs
- `50k` — 50,000 peak VUs

Default pass/fail thresholds (targets):
- `http_req_failed`: `rate < 0.01` (< 1% transport/5xx failures)
- `http_req_duration`: `p(95) < 800` ms
- `learnsphere_api_errors`: `rate < 0.01`

### 1.2 Billing & Entitlement Contention (`load-tests/k6/billing-and-admin.js`)
Smoke-scale mixed read/write scenario (default 20 VUs for 2 minutes) against a disposable test environment:
- Reads `GET /api/v1/billing/subscription`.
- Attempts `POST /api/v1/courses` under contention, verifying that responses are strictly `201 Created`, `403 ENTITLEMENT_LIMIT_REACHED`, or `402 SUBSCRIPTION_READ_ONLY` — never `500` or limit overshoot.

---

## 2. Prerequisites & Environment Preparation

1. **Install k6** from official Grafana k6 releases on the load-generator machine(s).
2. **Only test environments you own and isolate from production.** `billing-and-admin.js` writes course records.
3. **Per-IP Rate Limiter Configuration:**
   By default, Express `generalLimiter` (`RATE_LIMIT_MAX_REQUESTS=200` per 15m) and `authLimiter` (`AUTH_RATE_LIMIT_MAX=20` per 15m) protect single IPs from brute force. A single load-generator IP running hundreds of VUs will intentionally receive `429 RATE_LIMITED` unless:
   - You run distributed load generators with distinct source IPs (and configure `app.set('trust proxy', 1)` behind your load balancer), **or**
   - In a dedicated staging benchmark environment only, you raise `RATE_LIMIT_MAX_REQUESTS` and `AUTH_RATE_LIMIT_MAX` to measure application/database throughput independently of IP throttling.
4. **Provision Diverse Test Accounts (`USERS_JSON`):**
   Seeded demo accounts (`student5@queenmary.edu`, `student@gmail.com`) suffice for `smoke`, but for `1k+` tests generate a pool of pre-seeded student accounts across multiple tenants and pass `USERS_JSON` so session lookups and queries reflect realistic multi-tenant cardinality.

---

## 3. Example Commands (PowerShell & Bash)

### Local Smoke Run (5 VUs)
**PowerShell:**
```powershell
k6 run -e BASE_URL="http://localhost:5000" -e LEVEL="smoke" load-tests/k6/learner-workload.js
```

**Bash:**
```bash
k6 run -e BASE_URL="http://localhost:5000" -e LEVEL="smoke" load-tests/k6/learner-workload.js
```

### Progressive Staging Runs (1k → 50k Targets)
Advance to the next tier **only** after the prior tier meets latency/error thresholds and database connection/CPU headroom is verified:

```bash
# Stage 1: 1,000 VUs
k6 run -e BASE_URL="https://staging.example.com" -e LEVEL="1k" -e RAMP="3m" -e HOLD="5m" load-tests/k6/learner-workload.js

# Stage 2: 5,000 VUs
k6 run -e BASE_URL="https://staging.example.com" -e LEVEL="5k" -e RAMP="5m" -e HOLD="10m" load-tests/k6/learner-workload.js

# Stage 3: 10,000 VUs (typically requires multi-instance API + PgBouncer; see docs/scalability-and-capacity.md)
k6 run -e BASE_URL="https://staging.example.com" -e LEVEL="10k" -e RAMP="5m" -e HOLD="10m" load-tests/k6/learner-workload.js
```

For `25k` and `50k` virtual users, a single load-generator host will typically exhaust ephemeral TCP ports (~64k port limit per source IP) or NIC/CPU capacity; use distributed execution (`k6-operator` on Kubernetes or partitioned `k6` runners across multiple VMs).

### Entitlement Contention Smoke Run
```bash
k6 run -e BASE_URL="http://localhost:5000" \
  -e EMAIL="admin@queenmary.edu" \
  -e PASSWORD="QueenAdmin1234!" \
  -e VUS=20 -e DURATION="1m" \
  load-tests/k6/billing-and-admin.js
```
