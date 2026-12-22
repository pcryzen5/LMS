# LMS SaaS — Scalability and Capacity-Planning Requirements

**Purpose:** This document extends the project's `AGENTS.md` rules and six-phase build plan. It defines the architecture and verification requirements for a mixed-workload LMS targeting **10,000–50,000+ simultaneously active users** over time.

**Important:** This is a design target, not a capacity claim. No instance count, machine size, throughput, availability, or cost may be described as proven until it has been measured in the intended deployment environment with representative load tests.

---

## 1. Capacity target: define the workload correctly

Do not treat registered accounts, logged-in sessions, active users, concurrent HTTP requests, and requests per second as interchangeable metrics.

Track and plan for these separate dimensions:

1. Registered accounts and tenant count.
2. Concurrent authenticated sessions.
3. Active users generating API traffic.
4. API request rate (RPS), by endpoint and tenant.
5. PostgreSQL reads, writes, transactions, connection wait time, and query latency.
6. Concurrent video plays and delivered minutes.
7. Video progress checkpoint write rate.
8. AI requests per minute, provider concurrency, tokens per minute, average input/output tokens, and cost.
9. Coding submissions per minute, queued jobs, concurrent sandbox executions, and execution duration.
10. Background queue throughput, queue depth, oldest-job age, and retry rate.
11. File/document upload and download throughput.
12. WebSocket or live-session connections, only if such features are implemented.

Use the following estimate only as a planning illustration:

`RPS = active users × requests per user per second`

If each active user makes one interaction every 20 seconds and that interaction generates two API requests, the illustrative load is 0.1 requests per user per second: 10,000 active users would generate about 1,000 RPS; 50,000 would generate about 5,000 RPS. This is not a forecast or tested capacity. Measure actual client behavior and endpoint fan-out before sizing infrastructure.

Video traffic is separate: video bytes must be delivered by Cloudflare Stream, not by Express or PostgreSQL. The application still handles access authorization, signed-token issuance, metadata, progress events, and analytics.

---

## 2. Target deployment architecture

Retain a **modular monolith in the codebase**, but deploy independent workload processes so that each can scale separately.

### Client and edge layer

- React + Vite static assets must be delivered through a CDN.
- Put a CDN/WAF/DDoS-protection layer in front of public endpoints.
- Route API traffic through a managed load balancer or API gateway with health checks, TLS, request limits, and sensible timeouts.
- Cache only public or safely tenant-scoped assets and responses.
- Never cache authenticated or tenant-private responses in a shared cache without an explicit, tested cache-key and authorization design.

### API layer

- Run multiple stateless Express API instances behind the load balancer.
- Keep the same modular application code initially; do not split every module into a microservice by default.
- Run one application process per container/replica where possible; scale replicas through the deployment platform.
- Do not store sessions, job state, shared rate-limit counters, or authoritative business state only in process memory.
- Reuse one Prisma client/pool per backend process; do not instantiate a Prisma client per request.
- Define separate API limits and timeouts for authentication, reads, writes, uploads, AI operations, and administrative operations.
- Keep CPU-intensive, blocking, long-running, and untrusted tasks out of HTTP request handlers.

### Data layer

- Use managed PostgreSQL with high availability for production.
- Keep one authoritative read/write primary for transactional writes.
- Add read replicas only when measured read load justifies them and the application can tolerate replica lag.
- Use PgBouncer or an equivalent managed connection pooler when required by the hosting topology and measured connection demand.
- Keep migration and administration connections distinct from pooled application traffic where the selected pooler requires it.
- Keep Redis/Valkey for cache and shared ephemeral coordination; it is not the source of truth for users, enrollments, payments, or learning completion.
- Prefer separate managed Redis deployments for cache/rate-limit traffic and durable job-queue traffic when reliability, eviction policy, or noisy-neighbor behavior requires isolation. Separate logical Redis databases alone are not a strong operational isolation boundary.

### Background processing layer

- Use BullMQ with managed Redis, or a managed durable queue if operational requirements favor it.
- Run worker pools independently from API replicas.
- Separate queues and worker pools by workload class: transactional outbox/event dispatch, email/notifications, reports/exports, AI orchestration, video webhook processing, scheduled tasks, and coding-job orchestration.
- Give each queue independent concurrency, rate limits, retry policy, dead-letter/failure handling, and monitoring.
- Use bounded retries with exponential backoff and jitter for transient failures.
- Use idempotency keys and idempotent handlers; assume jobs and provider webhooks may be delivered more than once.
- Do not retry non-idempotent or billable AI operations blindly. Persist operation state and distinguish a retry from a new user request.
- Use an outbox pattern for critical database-change-to-queue/event publication so a committed database change is not lost because queue publication failed.

### Independent workload pools

1. **API pool:** low-latency authenticated CRUD and learning requests.
2. **Worker pool:** asynchronous email, reports, notifications, webhooks, and scheduled operations.
3. **AI gateway/worker pool:** provider calls, token budgets, concurrency limits, timeouts, and usage accounting.
4. **Coding sandbox pool:** untrusted code execution in isolated infrastructure, never in Express.
5. **Realtime pool:** only if live classes, chat, presence, or WebSockets are introduced; scale and monitor separately.

---

## 3. PostgreSQL and Prisma requirements

PostgreSQL remains the primary relational database. Do not introduce sharding or multiple databases per tenant at the beginning without measured justification.

### Connection management

- Reuse one Prisma client instance per Node process.
- Explicitly configure connection-pool sizes based on the total replica count and database connection budget.
- Calculate the maximum aggregate application connections as: `API replicas × pool size per replica + worker pools + admin/monitoring/migration connections`.
- Keep the aggregate below the database/provider budget with operational headroom.
- Use pooled connection strings for application traffic where appropriate.
- Use direct connections for migrations or session-dependent tasks when required by the selected pooler/provider.
- Do not make assumptions about pooler transaction/session semantics. Verify prepared statements, session variables, advisory locks, temporary tables, and long-running query behavior against the chosen configuration.
- Alert on connection exhaustion, pool wait time, idle-in-transaction sessions, lock waits, and connection churn.

### Schema and query design

- Put `tenant_id` on tenant-owned rows and enforce tenant ownership in services and database constraints where practical.
- Use composite indexes based on real query patterns, often beginning with `tenant_id` for tenant-scoped access. Do not add indexes indiscriminately; measure write overhead and query plans.
- Use cursor pagination for large or changing collections. Bound page sizes on the server.
- Select only required fields; avoid unbounded nested includes and N+1 queries.
- Use transactions only for operations requiring atomic consistency; keep transactions short and do not hold them open during external API calls.
- Use `EXPLAIN (ANALYZE, BUFFERS)` on representative slow queries in a safe test environment.
- Add statement/transaction timeouts and cancellation for expensive user-triggered queries.
- Do not calculate expensive whole-tenant analytics synchronously on every dashboard request.
- Build materialized/derived summaries or scheduled aggregates only when metrics show that live aggregation is too expensive; document freshness and invalidation behavior.
- Consider table partitioning for genuinely large append-only activity/audit/progress-event tables only after measuring volume and query patterns. Do not partition ordinary tables preemptively.
- Consider a read replica for analytics/reporting workloads only after measuring primary read pressure. Document replica lag and never use a replica for a read that requires read-after-write consistency.
- Maintain automated backups, point-in-time recovery where supported, and periodically tested restores.

### Learning-progress write path

- Do not send a database write every playback second.
- Emit checkpoints at a controlled interval and on meaningful events such as pause, lesson exit, or completion.
- A configurable 20–30 second checkpoint interval may be used as an initial experiment, not a universal final setting.
- Validate enrollment, lesson ownership, and permitted progress transitions on the backend.
- Use idempotent upserts and prevent stale clients from overwriting newer checkpoints.
- Coalesce or batch noncritical analytics events separately from authoritative lesson-completion state.
- Measure checkpoint writes/sec and database write latency under the target video workload.

---

## 4. Redis/Valkey, caching, and distributed coordination

- Use managed Redis/Valkey with a documented availability, backup, persistence, failover, memory, and eviction strategy appropriate to each use.
- Cache only data with a defined TTL and invalidation strategy.
- Namespace every tenant-scoped cache key with the tenant identifier and relevant authorization/version dimensions.
- Never use cached data as proof of authorization; re-check permissions for protected operations.
- Use distributed rate-limit counters rather than per-process counters when the limit must apply across replicas.
- Avoid cache stampedes with request coalescing, jittered TTLs, or controlled refresh strategies.
- Set memory limits and monitor evictions, hit rate, latency, connection count, and failover events.
- Do not flush or evict job-queue data as if it were ordinary disposable cache data.
- Prefer separate cache and queue Redis deployments if they have different persistence/eviction/reliability needs.
- Treat Redis loss as a recoverable dependency failure: the application must fail safely, avoid uncontrolled database fallback storms, and preserve authoritative data in PostgreSQL.

---

## 5. Video delivery and progress

- Continue using Cloudflare Stream for ingestion, encoding, and video delivery.
- Browser uploads must be direct to Cloudflare using authorized one-time upload URLs; never proxy video bytes through Express.
- Use TUS for uploads over 200 MB and for unreliable connections as required/recommended by current Cloudflare documentation.
- Protect paid/private course videos using signed playback tokens after backend authorization.
- Keep Stream UID and application metadata in PostgreSQL; PostgreSQL remains authoritative for tenant/course/lesson relationships and access rules.
- Verify webhook signatures, handle duplicate events idempotently, and reconcile missed events.
- Keep playback telemetry lightweight and rate-limited.
- Do not claim DRM or prevention of screen recording unless separately verified by the selected product.
- Model Cloudflare Stream costs using stored minutes and delivered minutes. Preload/buffering and actual player behavior can affect delivered usage; monitor usage and budget per tenant where commercial terms allow.
- Provide graceful playback error states without taking down the lesson page or core API.

Official documentation: https://developers.cloudflare.com/stream/ and https://developers.cloudflare.com/stream/pricing/

---

## 6. AI workload isolation and cost controls

- All model calls must go through a backend AI-provider gateway/adapter, never expose provider credentials in the browser.
- Apply per-user, per-tenant, and platform-wide limits for requests, concurrency, input size, output tokens, and spend/usage budgets.
- Track provider/model, request status, latency, token usage returned by the provider, and estimated cost using current verified provider pricing.
- Do not store unnecessary student personal data in prompts or provider logs.
- Apply tenant authorization before retrieving course context for retrieval-augmented generation.
- Use streaming responses where appropriate, with request cancellation and timeouts.
- Use asynchronous queues for long-running report/content-generation workflows; keep interactive tutor latency and background generation in separately controlled capacity pools.
- Apply circuit breakers and bounded retries. Do not automatically retry a request that may have been billed unless operation state makes the retry safe.
- Handle provider quota/rate-limit responses and outages explicitly. Never fabricate AI output when a provider is unavailable.
- Define model fallback only when the fallback provider/model has been approved and its privacy, price, and quality behavior are documented.

---

## 7. Secure coding-execution infrastructure

- Never execute student-submitted code in the Express API process, on the API host without isolation, or with access to application secrets.
- Use a dedicated sandbox service or vetted code-execution provider.
- If self-hosted, use an appropriate isolation layer such as gVisor or microVM-based isolation, subject to a security review; ordinary containers alone must not be assumed to provide sufficient isolation for hostile code.
- Apply CPU, memory, process-count, disk, wall-clock, output-size, and concurrency limits.
- Disable network egress by default; allow only explicit, reviewed exceptions.
- Use ephemeral filesystems, no host mounts, no Docker socket, no privileged mode, and no access to production credentials or metadata services.
- Destroy execution environments after jobs and clean temporary artifacts.
- Put submissions through a dedicated queue with tenant quotas, fair scheduling, and admission control.
- Keep sandbox nodes and credentials separate from the API/database network.
- Record execution status, resource use, and sanitized results without logging secrets or unrestricted code output.

Reference: https://gvisor.dev/docs/

---

## 8. Multi-tenant isolation at scale

- Start with a pooled multi-tenant PostgreSQL model using explicit `tenant_id` ownership and strict backend authorization.
- Test object-level and function-level authorization for every tenant-owned resource.
- Use tenant-aware composite indexes and cache keys.
- Include tenant identity in queue job payloads, audit events, logs, and traces, but do not rely on the payload's tenant ID without revalidating permissions/ownership.
- Ensure background jobs cannot cross tenant boundaries.
- Apply tenant-level quotas for students, teachers, storage, video uploads, AI usage, coding execution, and API rates.
- Prevent one large tenant from exhausting shared capacity; use per-tenant fairness, quotas, and workload controls.
- Consider dedicated database/schema/deployment isolation only for enterprise customers or legal/contractual needs after evaluating operational complexity.
- PostgreSQL Row-Level Security may be added as defense-in-depth only when tenant context is safely established per transaction and pooler behavior is tested. It does not replace application authorization.

---

## 9. Rate limits, timeouts, idempotency, and overload behavior

- Define limits per route category and per identity (anonymous IP, authenticated user, tenant, and platform) as appropriate.
- Protect login, password reset, search, exports, AI, code execution, upload URL creation, and administrative endpoints with explicit quotas.
- Set request body, upload metadata, response, pagination, and query-complexity limits.
- Use bounded timeouts for database and external provider calls.
- Use idempotency keys for operations such as enrollment creation, assessment submission, payment actions, and other retryable writes where duplication would be harmful.
- Use circuit breakers and bulkheads so a failing AI provider or report worker cannot exhaust ordinary API capacity.
- Apply backpressure when queues or dependencies are overloaded. Return explicit retryable errors instead of accepting unbounded work.
- Use graceful degradation: AI may be temporarily unavailable while course/video access continues; reports may be delayed while enrollment and learning APIs continue.
- Avoid retry storms. Use bounded exponential backoff with jitter and per-provider concurrency limits.
- Align controls with OWASP API4 Unrestricted Resource Consumption guidance.

---

## 10. Deployment and autoscaling

- Use a managed container/application platform capable of running multiple API replicas and independent worker pools.
- Kubernetes is an option, not a requirement. Do not introduce Kubernetes until the operational team can manage its deployment, networking, autoscaling, security, and upgrades.
- If using Kubernetes, use horizontal scaling based on CPU/memory plus workload-specific custom metrics such as request latency, in-flight requests, queue depth, or oldest-job age where appropriate.
- Set minimum and maximum replica counts, startup/readiness/liveness probes, graceful shutdown, disruption controls, and scaling stabilization.
- Scale API, AI workers, report workers, and coding workers independently.
- Do not autoscale only on CPU: event-loop lag, concurrency, queue age, database pool waits, and provider limits can be the actual bottleneck.
- Avoid scaling API replicas beyond the database connection budget.
- Keep infrastructure configuration, secrets, and environment-specific settings outside source code.
- Run production in a region selected based on user geography, latency, contractual/data-residency requirements, provider availability, and disaster-recovery objectives. Do not assume a particular region or compliance requirement without confirmation.

---

## 11. Observability and operational metrics

Instrument services with OpenTelemetry-compatible traces, metrics, and structured logs.

Minimum API metrics:

- Requests/sec by route and status class.
- p50/p95/p99 latency by route.
- 4xx/5xx rate.
- In-flight requests and rejected/limited requests.
- Node.js CPU, memory, event-loop lag, garbage collection, and process restarts.

Minimum PostgreSQL metrics:

- Active/idle/waiting connections and pool wait time.
- Query latency and slow query count.
- Locks, deadlocks, transaction duration, and idle-in-transaction sessions.
- CPU, memory, storage, IOPS/throughput, cache hit behavior, and replication lag.
- Backup status and restore-test status.

Minimum Redis/queue metrics:

- Memory, evictions, latency, connections, failovers, and cache hit rate.
- Queue depth, oldest-job age, enqueue/dequeue rate, failure rate, retries, and stalled jobs.
- Worker concurrency, CPU, memory, and job duration by queue.

AI metrics:

- Requests, concurrent calls, first-token/total latency, provider errors, rate-limit responses, tokens, and estimated cost by tenant and model.

Coding metrics:

- Queue wait, execution duration, success/failure/timeout rate, sandbox CPU/memory, and rejected jobs.

Video metrics:

- Upload creation and completion, processing time/errors, playback authorization errors, playback errors, active streams where available, and delivered-minute usage/cost.

Use correlation IDs across API requests, database spans, queue jobs, and provider calls. Redact passwords, session cookies, access tokens, API keys, signed playback URLs, and sensitive student data.

---

## 12. Load-testing strategy and acceptance gates

Use Grafana k6 or an equivalent load-testing tool. Test against a production-like staging environment with realistic database size, indexes, pooling, queues, and infrastructure. Never run destructive load tests against production without explicit authorization and controls.

### Test stages

1. Smoke test: confirm all key user journeys work at minimal load.
2. Baseline: establish normal latency and resource consumption.
3. Ramp test: gradually increase concurrency through 1,000, 5,000, 10,000, 25,000, and 50,000 virtual users/concurrent sessions as applicable.
4. Sustained test: hold target load long enough to observe pool exhaustion, memory leaks, queue growth, and storage/IO behavior.
5. Spike test: simulate sudden class-start or examination traffic.
6. Stress/breakpoint test: identify where latency or errors become unacceptable.
7. Recovery test: confirm the system returns to healthy operation after overload or a dependency outage.
8. Failover test: verify database, Redis, worker, and API recovery procedures in a controlled environment.

The load generator itself must be monitored. Use distributed load generation when one generator cannot produce the target load without becoming the bottleneck.

### Representative workload scenarios

Create separate k6 scenarios for:

- Authentication and session refresh.
- Course catalog/search and lesson navigation.
- Video playback authorization and periodic progress checkpoints; do not make the load generator stream actual video bytes through the application.
- Quiz start, answer save, and submission.
- Assignment submission and file metadata flows.
- AI tutor requests using a controlled mock/provider test environment and separately measured real-provider quotas.
- Coding exercise queue submission and sandbox completion using test-only code.
- Teacher dashboards and reports.
- Tenant administration and invitation workflows.

The workload mix must be documented as an explicit assumption and later replaced with observed pilot telemetry. Avoid testing every virtual user with the exact same synchronized request sequence unless testing a deliberate thundering-herd scenario.

### Initial service-level objectives (proposed, not proven)

For ordinary authenticated API endpoints under the agreed target load, consider initial objectives such as:

- p95 latency at or below 300 ms for simple reads/writes.
- p99 latency at or below 1 second for ordinary API requests.
- Server-side 5xx rate below 0.1% during the defined steady-state test.
- 99.9% monthly availability as an initial product objective, subject to business approval and actual operational capability.

Exclude AI generation, large exports, upload transfers, video playback, and deliberately asynchronous operations from ordinary API latency objectives. Define separate objectives for these workflows, including queue wait, first-token latency, completion time, and provider failure handling.

These are suggested starting objectives. Review them with actual user experience, provider dependencies, cost, and business requirements. Passing a short load test is not proof of monthly availability.

### Evidence required for a capacity claim

A claim such as "supports 50,000 concurrent users" is permitted only when a report records:

- Exact application commit/build.
- Exact deployment topology and instance resources/replicas.
- Database/Redis/provider configuration.
- Load-generator configuration and location.
- User journey mix, ramp, steady-state duration, and arrival-rate model.
- Concurrent users and achieved RPS.
- p50/p95/p99 latency and error rates.
- CPU, memory, event-loop lag, connection-pool waits, database query metrics, queue age, and provider limits.
- Bottlenecks, test failures, and recovery results.

Never infer capacity from a local development run or from infrastructure vendor marketing claims.

---

## 13. Cost and tenant fairness planning

Build a capacity and cost model around measured usage, not just registered accounts.

Track separately:

- API/container compute.
- PostgreSQL compute, storage, IOPS, backups, and replicas.
- Redis/Valkey memory and throughput.
- Queue/worker compute.
- Cloudflare Stream stored minutes and delivered minutes.
- Private document/object storage and egress.
- AI input/output tokens, model/provider charges, and concurrency.
- Coding sandbox CPU, memory, storage, and execution minutes.
- Monitoring/log-retention costs.

Apply per-tenant quotas and fair scheduling so one tenant cannot consume all shared AI, coding, database, or queue capacity. Define paid-plan entitlements from measured operational limits and provider costs. Do not promise unlimited AI, video, or code execution without a corresponding cost and abuse model.

---

## 14. Six-phase implementation integration

### Phase 1 — Foundation

- Stateless Express APIs and reusable Prisma client.
- Tenant-aware schema and indexes.
- Pagination, bounded payloads, timeouts, and request IDs.
- Environment-based configuration and structured logs.
- Health/readiness endpoints and test infrastructure.
- Document production scaling topology without deploying expensive infrastructure locally.

### Phase 2 — Content and video

- Cloudflare direct upload and TUS support.
- Signed playback authorization.
- Idempotent webhook processing and reconciliation.
- Video metadata and controlled progress-event design.
- Private object storage adapter for documents/attachments.

### Phase 3 — Learning and progress

- Throttled progress checkpoints and idempotent upserts.
- Cursor pagination for learner/course collections.
- Query/index testing using realistic data volumes.
- Cross-device progress correctness and stale-write protection.

### Phase 4 — Assessments and coding

- Transaction-safe assessment submission.
- Queue-based grading where needed.
- Dedicated isolated coding execution provider/sandbox.
- Per-tenant quotas, fair scheduling, timeout and resource limits.

### Phase 5 — AI, analytics, and operations

- AI provider gateway and per-tenant budgets.
- Separate AI/report worker pools.
- Aggregated analytics rather than expensive repeated scans.
- Queue monitoring, usage metering, and notification controls.

### Phase 6 — Production readiness

- Managed HA PostgreSQL, pooling, and optional read replicas based on tests.
- Managed Redis/Valkey and separate queue infrastructure as justified.
- Multiple API replicas and independent worker deployments.
- CDN/WAF/load balancer, autoscaling, monitoring, alerting, backup/restore tests.
- Staged 1k/5k/10k/25k/50k load tests and documented capacity report.
- Disaster recovery, failover, cost model, and operational runbooks.

---

## 15. Agent execution rules

1. Do not install or provision Kubernetes, Redis, PgBouncer, managed databases, or paid services merely because they appear in this document. First implement safe interfaces and local development-compatible adapters, then introduce infrastructure in the appropriate phase.
2. Do not invent deployment provider, region, replica count, instance size, connection-pool number, AI quota, Stream quota, cost, or throughput.
3. Do not claim horizontal scalability unless state, sessions, rate limits, and job coordination are actually externalized and verified.
4. Do not claim tenant isolation unless automated cross-tenant tests pass for APIs, database access, caching, queues, reports, and media authorization.
5. Do not claim a capacity figure unless the required load-test evidence is recorded.
6. Distinguish implemented, mocked, configured, integration-tested, load-tested, and production-verified states.
7. Prefer measurement-driven optimization to speculative complexity.
8. Preserve the six-phase approval gate in `AGENTS.md`: complete only the phase explicitly authorized by the user.
9. Before adding any dependency or managed service, document its purpose, operational responsibility, security implications, estimated cost dimensions, and alternatives.
10. Update this document and architecture diagrams when actual implementation choices differ from these requirements.

---

## Official technical references

- Prisma connection pooling: https://www.prisma.io/docs/postgres/database/connection-pooling
- Prisma best practices: https://www.prisma.io/docs/orm/more/best-practices
- PostgreSQL high availability and replication: https://www.postgresql.org/docs/current/high-availability.html
- PostgreSQL hot standby: https://www.postgresql.org/docs/current/hot-standby.html
- BullMQ: https://docs.bullmq.io/
- BullMQ worker concurrency: https://docs.bullmq.io/guide/workers/concurrency
- BullMQ rate limiting: https://docs.bullmq.io/guide/rate-limiting
- Kubernetes Horizontal Pod Autoscaling (if Kubernetes is chosen): https://kubernetes.io/docs/concepts/workloads/autoscaling/
- Cloudflare Stream direct creator uploads: https://developers.cloudflare.com/stream/uploading-videos/direct-creator-uploads/
- Cloudflare Stream signed playback: https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/
- Cloudflare Stream pricing: https://developers.cloudflare.com/stream/pricing/
- gVisor isolation: https://gvisor.dev/docs/
- Grafana k6 scenarios: https://grafana.com/docs/k6/latest/using-k6/scenarios/
- Grafana k6 large tests: https://grafana.com/docs/k6/latest/testing-guides/running-large-tests/
- OWASP API Security Top 10: https://owasp.org/API-Security/editions/2023/en/0x11-t10/
