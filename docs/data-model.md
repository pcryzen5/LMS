# Data Model Documentation

This document specifies the PostgreSQL relational data model implemented via Prisma for the multi-tenant educational SaaS.

## 1. Entity Relationship Overview

```mermaid
erDiagram
    users ||--o{ sessions : "has"
    users ||--o{ tenant_memberships : "belongs to"
    users ||--o{ tenant_invitations : "invites"
    users ||--o{ email_verification_tokens : "owns"
    users ||--o{ password_reset_tokens : "owns"
    users ||--o{ audit_events : "triggers"
    
    tenants ||--o{ tenant_memberships : "contains"
    tenants ||--o{ tenant_invitations : "issues"
    tenants ||--o| tenant_settings : "configures"
    tenants ||--o| tenant_subscriptions : "subscribes"
    tenants ||--o{ audit_events : "scopes"
    tenants ||--o{ enrollments : "scopes"
    tenants ||--o{ lesson_progresses : "scopes"
    tenants ||--o{ quizzes : "scopes"
    tenants ||--o{ assignments : "scopes"
    tenants ||--o{ coding_exercises : "scopes"
    tenants ||--o{ certificates : "scopes"
    tenants ||--o{ outbox_jobs : "scopes"
    
    plans ||--o{ tenant_subscriptions : "defines"
    
    courses ||--o{ enrollments : "has"
    courses ||--o{ quizzes : "contains"
    courses ||--o{ assignments : "contains"
    courses ||--o{ coding_exercises : "contains"
    courses ||--o{ certificates : "awards"
    quizzes ||--o{ questions : "contains"
    quizzes ||--o{ quiz_attempts : "tracks"
    quiz_attempts ||--o{ quiz_answers : "records"
    assignments ||--o{ assignment_submissions : "collects"
    coding_exercises ||--o{ coding_submissions : "collects"
```

## 2. Table Specifications

### 2.9 `enrollments`
Tracks student enrollment in courses.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK → `tenants.id`, `onDelete: Cascade`)
- **`userId`** (`String`, FK → `users.id`, `onDelete: Cascade`)
- **`courseId`** (`String`, FK → `courses.id`, `onDelete: Cascade`)
- **`status`** (`EnrollmentStatus`: `PENDING`, `ACTIVE`, `COMPLETED`, `CANCELLED`) **default** `PENDING`
- **`enrolledAt`** (`DateTime`, default: `now()`)
- **`completedAt`** (`DateTime?`)
- **Constraint:** `@@unique([tenantId, userId, courseId])`
- **Index:** `@@index([tenantId, userId])`

### 2.10 `lesson_progresses`
Stores per‑lesson progress for each learner.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK → `tenants.id`, `onDelete: Cascade`)
- **`userId`** (`String`, FK → `users.id`, `onDelete: Cascade`)
- **`lessonId`** (`String`, FK → `lessons.id`, `onDelete: Cascade`)
- **`status`** (`LessonProgressStatus`: `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`) **default** `NOT_STARTED`
- **`lastPositionMs`** (`Int?`)
- **`percentWatched`** (`Float?`)
- **`lastClientTimestamp`** (`DateTime?`)
- **`completedAt`** (`DateTime?`)
- **`updatedAt`** (`DateTime`, `@updatedAt`)
- **Constraint:** `@@unique([tenantId, userId, lessonId])`
- **Index:** `@@index([tenantId, userId])`


### 2.1 `users`
Global platform identity record.
- **`id`** (`String`, PK, UUID): Unique user identifier.
- **`email`** (`String`, Unique): Lowercase verified/unverified login email.
- **`passwordHash`** (`String`): Salted bcrypt hash.
- **`firstName`**, **`lastName`** (`String`): User's legal/display names.
- **`avatarUrl`** (`String?`): Optional profile picture URL.
- **`isEmailVerified`** (`Boolean`, default: `false`): Verification status.
- **`isActive`** (`Boolean`, default: `true`): Global account active/suspended flag.
- **`isPlatformAdmin`** (`Boolean`, default: `false`): Dedicated SaaS operator role.
- **`mustChangePassword`** (`Boolean`, default: `false`): Flags user account for forced password change on first login.
- **`createdAt`**, **`updatedAt`** (`DateTime`).

### 2.2 `sessions`
Server-side active sessions stored in PostgreSQL.
- **`id`** (`String`, PK, UUID): Session record ID.
- **`tokenHash`** (`String`, Unique): SHA-256 hash of the cryptographically random session token.
- **`userId`** (`String`, FK -> `users.id`, `onDelete: Cascade`): Authenticated user.
- **`activeTenantId`** (`String?`, FK -> `tenants.id`, `onDelete: SetNull`): Verified currently active tenant context.
- **`ipAddress`**, **`userAgent`** (`String?`): Client metadata for anomaly detection and audit.
- **`expiresAt`** (`DateTime`): Explicit session expiration date.
- **`createdAt`**, **`updatedAt`** (`DateTime`).

### 2.3 `email_verification_tokens`
Expiring, single-use email verification tokens.
- **`id`** (`String`, PK, UUID).
- **`tokenHash`** (`String`, Unique): SHA-256 hash of random token.
- **`userId`** (`String`, FK -> `users.id`, `onDelete: Cascade`).
- **`expiresAt`** (`DateTime`): Expiry timestamp (typically 24 hours).
- **`usedAt`** (`DateTime?`): When consumed (prevents replay).
- **`createdAt`** (`DateTime`).

### 2.4 `password_reset_tokens`
Expiring, single-use password recovery tokens.
- **`id`** (`String`, PK, UUID).
- **`tokenHash`** (`String`, Unique): SHA-256 hash of random recovery token.
- **`userId`** (`String`, FK -> `users.id`, `onDelete: Cascade`).
- **`expiresAt`** (`DateTime`): Expiry timestamp (typically 1 hour).
- **`usedAt`** (`DateTime?`): When consumed.
- **`createdAt`** (`DateTime`).

### 2.5 `tenants`
Organization / School / Academy workspace partition.
- **`id`** (`String`, PK, UUID): Internal primary key.
- **`slug`** (`String`, Unique): URL-friendly unique identifier (e.g., `stem-academy`).
- **`name`** (`String`): Organization display name.
- **`logoUrl`** (`String?`): Organization logo.
- **`timezone`** (`String`, default: `"UTC"`): Tenant local timezone.
- **`locale`** (`String`, default: `"en"`): Primary locale.
- **`isActive`** (`Boolean`, default: `true`): Organization status.
- **`createdAt`**, **`updatedAt`** (`DateTime`).

### 2.6 `tenant_memberships`
Explicit, role-based membership linking a User to a Tenant.
- **`id`** (`String`, PK, UUID).
- **`tenantId`** (`String`, FK -> `tenants.id`, `onDelete: Cascade`).
- **`userId`** (`String`, FK -> `users.id`, `onDelete: Cascade`).
- **`role`** (`TenantRole`: `TENANT_OWNER`, `TENANT_ADMIN`, `TEACHER`, `STUDENT`, `PARENT_GUARDIAN`).
- **`gradeId`** (`String?`, FK -> `grade_levels.id`, `onDelete: SetNull`): Student's assigned grade level / cohort (or coordinator grade scope for `TENANT_ADMIN`).
- **`classNumber`** (`Int?`): Student's assigned Class number (`1`–`10`) for school-wide class segregation.
- **`division`** (`String?`): Student's assigned Division (`A`–`Z`, normalized uppercase) for section/division segregation.
- **`isActive`** (`Boolean`, default: `true`).
- **`createdAt`**, **`updatedAt`** (`DateTime`).
- **Constraints & Indexes:** `@@unique([tenantId, userId])` — prevents duplicate memberships; `@@index([tenantId, classNumber, division])` — indexes Class (1–10) and Division (A–Z) directory filtering.

### 2.7 `grade_levels`
School-specific grade, class, or cohort configuration.
- **`id`** (`String`, PK, UUID).
- **`tenantId`** (`String`, FK -> `tenants.id`, `onDelete: Cascade`).
- **`name`** (`String`): Grade name (e.g., "Class 5", "Grade 6").
- **`code`** (`String?`): Optional identifier (e.g., "CLS-05").
- **`description`** (`String?`).
- **`orderIndex`** (`Int`, default: 0).
- **`isActive`** (`Boolean`, default: `true`).
- **`createdAt`**, **`updatedAt`** (`DateTime`).
- **Constraint:** `@@unique([tenantId, name])` — unique per tenant.

### 2.8 `tenant_invitations`
Expiring invitation records for adding new members.
- **`id`** (`String`, PK, UUID).
- **`tenantId`** (`String`, FK -> `tenants.id`, `onDelete: Cascade`).
- **`email`** (`String`): Invited email address.
- **`role`** (`TenantRole`): Proposed membership role.
- **`tokenHash`** (`String`, Unique): SHA-256 hash of invitation token.
- **`invitedById`** (`String`, FK -> `users.id`, `onDelete: Cascade`).
- **`expiresAt`** (`DateTime`): Expiry date (e.g., 7 days).
- **`acceptedAt`** (`DateTime?`).
- **`createdAt`** (`DateTime`).

### 2.8 `tenant_settings`
Configurable organization-specific preferences.
- **`id`** (`String`, PK, UUID).
- **`tenantId`** (`String`, Unique, FK -> `tenants.id`, `onDelete: Cascade`).
- **`primaryColor`** (`String?`, default: `"#2563eb"`).
- **`allowSelfEnrollment`** (`Boolean`, default: `true`).
- **`enableAiTutor`** (`Boolean`, default: `false`).
- **`enableGuardianPortal`** (`Boolean`, default: `false`).
- **`createdAt`**, **`updatedAt`** (`DateTime`).

### 2.9 `audit_events`
Security and operational audit trail.
- **`id`** (`String`, PK, UUID).
- **`tenantId`** (`String?`, FK -> `tenants.id`, `onDelete: SetNull`): Scoped tenant or null for platform event.
- **`userId`** (`String?`, FK -> `users.id`, `onDelete: SetNull`): Actor.
- **`action`** (`String`): Action identifier (e.g., `AUTH_REGISTER`, `AUTH_LOGIN`, `PASSWORD_RESET`, `TENANT_CREATED`, `MEMBERSHIP_INVITED`).
- **`entityType`** (`String`): E.g., `User`, `Tenant`, `TenantMembership`.
- **`entityId`** (`String?`): Target entity ID.
- **`metadata`** (`Json?`): Sanitized context data (never passwords, keys, or raw tokens).
- **`ipAddress`**, **`userAgent`** (`String?`).
- **`createdAt`** (`DateTime`, default: `now()`).

---

## 3. Phase 4 Tables (Assessments, Assignments, Coding Labs, Certificates & Outbox)

Every Phase 4 table includes a mandatory `tenantId` foreign key referencing `tenants.id` (`onDelete: Cascade`) and tenant-prefixed composite indexes.

### 3.1 `quizzes`
Tenant- and course-scoped quizzes with optional grade gating (`gradeId`), timers, and attempt limits.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK → `tenants.id`, `onDelete: Cascade`)
- **`courseId`** (`String`, FK → `courses.id`, `onDelete: Cascade`)
- **`lessonId`** (`String?`, FK → `lessons.id`, `onDelete: SetNull`)
- **`gradeId`** (`String?`, FK → `grade_levels.id`, `onDelete: SetNull`)
- **`authorId`** (`String`, FK → `users.id`)
- **`title`**, **`description?`**, **`instructions?`**
- **`status`** (`AssessmentStatus`: `DRAFT`, `PUBLISHED`, `ARCHIVED`) default `DRAFT`
- **`timeLimitMinutes`** (`Int?`), **`maxAttempts`** (`Int`, default `1`), **`passingScorePercent`** (`Int`, default `60`)
- **`releaseResultsImmediately`** (`Boolean`, default `true`)
- **`availableFrom?`**, **`availableUntil?`** (`DateTime?`)
- **Indexes:** `@@index([tenantId, courseId])`, `@@index([tenantId, gradeId])`, `@@index([tenantId, status])`

### 3.2 `questions`
Objective and short-answer questions belonging to a quiz.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK → `tenants.id`, `onDelete: Cascade`)
- **`quizId`** (`String`, FK → `quizzes.id`, `onDelete: Cascade`)
- **`type`** (`QuestionType`: `MULTIPLE_CHOICE`, `TRUE_FALSE`, `SHORT_ANSWER`)
- **`prompt`**, **`explanation?`**, **`points`** (`Int`, default `1`), **`orderIndex`** (`Int`, default `0`)
- **`options`** (`Json?`): Array of `{ id, text }` choices
- **`correctAnswer`** (`String`): Never exposed to `STUDENT` clients during quiz attempts
- **Index:** `@@index([tenantId, quizId])`

### 3.3 `quiz_attempts` & `quiz_answers`
Tracks server-enforced attempts, deadlines, idempotent/atomic submission state, and per-question grading.
- **`quiz_attempts`:** `id`, `tenantId`, `quizId`, `userId`, `attemptNumber`, `status` (`IN_PROGRESS`, `SUBMITTED`, `GRADED`, `EXPIRED`), `startedAt`, `expiresAt?`, `submittedAt?`, `idempotencyKey?`, `scoreEarned?`, `maxScore?`, `scorePercent?`, `passed?`, `teacherFeedback?`, `resultsReleased`
  - **Constraints:** `@@unique([tenantId, quizId, userId, attemptNumber])`, `@@unique([tenantId, idempotencyKey])`
- **`quiz_answers`:** `id`, `tenantId`, `attemptId`, `questionId`, `response`, `isCorrect?`, `pointsAwarded?`, `feedback?`
  - **Constraint:** `@@unique([attemptId, questionId])`

### 3.4 `assignments` & `assignment_submissions`
Practical IT/primary-school assignments (`DOCUMENT`, `SPREADSHEET`, `PRESENTATION`, `PROJECT`) with private attachment metadata.
- **`assignments`:** `id`, `tenantId`, `courseId`, `lessonId?`, `gradeId?`, `authorId`, `title`, `description`, `instructions?`, `practicalType`, `maxScore`, `passingScore`, `dueDate?`, `allowLateSubmissions`, `allowResubmission`, `allowedFileTypes` (`String[]`), `maxFileSizeBytes` (`Int`, default `5242880`), `status` (`AssessmentStatus`)
- **`assignment_submissions`:** `id`, `tenantId`, `assignmentId`, `userId`, `status` (`SUBMITTED`, `RESUBMITTED`, `GRADED`, `RETURNED`), `textResponse?`, `submissionNotes?`, `attachmentStorageKey?`, `attachmentFileName?`, `attachmentMimeType?`, `attachmentSizeBytes?`, `submissionCount`, `isLate`, `idempotencyKey?`, `score?`, `feedback?`, `gradedById?`, `gradedAt?`, `submittedAt`
  - **Constraint:** `@@unique([tenantId, assignmentId, userId])`

### 3.5 `coding_exercises` & `coding_submissions`
Coding lab definitions and submission history. When `CODE_EXECUTION_ENABLED=false` (default), submissions persist safely with `status = RECORDED_DISABLED`.
- **`coding_exercises`:** `id`, `tenantId`, `courseId`, `lessonId?`, `gradeId?`, `authorId`, `title`, `description`, `instructions?`, `language`, `starterCode`, `solutionCode?`, `testCases` (`Json`), `maxScore`, `status`
- **`coding_submissions`:** `id`, `tenantId`, `exerciseId`, `userId`, `language`, `sourceCode`, `status` (`RECORDED_DISABLED`, `QUEUED`, `RUNNING`, `PASSED`, `FAILED`, `ERROR`), `statusReason`, `stdout?`, `stderr?`, `testResults?`, `score?`, `idempotencyKey?`, `submittedAt`
  - **Constraint:** `@@unique([tenantId, idempotencyKey])`

### 3.6 `certificates`
Course completion certificates tied to verified server-side lesson, quiz, and assignment requirements.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK → `tenants.id`, `onDelete: Cascade`)
- **`courseId`** (`String`, FK → `courses.id`, `onDelete: Cascade`)
- **`userId`** (`String`, FK → `users.id`, `onDelete: Cascade`)
- **`verificationCode`** (`String`, Unique — format `CERT-XXXX-XXXX-XXXX`)
- **`recipientName`**, **`courseTitle`**, **`organizationName`**
- **`status`** (`CertificateStatus`: `ISSUED`, `REVOKED`), **`issuedAt`**, **`revokedAt?`**, **`revokeReason?`**
- **Constraint:** `@@unique([tenantId, courseId, userId])`

### 3.7 `outbox_jobs`
Transactional outbox backing BullMQ/Redis dispatch or local PostgreSQL fallback with idempotency and bounded retries.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK → `tenants.id`, `onDelete: Cascade`)
- **`queueName`**, **`jobName`**, **`idempotencyKey`**, **`payload`** (`Json`)
- **`status`** (`OutboxStatus`: `PENDING`, `PROCESSING`, `PROCESSED`, `FAILED`), **`attempts`**, **`maxAttempts`** (default `3`), **`lastError?`**, **`nextRunAt`**, **`processedAt?`**
- **Constraint:** `@@unique([tenantId, idempotencyKey])`
- **Index:** `@@index([status, nextRunAt])`

### 2.11 `quizzes` (Phase 4)
Tenant- and grade-scoped assessment definitions attached to courses/lessons.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK -> `tenants.id`, `onDelete: Cascade`)
- **`courseId`** (`String`, FK -> `courses.id`, `onDelete: Cascade`)
- **`lessonId`** (`String?`, FK -> `lessons.id`, `onDelete: SetNull`)
- **`gradeId`** (`String?`, FK -> `grade_levels.id`, `onDelete: SetNull`)
- **`authorId`** (`String`, FK -> `users.id`)
- **`title`**, **`description?`**, **`instructions?`**
- **`status`** (`AssessmentStatus`: `DRAFT`, `PUBLISHED`, `ARCHIVED`)
- **`timeLimitMinutes`** (`Int?`), **`maxAttempts`** (`Int`, default `1`), **`passingScorePercent`** (`Int`, default `60`)
- **`releaseResultsImmediately`** (`Boolean`, default `true`), **`availableFrom?`**, **`availableUntil?`**
- **Indexes:** `@@index([tenantId, courseId])`, `@@index([tenantId, gradeId])`, `@@index([tenantId, status])`

### 2.12 `questions` (Phase 4)
Quiz items (`MULTIPLE_CHOICE`, `TRUE_FALSE`, `SHORT_ANSWER`) with server-only answer keys.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK -> `tenants.id`, `onDelete: Cascade`)
- **`quizId`** (`String`, FK -> `quizzes.id`, `onDelete: Cascade`)
- **`type`** (`QuestionType`), **`prompt`**, **`explanation?`**, **`points`**, **`orderIndex`**
- **`options`** (`Json?`), **`correctAnswer`** (`String` — omitted from student GET responses)
- **Index:** `@@index([tenantId, quizId])`

### 2.13 `quiz_attempts` & `quiz_answers` (Phase 4)
Server-tracked quiz attempt lifecycles, deadlines, idempotency, and graded answers.
- **`quiz_attempts`**: `id`, `tenantId`, `quizId`, `userId`, `attemptNumber`, `status` (`QuizAttemptStatus`: `IN_PROGRESS`, `SUBMITTED`, `GRADED`, `EXPIRED`), `startedAt`, `expiresAt?`, `submittedAt?`, `idempotencyKey?`, `scoreEarned?`, `maxScore?`, `scorePercent?`, `passed?`, `teacherFeedback?`, `resultsReleased`.
  - **Constraints:** `@@unique([tenantId, quizId, userId, attemptNumber])`, `@@unique([tenantId, idempotencyKey])`
- **`quiz_answers`**: `id`, `tenantId`, `attemptId`, `questionId`, `response`, `isCorrect?`, `pointsAwarded?`, `feedback?`.
  - **Constraint:** `@@unique([attemptId, questionId])`

### 2.14 `assignments` & `assignment_submissions` (Phase 4)
Practical assignments (documents, spreadsheets, presentations, projects) with due dates, private attachments, and instructor grading.
- **`assignments`**: `id`, `tenantId`, `courseId`, `lessonId?`, `gradeId?`, `authorId`, `title`, `description`, `instructions?`, `practicalType`, `maxScore`, `passingScore`, `dueDate?`, `allowLateSubmissions`, `allowResubmission`, `allowedFileTypes`, `maxFileSizeBytes`, `status`.
- **`assignment_submissions`**: `id`, `tenantId`, `assignmentId`, `userId`, `status` (`SubmissionStatus`: `SUBMITTED`, `RESUBMITTED`, `GRADED`, `RETURNED`), `textResponse?`, `submissionNotes?`, `attachmentStorageKey?`, `attachmentFileName?`, `attachmentMimeType?`, `attachmentSizeBytes?`, `submissionCount`, `isLate`, `idempotencyKey?`, `score?`, `feedback?`, `gradedById?`, `gradedAt?`, `submittedAt`.
  - **Constraint:** `@@unique([tenantId, assignmentId, userId])`

### 2.15 `coding_exercises` & `coding_submissions` (Phase 4)
Coding lab definitions and submissions (`RECORDED_DISABLED` while `CODE_EXECUTION_ENABLED=false`).
- **`coding_exercises`**: `id`, `tenantId`, `courseId`, `lessonId?`, `gradeId?`, `authorId`, `title`, `description`, `instructions?`, `language`, `starterCode`, `solutionCode?`, `testCases` (`Json`), `maxScore`, `status`.
- **`coding_submissions`**: `id`, `tenantId`, `exerciseId`, `userId`, `language`, `sourceCode`, `status` (`CodingSubmissionStatus`: `RECORDED_DISABLED`, `QUEUED`, `RUNNING`, `PASSED`, `FAILED`, `ERROR`), `statusReason`, `stdout?`, `stderr?`, `testResults?`, `score?`, `idempotencyKey?`, `submittedAt`.
  - **Constraint:** `@@unique([tenantId, idempotencyKey])`

### 2.16 `certificates` (Phase 4)
Verifiable course-completion certificates tied to server-verified requirements.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK -> `tenants.id`, `onDelete: Cascade`)
- **`courseId`** (`String`, FK -> `courses.id`, `onDelete: Cascade`)
- **`userId`** (`String`, FK -> `users.id`, `onDelete: Cascade`)
- **`verificationCode`** (`String`, Unique, e.g., `CERT-XXXX-XXXX-XXXX`)
- **`recipientName`**, **`courseTitle`**, **`organizationName`**, **`status`** (`ISSUED` | `REVOKED`), **`issuedAt`**, **`revokedAt?`**, **`revokeReason?`**
- **Constraint:** `@@unique([tenantId, courseId, userId])`

### 2.17 `outbox_jobs` (Phase 4)
Transactional outbox / queue durability table supporting BullMQ+Redis or local PostgreSQL fallback.
- **`id`** (`String`, PK, UUID)
- **`tenantId`** (`String`, FK -> `tenants.id`, `onDelete: Cascade`)
- **`queueName`**, **`jobName`**, **`idempotencyKey`**, **`payload`** (`Json`), **`status`** (`OutboxStatus`: `PENDING`, `PROCESSING`, `PROCESSED`, `FAILED`), **`attempts`**, **`maxAttempts`**, **`lastError?`**, **`nextRunAt`**, **`processedAt?`**.
- **Constraint:** `@@unique([tenantId, idempotencyKey])`
- **Indexes:** `@@index([status, nextRunAt])`, `@@index([tenantId, queueName])`

### 2.18 Phase 5 Extensions on `TenantRole` & `tenant_settings`
- **`TenantRole`** enum now includes `PARENT_GUARDIAN` alongside `TENANT_OWNER`, `TENANT_ADMIN`, `TEACHER`, and `STUDENT`.
- **`tenant_settings`** adds `enableAiTutor` (`Boolean`, default `false`) and `enableGuardianPortal` (`Boolean`, default `false`).

### 2.19 `guardian_links` (Phase 5)
Verified, consent-gated relationships between `PARENT_GUARDIAN` users and `STUDENT` users inside a single tenant.
- **`id`** (`String`, PK, UUID), **`tenantId`** (`String`, FK -> `tenants.id`), **`guardianUserId`** (`String`, FK -> `users.id`), **`studentUserId`** (`String`, FK -> `users.id`)
- **`relationship`** (`String`, default `"PARENT"`), **`status`** (`GuardianLinkStatus`: `PENDING`, `VERIFIED`, `REVOKED`), **`consentGranted`** (`Boolean`), **`consentGrantedAt?`**, **`verifiedByUserId?`**, **`verifiedAt?`**, **`revokedAt?`**
- **`canViewProgress`**, **`canViewReleasedGrades`**, **`canViewCertificates`** (`Boolean`), **`notes?`**
- **Constraint & Indexes:** `@@unique([tenantId, guardianUserId, studentUserId])`, `@@index([tenantId, guardianUserId, status])`, `@@index([tenantId, studentUserId])`

### 2.20 `notifications` (Phase 5)
Tenant-scoped user notifications with idempotent deduplication and honest email delivery state.
- **`id`** (`String`, PK, UUID), **`tenantId`** (`String`), **`userId`** (`String`)
- **`type`** (`NotificationType`: `SYSTEM`, `ENROLLMENT`, `ASSESSMENT_GRADED`, `ASSIGNMENT_DUE`, `CERTIFICATE_ISSUED`, `GUARDIAN_LINK`, `ANNOUNCEMENT`)
- **`channel`** (`NotificationChannel`: `IN_APP`, `EMAIL`, `BOTH`), **`title`**, **`message`**, **`linkUrl?`**, **`dedupeKey?`**
- **`isRead`** (`Boolean`), **`readAt?`**, **`emailDeliveryStatus`** (`NotificationDeliveryStatus`: `NOT_APPLICABLE`, `PENDING`, `SENT`, `LOGGED_LOCAL`, `FAILED`), **`emailError?`**, **`createdAt`**
- **Constraint & Indexes:** `@@unique([tenantId, userId, dedupeKey])`, `@@index([tenantId, userId, isRead, createdAt])`, `@@index([tenantId, createdAt])`

### 2.21 `notification_preferences` (Phase 5)
Per-tenant user opt-in/opt-out settings (`inAppEnabled`, `emailEnabled`, `assessmentAlerts`, `certificateAlerts`).
- **Constraint:** `@@unique([tenantId, userId])`

### 2.22 `ai_conversations`, `ai_messages`, & `ai_usage_records` (Phase 5)
Tenant- and user-scoped AI Tutor chat sessions, messages, and quota/token telemetry.
- **`ai_conversations`**: `id`, `tenantId`, `userId`, `courseId?`, `lessonId?`, `title`, timestamps; `@@index([tenantId, userId, updatedAt])`, `@@index([tenantId, courseId])`
- **`ai_messages`**: `id`, `tenantId`, `conversationId`, `role` (`AiMessageRole`: `USER`, `ASSISTANT`, `SYSTEM`), `content`, `isUnconfiguredFallback`, `createdAt`; `@@index([tenantId, conversationId, createdAt])`
- **`ai_usage_records`**: `id`, `tenantId`, `userId`, `conversationId?`, `provider`, `model?`, `status` (`AiUsageStatus`: `COMPLETED`, `UNCONFIGURED`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, `ERROR`, `TIMEOUT`), `promptTokens?`, `completionTokens?`, `totalTokens?`, `latencyMs?`, `errorMessage?`, `createdAt`; `@@index([tenantId, userId, createdAt])`, `@@index([tenantId, createdAt])`


### 2.23 Phase 6 Extensions on `tenant_subscriptions`
Extends `tenant_subscriptions` for grace windows, cancellation tracking, provider references, and webhook ordering:
- **`gracePeriodEnd?`** (`DateTime?`) — End of `PAST_DUE` write-enabled grace window.
- **`canceledAt?`** (`DateTime?`), **`cancelAtPeriodEnd`** (`Boolean`, default `false`).
- **`provider?`** (`String?`, e.g., `"manual"`, `"mock"`), **`providerCustomerId?`** (`String?`), **`providerSubscriptionId?`** (`String?`).
- **`lastBillingEventAt?`** (`DateTime?`) — High-water mark preventing stale/out-of-order webhooks from overwriting newer subscription states.

### 2.24 `plan_entitlements` (Phase 6)
Normalized per-plan numeric limits (`limitValue`: `Int?`, `null` = unlimited) and boolean feature flags (`enabled`: `Boolean`).
- **`id`** (`String`, PK, UUID), **`planId`** (`String`, FK -> `plans.id`, `onDelete: Cascade`)
- **`key`** (`String`, e.g., `max_students`, `max_teachers`, `max_courses`, `max_video_assets`, `max_video_uploads_per_day`, `feature_ai_tutor`, `feature_coding_labs`)
- **`limitValue?`** (`Int?`), **`enabled`** (`Boolean`, default `true`), `createdAt`, `updatedAt`
- **Constraint & Indexes:** `@@unique([planId, key])`, `@@index([planId])`

### 2.25 `usage_records` (Phase 6)
Tenant-scoped metered usage buckets (e.g., `metric = "video_uploads"`, `periodKey = "YYYY-MM-DD"` UTC).
- **`id`** (`String`, PK, UUID), **`tenantId`** (`String`, FK -> `tenants.id`, `onDelete: Cascade`)
- **`metric`** (`String`), **`periodKey`** (`String`), **`quantity`** (`Int`, default `0`), `createdAt`, `updatedAt`
- **Constraint & Indexes:** `@@unique([tenantId, metric, periodKey])`, `@@index([tenantId])`

### 2.26 `billing_webhook_events` (Phase 6)
Idempotency and audit ledger for inbound billing provider webhooks. Intentionally not cascade-deleted with `tenants` so billing audit history survives organization removal.
- **`id`** (`String`, PK, UUID), **`provider`** (`String`), **`eventId`** (`String`), **`eventType`** (`String`), **`tenantId?`** (`String?`)
- **`payload`** (`Json`), **`status`** (`BillingEventStatus`: `RECEIVED`, `PROCESSED`, `IGNORED`, `FAILED`), **`error?`** (`String?`), **`receivedAt`**, **`processedAt?`**
- **Constraint & Indexes:** `@@unique([provider, eventId])`, `@@index([tenantId])`, `@@index([status])`

### 2.27 Subjects, Google Classroom-Style Classes, Multi-Teacher Assignments & Class Enrollments
- **`subjects` (`Subject`):**
  - `id` (UUID PK), `tenantId` (FK -> `tenants.id`, `onDelete: Cascade`), `gradeId?` (FK -> `grade_levels.id`, `onDelete: SetNull`), `name`, `code`, `description?`, `isActive`.
  - **Constraints & Indexes:** `@@unique([tenantId, code])`, `@@index([tenantId, gradeId])`.
- **`school_classes` (`SchoolClass`):**
  - `id` (UUID PK), `tenantId` (FK -> `tenants.id`, `onDelete: Cascade`), `gradeId` (FK -> `grade_levels.id`, `onDelete: Cascade`), `name`, `section?`, `classCode`, `academicYear?`, `description?`, `isActive`, `createdById` (FK -> `users.id`).
  - **Constraints & Indexes:** `@@unique([tenantId, classCode])`, `@@unique([tenantId, gradeId, name])`, `@@index([tenantId, gradeId])`.
- **`class_subject_teachers` (`ClassSubjectTeacher`):**
  - `id` (UUID PK), `tenantId` (FK -> `tenants.id`, `onDelete: Cascade`), `classId` (FK -> `school_classes.id`, `onDelete: Cascade`), `subjectId` (FK -> `subjects.id`, `onDelete: Cascade`), `teacherUserId` (FK -> `users.id`, `onDelete: Cascade`), `assignedById?` (FK -> `users.id`, `onDelete: SetNull`), `createdAt`.
  - **Constraints & Indexes:** `@@unique([tenantId, classId, subjectId, teacherUserId])` — allows **one or multiple `TEACHER` users per subject** within the same classroom while preventing duplicate assignments; `@@index([tenantId, teacherUserId])`, `@@index([tenantId, classId, subjectId])`.
- **`class_enrollments` (`ClassEnrollment`):**
  - `id` (UUID PK), `tenantId` (FK -> `tenants.id`, `onDelete: Cascade`), `classId` (FK -> `school_classes.id`, `onDelete: Cascade`), `studentUserId` (FK -> `users.id`, `onDelete: Cascade`), `enrolledById?` (FK -> `users.id`, `onDelete: SetNull`), `enrollmentMethod` (`"MANUAL"` | `"EMAIL_INVITE"`), `inviteEmailSentAt?`, `status` (`EnrollmentStatus`), `enrolledAt`, `updatedAt`.
  - **Constraints & Indexes:** `@@unique([tenantId, classId, studentUserId])`, `@@index([tenantId, studentUserId])`, `@@index([tenantId, classId])`.
- **`course_teachers` (`CourseTeacher`):**
  - `id` (UUID PK), `tenantId` (FK -> `tenants.id`, `onDelete: Cascade`), `courseId` (FK -> `courses.id`, `onDelete: Cascade`), `teacherUserId` (FK -> `users.id`, `onDelete: Cascade`), `assignedById?` (FK -> `users.id`, `onDelete: SetNull`), `createdAt`.
  - **Constraints & Indexes:** `@@unique([tenantId, courseId, teacherUserId])`, `@@index([tenantId, teacherUserId])`, `@@index([tenantId, courseId])` — links teachers directly to courses within or outside classrooms and governs scoped teacher visibility.
- **`courses` Classroom & Subject Foreign Keys:**
  - `Course` includes optional `classId` (FK -> `school_classes.id`, `onDelete: SetNull`) and `subjectId` (FK -> `subjects.id`, `onDelete: SetNull`) with `@@index([classId])` and `@@index([subjectId])`, linking curriculum courses directly to classroom sections and subjects for strict teacher and student scoping.
- **Six-Role Model (`User.isPlatformAdmin` + `TenantRole`):**
  - Platform Operator (`User.isPlatformAdmin = true`) is strictly separate from the 5 organization roles in `TenantRole` (`TENANT_OWNER`, `TENANT_ADMIN`, `TEACHER`, `STUDENT`, `PARENT_GUARDIAN`).
