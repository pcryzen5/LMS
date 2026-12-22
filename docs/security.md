# Security Architecture & Controls

This document specifies the security controls implemented in Phase 1 and maintained across all phases.

## 1. Multi-Tenant Authorization & IDOR/BOLA Prevention
- **Context Derivation:** The tenant context is derived strictly from the authenticated identity's verified record in `tenant_memberships`.
- **Server-Side Enforcement:** Every route requiring tenant access passes through `resolveTenantContext`, which validates:
  1. User authentication.
  2. Active membership in the targeted tenant.
  3. Active status of both the tenant and user account.
- **Cross-Tenant Attack Resistance:** Passing a foreign `tenantId` in URL parameters, headers, or request bodies results in an immediate `403 Forbidden` rejection, verified by automated tests in `backend/tests/tenancy.test.ts`.
- **Platform vs. Tenant Administration Separation:** Creating top-level organizations (`POST /api/v1/tenants` and `/tenants/create`) is restricted strictly to Platform Administrators (`User.isPlatformAdmin === true`) enforced server-side via `requirePlatformAdmin` (and inside `createTenant`) and hidden/guarded across all non-admin logins in the UI.

## 2. Authentication & Session Security
- **Server-Managed Sessions:** Sessions are stored in the PostgreSQL database (`sessions` table).
- **Hashed Token Storage:** Only the cryptographic SHA-256 hash of the session token is persisted in the database. The raw token is known only to the client.
- **HttpOnly Cookies:** Session tokens are delivered via `HttpOnly`, `SameSite=Lax`, and `Secure` (in production) cookies, completely preventing JavaScript access and XSS token theft.
- **Session Revocation:** Logout deletes the database session record immediately. Password resets purge all existing sessions for the compromised user account.
- **Password Storage:** Passwords are never stored in plaintext; they are hashed using `bcrypt` with 12 salt rounds.

## 3. Rate Limiting & Account Enumeration Defenses
- **Authentication Limiter:** Strict rate limiting (`10-20 requests / 15 minutes`) on login, registration, and password recovery endpoints to defeat credential stuffing.
- **Account Enumeration:** The `/api/v1/auth/forgot-password` endpoint returns an identical generic response regardless of whether the requested email exists.
- **Secret Redaction:** Structured logs automatically redact passwords, session tokens, authorization headers, and cookie values.

## 4. Input Validation & Defense in Depth
- **Runtime Validation:** All request bodies, path parameters, and query parameters are parsed and validated with strict `Zod` schemas before hitting service handlers.
- **SQL Injection Prevention:** All database access is parameterized through Prisma ORM. Raw SQL is strictly parameterized.
- **Database Constraints:** Foreign keys with cascade rules, unique constraints (`@@unique([tenantId, userId])`), and non-nullable fields prevent corrupted data states.

## 5. Phase 4 Assessment, Coding Sandbox & Certificate Controls
- **Strict Session-Derived Tenancy (`enforceStrictSessionTenant`):** Phase 3/4 routes derive `tenantId` solely from the authenticated PostgreSQL session (`lp_sid` cookie) and active `tenant_memberships`. Any mismatched `tenantId` supplied via URL params, `X-Tenant-Id`, query string, or request body is immediately rejected with `403 Forbidden`.
- **Grade Gating Across Assessments & Labs:** Students may only access published assessments/labs whose effective grade (`entity.gradeId ?? course.gradeId`) matches their assigned `TenantMembership.gradeId` or is universal (`null`). Cross-grade requests return `403 Forbidden`.
- **Server-Side Grading, Timers & Atomic Race Protection:**
  - `Question.correctAnswer` and `explanation` are stripped from student quiz GET responses.
  - Client-supplied score or pass flags are ignored; scores are calculated inside PostgreSQL transactions.
  - Attempt limits (`maxAttempts`) and server `expiresAt` deadlines are enforced server-side.
  - Concurrent duplicate quiz submissions are serialized via conditional atomic update (`where: { id, status: 'IN_PROGRESS' }`) returning `409 Conflict` to concurrent duplicates, alongside unique `idempotencyKey` constraints.
- **Private Assignment File Handling:** Student assignment attachments are validated (disallowing executables such as `.exe`, `.bat`, `.sh`, `.js` and path traversal names), stored in private non-web-served storage (`backend/.private_storage/`), and streamed only after verifying `submission.userId === req.user.id` or tenant `TEACHER`+ role (`403 Forbidden` to peer students and cross-tenant users) with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`.
- **Coding Sandbox Isolation (`CODE_EXECUTION_ENABLED=false`):** Untrusted student code never executes inside Express, Node.js `vm`, or the host shell. By default, `/coding-labs/:id/run` rejects execution with `503 CODE_EXECUTION_DISABLED`, startup config refuses `CODE_EXECUTION_ENABLED=true` unless an external sandbox URL is configured, and submissions record `RECORDED_DISABLED` safely.
- **Certificate Integrity & Minimal Public Verification:** Certificates are issued only when PostgreSQL confirms active enrollment, 100% completed lessons, passing attempts on all published quizzes, and passing grades on all published assignments. Public verification (`GET /api/v1/certificates/verify/:verificationCode`) reveals only approved fields (`recipientName`, `courseTitle`, `organizationName`, `status`, dates) and omits `userId`, `tenantId`, and `email`.

## 6. Security Testing Coverage
- Automated integration tests cover:
  - Password hashing and verification
  - Single-use token expiration and replay prevention
  - Session revocation upon logout and password change
  - Cross-tenant read/write prevention (`403 Forbidden` across tenants, members, quizzes, assignments, coding labs, and certificates)
  - Grade-gated course and Phase 4 assessment access (`403 Forbidden` on cross-grade access)
  - Server-side quiz grading, timer expiry, attempt limits, and concurrent duplicate submission race protection
  - Private assignment attachment access control (owner/teacher allowed; peers and cross-tenant rejected with `403`)
  - Disabled coding sandbox enforcement (`503 CODE_EXECUTION_DISABLED`)
  - Role hierarchy enforcement (e.g. Students blocked from teacher/admin operations)

---

## 7. Phase 5 Controls — Portals, Guardians, Analytics & AI Tutor
- **Strict Tenant Header/Payload Rejection:** `enforceStrictSessionTenant` rejects any request whose `X-Tenant-Id` header or body/query `tenantId` differs from the session's active `tenantId` (`403 Forbidden`).
- **Guardian Least-Privilege & Consent Boundary:**
  - `assertLearnerOrStaff` explicitly blocks `PARENT_GUARDIAN` from learner/staff APIs (`/courses`, `/lessons`, `/quizzes`, `/assignments`, `/coding-labs`, `/certificates`, `/ai-tutor`) with `403 Forbidden`.
  - Guardian Portal access requires `TenantSettings.enableGuardianPortal === true`, `GuardianLink.status === 'VERIFIED'`, and `consentGranted === true`. Only approved fields are returned, unreleased quiz attempts (`resultsReleased: false`) are omitted, and views are audited (`GUARDIAN_STUDENT_VIEWED`).
- **Analytics CSV Formula Injection Protection:** `/api/v1/analytics/export.csv` runs every cell through `sanitizeCsvCell`, prefixing leading `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`.
- **Platform Admin Least-Privilege:** `/api/v1/platform/*` exposes aggregate counts and tenant status controls only, rejects non-platform admins with `403 Forbidden`, requires a mandatory audit `reason` on tenant activation toggles, and writes audit events.
- **AI Tutor Guardrails & Truthful Failure State:**
  - Subject to tenant toggle (`enableAiTutor`), `assertLearnerOrStaff` (blocking `PARENT_GUARDIAN`), course/lesson grade gating, `aiLimiter`, and daily per-user/per-tenant quotas in `ai_usage_records`.
  - Only published lesson text/summary context is supplied to the AI provider; quiz answer keys (`Question.correctAnswer`) and private submissions are never passed.
  - When `AI_PROVIDER=unconfigured` or live API credentials are absent, returns `503 AI_PROVIDER_UNCONFIGURED` and records `AiUsageStatus.UNCONFIGURED` with `totalTokens: null` without fabricating responses or token usage.
- **Phase 5 Automated Coverage (`backend/tests/phase5PortalsAi.test.ts`):** Verifies cross-tenant header/body rejection, Teacher Portal RBAC, Admin Analytics & CSV formula-injection neutralization, Guardian consent/verification/revocation and unreleased quiz hiding, Platform Admin least-privilege & auditing, Notification outbox delivery/dedupe/preferences, and AI Tutor unconfigured behavior, grade gating, answer-key isolation, timeout handling, and quota enforcement against PostgreSQL.


---

## 8. Phase 6 Controls — Entitlements, Billing Webhooks & Production Hardening
- **Server-Side Plan Entitlements & Race Protection:**
  - Seat (`max_students`, `max_teachers`), course (`max_courses`), video asset (`max_video_assets`), and daily upload (`max_video_uploads_per_day`) limits are enforced on the server inside `withTenantEntitlementLock` using PostgreSQL transaction-scoped advisory locks (`pg_advisory_xact_lock`), preventing concurrent TOCTOU limit bypasses.
  - Feature entitlements (`feature_ai_tutor`, `feature_coding_labs`) default to disabled (`false`) when absent from a plan and block unentitled requests with `403 FEATURE_NOT_ENTITLED`.
  - Expired/unpaid subscriptions transition deterministically (`FULL` → `GRACE` → `READ_ONLY`) and block mutations with `402 SUBSCRIPTION_READ_ONLY` while preserving 100% of tenant educational records for read access.
- **Provider-Neutral Billing & Webhook Hardening:**
  - `BILLING_PROVIDER` defaults to `unconfigured`; `BILLING_PROVIDER=mock` is strictly blocked at startup when `NODE_ENV=production` so test webhook adapters can never run in production.
  - Webhook signatures (`MockBillingAdapter`) are verified against the raw request buffer (`req.rawBody`) with `crypto.timingSafeEqual` and replay timestamp bounds (`BILLING_WEBHOOK_TOLERANCE_SECONDS`).
  - `billing_webhook_events` enforces `@@unique([provider, eventId])` idempotency and `lastBillingEventAt` monotonic ordering; `/api/v1/platform/billing-events` omits raw webhook payloads.
- **Observability, Metrics Auth & Log Redaction:**
  - `/api/v1/health` and `/api/v1/ready` reveal zero connection strings, hostnames, or secrets.
  - `/api/v1/metrics` is disabled (`404`) unless `METRICS_TOKEN` (>= 16 chars) is configured and verified via `crypto.timingSafeEqual`.
  - Structured logger (`backend/src/utils/logger.ts`) redacts credentials, tokens, webhook signatures, cookies, and PII fields (`email`, `firstName`, `lastName`, `phone`, `ipAddress`, `userAgent`) while propagating sanitized `X-Request-Id` correlation IDs across HTTP handlers and `outbox_jobs`.
- **Phase 6 Automated Coverage (`backend/tests/phase6Billing.test.ts`):** 29 real-PostgreSQL integration and unit assertions covering pure access-state transitions, unconfigured provider safety, concurrent student/course limit races, member PATCH promotion/reactivation blocks, feature flags, `429` upload quotas, `402` read-only/grace transitions, webhook signature/replay/idempotency/stale-event handling, `/api/v1/ready` shutdown state, `/api/v1/metrics` bearer auth, correlation ID propagation, and PII log redaction.

---

## 9. Six-Role RBAC, Classroom Subject-Teacher Isolation & Email Log Safety
- **Platform vs. Organization Role Separation (1 + 5 Roles):**
  - `User.isPlatformAdmin` remains strictly platform-level (never exposed in tenant membership role dropdowns).
  - `POST /api/v1/tenants` (`requirePlatformAdmin`) allows Platform Admins to assign a newly created organization directly to a `TENANT_OWNER` (newly provisioned user or existing user via `ownerUserId` / `owner.email`).
- **Strict User Creation & Privilege-Escalation Matrix:**
  - `TENANT_OWNER` may create `TENANT_ADMIN`, `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN` (never `TENANT_OWNER`).
  - `TENANT_ADMIN` may create `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN` — and is blocked (`403 Forbidden`) from creating, inviting, promoting, modifying, or deleting `TENANT_OWNER` or `TENANT_ADMIN` accounts.
  - `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN` are strictly blocked (`403 Forbidden`) from creating any user accounts or enrolling students into classes.
- **Teacher Classroom & Subject Visibility Boundary (`teacherScopeService.ts`):**
  - `ClassSubjectTeacher` maps one or multiple `TEACHER` users per `(classId, subjectId)`, and `CourseTeacher` maps `TEACHER` users directly to courses.
  - `TEACHER` access across `/classes`, `/classes/:classId/students`, `/tenants/:tenantId/students/:studentUserId`, `/tenants/:tenantId/members`, `/portals/teacher/overview`, `/courses`, `/courses/:courseId/students`, `/quizzes`, `/assignments`, and `/coding-labs` is scoped strictly to classes, subjects, and courses assigned to that teacher (or standalone courses authored by them when no explicit `CourseTeacher` overrides exist). Direct access to unassigned classes, unassigned courses, or students outside assigned classes/courses returns `403 Forbidden`.
- **Student Class (1–10), Division (A–Z) & Membership-Based Course Visibility Boundary (`phase4Tenancy.ts`):**
  - Student logins persist validated `classNumber` (`1..10`) and `division` (`A..Z`) on `TenantMembership` and auto-sync into the corresponding `(Grade, Section=Division)` classroom.
  - `/api/v1/courses` and `/api/v1/tenants/:tenantId/courses` list **only** `PUBLISHED` courses matching the student's grade level where the student has an active `Enrollment`. Direct requests to `GET /api/v1/courses/:courseId`, lessons, playback tokens, or course assessments where the student lacks an active `Enrollment` or matching `gradeId` are rejected server-side with `403 Forbidden`.
  - Bulk student assignment (`POST /api/v1/courses/:courseId/enrollments/bulk`) verifies active tenant `STUDENT` membership and enforces `course.gradeId` compatibility (`403 Forbidden` on grade mismatch).
- **Clean Email Adapter Logging (Zero Secret Exposure):**
  - Class-joining emails (`sendClassEnrollmentEmail`) dispatch via `ConsoleEmailAdapter` (local dev) or `TestEmailAdapter` (automated tests).
  - `ConsoleEmailAdapter` logs delivery metadata through the structured redacting logger (`logger.ts`) and never logs raw email bodies, temporary passwords, tokens, or PII to console output.
- **Automated Coverage (`backend/tests/schoolClassesRbac.test.ts` & `backend/tests/hierarchicalRbac.test.ts`):** Verifies Platform Admin `TENANT_OWNER` assignment (new & existing user), strict 6-role user-creation blocks (`403`), Grades 1–10 & 5-subject classroom setup, multiple teachers per subject, manual & email student class enrollment, `ConsoleEmailAdapter` secret non-exposure, and `403 Forbidden` enforcement on cross-class, cross-subject, and cross-tenant teacher requests against real PostgreSQL.
