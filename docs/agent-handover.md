# Agent Handover & Development Context

This document is the **single source of truth** for any AI agent or developer continuing the development of LearnSphere. When starting or resuming work in this repository, read this document along with [AGENTS.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/AGENTS.md).

---

## 1. Quick Project Summary

- **Product:** Multi-tenant educational SaaS platform for schools, academies, teachers, students, and guardians.
- **Current Phase:** **Phase 6 Complete + Multi-Tenant 6-Role Classroom/Subject Model** (All Phases 1–6 and Google Classroom-style Grades 1–10, 5 Subjects, multi-teacher subject assignments, and manual/email class enrollments implemented and verified against PostgreSQL).
- **Tech Stack:**
  - **Frontend:** React 18, Vite, TypeScript, Tailwind CSS, Lucide Icons.
  - **Backend:** Node.js, Express.js, TypeScript (REST API under `/api/v1`).
  - **Database & ORM:** PostgreSQL, Prisma ORM.
  - **Video (Phase 2+):** Cloudflare Stream (`MockStreamProvider` fallback when credentials are unset).
  - **Queues / Sandbox (Phase 4):** BullMQ + PostgreSQL transactional outbox (`outbox_jobs`) with local fallback when Redis is absent; coding sandbox disabled by default (`CODE_EXECUTION_ENABLED=false`).

---

## 2. Essential Commands

| Action | Command | Notes |
| :--- | :--- | :--- |
| **Run Entire App** | `npm run dev` | Runs backend (port 5000) & frontend (port 5173) concurrently. |
| **Run Backend Only** | `npm run dev:backend` | Port 5000. |
| **Run Frontend Only** | `npm run dev:frontend` | Port 5173 (auto-proxies `/api` to 5000). |
| **Run All Tests** | `npm test` | Vitest integration tests against PostgreSQL. |
| **Run Prisma Migrations**| `npm run prisma:migrate` | Applies schema changes safely. |
| **Seed Database** | `npm run seed` | Idempotently (`upsert`) populates Platform Admin + demo school. |
| **Production Build** | `npm run build` | Compiles both backend and frontend TypeScript. |

---

## 3. Six-Role Model & Seeded Accounts (`npm run seed`)

The seed script at [backend/prisma/seed.ts](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/backend/prisma/seed.ts) uses idempotent `upsert` calls to configure the platform operator and **Greenwood International School (Demo)** (`slug: greenwood-international`) with Grades 1–10, 5 subjects (`MATH`, `SCI`, `ENG`, `SST`, `CS-IT`), classrooms (`Grade 5 - Section A`, `Grade 5 - Section B`, `Grade 8 - Section A`), co-teachers & `CourseTeacher` links, per-course student enrollments, and Class (1–10) + Division (A–Z) segregated students:

| Scope | Role | Email | Password | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Platform** | `isPlatformAdmin` | `admin@gmail.com` | `Admin1234!` | Creates schools & assigns `TENANT_OWNER`; manages platform plans/billing. |
| **Organization** | `TENANT_OWNER` | `owner@greenwood.edu` | `Owner1234!` | Can create `TENANT_ADMIN`, `TEACHER`, `STUDENT`, `PARENT_GUARDIAN`. |
| **Organization** | `TENANT_ADMIN` | `schooladmin@greenwood.edu` | `SchoolAdmin1234!` | Creates `TEACHER`, `STUDENT` (Class 1–10 + Division A–Z), `PARENT_GUARDIAN` (never Owner/Admin), classes, courses/subjects, and bulk enrollments. |
| **Organization** | `TEACHER` | `math.lead@greenwood.edu` | `Teacher1234!` | Assigned to Grade 5A Math/Science and Grade 5B Science; blocked (`403`) from Grade 8A & user creation. |
| **Organization** | `TEACHER` | `math.coteacher@greenwood.edu` | `Teacher1234!` | Co-teaches Grade 5A Math + Computer/IT, and Grade 8A Math. |
| **Organization** | `TEACHER` | `humanities.teacher@greenwood.edu` | `Teacher1234!` | Assigned to Grade 5A English & Social Studies. |
| **Organization** | `STUDENT` | `aarav.g5@greenwood.edu` | `Student1234!` | Class 5 • Division A (`Grade 5 - Section A`: Math, CS, English). |
| **Organization** | `STUDENT` | `diya.g5@greenwood.edu` | `Student1234!` | Class 5 • Division A (`Grade 5 - Section A`: Math, CS; not English). |
| **Organization** | `STUDENT` | `meera.g5a@greenwood.edu` | `Student1234!` | Class 5 • Division A (`Grade 5 - Section A`: Math only). |
| **Organization** | `STUDENT` | `kabir.g5b@greenwood.edu` | `Student1234!` | Class 5 • Division B (`Grade 5 - Section B`: Science only; `isha.g5b@greenwood.edu` also in 5B). |
| **Organization** | `STUDENT` | `rohan.g8@greenwood.edu` | `Student1234!` | Class 8 • Division A (`Grade 8 - Section A`: Math; `ananya.g8a@greenwood.edu` also in 8A). |
| **Organization** | `PARENT_GUARDIAN` | `parent.patel@greenwood.edu` | `Parent1234!` | Consented & verified guardian linked to Aarav Patel. |

---

## 4. Key Architectural & Security Invariants

1. **Session-Derived Tenant Isolation (`403 Forbidden`):**
   - Tenant context is derived from the authenticated PostgreSQL session (`lp_sid`) and active `tenant_memberships`. Any mismatched `tenantId` in URL params, `X-Tenant-Id`, query params, or body returns `403 Forbidden`.
2. **Strict Six-Role Boundaries:**
   - `isPlatformAdmin` is platform-level only and never appears in organization role dropdowns.
   - `TENANT_OWNER` creates `TENANT_ADMIN`, `TEACHER`, `STUDENT`, `PARENT_GUARDIAN`.
   - `TENANT_ADMIN` creates `TEACHER`, `STUDENT`, `PARENT_GUARDIAN` (never `TENANT_OWNER` or `TENANT_ADMIN`), creates classes/subjects, assigns one or multiple `TEACHER`s per subject, and enrolls students manually or via class-joining email.
   - `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN` **cannot** create any users (`403 Forbidden`).
3. **Teacher Classroom & Subject Visibility Scoping:**
   - Enforced centrally via [backend/src/services/teacherScopeService.ts](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/backend/src/services/teacherScopeService.ts). Teachers only see classes, courses, students, grading queues, and student progress assigned to their `(classId, subjectId)` pairs (`403 Forbidden` outside scope).
4. **Safe Email Delivery Logging:**
   - `ConsoleEmailAdapter` logs delivery metadata via the redacting logger without exposing temporary passwords, tokens, or PII in stdout logs; `TestEmailAdapter` records full messages in memory for Vitest assertions.

---

## 5. Documentation Map

- [docs/architecture.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docs/architecture.md) — System boundaries, session lifecycle, and middleware structure.
- [docs/data-model.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docs/data-model.md) — ER diagrams, schema specifications, and constraints.
- [docs/api-contracts.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docs/api-contracts.md) — Implemented endpoints, payloads, and responses.
- [docs/security.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docs/security.md) — Multi-tenant RBAC, teacher scoping, and OWASP controls.
- [docs/billing-integration.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docs/billing-integration.md) — Provider-neutral plans, entitlements, grace/read-only rules, and webhook idempotency.
- [docs/operations-and-recovery.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docs/operations-and-recovery.md) — Health/readiness probes, metrics, OTel hooks, Docker assets, and backup/restore runbooks.
- [docs/known-limitations.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docs/known-limitations.md) — Unconfigured external provider boundaries.
