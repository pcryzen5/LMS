# MASTER BUILD PROMPT — Scalable Multi-Tenant Educational SaaS (LMS)

**Document type:** Master instructions for an AI coding agent  
**Project:** Multi-tenant educational SaaS inspired by the category of products offered by Coding Jr (original product; do not copy proprietary content, code, branding, or exact UI)  
**Implementation method:** Six gated phases  
**Scale objective:** Architect for 10,000–50,000+ simultaneously active users across mixed workloads, subject to measured capacity validation  
**Primary stack:** React + Vite, Node.js + Express.js, PostgreSQL, Prisma ORM, Cloudflare Stream  
**Last reviewed:** 2 November 2026

---

# 0. Instructions to the coding agent

You are acting as a principal software architect, senior full-stack engineer, database engineer, SaaS security engineer, DevSecOps engineer, QA engineer, and performance engineer.

Your task is to build a production-oriented, multi-tenant learning management SaaS. The product will be sold to multiple schools, coding academies, training businesses, and independent educators. Each customer organization must manage its own users, teachers, students, courses, lessons, assessments, reports, subscriptions, and settings while remaining isolated from every other organization.

The product should support learning from primary-school coding fundamentals through school-level technology, advanced programming, AI, cybersecurity, robotics, and university-level subjects. Treat the curriculum as configurable; do not hard-code one country's grade system or invent course content.

## 0.1 Mandatory project instructions

1. Read the root `AGENTS.md`, this document, the existing README, architecture documents, and relevant `.agents/skills/*/SKILL.md` files before changing code.
2. Treat `AGENTS.md` as the project-wide coding and safety policy. Treat this document as the detailed product, architecture, scalability, and phase plan. Resolve conflicts explicitly rather than silently ignoring either document.
3. Inspect the existing repository before scaffolding, installing dependencies, modifying configuration, or creating files. Preserve useful work. Do not reset, overwrite, delete, or regenerate an existing project without explaining the impact and obtaining authorization when destructive.
4. Implement **only the phase explicitly authorized by the user**. The initial instruction is to inspect the repository and then work on Phase 1 only. Never start a later phase automatically.
5. At the end of a phase, stop and provide a factual completion report. Wait for explicit authorization such as `Proceed to Phase 2`.
6. Work in small, reviewable increments. Do not generate a large collection of disconnected placeholder files to make the project look complete.
7. A UI that looks complete is not proof that the backend, database, permissions, integrations, or workflows work.
8. Never claim that a feature, integration, test, build, deployment, backup, or capacity target works unless it has actually been implemented and verified.
9. When a requirement is unclear, record the ambiguity, choose only a safe reversible implementation assumption when possible, and label it as an assumption. Ask for a decision only when it materially blocks safe implementation.
10. Do not invent credentials, provider accounts, API endpoints, SDK methods, response fields, pricing, infrastructure capacity, legal compliance, or external service behavior.

## 0.2 First response and first action

Before writing code, return:

- A concise repository inventory.
- Existing frontend/backend/database status.
- Existing package managers, scripts, dependencies, tests, migrations, and environment files.
- Whether `AGENTS.md` and project skills were discovered.
- A list of conflicts, missing prerequisites, and material assumptions.
- A Phase 1 implementation plan.

Do not claim to have inspected files, executed commands, or verified a result unless that action was actually performed in the current environment.

---

# 1. Product vision and scope

Build a complete SaaS learning platform, not just a landing page, static dashboard, video gallery, or UI prototype.

The product must support these user groups:

- Platform operators who manage the overall SaaS.
- Tenant owners who purchase and manage an organization workspace.
- Tenant administrators who manage their organization.
- Teachers and instructors who create and deliver learning content.
- Students who enroll, learn, practise, submit work, and track progress.
- Parents or guardians who may view explicitly permitted information about linked students.
- Future optional roles such as content editors, teaching assistants, billing managers, and support operators.

Core product areas:

1. Public website, product information, pricing presentation, and signup.
2. Authentication, account recovery, profiles, and organization onboarding.
3. Multi-tenant workspaces and role-based permissions.
4. Curriculum, programs, courses, sections, lessons, and resources.
5. Course authoring and publication workflows.
6. Cloudflare Stream video upload, processing, protected playback, and metadata.
7. Course discovery, enrollment, and student learning portal.
8. Learning progress, video checkpoints, completion, and history.
9. Quizzes, question banks, examinations, assignments, and grading.
10. Coding exercises and securely isolated code execution.
11. Certificates and optional gamification.
12. Teacher, parent/guardian, tenant-admin, and platform-admin portals.
13. Reports, analytics, notifications, and audit records.
14. AI tutor and AI-assisted learning, behind a provider adapter.
15. SaaS plans, subscriptions, entitlements, usage controls, and billing integration.
16. Platform operations, security, backups, observability, performance, and deployment.

Design original product branding and original user experiences. Do not scrape or reproduce another company's proprietary course materials, source code, copy, logos, or exact screen designs.

---

# 2. Mandatory technology stack and implementation choices

## 2.1 Core technologies

| Layer | Required choice |
|---|---|
| Frontend | React + Vite |
| Frontend language | TypeScript |
| Backend | Node.js + Express.js |
| Backend language | TypeScript |
| Primary database | PostgreSQL |
| ORM | Prisma ORM, using a currently supported version and its matching documentation |
| API style | Versioned REST API, initially `/api/v1` |
| Video storage/encoding/delivery | Cloudflare Stream |
| Video metadata | PostgreSQL |
| Learning progress | PostgreSQL |
| Background jobs | BullMQ with Redis-compatible infrastructure, after the queue integration phase |
| Cache/shared ephemeral coordination | Redis or a compatible managed service, introduced when needed |
| Observability instrumentation | OpenTelemetry-compatible traces, metrics, and logs |
| Load testing | Grafana k6 or another justified, documented load-testing tool |
| Version control | Git |

Do not replace React, Vite, Node.js, Express.js, PostgreSQL, Prisma, or Cloudflare Stream without the user's explicit approval and a documented reason.

## 2.2 Provider-dependent capabilities

The following providers have not been selected. Build clean interfaces and document decisions; do not silently choose a paid provider or pretend it is configured:

- Cloud hosting/container platform.
- Email delivery provider.
- Payment gateway.
- AI model provider(s).
- Private object storage for PDFs, slides, and assignment attachments.
- Code-execution sandbox provider or runtime.
- Error-reporting/monitoring backend.

Use provider adapters where a future provider decision is expected. A local mock/test adapter is acceptable only when clearly labelled and never represented as a production integration.

## 2.3 Architecture style

Use a **modular monolith at the code and domain level**, with clear module boundaries and separate deployable process roles when required:

- Static frontend build.
- Stateless Express API process.
- Background worker process or worker groups.
- Provider webhook handling within a protected API route or a separately deployed process when operationally justified.
- Isolated code-execution workers/runners outside the main API runtime.

This is not permission to create microservices prematurely. API and worker processes may share a codebase and domain modules while scaling independently at deployment time.

Use MVC principles plus a service layer:

- Routes define HTTP paths and middleware composition.
- Controllers translate HTTP requests/responses.
- Services implement business rules and use cases.
- Repositories/data-access modules encapsulate persistence where useful.
- Prisma models/database constraints represent persistent data relationships.
- React components/pages represent the view layer.

Do not put business logic in route files, React components, or oversized controllers.

---

# 3. Scale objective and workload model

## 3.1 Target

The product must be **designed with a growth path** toward:

- 10,000 simultaneously active users as an initial large-scale target.
- 25,000 simultaneously active users as an intermediate growth target.
- 50,000+ simultaneously active users as a stretch target.

These are design and test targets, not existing capacity claims. No developer or agent may claim the application supports a target until the relevant deployed configuration passes realistic load tests and operational review.

## 3.2 Define concurrency precisely

Do not treat these measures as equivalent:

- Registered accounts.
- Users logged in with a valid session.
- Concurrent open browser connections.
- Concurrent active users generating requests.
- Requests per second (RPS).
- Concurrent video viewers.
- Concurrent AI generations.
- Coding submissions per second and active executions.
- Database transactions and queries per second.
- Background jobs queued and processed per second.

A browser session does not equal a constant stream of API requests. Estimate and test each workload independently.

## 3.3 Workload model must be explicit

Create a documented, configurable workload model. Do not invent a traffic mix and present it as real user behavior.

Model at least:

1. Authentication, session refresh, and organization switching.
2. Course catalogue browsing and search.
3. Lesson navigation and resource access.
4. Video playback authorization and checkpoint writes.
5. Quiz start, answer saves, and submissions.
6. Assignment uploads and submissions.
7. Coding exercise submissions and sandbox executions.
8. AI tutor messages, streaming responses, token usage, and provider concurrency.
9. Teacher dashboards, grading queues, and reports.
10. Parent/guardian progress views.
11. Tenant-admin and platform-admin workflows.
12. Billing webhooks and subscription/entitlement checks.
13. Notification and report-generation jobs.

Each scenario must expose configurable values for:

- Number of virtual/concurrent users.
- User journey and action frequency.
- Think time between actions.
- Request count and payload size.
- Read/write ratio.
- Video viewer count and session duration.
- AI request concurrency and token limits.
- Coding job arrival rate, run duration, and resource limits.
- Assessment start/submission bursts.
- Tenant distribution and tenant skew.
- Test duration and ramp-up/ramp-down shape.

If real product analytics are not yet available, create clearly labelled provisional scenarios and record their assumptions. Do not describe those assumptions as validated demand.

## 3.4 Capacity-test progression

Build a repeatable test plan for staged environments at:

- 1,000 concurrent active users.
- 5,000 concurrent active users.
- 10,000 concurrent active users.
- 25,000 concurrent active users.
- 50,000 concurrent active users.

Ramp progressively. Do not jump directly to the highest level. Measure the whole dependency chain, not just HTTP response time.

Use distributed load generators when one load generator cannot produce the required load without becoming the bottleneck. Never run expensive or disruptive high-volume tests against production without explicit approval, a defined test window, provider budget approval, and a rollback/stop plan.

For external services, use controlled mocks for high-volume application capacity tests unless real provider testing is explicitly approved. Separately run bounded integration tests against configured staging accounts.

---

# 4. Target production architecture

## 4.1 Edge and frontend

- Build React/Vite as a static frontend where appropriate.
- Serve static assets through a CDN/edge cache.
- Use immutable, content-hashed assets and suitable cache headers.
- Keep user-specific/private responses out of shared CDN caching unless an explicit, reviewed cache policy makes the cache key safe.
- Apply WAF, bot/abuse protections, TLS, and suitable request-size limits at the edge or gateway where supported.
- Keep public marketing pages and authenticated application areas correctly separated.

## 4.2 API tier

- Run Express behind a managed load balancer or reverse proxy in production.
- Support multiple stateless API instances.
- Implement health and readiness endpoints.
- Handle graceful shutdown and connection draining.
- Apply timeouts, request-size limits, rate limits, and structured errors.
- Avoid CPU-heavy tasks inside ordinary API handlers.
- Avoid sticky sessions by storing session/shared state in a central store.
- Configure autoscaling from measured signals, not CPU alone. Consider request rate, latency, event-loop lag, memory, and saturation indicators.
- Keep API replicas independently scalable from workers and code-execution runners.

## 4.3 PostgreSQL tier

Production must use a managed or professionally operated PostgreSQL deployment suitable for the expected availability and recovery objectives.

Plan for:

- A writable primary.
- High-availability standby/failover according to the selected provider's guarantees.
- Automated backups and point-in-time recovery where supported.
- Optional read replicas when read traffic and measurements justify them.
- Replication-lag monitoring.
- Connection pooling, such as PgBouncer or a managed equivalent, when required by the deployment model.
- Separate direct/migration connectivity from pooled application connectivity where required by the selected Prisma version and hosting model.
- Slow-query monitoring, lock monitoring, storage/IO monitoring, and connection-pool wait metrics.

Do not assume a read replica is immediately consistent. Send writes and read-after-write/consistency-sensitive reads to the primary unless the application explicitly handles replica lag.

Do not invent a database machine size, connection count, storage size, IOPS target, or replica count before workload estimates and benchmark results exist.

## 4.4 Prisma connection management

- Create and reuse one Prisma Client instance per long-running process; do not instantiate it per request.
- Account for every API replica and every worker process when calculating total possible database connections.
- Set pool sizes based on the database's safe connection budget and the number of deployed processes.
- Do not blindly increase connection limits to resolve pool timeouts.
- Keep transactions short and never hold a database transaction open while waiting for an external AI, email, video, payment, or storage API call.
- Validate the exact configuration against the installed Prisma major version and selected driver/adapter.
- Keep migrations on an appropriately privileged, direct database connection when the provider/pooler configuration requires it.

## 4.5 Redis/Valkey tier

Use Redis-compatible infrastructure for suitable ephemeral and coordination workloads:

- Cache-aside data caching.
- Distributed rate limiting.
- Shared ephemeral state and locks only when justified.
- Queue infrastructure for BullMQ.
- Short-lived workflow state where persistence requirements are understood.

Keep PostgreSQL as the authoritative source of persistent business data.

Use separate `CACHE_REDIS_URL` and `QUEUE_REDIS_URL` configuration variables so cache and queue infrastructure can be separated operationally. They may point to one local development instance initially, but production separation must be evaluated based on failure isolation, durability, resource contention, and cost.

Do not cache private data without a tenant/user-aware key and invalidation strategy. Do not cache authorization decisions or signed playback tokens for longer than their intended validity.

## 4.6 Queues and workers

Use BullMQ or another explicitly approved queue system for asynchronous work after implementing the queue phase.

Create separate logical queues or worker groups for materially different workloads, for example:

- email/notifications.
- report generation/export.
- AI background jobs.
- video/provider webhook follow-up and reconciliation.
- certificate generation.
- data import/export.
- scheduled reminders.

Use bounded concurrency, per-tenant quotas/fairness where appropriate, backoff, maximum attempts, dead-letter/failure review, idempotent handlers, and job timeouts.

Use a transactional outbox or an equivalent reliable publishing design for business events that must not be lost between a database commit and queue submission. Queue payloads should contain identifiers and minimal required data, not unnecessary personal data or large files.

Do not assume all jobs can be retried safely. Define idempotency and side-effect rules per job type.

## 4.7 Independent workload scaling

The deployment must eventually be able to scale these process groups separately:

- API instances.
- General asynchronous workers.
- AI orchestration workers/gateway.
- Report/export workers.
- Notification workers.
- Code-execution sandbox runners.

Cloudflare Stream handles video encoding and delivery. The application backend must not become the video CDN or media proxy.

---

# 5. Multi-tenant SaaS and authorization

## 5.1 Tenant model

- A tenant represents a school, academy, training business, or independent educator workspace.
- A global user may have memberships in multiple tenants when explicitly permitted.
- Tenant-owned data must have explicit tenant ownership.
- The currently selected tenant must be resolved and validated server-side from authenticated identity and membership.
- Never trust a browser-supplied `tenant_id` as proof of access.
- Platform-wide records and tenant-owned records must be distinguished in the schema and service layer.

## 5.2 Roles

At minimum:

- `PLATFORM_ADMIN`
- `TENANT_OWNER`
- `TENANT_ADMIN`
- `TEACHER`
- `STUDENT`
- `PARENT_GUARDIAN`

Support future fine-grained permissions without scattering hard-coded role-name checks across the application.

## 5.3 Isolation requirements

- Every private service/repository query must scope tenant-owned resources to an authorized tenant.
- Check ownership and permissions for every object access, not only list endpoints.
- Prevent insecure direct object reference (IDOR) vulnerabilities.
- Test cross-tenant reads, writes, deletes, exports, uploads, video playback, search, cache keys, and AI context retrieval.
- Consider PostgreSQL Row-Level Security as defense in depth only if implemented correctly with connection pooling and transaction-scoped tenant context. Do not enable incomplete RLS policies.
- Keep audit trails for privilege changes and high-impact tenant operations.

---

# 6. Authentication, privacy, and security baseline

Implement:

- Secure account registration and sign-in.
- Password hashing using an appropriate modern password-hashing function.
- Email verification and single-use, expiring password-reset tokens.
- Server-managed sessions or another reviewed secure authentication architecture.
- HttpOnly, Secure-in-production, appropriately configured SameSite cookies where cookie sessions are used.
- CSRF protection appropriate to the selected authentication pattern.
- Session revocation, expiry, and password-change invalidation.
- Rate limiting for authentication, recovery, invitation, upload, AI, and expensive endpoints.
- Generic recovery responses where needed to reduce account enumeration.
- Audit logging of security-sensitive events.
- Secrets management and environment validation.
- Dependency and vulnerability checks.
- Safe request validation and output encoding.
- Strict CORS configuration.
- Safe file upload validation and private download authorization.

Do not store long-lived authentication secrets in browser local storage. Do not log passwords, raw session identifiers, API keys, signed tokens, private prompts, or unnecessary student data.

Because the platform may serve children and students, minimize personal data, define age/guardian/consent workflows where required, configure retention, and obtain appropriate legal/privacy review for target jurisdictions. Do not claim legal compliance without review.

---

# 7. Frontend requirements

Use React + Vite + TypeScript.

Build:

- Public marketing website.
- Signup, login, recovery, and verification screens.
- Tenant onboarding and workspace switcher.
- Role-specific dashboards.
- Course catalog, filters, and detail pages.
- Course-authoring UI.
- Lesson player and lesson navigation.
- Quiz and assignment workflows.
- Coding exercise interface.
- Student progress and achievement views.
- Teacher, guardian, tenant-admin, and platform-admin views.
- Billing and usage screens.
- Notification center and account settings.

Frontend quality requirements:

- Feature-based components and route organization.
- Reusable design system.
- Typed API client and shared request/response contracts where practical.
- Loading, empty, success, and error states.
- Accessible semantic HTML, keyboard navigation, labels, and visible focus.
- Responsive layouts for desktop, tablet, and mobile.
- No fake data or mock success states in production screens.
- Frontend hiding is never treated as backend authorization.
- Avoid unnecessary global state and over-fetching.
- Paginate or virtualize large lists where appropriate.

---

# 8. Course, curriculum, and content management

## 8.1 Content hierarchy

Support a configurable hierarchy such as:

`Tenant → Program/Learning Path → Course → Section/Module → Lesson → Lesson Content/Resource`

A lesson may contain:

- Cloudflare Stream video reference.
- Rich text or structured lesson content.
- PDF/slide/document reference.
- Quiz reference.
- Assignment reference.
- Coding exercise reference.
- External link subject to tenant policy.

## 8.2 Course fields and workflow

A course should support title, slug, summary, description, thumbnail, category, subject, level, target age/education level, learning objectives, prerequisites, estimated duration, instructors, tags, ordering, preview lessons, publication state, and timestamps.

Support draft, published, archived, and other justified states. Ensure draft content is not exposed through public APIs.

## 8.3 Authoring capabilities

Authorized educators can create/edit courses, add/reorder/duplicate sections and lessons, preview drafts, attach resources, publish/unpublish, archive, and inspect video readiness. Validate completeness before publication.

## 8.4 Course catalog

Provide tenant-aware search, filters, sorting, pagination, course details, preview rules, enrollment state, and visibility restrictions. Use cursor pagination for large/high-churn collections where appropriate.

---

# 9. Cloudflare Stream video architecture

## 9.1 Responsibility boundary

- PostgreSQL stores application video metadata, tenant ownership, course/lesson associations, upload state, access policy, and application audit information.
- Cloudflare Stream stores, encodes, and delivers video media.
- Express authorizes uploads, issues upload credentials, authorizes playback, handles webhooks, and reconciles provider state.
- The browser uploads directly to Cloudflare using a backend-authorized upload URL.
- The browser plays video from Cloudflare Stream.

Never proxy large video files through Express. Never store video binaries in PostgreSQL. Do not use Cloudflare Stream as a general-purpose document store.

## 9.2 Video metadata

Create an appropriate video asset model containing:

- Internal ID and tenant ID.
- Cloudflare Stream UID/provider reference.
- Course/lesson associations, possibly through explicit relation tables.
- Name, description, original filename, content type, file size when known.
- Duration, dimensions, thumbnail, captions/subtitles when available.
- Uploading user and creation/update timestamps.
- Upload and provider-processing lifecycle status.
- Error status/details after sanitization.
- Signed-playback requirement and publication state.
- Deletion/archive state.

The application database is authoritative for business ownership and access policy. Cloudflare is authoritative for provider-side encoding and delivery state.

Use a state machine with validated transitions such as pending upload, uploading, processing, ready, failed, deleting, and deleted. Do not allow playback until provider readiness is verified.

## 9.3 Direct upload workflow

1. Authenticate the educator and check tenant/course permissions.
2. Validate proposed metadata, allowed file types, tenant quota, and upload policy.
3. Create a pending application asset/upload record.
4. Request a one-time direct upload URL using the current documented Cloudflare Stream API.
5. Return only the necessary upload URL and safe metadata to the browser.
6. Upload directly from browser to Cloudflare.
7. Show upload progress separately from video processing status.
8. Receive and verify provider processing notification.
9. Update application state idempotently.
10. Reconcile missed webhook events with bounded provider polling.

Use TUS resumable upload when current Cloudflare guidance requires or recommends it, including large files and unreliable networks. Do not hard-code upload size or chunk-size assumptions without checking current official documentation.

## 9.4 Webhooks

- Preserve raw request bytes for signature verification.
- Verify the current documented Cloudflare webhook signature algorithm.
- Enforce a replay window and constant-time signature comparison.
- Reject invalid signatures.
- Handle duplicate webhook deliveries idempotently.
- Validate that provider asset IDs map to known application records.
- Keep one centralized webhook integration if the provider's account-level subscription model requires it; do not assume each tenant has a separate subscription.
- Do not log secrets or unredacted sensitive payloads.

## 9.5 Playback security

- Protect private lessons using Cloudflare Stream signed URLs/tokens as supported by current documentation.
- Verify user identity, tenant membership, enrollment/entitlement, lesson publication, and asset readiness before creating playback credentials.
- Use an appropriate short-lived token lifetime.
- Never expose Cloudflare API tokens or private signing keys to Vite/browser code.
- Do not assume an unguessable video UID is authorization.
- Do not promise DRM, screen-recording prevention, or perfect piracy protection unless the configured service genuinely provides it.

## 9.6 Player and progress

Support responsive playback, loading/error states, seek/volume/fullscreen controls, captions when available, lesson navigation, and progress checkpoints. Throttle or batch checkpoint writes. Avoid a request per playback second. Protect against stale events overwriting newer progress.

---

# 10. Learning, enrollment, and progress

## 10.1 Enrollment

Support self-enrollment where allowed, administrator/teacher assignment, invitation-based enrollment where configured, status, start/completion timestamps, expiry, and enrollment history. Make creation idempotent and enforce unique constraints.

## 10.2 Student experience

Provide enrolled courses, continue learning, recently visited lessons, completed/incomplete lessons, due work, available assessments, recent activity, progress, and configured recommendations.

## 10.3 Progress source of truth

Persist learning progress in PostgreSQL. Do not rely solely on browser storage.

Store user, tenant, enrollment, course, lesson, last playback position, access/checkpoint timestamps, completion state, and completion timestamp where relevant. Define unique constraints and indexes around the real access pattern.

## 10.4 Progress write strategy

- Save meaningful checkpoints at controlled intervals and significant player events.
- Throttle/debounce browser events.
- Validate lesson/enrollment ownership server-side.
- Make checkpoint writes idempotent.
- Prevent stale updates from overwriting newer values.
- Use batching or coalescing only if acknowledged updates remain durable enough for the product's data-loss tolerance.
- Keep PostgreSQL authoritative; Redis is not the sole source of completed learning records.

A video start is not course completion. Define lesson/course completion rules explicitly, e.g. configured watched threshold, required tasks, passing quiz, or teacher decision. Enforce completion server-side.

---

# 11. Assessments, assignments, and coding execution

## 11.1 Question bank and quizzes

Support multiple choice, multiple select, true/false, short answer, and carefully controlled code-answer types. Questions may have explanation, points, difficulty, tags, and draft/published state.

Teachers can build quizzes, set duration/attempt counts/pass score/availability, randomize where appropriate, publish, review results, and configure result release.

Students can start attempts, save answers, navigate, submit, and view released feedback. Enforce timers, attempt limits, and grading server-side. Prevent duplicate submissions and race conditions.

## 11.2 Assignments

Support instructions, course/lesson association, due dates, allowed file types, private resources, rubrics, points, late rules, submissions, resubmissions, grading, and feedback. Store metadata in PostgreSQL. Store files in a configured private object-storage provider, not public application directories and not Cloudflare Stream. Use authorization-protected download URLs and validation/scanning as configured.

## 11.3 Secure coding exercises

Never execute student code inside Express, the main API container, or an unrestricted host shell.

Create an execution-provider adapter. Until a real secure sandbox is configured, the UI may support editor/exercise authoring but execution must be explicitly disabled; do not fake output.

Before enabling execution, require a reviewed isolation design with:

- Strong process/container/VM isolation appropriate to threat model.
- CPU, memory, process-count, disk, output-size, and wall-clock limits.
- Ephemeral filesystem and reliable cleanup.
- Non-root execution.
- No host filesystem or container socket access.
- Network disabled by default; allowlist only if a reviewed exercise requires it.
- Per-user and per-tenant concurrency quotas.
- Queue backpressure and fair scheduling.
- Abuse monitoring and sandbox escape response plan.
- No secrets or production credentials in sandbox environments.

Evaluate suitable technology such as gVisor, Firecracker-based isolation, or a vetted hosted execution provider. Do not assume a technology is secure merely because it uses Docker. Benchmark its performance and test isolation before production use.

---

# 12. AI tutor and AI workload controls

Implement an AI provider adapter; no AI provider has been selected yet.

Potential features:

- Lesson-aware explanations.
- Guided hints and step-by-step learning support.
- Programming concept explanations.
- Code explanation/review when the configured provider supports it.
- Practice question suggestions.
- Study summaries from tenant-authorized content.

Requirements:

- Provider credentials stay server-side.
- Authorize tenant, user, and content before retrieving context.
- Prevent cross-tenant retrieval and unauthorized answer-key retrieval.
- Apply token/request limits, per-user and per-tenant quotas, provider concurrency limits, timeouts, cancellation, retries where safe, and budget controls.
- Track actual provider-returned usage where available; label estimates as estimates.
- Do not invent token counts, model names, prices, or provider responses.
- Use streaming for interactive responses when supported; use background jobs for long/noninteractive tasks.
- Apply queue backpressure and graceful overload responses.
- Avoid sending unnecessary student personal data to an external model.
- Define AI conversation retention and deletion controls.
- Label AI-generated content and allow the product's approved feedback/reporting process.
- Do not let AI automatically grade high-impact assessments without a defined and validated policy.
- If provider is absent/unavailable, display a clear unavailable/configuration state rather than fabricated answers.

---

# 13. Teacher, guardian, tenant-admin, and platform-admin portals

## Teacher portal

- Assigned courses and modules.
- Student enrollment and progress summaries.
- Assessment authoring and grading queue.
- Assignment submissions and feedback.
- Upcoming deadlines.
- Course publication state.
- Permitted learner reports.
- Relevant upload/processing errors.

## Guardian portal

Only where enabled and the student/guardian relationship and required consent are verified. Show approved course, completion, progress, released results, and milestones. Do not expose credentials, private student communications, other students' records, or unrestricted files.

## Tenant admin portal

- Invite/manage users and memberships.
- Configure roles and tenant settings.
- Manage courses/categories and publication policy.
- Inspect permitted enrollment/report information.
- Manage branding and subscription usage.
- Review audit records within permission scope.
- Configure privacy and notification preferences.

## Platform admin portal

- Manage tenant lifecycle and plan catalog.
- Inspect system health and safe operational metrics.
- Review subscription status and abuse/security events.
- Manage integration configuration with audited permissions.
- Disable/restore tenant access when authorized.
- Support access must be least-privilege, time-bounded if possible, and audited.

Do not make platform administrators unrestricted readers of all learner records by default.

---

# 14. Analytics, notifications, and reporting

## Analytics

Implement tenant-scoped reports for enrollment, course completion, lesson progress, assessment performance, assignment status, activity trends, content usage, and other justified metrics.

For every metric document:

- Exact definition and formula.
- Time zone.
- Included/excluded states.
- Data freshness.
- Whether it is real-time, delayed, or aggregated.

Use efficient indexed queries, cursor pagination, pre-aggregation/materialized views or background jobs only where measurements justify them. Route read analytics to replicas only when consistency requirements allow it. Do not query large transactional tables repeatedly for complex reports if this creates measurable contention.

Exports must be authorized, bounded, paginated/streamed safely, and protected from CSV formula injection.

## Notifications

Support in-app notifications and a provider adapter for email. Add deduplication, user preferences, event idempotency, delivery-attempt status, retries, and tenant-aware templates. Do not claim delivery unless the provider reports the relevant accepted/delivered state.

---

# 15. SaaS subscriptions, entitlements, and usage

The billing provider is not yet selected.

Implement provider-neutral models/interfaces for:

- Plans.
- Plan entitlements.
- Tenant subscriptions.
- Provider customer/subscription references.
- Trial and billing periods where relevant.
- Cancellation/renewal states.
- Billing webhook/event records.
- Usage metering and quotas.
- Subscription audit events.

Potential entitlements include student seats, teacher seats, active courses, storage, AI usage, coding execution, analytics, branding, and other approved limits.

Requirements:

- Enforce entitlements on the backend.
- Never trust a frontend payment-success redirect.
- Verify payment-provider webhooks according to current official documentation.
- Process billing events idempotently and reconcile with the provider.
- Do not store raw payment-card data.
- Do not invent price, currency, tax, refund, or renewal behavior.
- A clearly labelled mock billing adapter is permitted for local testing; it is not a production payment integration.
- Expiry/cancellation must not silently delete educational data. Define grace, read-only, export, retention, and deletion policies.

---

# 16. Performance, caching, and database efficiency

## API

- Keep handlers non-blocking and small.
- Avoid CPU-bound tasks in request handlers.
- Use reverse-proxy compression and caching where appropriate.
- Use explicit request timeouts and cancellation propagation.
- Apply sensible response payload limits.
- Avoid N+1 queries.
- Use pagination on all unbounded collections.
- Prefer cursor pagination for large or frequently changing datasets.

## Cache

- Cache public/published catalog data only with correct tenant-aware keys.
- Define TTL and invalidation on content changes.
- Never allow cache keys to collide across tenants or users.
- Do not cache personalized responses in shared caches without a deliberate safe policy.
- Do not cache payment status or authorization grants as authoritative state.
- Monitor hit rate, latency, evictions, memory, and cache errors.
- Define safe behavior when cache is unavailable.

## PostgreSQL

- Index based on actual query plans and workload.
- Include tenant scoping in appropriate indexes and constraints.
- Use transactions for consistency-critical operations.
- Avoid long-running transactions.
- Never make network calls inside database transactions.
- Monitor pool wait, active connections, lock waits, slow queries, table/index growth, vacuum health, disk/IO, and replica lag.
- Consider partitioning only when retention, table size, and measured query patterns justify it.
- Do not shard prematurely.

---

# 17. Observability, reliability, and operations

Instrument with OpenTelemetry-compatible telemetry where practical.

Capture:

- Request rate and latency percentiles (p50/p95/p99).
- HTTP error rates by route and status.
- Event-loop lag.
- CPU and memory.
- Database connections, pool waits, query latency, slow queries, locks, and replica lag.
- Redis latency, memory, evictions, hit/miss rates, and connection errors.
- Queue depth, oldest-job age, processing rate, retry count, and failure count.
- AI provider latency, concurrency, timeout/error rate, and actual usage/cost data where returned.
- Sandbox queue depth, execution duration, timeout rate, resource consumption, and failure rate.
- Cloudflare upload/processing/webhook errors and reconciliation lag.
- Billing webhook processing lag and failures.

Use correlation/request IDs across API calls and queue jobs. Redact secrets and unnecessary personal data. Define retention and access policies for telemetry.

Implement:

- Liveness and readiness checks.
- Graceful shutdown.
- Bounded retries and circuit-breaker behavior where appropriate.
- Dependency timeouts.
- Alerting for saturation and user-visible failures.
- Incident runbooks for database, cache, queue, AI, payment, and video-provider failure.
- Restore and failover drills in a safe environment.

## Provisional service objectives

The following are starting proposals for review, not guarantees:

- Ordinary non-heavy API requests: p95 at or below 300 ms and p99 at or below 1 second under the agreed target load.
- Server-side error rate for ordinary API traffic: below 0.1% during steady-state target-load testing, excluding expected validation/authentication responses and with exclusions explicitly defined.
- Monthly application availability objective: 99.9%, subject to infrastructure/provider design and user approval.

Define separate budgets for AI, video, uploads, code execution, large exports, and reports. Revise objectives using real user requirements, cost, and measurement results. Do not claim an SLO has been achieved until measured in the deployed system.

---

# 18. Six-phase implementation plan

Build the project in the following six phases. Complete and test each phase before asking permission to start the next one.

## PHASE 1 — Foundation, architecture, security, authentication, and multi-tenancy

### Objective
Create a clean, testable application foundation that can later run as multiple stateless API instances and separate worker processes without a fundamental rewrite.

### Scope

1. Inspect the current repository and preserve existing work.
2. Create/confirm frontend React + Vite + TypeScript and backend Node.js + Express + TypeScript structure.
3. Configure linting, formatting, type-checking, test runner, environment validation, and build scripts.
4. Configure PostgreSQL 18 local development connection (already installed by the project owner) and Prisma migration workflow.
5. Create architecture, data-model, API-contract, security, scalability-assumptions, and ADR documentation.
6. Use modular feature organization and routes/controllers/services/data-access separation.
7. Implement centralized error handling, request validation, structured logging, request IDs, health/readiness checks, and versioned API routing.
8. Establish OpenTelemetry-compatible instrumentation interfaces or minimal tracing/metrics hooks without requiring a paid monitoring provider during local development.
9. Implement account registration, login, logout, session expiry/revocation, email verification interface, password recovery interface, password hashing, and safe account states.
10. Implement tenant creation, membership, invitation, tenant switching, and role/permission checks.
11. Create platform operator identity/permission separation from tenant administrator permissions.
12. Implement tenant-aware repositories/services and cross-tenant authorization tests.
13. Define a stable interface for shared session storage; do not rely on process memory. A local development implementation may use an explicitly chosen store, but production must support shared storage.
14. Define infrastructure configuration boundaries for PostgreSQL, Redis/cache, queue, object storage, AI, email, billing, Cloudflare Stream, and code sandbox. Do not provision paid infrastructure.
15. Create baseline database indexes/constraints and document expected query patterns. Do not add speculative tables without a real use case.
16. Create initial public homepage, login, registration, onboarding, organization switcher, role-aware dashboard shell, profile, and security settings.

### Minimum logical models

Users, sessions, email verification/reset tokens, tenants, tenant memberships, invitations, role/permission definitions, tenant settings, audit events, and the minimum subscription/entitlement placeholders justified by the design.

### Phase 1 acceptance criteria

- Application starts locally using documented commands.
- PostgreSQL connection succeeds.
- A clean database can be migrated without destructive reset.
- Type-check, lint, build, and automated tests pass.
- Authentication flows have automated tests.
- Tenant membership and role permissions are enforced by the API.
- Cross-tenant access tests pass for representative read/write/delete operations.
- API processes do not depend on in-memory shared business state.
- Environment variables and secrets are documented without real secrets.
- No mock authentication or fake success path is presented as production-ready.
- Architecture decisions and known limitations are documented.

Stop and report Phase 1. Do not implement Phase 2 until authorized.

## PHASE 2 — Course management, curriculum, media library, and Cloudflare Stream

### Objective
Build the tenant-aware content management system and secure video pipeline.

### Scope

1. Programs/learning paths, course categories, courses, sections, lessons, instructors, and lesson resources.
2. Course draft/publish/archive workflow and validation.
3. Teacher/administrator content-authoring interface.
4. Course search, filters, sorting, pagination, and course details.
5. Video metadata schema in PostgreSQL and provider adapter for Cloudflare Stream.
6. Direct Creator Upload workflow; browser sends video directly to Stream using authorized one-time upload credentials.
7. Use TUS resumable uploads in line with current Cloudflare requirements/recommendations.
8. Track upload, processing, ready, failure, deletion, and reconciliation states.
9. Verify webhook signatures using the current Cloudflare documentation, raw body, replay-window validation, and constant-time comparison.
10. Handle duplicate webhook events idempotently and support bounded reconciliation for missed events.
11. Enforce signed playback for private lessons and issue short-lived playback credentials only after backend authorization.
12. Implement media library search/filter/preview/attach/replace/archive/delete workflows.
13. Add tenant-specific quotas and safe upload/file policies.
14. For non-video files, implement a private object-storage adapter or clearly document the provider decision/blocker. Do not store files in public server directories.

### Phase 2 acceptance criteria

- Educators can create, edit, order, preview, publish, and archive courses and lessons.
- Video uploads do not pass through Express as permanent media storage.
- Application metadata and video relationships are stored in PostgreSQL.
- TUS works where required by current provider guidance.
- Webhook authenticity is verified and duplicate events are safe.
- Unready media cannot be played as ready content.
- Private playback requires server-issued authorized credentials.
- Tenant A cannot view, attach, alter, or delete Tenant B media.
- Provider outages and upload failures are handled without corrupting database state.
- Provider mocks are clearly identified; real integration is only marked verified if tested with configured credentials.

Stop and report Phase 2.

## PHASE 3 — Student learning, enrollment, video playback, and scalable progress

### Objective
Deliver the student learning experience and prove that progress tracking is correct, efficient, and durable.

### Scope

1. Course discovery and access rules.
2. Self-enrollment, assigned enrollment, invitation enrollment, and expiry where configured.
3. Student dashboard with enrolled courses, continue learning, due work, and genuine progress.
4. Lesson player with text, video, resource, navigation, and access control.
5. PostgreSQL enrollment, lesson progress, video checkpoint, learning activity, and completion models.
6. Resume video position after refresh/re-login/another authorized device.
7. Throttle/debounce progress writes and make them idempotent.
8. Prevent stale browser updates from overwriting newer server state.
9. Define and enforce lesson/course completion policy.
10. Add tenant-aware catalog caching and shared rate limiting through Redis/Valkey when the integration is introduced; local development may use an approved local instance.
11. Document cache keys, invalidation, TTL, tenant isolation, and fail-open/fail-closed behavior.
12. Add performance tests for catalog, lesson navigation, playback-token authorization, and progress APIs.
13. Test load patterns for class-start bursts and large numbers of simultaneous video viewers. Do not route actual media bytes through Express.

### Phase 3 acceptance criteria

- Students can browse and enroll only where permitted.
- Students can learn and resume progress correctly.
- PostgreSQL is the authoritative source for learning completion.
- Checkpoint writes are bounded and measured.
- Cache cannot leak information across tenants/users.
- Read-after-write behavior is correct for progress and enrollment.
- Load tests and database query plans are documented for the tested environment.
- No capacity claim is made beyond the measured test result.

Stop and report Phase 3.

## PHASE 4 — Assessments, assignments, coding labs, certificates, and job processing

### Objective
Build practical assessment workflows and safe asynchronous execution infrastructure.

### Scope

1. Question banks and question types.
2. Quiz authoring, duration, attempt limits, grading, result release, and review.
3. Assignment creation, due dates, allowed submissions, resubmission rules, grading, and feedback.
4. Secure private attachment storage using the selected provider adapter.
5. Coding exercise authoring, editor, language configuration, starter code, sample cases, submission history, and result UI.
6. Build a code-execution provider adapter and a feature flag that keeps execution disabled until a real reviewed sandbox is configured.
7. Implement a queue-backed execution workflow with per-user/per-tenant quotas and backpressure.
8. Evaluate gVisor, Firecracker, or a vetted external execution provider; document threat model, performance, cost, and operational requirements before enabling execution.
9. Ensure no student code executes in Express or unrestricted host shells.
10. Introduce BullMQ workers for selected asynchronous workloads, with retry limits, idempotency, dead-letter/failure review, bounded concurrency, and monitoring.
11. Use an outbox or equivalent reliable event-publishing pattern for critical asynchronous side effects.
12. Implement certificate issuance and verification based on server-side completion rules.
13. Add optional configurable badges/milestones; do not fabricate points or rankings.

### Phase 4 acceptance criteria

- Quiz scoring and attempt limits are enforced server-side.
- Duplicate submission/race tests pass.
- Assignment files are private and authorization-protected.
- Code execution is disabled unless the reviewed sandbox integration is configured and tested.
- Isolation and resource-limit tests pass before production enablement.
- Queue retry/idempotency behavior is documented and tested.
- Certificates require verified completion.
- Tenant/user fairness and queue backpressure are tested.

Stop and report Phase 4.

## PHASE 5 — Teacher/admin/guardian portals, analytics, AI tutor, and notifications

### Objective
Provide operational portals and add controlled AI/analytics workloads without allowing them to destabilize the core application.

### Scope

1. Teacher dashboard and grading queue.
2. Tenant administration for users, memberships, roles, courses, settings, reports, and audit records.
3. Guardian portal with verified student relationship and limited approved data.
4. Platform administration with least-privilege support controls.
5. Defined analytics for enrollment, completion, assessment, assignment, and learning activity.
6. Efficient report queries, bounded exports, pre-aggregation/background generation where justified, and read-replica routing only where consistency permits.
7. AI provider adapter and student-facing tutor.
8. Lesson-aware context retrieval restricted by tenant and authorization.
9. AI streaming, timeouts, cancellation, concurrency limits, queues for noninteractive jobs, per-user/per-tenant quotas, and cost controls.
10. Store actual provider usage when returned; label estimates clearly.
11. AI conversation retention, deletion, and privacy controls.
12. In-app notifications and configured email-provider adapter.
13. Deduplication, retry, delivery-attempt state, and user preferences.
14. Monitoring for queue lag, AI latency, provider failures, report duration, and tenant usage.
15. Load tests for simultaneous dashboards, AI requests, reports, and notifications.

### Phase 5 acceptance criteria

- Each role sees only authorized information and actions.
- Analytics definitions and calculations are documented and tested.
- Heavy reports do not block ordinary API requests.
- AI calls a real configured provider or clearly reports unavailability.
- AI retrieval cannot cross tenant or permission boundaries.
- AI/notification queues apply quotas, timeouts, and retry rules.
- Usage and cost reporting is based on provider-returned data or clearly labelled estimates.
- No fake dashboard statistics or fake AI responses appear in production.

Stop and report Phase 5.

## PHASE 6 — SaaS billing, production infrastructure, security hardening, high availability, and capacity validation

### Objective
Prepare the platform for commercial production and validate the 10,000–50,000+ simultaneous-active-user growth targets under documented conditions.

### Scope

1. Implement provider-neutral billing/subscription interfaces and application entitlements.
2. Integrate a real payment provider only after the user selects it and credentials are configured.
3. Verify billing webhooks and reconcile provider state.
4. Enforce plan limits server-side and define grace/expiry/export/data-retention policies.
5. Package frontend, API, and workers for deployment as independently scalable workloads.
6. Select/implement a managed hosting/container platform only after infrastructure/provider decisions are approved.
7. Configure CDN, WAF, load balancing, HTTPS, secure cookies, CORS, secrets, autoscaling, health/readiness checks, and graceful deployment/shutdown.
8. Configure production PostgreSQL HA, backups, PITR where available, pooling, migrations, failover, monitoring, and tested restore procedures.
9. Configure Redis/queue availability, persistence/recovery decisions, queue monitoring, and failure runbooks.
10. Configure private object storage, AI provider, Cloudflare Stream, email, payment, and code sandbox integrations.
11. Run dependency, static analysis, API authorization, tenant isolation, webhook, file, and security tests.
12. Conduct staged capacity tests at 1k, 5k, 10k, 25k, and 50k concurrent active users using a documented mixed workload profile.
13. Conduct spike, soak, stress, failure, recovery, and restore tests.
14. Profile and optimize bottlenecks using metrics/traces/query plans. Change infrastructure only based on evidence.
15. Produce capacity report containing exact tested deployment configuration, traffic mix, test duration, generator topology, RPS, p50/p95/p99 latency, errors, resource utilization, DB/Redis/queue behavior, bottlenecks, and limitations.
16. Produce cost model using actual vendor pricing and explicit workload variables. Do not invent current prices.
17. Produce operational runbooks, incident response, backup/recovery, deployment/rollback, and scaling procedures.

### Phase 6 acceptance criteria

- Subscription entitlements are server-enforced.
- Payment success is based on verified provider state, not frontend redirects.
- Production components are separately scalable where necessary.
- Database backup and restore have been tested in an appropriate environment.
- Tenant isolation and critical security tests pass.
- Load tests are repeatable and their evidence is saved.
- Capacity claims state exact workload and deployment conditions.
- The system's limitations and unconfigured integrations are disclosed.
- Production build, migrations, smoke tests, and rollback procedure are documented.
- No unsupported compliance, security certification, or concurrency claim is made.

Stop and report Phase 6.

---

# 19. Required database design domains

Design normalized relational models with explicit keys, constraints, tenant ownership, and indexes. The list below is a planning guide; do not create unnecessary tables simply to match names.

## Identity and tenancy

- users
- sessions
- email_verification_tokens
- password_reset_tokens
- tenants
- tenant_memberships
- tenant_invitations
- roles
- permissions
- role_permissions or equivalent
- tenant_settings
- audit_events

## Education and content

- programs/learning_paths
- course_categories
- courses
- course_instructors
- course_sections
- lessons
- lesson_resources
- video_assets
- captions/subtitles where needed
- enrollments

## Learning activity

- lesson_progress
- video_progress/checkpoints
- course_completions
- learning_events where justified
- achievements
- certificates

## Assessments

- question_banks
- questions
- question_options
- quizzes
- quiz_questions
- quiz_attempts
- quiz_answers
- assignments
- assignment_submissions
- grades
- feedback/rubrics

## Coding

- coding_exercises
- coding_submissions
- coding_test_cases
- execution_jobs and execution results only when actual sandbox support exists

## AI and communication

- AI conversation/thread references and messages subject to retention policy
- AI usage records
- notifications
- notification_preferences
- notification delivery attempts

## SaaS operations

- plans
- plan_entitlements
- subscriptions
- usage_records
- billing_events
- integration configuration references
- transactional outbox records

For each model document purpose, fields, primary key, tenant ownership, foreign keys, unique constraints, indexes, sensitivity, retention, and delete/archive behavior.

Use database constraints in addition to application validation. Avoid storing large binary files in relational rows. Define how global users, multi-tenant memberships, tenant-owned records, and platform-wide records relate.

---

# 20. API engineering standards

- Version routes under `/api/v1`.
- Validate params, query strings, headers, and body schemas.
- Use stable error codes and a documented response envelope where appropriate.
- Use pagination and enforce maximum page size.
- Return only fields needed by the client.
- Enforce authorization and tenant scope inside backend services/repositories.
- Use idempotency for retryable create/submit/payment/webhook operations where required.
- Use database constraints and transactions where consistency requires them.
- Set request and external-call timeouts.
- Apply bounded retries only to retry-safe operations.
- Use OpenAPI documentation generated/maintained from implemented endpoints.
- Keep REST contracts backward-compatible where practical; document breaking changes and versioning decisions.
- Never use a successful frontend response as proof of backend state.

---

# 21. Testing and verification standards

For each phase use relevant combinations of:

- Unit tests.
- Database integration tests against a real test database.
- API integration tests.
- Authentication/authorization tests.
- Cross-tenant isolation tests.
- Frontend component tests.
- Browser end-to-end tests.
- Provider contract tests with documented mocks.
- Staging integration tests against configured external accounts.
- Load/performance tests where relevant.

## Required load-test principles

- Use realistic user journeys and think times.
- Model open and closed workload patterns deliberately.
- Test both steady traffic and sudden bursts.
- Include tenant skew (one large tenant and many small tenants) as a configurable scenario.
- Include class-start and examination-start spikes.
- Measure API, database, Redis, queues, AI provider, and sandbox independently.
- Do not let the load generator become the hidden bottleneck.
- Save test scripts, environment notes, metrics, and results.
- Define pass/fail thresholds before test execution.
- Do not call a test passed because the script exited without errors; inspect thresholds and server-side metrics.
- Do not test third-party paid APIs at high volume without explicit cost approval.

## Performance report fields

At minimum report:

- Exact commit/build and deployment configuration.
- Number and size of API instances and worker groups.
- Database/Redis/queue configuration.
- Load-generator count and specifications.
- Concurrent active users and session behavior.
- RPS and endpoint distribution.
- Read/write distribution.
- Video viewers and whether playback is delivered directly through Cloudflare.
- AI concurrency and whether provider calls were mocked or real.
- Coding job arrival rate and whether sandbox execution was real or mocked.
- p50/p95/p99 latency.
- Error and timeout rates.
- CPU, memory, event-loop lag.
- Database pool wait, active connections, query latency, locks, and replica lag.
- Redis latency/memory/evictions/hit rate.
- Queue depth and oldest job age.
- Bottlenecks, limitations, and corrective actions.

---

# 22. Anti-hallucination, anti-fabrication, and safe-change rules

These rules are mandatory and take precedence over convenience.

## 22.1 Documentation-first integrations

Before implementing or changing an external integration:

1. Identify the exact provider and product/version.
2. Read the current official documentation.
3. Confirm endpoint, method, headers, signature, request/response schema, limits, and error behavior.
4. Record the documentation URL and date checked in the relevant integration document or ADR.
5. Implement only documented behavior.
6. Add tests for success, failure, timeout, malformed response, and retry/replay behavior where relevant.

Do not guess APIs or SDK methods from memory.

## 22.2 Distinguish implementation states

Use clear statuses:

- `NOT_STARTED`
- `IN_PROGRESS`
- `IMPLEMENTED`
- `TESTED_WITH_MOCKS`
- `INTEGRATION_VERIFIED`
- `BLOCKED`

`IMPLEMENTED` means code exists. `TESTED_WITH_MOCKS` means mock tests passed. `INTEGRATION_VERIFIED` requires a real configured integration test. Do not collapse these states.

## 22.3 No fabricated results

Never fabricate:

- Successful API responses.
- Database rows or migrations.
- Test results.
- Load-test capacity.
- Provider connections.
- Payment events.
- AI model responses or token usage.
- Video processing states.
- Email delivery.
- Backups or restore success.
- Security audit results.

Use clearly labelled fixtures and mocks only in tests/development.

## 22.4 Safe repository and database handling

- Inspect Git status before edits.
- Do not discard user changes.
- Do not execute destructive commands without explaining impact and obtaining approval.
- Never run `prisma migrate reset`, drop databases, delete migrations, or wipe user data as a routine fix.
- Prefer forward migrations and reversible changes where feasible.
- Back up before destructive data operations in any environment containing valuable data.
- Do not commit `.env`, private keys, certificates, tokens, or production dumps.

## 22.5 No false scalability or compliance claims

- Architecture designed for a load target is not proof of capacity.
- A local test is not proof of production performance.
- Mock provider tests are not proof of real provider integration.
- A WAF or encryption setting is not proof of compliance.
- Docker is not automatically a secure code sandbox.
- CDN delivery does not eliminate API/database bottlenecks.
- Read replicas do not guarantee immediate consistency.
- Autoscaling does not solve database bottlenecks automatically.

Use accurate, qualified language in code comments, documentation, and completion reports.

---

# 23. Phase execution protocol and completion report

## Before each phase

1. Re-read relevant project rules and skills.
2. Inspect current repository and Git status.
3. Review previous phase completion report and known limitations.
4. Confirm the authorized phase and acceptance criteria.
5. Write a small implementation plan with files/modules expected to change.
6. Identify required external accounts, credentials, services, and cost implications.
7. Identify database migrations and rollback/forward-recovery considerations.

## During each phase

1. Implement in small coherent increments.
2. Maintain existing architecture and naming conventions.
3. Update migrations, types, API contracts, and tests together.
4. Test positive, negative, permission, and failure paths.
5. Check for regressions.
6. Update documentation when behavior changes.
7. Record unresolved decisions rather than inventing answers.

## End-of-phase report

Provide:

1. Phase number and objective.
2. Features implemented.
3. Files/modules created or modified.
4. Database migrations and schema changes.
5. APIs added/modified.
6. Security/tenant-isolation controls implemented.
7. Scalability changes implemented and measured.
8. Commands actually executed.
9. Build/typecheck/lint/test results, with failures.
10. Provider integrations: unconfigured, mocked, or real-tested.
11. Performance/load results and exact test conditions, if applicable.
12. Bugs and known limitations.
13. Required environment variables and setup actions.
14. Acceptance criteria not yet complete.
15. Recommended next phase, without starting it.

Stop after the report and wait for explicit user approval.

---

# 24. Required project documentation

Maintain the following documents as implementation evolves:

- `README.md` — project setup, commands, environment, and developer workflow.
- `docs/architecture.md` — current architecture and process/deployment boundaries.
- `docs/architecture-decisions/` — dated ADRs for significant choices.
- `docs/data-model.md` — entity relationships, constraints, tenant ownership, indexes.
- `docs/api-contracts.md` or generated OpenAPI specification.
- `docs/security.md` — threat model, controls, and known risks.
- `docs/tenancy-and-permissions.md` — tenant and RBAC rules.
- `docs/video-integration.md` — Cloudflare Stream lifecycle and configuration.
- `docs/queue-and-workers.md` — job types, idempotency, retry, and failure handling.
- `docs/ai-integration.md` — provider, privacy, quota, and usage rules.
- `docs/billing-integration.md` — provider abstraction and webhook rules.
- `docs/scalability-and-capacity.md` — workload assumptions, bottlenecks, and measured capacity.
- `docs/load-testing.md` — k6 scripts, scenarios, thresholds, and results.
- `docs/operations-and-recovery.md` — deployment, monitoring, incident, backup, restore, rollback.
- `docs/known-limitations.md` — unimplemented, unverified, and blocked functionality.
- `docs/phase-reports/` — one factual report per completed phase.

Do not write documentation that claims behavior not present in the implementation.

---

# 25. Final definition of done

The application is ready for commercial production evaluation only when:

- Multiple tenant organizations can use the platform without cross-tenant data exposure.
- Platform, tenant, teacher, student, and guardian permissions are verified.
- Educators can create/publish courses and lessons.
- Cloudflare Stream handles video upload/encoding/delivery with authorized private playback.
- PostgreSQL stores application video metadata and learning progress.
- Students can enroll, learn, resume, complete, and view authorized progress.
- Quizzes, assignments, grading, and certificates follow server-enforced rules.
- Code execution is disabled until a reviewed sandbox is actually configured and tested.
- AI tutor is connected to a real provider or honestly marked unconfigured.
- Billing state is based on verified provider events or honestly marked unconfigured.
- Heavy jobs run through bounded asynchronous workers.
- API instances are horizontally scalable and stateless.
- Database pooling, backup, failover, and recovery are tested/documented.
- Observability covers API, database, cache, queues, AI, sandbox, and provider integrations.
- Security and tenant-isolation tests pass.
- Capacity results are reproducible and include the exact tested workload and deployment.
- The documentation accurately reflects implemented features and known limitations.

A 50,000-user design objective must never be described as achieved without evidence from a representative deployed environment.

---

# 26. Official documentation to consult

Always consult the current versions of official documentation before implementing version-specific behavior. These references are starting points, not permission to assume every detail remains unchanged.

## Core backend and database

- Express production best practices: https://expressjs.com/en/advanced/best-practice-performance/
- Prisma database connections: https://www.prisma.io/docs/orm/prisma-client/setup-and-configuration/databases-connections
- PostgreSQL high availability, load balancing, and replication: https://www.postgresql.org/docs/current/high-availability.html
- PostgreSQL hot standby: https://www.postgresql.org/docs/current/hot-standby.html
- PostgreSQL connection management: https://www.postgresql.org/docs/current/runtime-config-connection.html

## Video

- Cloudflare Stream overview: https://developers.cloudflare.com/stream/
- Direct Creator Uploads: https://developers.cloudflare.com/stream/uploading-videos/direct-creator-uploads/
- Resumable/TUS uploads: https://developers.cloudflare.com/stream/uploading-videos/resumable-uploads/
- Stream webhooks: https://developers.cloudflare.com/stream/manage-video-library/using-webhooks/
- Signed playback: https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/

## Queues, execution isolation, and observability

- BullMQ workers: https://docs.bullmq.io/guide/workers
- BullMQ concurrency: https://docs.bullmq.io/guide/workers/concurrency
- BullMQ rate limiting: https://docs.bullmq.io/guide/rate-limiting
- gVisor: https://gvisor.dev/docs/
- OpenTelemetry: https://opentelemetry.io/docs/what-is-opentelemetry/

## Load testing

- Grafana k6 scenarios: https://grafana.com/docs/k6/latest/using-k6/scenarios/
- Grafana k6 thresholds: https://grafana.com/docs/k6/latest/using-k6/thresholds/

---

# INITIAL AGENT COMMAND

Read `AGENTS.md`, this document, and all relevant project skills. Inspect the repository and Git status. Report the current state, conflicts, missing prerequisites, and Phase 1 plan. **Do not start Phase 2 or any later phase. Begin Phase 1 only after confirming that the repository inspection is complete and the user has authorized Phase 1.**
