# Operations, Observability & Disaster Recovery Runbook

This runbook covers deployment topology, health/readiness probes, metrics and OpenTelemetry hooks, PostgreSQL backup/restore procedures, and incident response for LearnSphere.

> **Status Notice:** Container definitions ([deploy/backend.Dockerfile](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/deploy/backend.Dockerfile), [deploy/frontend.Dockerfile](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/deploy/frontend.Dockerfile), [docker-compose.prod.example.yml](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docker-compose.prod.example.yml)) and backup commands are provided as operational templates. Neither `docker` nor `psql`/`pg_dump` CLI binaries are installed in the local authoring shell, and automated production backups are **not** active until provisioned and restore-tested in your target hosting environment.

---

## 1. Runtime Processes & Deployment Assets

LearnSphere builds from a single monorepo into three runtime roles:

1. **Frontend (`deploy/frontend.Dockerfile` + `deploy/nginx.conf`):** Static Vite bundle served by Nginx (`Cache-Control: public, immutable` on `/assets/`, SPA fallback on `/`, reverse proxy on `/api/` forwarding `X-Request-Id`).
2. **API Server (`deploy/backend.Dockerfile --target api`, `node dist/server.js`):** Stateless Express REST API under `/api/v1`.
3. **Outbox Worker (`deploy/backend.Dockerfile --target worker`, `node dist/worker.js`):** Polls due `outbox_jobs` (`WORKER_POLL_INTERVAL_MS`, default 2000ms) and processes retries/backoff independently of HTTP traffic.
4. **One-Shot Migration Job (`deploy/backend.Dockerfile --target migrate`):** Runs `npx prisma migrate deploy` before new API/worker containers start. Never run `prisma migrate dev` or `prisma db push` against production databases.

---

## 2. Health, Readiness & Graceful Shutdown

| Endpoint | Purpose | Success (`200`) | Failure (`503`) |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/health` | **Liveness probe** (container restart signal) | Process alive and `SELECT 1` succeeds (stays `200` while draining shutdown) | Database unreachable |
| `GET /api/v1/ready` | **Readiness probe** (load-balancer traffic gate) | Not shutting down, DB `up`, and Redis `up` (or `not_configured`) | `shutting_down`, DB `down`, or configured Redis `down` |

- Neither endpoint exposes connection strings, hostnames, credentials, or stack traces.
- `/api/v1/ready` also reports `checks.outbox` (`overduePending`, `failed`, `degraded: boolean`) so operators can alert on stuck background jobs without dropping HTTP traffic.
- **Shutdown sequence (`SIGTERM` / `SIGINT`):**
  1. `beginShutdown()` flips `/api/v1/ready` to `503 shutting_down` immediately so the load balancer drains the instance.
  2. `server.close()` + `server.closeIdleConnections()` stops new connections while letting in-flight requests finish up to `SHUTDOWN_TIMEOUT_MS` (default 10,000ms; ensure container `stop_grace_period` > `SHUTDOWN_TIMEOUT_MS`).
  3. BullMQ queues/workers (`closeQueues()`) and Prisma (`disconnectPrisma()`) close cleanly.

---

## 3. Correlation IDs, Redacted Logging, Metrics & OpenTelemetry

- **Correlation IDs:** `requestContextMiddleware` accepts a safe `X-Request-Id` (`[A-Za-z0-9._-]{8,64}`), extracts the trace ID from a W3C `traceparent` header if present, or generates a UUID. It echoes `X-Request-Id` on every response, binds it via `AsyncLocalStorage`, attaches `requestId` to structured logs, and propagates `_correlationId` into `outbox_jobs` payloads and worker execution spans.
- **Secret & PII Log Redaction (`backend/src/utils/logger.ts`):** Structured JSON logs (enabled automatically when `NODE_ENV=production`) redact sensitive keys (`password`, `passwordHash`, `token`, `tokenHash`, `authorization`, `cookie`, `set-cookie`, `secret`, `sessionSecret`, `apiKey`, `signature`, `x-mock-billing-signature`, `webhookSecret`, `metrics_token`) as well as PII keys (`email`, `firstName`, `lastName`, `phone`, `ipAddress`, `userAgent`).
- **Prometheus Metrics (`GET /api/v1/metrics`):**
  - Disabled (`404`) unless `METRICS_TOKEN` (>= 16 chars) is set.
  - Protected via constant-time `Authorization: Bearer <METRICS_TOKEN>` comparison.
  - Exposes `learnsphere_http_requests_total`, `learnsphere_http_request_duration_seconds` histogram (UUIDs/numeric IDs normalized to `:id`/`:n` to prevent label cardinality explosion), `learnsphere_billing_webhooks_total`, `learnsphere_outbox_jobs_total`, `process_resident_memory_bytes`, and `process_uptime_seconds`.
- **OpenTelemetry Hooks (`backend/src/telemetry/tracing.ts`):**
  - Uses vendor-neutral `@opentelemetry/api` spans (`http.request`, `outbox.job`). Without an SDK registered at startup they execute as zero-overhead no-ops; operators can attach `@opentelemetry/sdk-node` via `NODE_OPTIONS="--import ./otel-init.mjs"` for any OTLP collector without changing application code.

---

## 4. Backup, Retention & Restore Procedures

> **Reminder:** Backups are **not** verified until an automated schedule runs in your hosting environment **and** a restore drill into an isolated database succeeds.

### 4.1 What Must Be Backed Up
1. **PostgreSQL database** (authoritative source for tenants, users, courses, progress, assessments, certificates, subscriptions, and audit events).
2. **Private attachment storage** (`PRIVATE_STORAGE_DIR` / object storage bucket for assignment submissions).
3. *(Cloudflare Stream hosts video media independently; PostgreSQL stores `cloudflareUid` references.)*

### 4.2 Logical Backup & Restore Commands (PostgreSQL 16)
Run from an operator bastion or backup job with `pg_dump` / `pg_restore` installed:

```bash
# Create compressed custom-format dump (UTC timestamped)
STAMP=$(date -u +"%Y%m%dT%H%M%SZ")
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" > "learnsphere_${STAMP}.dump"

# Verify archive table-of-contents
pg_restore --list "learnsphere_${STAMP}.dump" > /dev/null

# Restore into a fresh recovery database (NEVER overwrite live DB without snapshot + maintenance window)
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$RECOVERY_DATABASE_URL" "learnsphere_${STAMP}.dump"
```

For production deployments, pair daily logical snapshots with managed PostgreSQL continuous WAL archiving (Point-in-Time Recovery / PITR) and encrypted off-site object storage retention.

### 4.3 Quarterly Restore Drill Checklist
1. Provision an isolated staging PostgreSQL instance.
2. Restore the latest automated backup (`pg_restore` or PITR clone).
3. Run `npx prisma migrate status` to confirm migration history integrity.
4. Boot a staging API instance against the restored DB and verify `/api/v1/ready`, tenant login, course playback metadata, and certificate verification.
5. Record RPO (data age) and RTO (elapsed restore time) in operations logs.

---

## 5. Incident Runbooks

### 5.1 Failed or Stuck Outbox Jobs (`checks.outbox.degraded === true`)
1. Inspect `/api/v1/ready` to see `overduePending` and `failed` counts.
2. Confirm the `worker` service is running and check structured logs by `requestId` / `jobId`.
3. Query failed jobs safely via read-only SQL:
   ```sql
   SELECT id, "tenantId", "queueName", "jobName", attempts, "lastError", "updatedAt"
   FROM outbox_jobs WHERE status = 'FAILED' ORDER BY "updatedAt" DESC LIMIT 50;
   ```
4. Once the root cause (e.g., transient downstream outage) is resolved, reset targeted `FAILED` jobs to `PENDING` (`attempts = 0`, `nextRunAt = NOW()`); handlers are idempotent by design.

### 5.2 Compromised `SESSION_SECRET` or Provider Key
1. Rotate the secret in your secret manager and roll API/worker instances.
2. If `SESSION_SECRET` or user sessions are suspected compromised, revoke active sessions (`DELETE FROM sessions;` forces clean re-authentication without losing learning data).
3. If `BILLING_MOCK_WEBHOOK_SECRET` or Cloudflare webhook secret is rotated, update the provider dashboard and backend env simultaneously; inspect `billing_webhook_events` and `audit_events` for anomalies.

### 5.3 Bad Release / Migration Rollback
- **Stateless code regression (compatible schema):** Roll API and worker deployments back to the previous container image tag; `/api/v1/ready` gates cutover cleanly.
- **Schema migration failure:** Prefer forward-compatible expand/contract migrations. If a migration fails mid-transaction in PostgreSQL, Prisma marks it rolled back/failed (`_prisma_migrations`); inspect with `npx prisma migrate status`, restore from pre-deploy snapshot if destructive, or apply `prisma migrate resolve` + forward fix migration.
