# Agent Handover & Development Context

See [docs/agent-handover.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/docs/agent-handover.md) and [AGENTS.md](file:///c:/Users/nawab/OneDrive/Desktop/learning-platform/AGENTS.md) for the full project context.

## Summary of Active Multi-Tenant School Model

1. **Six Roles (1 Platform + 5 Organization Roles):**
   - **Platform Admin (`User.isPlatformAdmin`):** Creates organizations (`POST /api/v1/tenants` & `/tenants/create`) and assigns them directly to a `TENANT_OWNER` (new or existing user). Never listed as an organization membership role.
   - **`TENANT_OWNER`:** Creates `TENANT_ADMIN`, `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN` (with Class 1–10 & Division A–Z segregation for students).
   - **`TENANT_ADMIN`:** Creates `TEACHER`, `STUDENT` (with required Class 1–10 & Division A–Z selection), and `PARENT_GUARDIAN` (never `TENANT_OWNER` or `TENANT_ADMIN`), manages Grades (1–10), Subjects (5 core subjects + custom), Classrooms & Courses/Subjects, assigns **Teachers (`CourseTeacher` / `ClassSubjectTeacher`)** and **Students** (with Class 1–10 + Division A–Z filters and **Select All** bulk enrollment), and enrolls students manually or via class-joining email.
   - **`TEACHER`:** Cannot create users (`403`). Visibility (`classes`, `students`, `courses`, `gradingQueue`, `studentProgress`) is strictly scoped to assigned classes, subjects, and courses (`403 Forbidden` outside assigned scope).
   - **`STUDENT`:** Cannot create users (`403`). Segregated by `classNumber` (1–10) and `division` (A–Z); **Courses** shows strictly only courses/classrooms the student has joined/been enrolled in (`403 Forbidden` on unassigned courses).
   - **`PARENT_GUARDIAN`:** Cannot create users (`403`). Consented, verified read-only access to linked student summaries via the Guardian Portal.

2. **Essential Verification Commands:**
   - `npm run seed` — Idempotently seeds `admin@gmail.com` (`Admin1234!`) and Greenwood International School demo accounts, Grades 1–10, 5 subjects, classes, co-teachers, and enrolled students.
   - `npm run build` — Compiles backend and frontend TypeScript bundles.
   - `npm test` — Runs all Vitest PostgreSQL integration suites.
