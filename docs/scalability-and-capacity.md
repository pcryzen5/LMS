# Scalability & Capacity Readiness

This document separates **what is implemented and verified today** in the LearnSphere codebase from **design targets and infrastructure evolutions required** to scale progressively from 1,000 to 50,000 concurrent virtual users.

> **Anti-Hallucination & Evidence Standard:** No cloud cluster, managed PostgreSQL, PgBouncer, or Redis cluster has been provisioned yet, and `k6` load tests have not been executed against production-grade hardware. The 1k → 5k → 10k → 25k → 50k stages below are **engineering design targets and readiness milestones**, NOT measured capacity claims.

---

## 1. Current Verified Baseline (Single-Host Modular Monolith)

Verified in this repository via TypeScript build (`npm run build`) and automated Vitest integration suites against local PostgreSQL (`npm test`):

- **Stateless HTTP API Tier (`backend/src/server.ts`):**
  - No in-memory session store: sessions live in PostgreSQL (`sessions` table indexed by SHA-256 `tokenHash`), allowing multiple API replicas to serve traffic behind any round-robin load balancer without sticky sessions.
  - Graceful shutdown (`SIGTERM`/`SIGINT`) immediately marks `/api/v1/ready` as `503 shutting_down` before closing the HTTP listener, BullMQ workers, and Prisma pool.
- **Separated Outbox Worker (`backend/src/worker.ts`):**
  - Background jobs (`outbox_jobs`) can run in dedicated worker replicas (`npm run start:worker --workspace=backend`), claiming jobs atomically (`updateMany` where `status = 'PENDING'`) and optionally dispatching via BullMQ when `QUEUE_REDIS_URL` is configured.
- **Video Bandwidth Offload:**
  - Video bytes never pass through Express or PostgreSQL in production: direct uploads and HLS delivery are offloaded to Cloudflare Stream.
- **Database Indexing & Bounded Queries:**
  - Tenant-scoped composite indexes on `tenant_memberships`, `courses`, `enrollments`, `lesson_progresses`, `quiz_attempts`, `outbox_jobs`, `notifications`, `usage_records`, and `billing_webhook_events`.
  - List endpoints enforce bounded pagination (`limit <= 100`) and analytics CSV export caps rows (`500`).
  - Per-tenant advisory locks (`pg_advisory_xact_lock`) serialize seat/course limit checks without locking other tenants.

---

## 2. Known Bottlenecks Before High Concurrency

Before running multi-thousand VU workloads, operators must address four concrete architectural bottlenecks documented here honestly:

1. **PostgreSQL Session Lookup on Every Authenticated Request:**
   `sessionMiddleware` queries `sessions` + `users` on every request, and `resolveTenantContext` queries `tenant_memberships` + `tenants`. At 10k–50k VUs (~3k–15k RPS), add a short-TTL (e.g., 30–60s) Redis read-through cache keyed by `tokenHash` with explicit invalidation on logout, password reset, and membership/tenant deactivation.
2. **Database Connection Pooling:**
   Each Node replica opens a Prisma connection pool. Scaling API + worker replicas horizontally requires PgBouncer (transaction-pooling mode; note `pg_advisory_xact_lock` is transaction-scoped and compatible with transaction pooling) and sized `connection_limit` parameters on `DATABASE_URL`.
3. **In-Memory Rate Limiter (`express-rate-limit`):**
   Currently uses the default per-process memory store. Across $N$ API replicas, effective per-IP limits multiply by $N$. Multi-replica deployments should wire `rate-limit-redis` against `CACHE_REDIS_URL` and configure `app.set('trust proxy', 1)`.
4. **Local Disk Private Attachment Storage (`.private_storage/`):**
   Practical assignment uploads currently write to local filesystem storage (`backend/.private_storage/`). Multi-host API deployments require switching `privateStorageProvider` to S3-compatible object storage (e.g., AWS S3 or Cloudflare R2) with presigned or server-authorized streaming.

---

## 3. Progressive Capacity Roadmap (Design Targets Only)

| Target Tier | Est. Steady RPS (1–4s think) | Target Topology & Required Engineering Steps | Status |
| :--- | :--- | :--- | :--- |
| **Local Baseline** | Functional & race-condition suites | 1 Node process + local PostgreSQL 16 | **VERIFIED** (`npm test`) |
| **1k VUs** | ~250–400 RPS | 2–3 API containers + 1 worker container, managed PostgreSQL (4+ vCPU), PgBouncer, CDN/Nginx static caching, `bcrypt` login spikes absorbed via session reuse. | **DESIGN TARGET** (untested) |
| **5k VUs** | ~1,200–2,000 RPS | 4–8 API replicas, Redis enabled for BullMQ (`QUEUE_REDIS_URL`) + distributed rate-limit store + 30s session/membership cache, S3/R2 private attachment adapter. | **DESIGN TARGET** (untested) |
| **10k VUs** | ~2,500–4,000 RPS | 8–16 API replicas, PostgreSQL read replica for catalog/analytics read paths (`GET /courses`, `/analytics/*`), PgBouncer pool tuning, k6 multi-runner validation. | **DESIGN TARGET** (untested) |
| **25k VUs** | ~6,000–10,000 RPS | Autoscale API/worker pools, Redis HA, lesson-progress write batching/coalescing, read-replica routing for learner dashboards, slow-query (`pg_stat_statements`) audit. | **DESIGN TARGET** (untested) |
| **50k VUs** | ~12,000–20,000 RPS | Distributed k6 cluster validation, partitioned high-append tables (`audit_events`, `outbox_jobs`, `ai_usage_records` by month/range), CDN edge caching for public assets/verification, dedicated analytics replica. | **DESIGN TARGET** (untested) |

---

## 4. Pre-Benchmark Evidence Checklist

Before claiming any concurrency tier as verified, record the following in an experiment report:
- Exact hardware/instance types for API, Worker, PostgreSQL, Redis, and k6 generators.
- Active `DATABASE_URL` pool parameters, `RATE_LIMIT_*` settings, and dataset size (tenants, users, courses, enrollments).
- Observed k6 summary (`http_req_duration` p50/p95/p99, `http_req_failed`, RPS) alongside PostgreSQL CPU, active connections, lock wait time, and Node event-loop lag / RSS memory from `/api/v1/metrics`.
