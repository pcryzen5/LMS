# LearnSphere — Multi-Tenant Educational SaaS Platform

A production-oriented, multi-tenant educational SaaS LMS built with React, Vite, TypeScript, Node.js, Express, PostgreSQL, and Prisma.

---

## 1. Architecture & Technology Stack

- **Frontend:** React 18, Vite 6, TypeScript, Tailwind CSS, Lucide Icons, `pdfjs-dist`, `mammoth` + `DOMPurify` (lazy `.docx` preview), Pyodide WebAssembly (lazy browser Python worker).
- **Backend:** Node.js, Express.js, TypeScript, Helmet, Compression (`gzip`/`deflate`), Cookie-Parser, Zod v4, `bcryptjs` (`cost 12`).
- **Database & ORM:** PostgreSQL (remote **Neon** in the current dev setup; `postgres:16-alpine` in `docker-compose.prod.example.yml`), Prisma ORM (`5.22.0`).
- **Video & Media:**
  - **External video links** (`YouTube`, `Google Drive`, `Vimeo`, `Loom`, direct `.mp4`/`.webm`, or any `http://`/`https://` video link) supported today with no extra storage cost.
  - **Cloudflare Stream** adapter is wired behind env vars (`MockStreamProvider` fallback until live credentials and upload UI are configured).
  - **Lesson documents & assignment attachments:** Private local storage (`backend/.private_storage/`) via `LocalPrivateStorageProvider` (recommended to swap to Cloudflare R2 / S3 on a low-storage VPS).
- **Architecture:** Modular monolith with strict tenant isolation, server-managed PostgreSQL sessions, REST API under `/api/v1`, route-level frontend code splitting (`React.lazy` + `manualChunks`), and batched database queries.

---

## 2. Prerequisites

- **Node.js:** v20+ *(current local environment: `v24.11.1`)*
- **npm:** v10+
- **PostgreSQL:** v15+ (local, Docker, or remote Neon PostgreSQL)
- **Git**

---

## 3. Getting Started

### 1. Clone & Install Dependencies
```bash
git clone <repository-url>
cd learning-platform
npm install
```

### 2. Environment Configuration
Copy `.env.example` to `.env` (and/or `backend/.env`):
```bash
cp .env.example .env
cp .env.example backend/.env
```
Update `DATABASE_URL` with your PostgreSQL connection string (local or Neon pooled URL; `DATABASE_URL_UNPOOLED` is auto-derived if omitted) and set a strong `SESSION_SECRET` (>= 32 characters).

### 3. Database Migrations & Optional Dev Seed
```bash
# Apply committed Prisma migrations
npm run prisma:migrate

# Optional (LOCAL DEV/DEMO ONLY — do NOT run in production!)
npm run seed
```

### 4. Run Development Servers
Starts both backend and frontend concurrently via `concurrently`:
```bash
npm run dev
```
- **Backend API:** `http://localhost:5000/api/v1`
- **Frontend SPA:** `http://localhost:5173` (proxies `/api` to port `5000`)

*(Or run separately: `npm run dev:backend` and `npm run dev:frontend`.)*

---

## 4. Testing & Build Commands

```bash
# Build backend (tsc) and frontend (tsc + vite build with code splitting)
npm run build

# Individual workspace builds
npm run build:backend
npm run build:frontend

# Run backend Vitest integration suite (against configured PostgreSQL)
npm test

# Run tests with coverage
npm run test:coverage
```

---

## 5. Multi-Tenancy, Security & Six-Role Model

- **Tenant Isolation:** Tenant context is derived from the server-managed PostgreSQL session (`lp_sid` `HttpOnly` cookie, `Secure` in production) and active `tenant_memberships`. Cross-tenant requests are rejected with `403 Forbidden`.
- **Password & Token Security:** Passwords are one-way hashed with **`bcrypt` (`bcryptjs`, cost `12`)**. Session, reset, and verification tokens are stored as `SHA-256` hashes.
- **Six Roles (1 Platform + 5 Organization):**
  - **`isPlatformAdmin` (Platform Admin):** Global operator — creates organizations (`/tenants/create`), suspends/activates tenants (`/platform`), and manages plans/subscriptions (`/platform/billing`).
  - **`TENANT_OWNER`:** Organization owner — creates `TENANT_ADMIN`, `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN`.
  - **`TENANT_ADMIN`:** School administrator — manages grades (1–10), subjects, classrooms, courses, teacher/student assignments, and creates `TEACHER`/`STUDENT`/`PARENT_GUARDIAN`.
  - **`TEACHER`:** Strictly scoped to assigned classes, subjects, courses, students, grading queues, and issued certificates.
  - **`STUDENT`:** Segregated by Class (1–10) & Division (A–Z); sees only enrolled courses matching their grade.
  - **`PARENT_GUARDIAN`:** Verified, consented read-only access to linked student summaries via the Guardian Portal.
- **Audit Logging:** Security-relevant events (auth, tenant changes, course/lesson/question edits, uploads, certificate issuance/revocation) are logged to PostgreSQL with request IDs and redacted logging.

---

## 6. Key Implemented Capabilities

- **Course, Section & Lesson Authoring (`/courses/:courseId`):** Full create, edit, and delete UI for courses, sections, and lessons (with role/grade scoping and delete confirmations).
- **Document Upload & Preview (`DOCUMENT` lessons):** Private upload (`.pdf`, `.doc`, `.docx`, `.ppt`, `.pptx`, `.xls`, `.xlsx`, `.txt`, `.png`, `.jpg`, `.jpeg`, max 5 MB) with extension + magic-byte checks; inline preview for **PDF**, **`.docx`** (`mammoth` + `DOMPurify`), **images**, and **`.txt`**; safe download (`attachment` + `nosniff`) for legacy `.doc`, PPT, and Excel files.
- **Video Links (`VIDEO` lessons):** Embeds YouTube (`youtube-nocookie.com`), Google Drive (`/preview`), Vimeo, Loom, and direct `.mp4`/`.webm`/etc. URLs, or opens any valid `http://`/`https://` video link externally.
- **Assessments & Labs (`/assessments`):**
  - Quizzes with server-side grading, hidden answer keys, **visible existing questions list**, and **edit/delete controls** (`/quizzes/:quizId`).
  - Practical assignments with private attachment uploads and teacher grading.
  - Coding Labs with multi-line exercise descriptions and an **in-browser Python practice sandbox (Pyodide WebAssembly in an isolated Web Worker with 8s timeout and 32 KB output cap)**. Server-side code execution remains disabled (`CODE_EXECUTION_ENABLED=false`).
- **Certificates (`/certificates` & `/teacher`):** Server-verified completion & issuance, public non-PII verification, and **scoped earned certificate counts** on the Teacher Portal and Certificates page.
- **Class 5 Interactive Studio (`/class5/:courseId`):** Optional demo experience backed by `media _content_5/` (~1.54 MB local fallback or GitHub Raw via `CLASS5_MEDIA_GITHUB_BASE_URL`).
- **Performance Optimizations:** Route-level `React.lazy()` + `Suspense` and Vite `manualChunks` (main app chunk reduced from `2,133.81 kB` → `249.51 kB`; `pdfjs`, `mammoth`, and `dompurify` load lazily), Express `compression` middleware + Nginx `gzip` rules, and batched DB queries across bulk enrollment, announcements, guardian links, and Class 5 media discovery.

---

## 7. Documentation

- [hosting guide.md](hosting%20guide.md) — Complete single Ubuntu VPS self-hosting guide (Docker Compose + PostgreSQL + Caddy HTTPS + backups).
- [docs/agent-handover.md](docs/agent-handover.md) — Agent/developer handover and seeded demo accounts (dev only).
- [docs/architecture.md](docs/architecture.md) — System boundaries and component interactions.
- [docs/data-model.md](docs/data-model.md) — Entity relationships, keys, and constraints.
- [docs/api-contracts.md](docs/api-contracts.md) — REST endpoints and contracts.
- [docs/security.md](docs/security.md) — Multi-tenant RBAC, teacher scoping, and security controls.
- [docs/billing-integration.md](docs/billing-integration.md) — Provider-neutral SaaS plans, entitlements, read-only enforcement, and webhooks.
- [docs/operations-and-recovery.md](docs/operations-and-recovery.md) — Readiness probes, metrics, Docker templates, and backup/restore runbooks.
- [docs/load-testing.md](docs/load-testing.md) & [docs/scalability-and-capacity.md](docs/scalability-and-capacity.md) — Grafana k6 scripts and scalability roadmap.
- [docs/known-limitations.md](docs/known-limitations.md) — Feature status matrix and unconfigured external provider boundaries.

---

## 8. Delivery Status

- **Phase 1 — Foundation, Auth, Tenancy:** `TESTED` (prior integration suites; `tenantController.createTenant` transaction timeout fix build-verified).
- **Phase 2 — Courses, Documents & Video:** `IMPLEMENTED` (course/section/lesson CRUD, document upload & PDF/DOCX preview, and external video links build-verified; **Cloudflare Stream** direct upload UI and live credentials remain unconfigured — uses `MockStreamProvider`).
- **Phase 3 — Learner Experience & Progress:** `TESTED` (enrollment, progress checkpoints, grade/class/division gating).
- **Phase 4 — Assessments, Coding Labs & Certificates:** `IMPLEMENTED` (quiz question edit/delete, coding lab textarea, Pyodide browser Python practice sandbox, and scoped certificate counts build-verified; **server-side code execution** remains `BLOCKED` until an isolated sandbox runner is configured).
- **Phase 5 — Portals, Analytics, Notifications & AI:** `IMPLEMENTED` (batched announcements and guardian link aggregates build-verified; **AI Tutor** initialized with Neon AI Gateway `gpt-5-mini` but `BLOCKED` by `paid_plan_required` billing).
- **Phase 6 — Billing, Entitlements, Hardening & Performance:** `IMPLEMENTED` (plans/entitlements/read-only enforcement tested; frontend code splitting, Express/Nginx gzip, and N+1 batching build-verified + read-only Neon benchmarks run; **live payment gateway** remains `BLOCKED` — `BILLING_PROVIDER=unconfigured`).
