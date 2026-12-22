# API Contracts — Version 1 (`/api/v1`)

All endpoints adhere to standardized JSON envelopes:
- Success: `{ "success": true, "data": ... }`
- Error: `{ "success": false, "error": { "code": "ERROR_CODE", "message": "...", "details": ... } }`

---

## 1. System & Health

### `GET /api/v1/health`
Health check verifying database connectivity without leaking infrastructure details.
- **Access:** Public
- **Response (200):**
  ```json
  {
    "success": true,
    "data": {
      "status": "healthy",
      "timestamp": "2026-10-26T12:00:00.000Z",
      "version": "1.0.0"
    }
  }
  ```

---

## 2. Authentication & Sessions (`/api/v1/auth`)

### `POST /api/v1/auth/register`
Creates a user account, sends verification email, and starts a server session.
- **Access:** Public (Rate limited)
- **Request:**
  ```json
  {
    "email": "user@example.com",
    "password": "Password123!",
    "firstName": "Ada",
    "lastName": "Lovelace"
  }
  ```
- **Response (201):**
  Sets `HttpOnly` session cookie `lp_sid`.
  ```json
  {
    "success": true,
    "data": {
      "user": {
        "id": "uuid",
        "email": "user@example.com",
        "firstName": "Ada",
        "lastName": "Lovelace",
        "isEmailVerified": false,
        "isPlatformAdmin": false
      },
      "token": "raw-session-token",
      "message": "Account created successfully..."
    }
  }
  ```

### `POST /api/v1/auth/login`
Authenticates user, creates database session record, and sets session cookie.
- **Access:** Public (Rate limited)
- **Request:**
  ```json
  {
    "email": "user@example.com",
    "password": "Password123!"
  }
  ```
- **Response (200):**
  Sets `HttpOnly` session cookie `lp_sid`.

### `POST /api/v1/auth/logout`
Revokes active session in PostgreSQL and clears cookie.
- **Access:** Authenticated
- **Response (200):**
  ```json
  { "success": true, "data": { "message": "Logged out successfully" } }
  ```

### `GET /api/v1/auth/me`
Retrieves current authenticated identity, active tenant context, and active memberships.
- **Access:** Authenticated (via cookie or `Bearer` token)

### `POST /api/v1/auth/switch-tenant`
Switches active organization context in the session after validating membership.
- **Access:** Authenticated
- **Request:** `{ "tenantId": "uuid" }`

### `POST /api/v1/auth/verify-email`
Verifies user email using single-use token.
- **Access:** Public (Rate limited)
- **Request:** `{ "token": "hex-token" }`

### `POST /api/v1/auth/forgot-password`
Initiates password recovery email.
- **Access:** Public (Rate limited)
- **Request:** `{ "email": "user@example.com" }`

### `POST /api/v1/auth/reset-password`
Resets password and invalidates all existing sessions.
- **Access:** Public (Rate limited)
- **Request:** `{ "token": "hex-token", "password": "NewPassword123!" }`

---

## 3. Organization Management (`/api/v1/tenants`)

### `POST /api/v1/tenants`
Creates an organization workspace and assigns its `TENANT_OWNER` (newly provisioned owner account, existing user via `ownerUserId` or `owner.email`, or calling Platform Admin when omitted).
- **Access:** Platform Administrator only (`User.isPlatformAdmin === true`). Returns `403 Forbidden` for all other logins (`TENANT_OWNER`, `TENANT_ADMIN`, `TEACHER`, `STUDENT`, `PARENT_GUARDIAN`).
- **Request:**
  ```json
  {
    "name": "Greenwood International School",
    "slug": "greenwood-international",
    "timezone": "Asia/Kolkata",
    "ownerUserId": "optional-existing-user-uuid",
    "owner": {
      "email": "owner@greenwood.edu",
      "firstName": "Rajesh",
      "lastName": "Verma",
      "password": "OwnerPassword123!"
    }
  }
  ```

### `GET /api/v1/tenants/my`
Lists all organizations the user belongs to.
- **Access:** Authenticated

### `GET /api/v1/tenants/:tenantId`
Returns organization details and user role.
- **Access:** Authenticated member of `:tenantId` (strictly isolated)

### `PATCH /api/v1/tenants/:tenantId/settings`
Updates organization settings (color branding, timezone, self-enrollment).
- **Access:** `TENANT_OWNER` or `TENANT_ADMIN`

### `POST /api/v1/tenants/:tenantId/invitations`
Dispatches an expiring invitation to a prospective member.
- **Access:** `TENANT_OWNER` or `TENANT_ADMIN`
- **Request:** `{ "email": "teacher@example.com", "role": "TEACHER" }`

### `POST /api/v1/tenants/invitations/accept`
Accepts invitation and joins the organization.
- **Access:** Authenticated
- **Request:** `{ "token": "hex-token" }`

### `GET /api/v1/tenants/:tenantId/members`
Lists active members in the organization (`?role=`, `?gradeId=`, `?classId=`, `?classNumber=1..10`, `?division=A..Z`, `?search=`). When called by a `TEACHER`, strictly returns only `STUDENT` members enrolled in classes/courses assigned to that teacher (`?classId=` returns `403 Forbidden` if unassigned).
- **Access:** Authenticated member of `:tenantId`

### `GET /api/v1/tenants/:tenantId/members/:memberId`
Retrieves a single member record (including `classNumber` and `division`). `TEACHER` callers receive `403 Forbidden` if the target member is not a student in an assigned class/course.

### `POST /api/v1/tenants/:tenantId/members`
Directly creates a member account inside the organization. When creating a `STUDENT` with `classNumber` (`1`–`10`) and `division` (`A`–`Z`), the server resolves/creates the matching grade (`Grade 1`–`Grade 10`) and division classroom (`section: A..Z`) and enrolls the student automatically so Class + Division segregation is enforced across classrooms, courses, assessments, and teacher views.
- **Access (Strict 6-Role Matrix):**
  - `TENANT_OWNER`: May create `TENANT_ADMIN`, `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN` (never `TENANT_OWNER`). May pass `classNumber` (`1`–`10`), `division` (`A`–`Z`), `classId`, and `sendEnrollmentEmail` when creating a `STUDENT`.
  - `TENANT_ADMIN`: May create `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN` (**never** `TENANT_OWNER` or `TENANT_ADMIN`, returning `403 Forbidden`).
  - `TEACHER`, `STUDENT`, `PARENT_GUARDIAN`: **Strictly blocked (`403 Forbidden`)** from creating any users.
- **Request:**
  ```json
  {
    "email": "student@example.com",
    "password": "Password123!",
    "firstName": "John",
    "lastName": "Doe",
    "role": "STUDENT",
    "classNumber": 5,
    "division": "A",
    "gradeId": "uuid-optional",
    "classId": "uuid-optional-classroom",
    "sendEnrollmentEmail": false,
    "mustChangePassword": true
  }
  ```

### `PATCH /api/v1/tenants/:tenantId/members/:memberId`
Updates a member's details, role, status, email, `classNumber` (`1`–`10`), `division` (`A`–`Z`), grade level, or sets a new password. Updating a student's `classNumber` or `division` cancels active enrollments in prior divisions and moves them into the target `(Class, Division)` classroom.
- **Access:** `TENANT_OWNER` or `TENANT_ADMIN`
- **Request:**
  ```json
  {
    "firstName": "John",
    "lastName": "Doe",
    "email": "new.email@example.com",
    "password": "NewPassword123!",
    "role": "STUDENT",
    "classNumber": 6,
    "division": "B",
    "gradeId": "uuid-or-null",
    "mustChangePassword": false,
    "isActive": true
  }
  ```

### `DELETE /api/v1/tenants/:tenantId/members/:memberId`
Removes or deactivates a member from the organization.
- **Access:** `TENANT_OWNER` or `TENANT_ADMIN`

### `GET /api/v1/tenants/:tenantId/grades`
Lists all grade levels / cohorts configured for this school.
- **Access:** Authenticated member of `:tenantId`

### `POST /api/v1/tenants/:tenantId/grades`
Creates a new school-scoped grade or cohort.
- **Access:** `TENANT_OWNER` or `TENANT_ADMIN`
- **Request:**
  ```json
  {
    "name": "Class 5",
    "code": "CLS-05",
    "description": "Primary Grade 5 Curriculum",
    "orderIndex": 5
  }
  ```

### `PATCH /api/v1/tenants/:tenantId/grades/:gradeId`
Updates a grade level.
- **Access:** `TENANT_OWNER` or `TENANT_ADMIN`

### `DELETE /api/v1/tenants/:tenantId/grades/:gradeId`
Deletes a grade level from the school.
- **Access:** `TENANT_OWNER` or `TENANT_ADMIN`

---

## 4. User Profile & Security (`/api/v1/users`)

### `PATCH /api/v1/users/profile`
Updates profile names or avatar.
- **Access:** Authenticated

### `POST /api/v1/users/change-password`
Changes password with current password verification.
- **Access:** Authenticated

---

## 5. Audit Logging (`/api/v1/audit`)

### `GET /api/v1/audit`
Paginated audit event trail scoped to active tenant or platform admin.
- **Access:** `TENANT_ADMIN`, `TENANT_OWNER`, or Platform Admin

---

## 6. Learner Enrollment & Progress (Phase 3)

All endpoints below enforce `enforceStrictSessionTenant` (`lp_sid` session cookie + active membership) and grade-level access rules (`403 Forbidden` on cross-tenant or cross-grade access).

- `GET /api/v1/tenants/:tenantId/courses` — Grade-filtered published courses (or all courses for staff) enriched with enrollment and lesson completion progress.
- `POST /api/v1/courses/:courseId/enroll` (alias `/api/v1/tenants/:tenantId/courses/:courseId/enroll`) — Idempotent enrollment (respects `allowSelfEnrollment`; staff may pass `{ userId }` to enroll a student in the same tenant/grade).
- `GET /api/v1/courses/:courseId/progress` (alias `/api/v1/tenants/:tenantId/courses/:courseId/progress`) — Aggregated PostgreSQL progress (`totalLessons`, `completedLessons`, `percentWatched`, `completed`, `nextLessonId`).
- `GET /api/v1/lessons/:lessonId` (alias `/api/v1/tenants/:tenantId/lessons/:lessonId`) — Authorized lesson detail.
- `GET /api/v1/lessons/:lessonId/progress` & `POST /api/v1/lessons/:lessonId/progress` — Loads or persists lesson progress (`lastPositionMs`, `percentWatched`, `clientTimestamp`, `status`) while rejecting stale out-of-order timestamps.

---

## 7. Quizzes (`/api/v1/quizzes`)

Enforces `enforceStrictSessionTenant` and grade gating (`403 Forbidden` on cross-tenant, draft student access, or cross-grade access).

- `GET /api/v1/quizzes` (`?courseId=uuid`) — Lists authorized quizzes (students see `PUBLISHED` + grade-matched quizzes only, with attempt counts).
- `POST /api/v1/quizzes` (`TEACHER`+) — Creates a quiz (and optional initial `questions` array) in a transaction.
- `GET /api/v1/quizzes/:quizId` — Returns quiz + ordered questions (`correctAnswer` and `explanation` omitted for `STUDENT`).
- `PATCH /api/v1/quizzes/:quizId` (`TEACHER`+) — Updates quiz metadata, status, timer, attempt limit, or passing threshold.
- `POST /api/v1/quizzes/:quizId/questions` (`TEACHER`+) — Adds `MULTIPLE_CHOICE`, `TRUE_FALSE`, or `SHORT_ANSWER` question.
- `POST /api/v1/quizzes/:quizId/attempts` — Starts a new attempt (`201`) or resumes an active `IN_PROGRESS` attempt (`200`). Enforces `maxAttempts`, availability window, and server timer expiration.
- `POST /api/v1/quizzes/:quizId/attempts/:attemptId/submit` — Atomically claims `IN_PROGRESS` attempt (`409` on concurrent duplicate; `200` replay when same `idempotencyKey` is reused), enforces `expiresAt`, grades server-side (ignoring any client-supplied score), and enqueues `QUIZ_GRADED` outbox job.
- `GET /api/v1/quizzes/:quizId/attempts/my` — Caller's attempt history (scores hidden until `resultsReleased = true`).
- `GET /api/v1/quizzes/:quizId/attempts` (`TEACHER`+) — Lists all tenant attempts for review.
- `PATCH /api/v1/quizzes/:quizId/attempts/:attemptId/grade` (`TEACHER`+) — Manual score override, feedback, and result release.

---

## 8. Practical Assignments (`/api/v1/assignments`)

Enforces `enforceStrictSessionTenant` and grade gating (`403 Forbidden`).

- `GET /api/v1/assignments` (`?courseId=uuid`) — Lists authorized assignments (`DOCUMENT`, `SPREADSHEET`, `PRESENTATION`, `PROJECT`) with student's submission summary.
- `POST /api/v1/assignments` (`TEACHER`+) — Creates a practical assignment.
- `GET /api/v1/assignments/:assignmentId` — Returns assignment details and caller's own submission.
- `PATCH /api/v1/assignments/:assignmentId` (`TEACHER`+) — Updates or publishes assignment.
- `POST /api/v1/assignments/:assignmentId/submit` — Submits `textResponse` and/or base64 `attachment` (validated for allowed extensions, size limit, and no traversal/executables; stored privately outside public directories). Enforces `dueDate` (`allowLateSubmissions`) and `allowResubmission`.
- `GET /api/v1/assignments/:assignmentId/submissions` (`TEACHER`+) — Lists all student submissions for grading.
- `PATCH /api/v1/assignments/:assignmentId/submissions/:submissionId/grade` (`TEACHER`+) — Assigns `score` (0..`maxScore`) and `feedback`, and enqueues `ASSIGNMENT_GRADED` outbox job.
- `GET /api/v1/assignments/submissions/:submissionId/attachment` — Streams private attachment with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`. Authorized only for the submitting student or `TEACHER`+ in the same tenant (`403 Forbidden` for peer students or foreign tenants).

---

## 9. Coding Labs (`/api/v1/coding-labs`)

- `GET /api/v1/coding-labs/status` — Returns `{ executionEnabled, provider, statusMessage }`. Defaults to `{ executionEnabled: false, provider: "disabled", statusMessage: "Sandbox execution disabled / pending configuration" }`.
- `GET /api/v1/coding-labs` (`?courseId=uuid`) — Lists coding exercises (strips `solutionCode` and hidden test cases for `STUDENT`).
- `POST /api/v1/coding-labs` (`TEACHER`+) — Creates coding exercise with language (`python`, `javascript`, `scratch_pseudocode`), starter code, and test cases.
- `GET /api/v1/coding-labs/:exerciseId` — Returns exercise, sandbox status, and submission history.
- `PATCH /api/v1/coding-labs/:exerciseId` (`TEACHER`+) — Updates/publishes exercise.
- `POST /api/v1/coding-labs/:exerciseId/run` — Delegates to `CodingExecutionProvider`. When `CODE_EXECUTION_ENABLED=false` (default), returns `503 Service Unavailable` (`CODE_EXECUTION_DISABLED`).
- `POST /api/v1/coding-labs/:exerciseId/submit` — Records submission in PostgreSQL. When `CODE_EXECUTION_ENABLED=false`, saves `status: "RECORDED_DISABLED"` with `stdout: null` and `score: null`.

---

## 10. Certificates (`/api/v1/certificates`)

- `GET /api/v1/certificates/verify/:verificationCode` — **Public** minimal verification endpoint. Returns only `{ valid, status, verificationCode, recipientName, courseTitle, organizationName, issuedAt, revokedAt }` (never `userId`, `tenantId`, or `email`).
- `GET /api/v1/certificates/my` — Lists caller's issued/revoked certificates in active session tenant.
- `GET /api/v1/certificates` (`TEACHER`+) — Lists all certificates in active session tenant.
- `GET /api/v1/certificates/courses/:courseId/eligibility` — Evaluates server-side completion rules (enrollment + all lessons `COMPLETED` + all published quizzes passed + all published assignments graded & passing).
- `POST /api/v1/certificates/courses/:courseId/issue` — Enforces eligibility server-side (`400` if incomplete), marks enrollment `COMPLETED`, creates `Certificate` idempotently, and enqueues `CERTIFICATE_ISSUED` outbox job.
- `PATCH /api/v1/certificates/:certificateId/revoke` (`TENANT_ADMIN`+) — Revokes an issued certificate in the active tenant.

---

## 6. Courses, Enrollments & Lesson Progress (Phase 2–3)

All tenant-scoped learner endpoints derive `tenantId` strictly from the authenticated `lp_sid` session (`enforceStrictSessionTenant`) and reject cross-tenant or cross-grade access with `403 Forbidden`.

- `GET /api/v1/courses` / `GET /api/v1/tenants/:tenantId/courses` — Lists courses filtered by tenant, publication status, and student grade level (`gradeId` or `null`), enriched with enrollment and progress status.
- `GET /api/v1/courses/:courseId` — Full course sections and lessons (grade-gated for students).
- `POST /api/v1/courses/:courseId/enroll` / `POST /api/v1/tenants/:tenantId/courses/:courseId/enroll` — Idempotent course enrollment (`TEACHER`+ may specify `{ userId }`; student self-enrollment respects `tenantSettings.allowSelfEnrollment`).
- `GET /api/v1/courses/:courseId/progress` / `GET /api/v1/tenants/:tenantId/courses/:courseId/progress` — Aggregated completion summary and `nextLessonId`.
- `GET /api/v1/lessons/:lessonId` / `GET /api/v1/tenants/:tenantId/lessons/:lessonId` — Grade-gated lesson content.
- `GET /api/v1/lessons/:lessonId/progress` & `POST /api/v1/lessons/:lessonId/progress` (plus `/tenants/:tenantId/lessons/:lessonId/progress`) — Persists video/lesson progress checkpoints with stale-timestamp protection.

---

## 7. Quizzes (`/api/v1/quizzes`) — Phase 4

- `GET /api/v1/quizzes` (`?courseId=`) — Lists tenant-scoped quizzes (grade-gated and `PUBLISHED`-only for students).
- `POST /api/v1/quizzes` (`TEACHER`+) — Creates a quiz and optional initial questions (`MULTIPLE_CHOICE`, `TRUE_FALSE`, `SHORT_ANSWER`).
- `GET /api/v1/quizzes/:quizId` — Returns quiz details; strips `correctAnswer` and `explanation` for `STUDENT` callers.
- `PATCH /api/v1/quizzes/:quizId` (`TEACHER`+) — Updates quiz metadata, attempt limits, passing score, or `PUBLISHED` status.
- `POST /api/v1/quizzes/:quizId/questions` (`TEACHER`+) — Appends a question to the quiz.
- `POST /api/v1/quizzes/:quizId/attempts` — Starts a new attempt (or resumes an active `IN_PROGRESS` attempt), enforcing `availableFrom`/`availableUntil`, `maxAttempts`, and server `expiresAt`.
- `POST /api/v1/quizzes/:quizId/attempts/:attemptId/submit` — Atomically claims `IN_PROGRESS` attempt (preventing race conditions with `409 Conflict`), enforces deadline (`400` if expired), grades strictly server-side (ignoring client scores), supports `idempotencyKey` replay, and enqueues `QUIZ_GRADED` outbox job.
- `GET /api/v1/quizzes/:quizId/attempts/my` — Lists caller's attempts (sanitized when `resultsReleased === false`).
- `GET /api/v1/quizzes/:quizId/attempts` (`TEACHER`+) — Lists all student attempts in the tenant.
- `PATCH /api/v1/quizzes/:quizId/attempts/:attemptId/grade` (`TEACHER`+) — Manual score override, feedback, and result release.

---

## 8. Practical Assignments (`/api/v1/assignments`) — Phase 4

- `GET /api/v1/assignments` (`?courseId=`) — Lists tenant-scoped, grade-gated assignments (`DOCUMENT`, `SPREADSHEET`, `PRESENTATION`, `PROJECT`).
- `POST /api/v1/assignments` (`TEACHER`+) — Creates an assignment with due date, late/resubmission rules, allowed file types, and max file size.
- `GET /api/v1/assignments/:assignmentId` — Assignment details plus student's own submission summary.
- `PATCH /api/v1/assignments/:assignmentId` (`TEACHER`+) — Updates assignment settings/status.
- `POST /api/v1/assignments/:assignmentId/submit` — Submits text response and/or private base64 attachment (validating file extension, rejecting executables/traversal, storing outside public dirs).
- `GET /api/v1/assignments/:assignmentId/submissions` (`TEACHER`+) — Lists tenant submissions for review.
- `PATCH /api/v1/assignments/:assignmentId/submissions/:submissionId/grade` (`TEACHER`+) — Grades submission (`0 <= score <= maxScore`) and adds teacher feedback.
- `GET /api/v1/assignments/submissions/:submissionId/attachment` — Streams private attachment strictly to the owning student or authorized tenant `TEACHER`+ (`403 Forbidden` to peers and foreign tenants) with `X-Content-Type-Options: nosniff`.

---

## 9. Coding Labs (`/api/v1/coding-labs`) — Phase 4

- `GET /api/v1/coding-labs/status` — Reports `{ executionEnabled, provider, statusMessage }` (defaults to `executionEnabled: false`).
- `GET /api/v1/coding-labs` (`?courseId=`) — Lists exercises (hiding `solutionCode` and `isHidden` test cases from students).
- `POST /api/v1/coding-labs` (`TEACHER`+) — Creates coding exercise with starter code and test cases.
- `GET /api/v1/coding-labs/:exerciseId` — Exercise details, sandbox status, and student submission history.
- `PATCH /api/v1/coding-labs/:exerciseId` (`TEACHER`+) — Updates exercise.
- `POST /api/v1/coding-labs/:exerciseId/run` — Returns `503 CODE_EXECUTION_DISABLED` while `CODE_EXECUTION_ENABLED=false`; never executes code inside Express.
- `POST /api/v1/coding-labs/:exerciseId/submit` — Records submission in PostgreSQL with `status: "RECORDED_DISABLED"` when execution is disabled (supports `idempotencyKey`).

---

## 10. Certificates (`/api/v1/certificates`) — Phase 4

- `GET /api/v1/certificates/verify/:verificationCode` (**Public**) — Returns minimal verification status (`valid`, `status`, `verificationCode`, `recipientName`, `courseTitle`, `organizationName`, `issuedAt`, `revokedAt`) without internal IDs or PII (`userId`, `tenantId`, `email`).
- `GET /api/v1/certificates/my` — Lists authenticated student's certificates in active tenant.
- `GET /api/v1/certificates` (`TEACHER`+) — Lists all certificates issued in active tenant.
- `GET /api/v1/certificates/courses/:courseId/eligibility` — Evaluates server-side completion rules (enrollment + all lessons completed + all published quizzes passed + all published assignments graded/passed).
- `POST /api/v1/certificates/courses/:courseId/issue` — Idempotently issues a certificate when all requirements are verified (`400` if incomplete) and enqueues `CERTIFICATE_ISSUED` outbox job.
- `PATCH /api/v1/certificates/:certificateId/revoke` (`TENANT_ADMIN`+) — Revokes an issued certificate within the tenant.

---

## 11. Teacher & Guardian Portals (`/api/v1/portals`) — Phase 5

All endpoints enforce `requireAuth` and `enforceStrictSessionTenant` (rejecting mismatched client-supplied `X-Tenant-Id` or body `tenantId` with `403 Forbidden`).

- `GET /api/v1/portals/teacher/overview` (`TEACHER`+, query `page`, `limit`, `mineOnly`) — Returns teacher-scoped `courses` summaries, paginated `gradingQueue` (`SUBMITTED`/`RESUBMITTED` assignments), paginated `studentProgress`, `upcomingDeadlines`, `recentVideos`, and `videoErrorsCount`.
- `GET /api/v1/portals/guardian/students` (`PARENT_GUARDIAN`) — Lists verified, consent-granted student links (403 when `TenantSettings.enableGuardianPortal` is `false`).
- `GET /api/v1/portals/guardian/students/:studentId` (`PARENT_GUARDIAN`) — Audited read-only summary for a verified, consented guardian link respecting `canViewProgress`, `canViewReleasedGrades` (withholding unreleased quiz scores), and `canViewCertificates`. Unlinked, pending, unconsented, revoked, or cross-tenant IDs return `403 Forbidden`.
- `GET /api/v1/portals/guardian/links` (`TENANT_ADMIN`+, paginated) — Lists tenant guardian links.
- `POST /api/v1/portals/guardian/links` (`TENANT_ADMIN`+) — Creates a student-guardian link in the active tenant; verifying a link requires `consentGranted: true`.
- `PATCH /api/v1/portals/guardian/links/:linkId` (`TENANT_ADMIN`+) — Updates link status (`PENDING` / `VERIFIED` / `REVOKED`), consent state, and field-level permissions.

---

## 12. Tenant Admin Analytics (`/api/v1/analytics`) — Phase 5

Restricted to `TENANT_OWNER` and `TENANT_ADMIN` within the active session tenant.

- `GET /api/v1/analytics/overview` — Real PostgreSQL aggregates (`membersSummary`, `coursesSummary`, `enrollmentsSummary`, `lessonProgressSummary`, `assessmentsSummary`, `certificatesIssuedCount`, `aiUsageSummary`).
- `GET /api/v1/analytics/courses` (query `page`, `limit`) — Paginated per-course enrollment, completion, average quiz score, pending grading, and certificate counts.
- `GET /api/v1/analytics/students` (query `page`, `limit`, `gradeId`, `search`) — Paginated per-student enrollments, completed lessons, average quiz score, and certificates.
- `GET /api/v1/analytics/export.csv` (query `type=courses|students`) — Exports up to 500 bounded rows as `text/csv` with formula-injection neutralization (`'=` / `'+'` / `'-'` / `'@'` prefixing).

---

## 13. Platform Admin Portal (`/api/v1/platform`) — Phase 5

Restricted to `User.isPlatformAdmin === true` (`requirePlatformAdmin`); exposes aggregate counts and tenant status controls only, never private student submissions or quiz answer keys.

- `GET /api/v1/platform/overview` — Aggregate counts across tenants, users, courses, enrollments, certificates, and audit events (audited).
- `GET /api/v1/platform/tenants` (query `page`, `limit`) — Paginated tenant list with member/course counts and subscription plan summary (audited).
- `PATCH /api/v1/platform/tenants/:tenantId/status` — Activates or suspends a tenant (`{ isActive, reason }`, min 3 chars `reason`, writes `PLATFORM_TENANT_STATUS_UPDATED` audit log).

---

## 14. Notifications & Preferences (`/api/v1/notifications`) — Phase 5

- `GET /api/v1/notifications` (query `page`, `limit`, `unreadOnly`) — Lists current user's notifications in active tenant plus `unreadCount` and pagination.
- `PATCH /api/v1/notifications/:notificationId/read` — Marks user's own notification read (`403` across users/tenants).
- `POST /api/v1/notifications/read-all` — Marks all unread notifications for the user in active tenant as read.
- `GET /api/v1/notifications/preferences` — Retrieves notification opt-in settings (`inAppEnabled`, `emailEnabled`, `assessmentAlerts`, `certificateAlerts`).
- `PATCH /api/v1/notifications/preferences` — Updates notification preferences per `(tenantId, userId)`.
- `POST /api/v1/notifications/announcements` (`TEACHER`+) — Sends deduplicated (`dedupeKey`) tenant/grade/course-targeted notifications; email channel logs locally (`LOGGED_LOCAL`) when no live SMTP/email vendor credentials are configured.

---

## 15. AI Tutor (`/api/v1/ai-tutor`) — Phase 5

Blocked (`403 Forbidden`) for `PARENT_GUARDIAN` accounts and whenever `TenantSettings.enableAiTutor` is `false`.

- `GET /api/v1/ai-tutor/status` — Reports `{ configured, provider, model, statusMessage, enabledForTenant, quota }`. Defaults to `{ configured: false, provider: "unconfigured", model: null }`.
- `GET /api/v1/ai-tutor/conversations` — Lists authenticated user's conversations in active tenant.
- `GET /api/v1/ai-tutor/conversations/:conversationId` — Returns owned conversation and message history (`403` to peers/foreign tenants).
- `DELETE /api/v1/ai-tutor/conversations/:conversationId` — Deletes owned conversation (`403` to peers/foreign tenants).
- `POST /api/v1/ai-tutor/chat` — Validates course/lesson tenant & grade access, omits quiz answer keys from context, enforces `aiLimiter` + daily per-user/per-tenant quotas (`429 RATE_LIMITED`), logs `AiUsageRecord`, and returns `503 AI_PROVIDER_UNCONFIGURED` (without fabricating replies or tokens) when no live AI key is configured.


---

## 16. SaaS Plans, Subscriptions, Entitlements & Webhooks — Phase 6

No commercial payment provider is selected yet (`isLiveGateway: false`). Entitlements and read-only/grace states are enforced server-side on existing write endpoints using per-tenant PostgreSQL advisory locks (`pg_advisory_xact_lock`):

- **`402 SUBSCRIPTION_READ_ONLY`** — Returned on write endpoints (course/section/lesson/quiz/assignment/coding authoring, member creation/invitation/update, video upload initiation) when the tenant's derived `accessState` is `READ_ONLY` or `NONE` (expired trial, elapsed `PAST_DUE` grace window, canceled past `currentPeriodEnd`, or `EXPIRED`). Existing school records remain intact and readable.
- **`403 ENTITLEMENT_LIMIT_REACHED`** — Returned when adding/inviting/reactivating/promoting an active `STUDENT` (`max_students`) or `TEACHER` (`max_teachers`), creating a course (`max_courses`), or initiating a video upload (`max_video_assets`) would exceed the plan's numeric limit.
- **`403 FEATURE_NOT_ENTITLED`** — Returned on `POST /api/v1/ai-tutor/chat` (`feature_ai_tutor`) or `POST /api/v1/coding-labs` (`feature_coding_labs`) when disabled on the tenant's plan.
- **`429 QUOTA_EXCEEDED`** — Returned on `POST /api/v1/courses/media/direct-upload` when daily UTC upload initiations (`usage_records`, metric `video_uploads`) reach `max_video_uploads_per_day`.

### Tenant Billing Endpoints (`/api/v1/billing`)
- `GET /api/v1/billing/plans` (`requireAuth`) — Lists active plans and resolved numeric/feature entitlements (no fabricated prices).
- `GET /api/v1/billing/subscription` (`TENANT_ADMIN`+ in active session tenant) — Returns `{ subscription, entitlements, usage, provider, entitlementKeys }`, including live database seat/course/asset counts, today's upload usage, `accessState` (`FULL` | `GRACE` | `READ_ONLY` | `NONE`), and honest `BillingProviderStatus`.
- `POST /api/v1/billing/checkout` (`TENANT_OWNER` in active session tenant) — Records `BILLING_CHECKOUT_ATTEMPTED` audit event and returns `503 BILLING_PROVIDER_UNCONFIGURED` (no live gateway configured).

### Billing Webhook Endpoint (`/api/v1/webhooks/billing`)
- `POST /api/v1/webhooks/billing` — Unauthenticated webhook receiver verified over `req.rawBody`:
  - Returns `503 BILLING_PROVIDER_UNCONFIGURED` when `BILLING_PROVIDER=unconfigured`.
  - When `BILLING_PROVIDER=mock` (dev/test only; refused in production), verifies `x-mock-billing-signature` (`t=<unix>,v1=<hmac_sha256>`) with `crypto.timingSafeEqual` and `BILLING_WEBHOOK_TOLERANCE_SECONDS` (`401 INVALID_WEBHOOK_SIGNATURE` on failure), deduplicates via `billing_webhook_events` (`@@unique([provider, eventId])`), ignores stale events (`occurredAt <= lastBillingEventAt`), and updates `tenant_subscriptions`.

### Platform Admin Billing Endpoints (`/api/v1/platform/*`, `requirePlatformAdmin`)
- `GET /api/v1/platform/plans` — Lists all plans with entitlements and subscriber counts.
- `POST /api/v1/platform/plans` — Creates a plan and `plan_entitlements` rows (audited `PLAN_CREATED`).
- `PATCH /api/v1/platform/plans/:planId` — Updates plan metadata and upserts entitlements with immediate enforcement (audited `PLAN_UPDATED`).
- `GET /api/v1/platform/subscriptions` (query `page`, `limit`) — Paginated tenant subscriptions with derived `accessState`.
- `PUT /api/v1/platform/tenants/:tenantId/subscription` — Manually assigns/updates a tenant's plan, `status`, `currentPeriodEnd`, and `gracePeriodEnd` (audited `SUBSCRIPTION_ASSIGNED_BY_PLATFORM`).
- `GET /api/v1/platform/billing-events` (query `page`, `limit`) — Paginated webhook ledger metadata (raw `payload` omitted).

---

## 17. Readiness, Metrics & Correlation Headers — Phase 6

- **Correlation Header (`X-Request-Id`):** Accepted if matching `^[A-Za-z0-9._-]{8,64}$` (or extracted from W3C `traceparent`), otherwise generated as a UUID and echoed on every response header `X-Request-Id`.
- `GET /api/v1/health` — Liveness probe (`200` with `{ status: "healthy", timestamp, version }` when process and DB `SELECT 1` succeed; remains `200` during graceful shutdown drain).
- `GET /api/v1/ready` — Readiness probe (`200` when `ready: true`, `503` when `shutting_down`, DB `down`, or configured Redis `down`). Returns `{ ready, status, timestamp, checks: { database, redis, queue, outbox } }` with zero connection strings or secrets.
- `GET /api/v1/metrics` — Returns `404` when `METRICS_TOKEN` is unset, `401` on missing/invalid bearer token, or `200 text/plain; version=0.0.4` Prometheus exposition metrics (`learnsphere_http_requests_total`, `learnsphere_http_request_duration_seconds`, `learnsphere_billing_webhooks_total`, `learnsphere_outbox_jobs_total`, `process_resident_memory_bytes`, `process_uptime_seconds`).

---

## 18. Six-Role School Model, Subjects, Google Classroom-Style Classes & Teacher Scoping

All routes below enforce `requireAuth` and `enforceStrictSessionTenant` (`403 Forbidden` on mismatched session `tenantId` or unauthorized role/scope).

### Platform Owner Assignment Lookup
- `GET /api/v1/platform/users` (`requirePlatformAdmin`, query `search`, `limit`) — Lists active users (`id`, `email`, `firstName`, `lastName`, `isPlatformAdmin`) so Platform Admins can assign a new organization directly to an existing user as `TENANT_OWNER`.

### Grades (1–10) & Subjects (5 Core Subjects)
- `POST /api/v1/tenants/:tenantId/grades/bootstrap` (`TENANT_OWNER` / school-wide `TENANT_ADMIN`) — Idempotently upserts `Grade 1` through `Grade 10` (`G1`–`G10`).
- `GET /api/v1/tenants/:tenantId/subjects` (alias `/api/v1/subjects`, query `gradeId`, `assignedOnly`) — Lists school subjects (`403` for `PARENT_GUARDIAN`).
- `POST /api/v1/tenants/:tenantId/subjects` (alias `/api/v1/subjects`, `TENANT_ADMIN`+) — Creates a subject (`{ name, code, description?, gradeId? }`).
- `POST /api/v1/tenants/:tenantId/subjects/bootstrap` (alias `/api/v1/subjects/bootstrap`, `TENANT_ADMIN`+) — Idempotently upserts the 5 core subjects (`Mathematics`/`MATH`, `Science`/`SCI`, `English`/`ENG`, `Social Studies`/`SST`, `Computer & IT`/`CS-IT`).
- `PATCH` / `DELETE /api/v1/tenants/:tenantId/subjects/:subjectId` (`TENANT_ADMIN`+) — Updates or deletes a subject.

### Google Classroom-Style Classes, Classroom Courses, Multi-Teacher Assignments & Bulk Class/Division Enrollment
- `GET /api/v1/tenants/:tenantId/classes` (alias `/api/v1/classes`, query `gradeId`) —
  - `TENANT_OWNER` / `TENANT_ADMIN`: Lists classes in tenant/grade with grouped `subjectAssignments`, `courses`, and `studentCount`.
  - `TEACHER`: Strictly lists **only** classes where `ClassSubjectTeacher` or `CourseTeacher` assigns `req.user.id`, including `mySubjects` and assigned `courses`.
  - `STUDENT`: Strictly lists **only** classes in which the student has an active `ClassEnrollment`, including only `PUBLISHED` courses they are enrolled in.
- `POST /api/v1/tenants/:tenantId/classes` (alias `/api/v1/classes`, `TENANT_ADMIN`+) — Creates a classroom/section (`{ name, section?, gradeId, academicYear?, description?, classCode?, createSubjectCourses?, subjectAssignments? }`).
- `GET /api/v1/tenants/:tenantId/classes/:classId` (alias `/api/v1/classes/:classId`) — Returns classroom details, subject-teacher assignments, scoped courses, and roster (`403 Forbidden` if `TEACHER` is not assigned to `classId` or `STUDENT` is not enrolled in `classId`).
- `PATCH` / `DELETE /api/v1/tenants/:tenantId/classes/:classId` (`TENANT_ADMIN`+) — Updates or deletes a classroom.
- `PUT /api/v1/tenants/:tenantId/classes/:classId/subjects/:subjectId/teachers` (`TENANT_ADMIN`+) — Atomically assigns **one or multiple `TEACHER` users** (`{ teacherUserIds: string[], createCourseIfMissing?: boolean }`) to `(classId, subjectId)` and syncs matching `CourseTeacher` rows.
- `POST /api/v1/tenants/:tenantId/classes/:classId/teachers` (`TENANT_ADMIN`+) — Idempotently adds one or multiple teachers (`{ subjectId, teacherUserId?, teacherUserIds?, createCourseIfMissing? }`) to a class subject and syncs matching `CourseTeacher` rows.
- `DELETE /api/v1/tenants/:tenantId/classes/:classId/subjects/:subjectId/teachers/:teacherUserId` (`TENANT_ADMIN`+) — Removes a teacher from a class subject and matching `CourseTeacher` rows.

### Course-Level Teacher Assignment, Filtered Bulk Student Enrollment & Scoped Visibility
- `GET /api/v1/courses` & `GET /api/v1/tenants/:tenantId/courses` — **Strict Membership-Based Visibility**:
  - `TENANT_OWNER` / `TENANT_ADMIN`: Lists tenant courses (with optional `?gradeId=`, `?classId=`, `?subjectId=` filters; respects coordinator `gradeId`).
  - `TEACHER`: Strictly lists **only** courses assigned directly via `CourseTeacher`, via `(classId, subjectId)` in `ClassSubjectTeacher`, or unassigned standalone courses authored by that teacher.
  - `STUDENT`: Strictly lists **only** `PUBLISHED` courses matching their grade level in which the student has an active `Enrollment`.
- `GET /api/v1/courses/:courseId` — Direct access enforces `TEACHER` assignment (`403 Forbidden` if unassigned) and active `STUDENT` enrollment + grade match (`403 Forbidden` if unenrolled or cross-grade; `404` on cross-tenant).
- `POST /api/v1/courses` (`TEACHER`+) — Creates a course optionally linked to `classId` and `subjectId`. `TENANT_OWNER`/`TENANT_ADMIN` may also specify `status` (`DRAFT` | `PUBLISHED`), `teacherUserIds`, `studentUserIds`, and `enrollClassStudents` (default `true`).
- `PUT /api/v1/courses/:courseId/teachers` (alias `/api/v1/tenants/:tenantId/courses/:courseId/teachers`, `TENANT_ADMIN`+) — Atomically replaces assigned teachers (`{ teacherUserIds, syncClassSubject? }`).
- `GET /api/v1/courses/:courseId/students` (alias `/api/v1/tenants/:tenantId/courses/:courseId/students`, `TEACHER`+, query `classNumber=1..10`, `division=A..Z`) — Lists enrolled students with Class & Division metadata (`403` for unassigned `TEACHER`).
- `POST /api/v1/courses/:courseId/enrollments/bulk` (alias `/api/v1/tenants/:tenantId/courses/:courseId/enrollments/bulk`, `TENANT_ADMIN`+) — Bulk enrolls students either by explicit `{ studentUserIds }` or `{ selectAllFiltered: true, classNumber?, division?, search?, syncClassEnrollment? }`. Enforces tenant membership and course `gradeId` compatibility (`403 Forbidden` on cross-grade mismatch).
- `DELETE /api/v1/courses/:courseId/enrollments/:studentUserId` (alias `/api/v1/tenants/:tenantId/courses/:courseId/enrollments/:studentUserId`, `TENANT_ADMIN`+) — Cancels a student's course enrollment (immediately removing access).
- `POST /api/v1/tenants/:tenantId/classes/:classId/enrollments/bulk` (`TENANT_ADMIN`+) — Bulk enrolls students into a classroom by `{ studentUserIds }` or `{ selectAllFiltered: true, classNumber?, division?, search?, syncGrade? }`.

### Manual & Email Student Class Enrollment & Teacher-Scoped Student Visibility
- `GET /api/v1/tenants/:tenantId/classes/:classId/students` (alias `/api/v1/classes/:classId/students`) — Lists enrolled students in `classId` (`TENANT_ADMIN`+ or `TEACHER` assigned to `classId`; **`403 Forbidden`** for unassigned `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN`).
- `POST /api/v1/tenants/:tenantId/classes/:classId/enrollments` (`TENANT_ADMIN`+ ONLY; `403` for `TEACHER`/`STUDENT`/`PARENT_GUARDIAN`) — Manually enrolls an existing or newly provisioned student (`{ studentUserId?, email?, firstName?, lastName?, password?, sendInviteEmail? }`), enforces `max_students` seat limits, and syncs active `Enrollment` records for class courses.
- `POST /api/v1/tenants/:tenantId/classes/:classId/enroll-email` (`TENANT_ADMIN`+ ONLY) — Enrolls a student and dispatches a class-joining email with login/credential details via `ConsoleEmailAdapter` / `TestEmailAdapter` (logging delivery metadata cleanly without exposing secrets in server logs).
- `DELETE /api/v1/tenants/:tenantId/classes/:classId/enrollments/:studentUserId` (`TENANT_ADMIN`+) — Cancels a student's class enrollment.
- `GET /api/v1/tenants/:tenantId/students/:studentUserId` (alias `GET /api/v1/portals/teacher/students/:studentUserId`, `TEACHER`+) — Returns student profile, enrolled classes, and course progress; **`TEACHER` receives `403 Forbidden` if the student is not enrolled in any class/course assigned to that teacher**.
- `GET /api/v1/portals/teacher/overview` (`TEACHER`+, query `page`, `limit`, `classId`, `mineOnly`) — Returns `assignedClasses`, `students`, `courses`, `gradingQueue`, and `studentProgress` strictly scoped to classes/subjects assigned to that teacher (`403 Forbidden` if an unassigned `classId` is requested).
