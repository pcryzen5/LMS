# System Architecture — Learning Platform SaaS

## 1. Overview
The platform is designed as a modular monolith multi-tenant educational SaaS inspired by modern coding and digital learning platforms. It provides strict tenant isolation, role-based access control, PostgreSQL-backed state, and an API-first backend architecture serving a responsive React Single Page Application (SPA).

## 2. Technology Stack
- **Frontend:** React 18, Vite, TypeScript, Tailwind CSS, Lucide Icons, React Router DOM.
- **Backend:** Node.js, Express.js, TypeScript, Helmet, Cookie-Parser, Zod, bcryptjs.
- **Database:** PostgreSQL (v18 locally), Prisma ORM.
- **Authentication:** Server-managed sessions stored in PostgreSQL, secured with HttpOnly, SameSite cookies and cryptographic tokens.
- **Video Infrastructure (Phase 2+):** Cloudflare Stream for hosting, transcoding, direct upload, and private signed playback. PostgreSQL stores course relationships and video metadata.
- **Class 5 Interactive Studio (`/api/v1/class5`):** Authenticated, tenant/grade/enrollment-scoped delivery of the Class 5 PDF textbook and local video lectures from `media _content_5` (supporting HTTP `Range` streaming and graceful `COMING_SOON` slots), paired with PostgreSQL `learner_gamification` and `textbook_reading_progress`.
- **API Convention:** Versioned REST under `/api/v1`.

## 3. High-Level Architecture Diagram

```mermaid
flowchart TD
    Client["Browser (React + Vite Client)"]
    
    subgraph ExpressApp ["Node.js + Express Modular Monolith (/api/v1)"]
        direction TB
        MW["Security & Session Middleware<br/>(Helmet, Cookies, RateLimit, CSRF)"]
        AuthRouter["/auth — Auth & Sessions"]
        TenantRouter["/tenants — Tenant Management & Onboarding"]
        UserRouter["/users — Profile & Security"]
        AuditRouter["/audit — Audit Logs"]
        
        MW --> AuthRouter
        MW --> TenantRouter
        MW --> UserRouter
        MW --> AuditRouter
        
        AuthService["Auth Service (Password Hashing, Tokens)"]
        TenantService["Tenant Service (Isolation, Memberships)"]
        EmailAdapter["Email Adapter (Console/Test Logger)"]
        
        AuthRouter --> AuthService
        TenantRouter --> TenantService
        AuthService --> EmailAdapter
    end

    subgraph Storage ["PostgreSQL (Authoritative Database)"]
        UsersTbl[("users")]
        SessionsTbl[("sessions")]
        TenantsTbl[("tenants")]
        MembershipsTbl[("tenant_memberships")]
        TokensTbl[("tokens")]
        AuditTbl[("audit_events")]
    end

    Client -->|HTTP/HTTPS REST + HttpOnly Cookie| MW
    AuthService --> UsersTbl
    AuthService --> SessionsTbl
    AuthService --> TokensTbl
    TenantService --> TenantsTbl
    TenantService --> MembershipsTbl
    TenantService --> AuditTbl
```

## 4. Architectural Boundaries and Tenancy Model
1. **Tenant Context:**
   - Every tenant represents an isolated educational organization (school, academy, instructor).
   - Tenant context is **never** accepted blindly from client request bodies or query parameters.
   - The user's active tenant is resolved from the server-managed session (`activeTenantId`) after verifying active membership in `tenant_memberships`.
2. **Platform Admin vs. Tenant Admin:**
   - Platform administration (`isPlatformAdmin` flag on the `User` record) is strictly partitioned from organization administration (`TENANT_OWNER` / `TENANT_ADMIN` in `TenantMembership`).
3. **Session Management:**
   - Sessions are persisted in PostgreSQL (`sessions` table).
   - Only a cryptographic session token hash is stored in the database.
   - The raw session token is transmitted solely via an `HttpOnly`, `SameSite=Lax`, and `Secure` (in production) cookie.
   - Revocation deletes or expires the database session record immediately.

## 5. Directory Structure
```
learning-platform/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── migrations/
│   ├── src/
│   │   ├── config/          # Environment & startup validation (Zod)
│   │   ├── middleware/      # Auth, tenancy, error, rate-limiting
│   │   ├── modules/         # Feature modules (auth, tenants, users, audit)
│   │   ├── services/        # Business logic & database operations
│   │   ├── integrations/    # Email adapters, external provider interfaces
│   │   ├── utils/           # Cryptography, response helpers, logger
│   │   ├── app.ts           # Express application configuration
│   │   └── server.ts        # HTTP server lifecycle
│   └── tests/               # Unit, integration, and security tests
├── frontend/
│   ├── src/
│   │   ├── app/             # Application entry, router, providers
│   │   ├── components/      # Design system UI components
│   │   ├── features/        # Auth, tenants, profile components
│   │   ├── layouts/         # Public, dashboard, and settings layouts
│   │   ├── pages/           # Route views
│   │   ├── services/        # Typed API client
│   │   └── types/           # Shared UI and API types
├── docs/                    # Architecture, security, data model, API docs
├── .agents/skills/          # Workspace UI/Web Designer and engineering skills
├── .env.example
├── .gitignore
└── README.md
```

## 6. Frontend Design Tokens & Liquid Glass System
The frontend uses a single-source-of-truth Green-Blue Liquid Glass design system across all public, auth, learner, teacher, guardian, admin, and Class 5 Studio views:

- **Universal Design Tokens (`frontend/src/styles/tokens.css`)**:
  - `:root` CSS custom properties and space-separated RGB channels for Oceanic Blue (`--color-brand-blue-*`), Botanical Emerald Green (`--color-brand-green-*`), Aqua Bridge Teal (`--color-brand-teal-*`), cool oceanic ink (`--color-ink-*`), canvas surfaces, semantic status tokens, Liquid Glass material tokens (`--glass-*`), gradients (`--gradient-brand`, `--gradient-hero`), elevation shadows (`--shadow-glass*`), radii, typography (`Plus Jakarta Sans`, `Inter`, `JetBrains Mono`), and motion timing.
  - Bridged directly into `frontend/tailwind.config.js` via `rgb(var(--rgb-*) / <alpha-value>)` so Tailwind utility classes and opacity modifiers resolve from the universal tokens.
- **Liquid Glass Elevation Model (`frontend/src/styles/liquid-glass.css`)**:
  - **Tier 0 (`.glass-canvas`)**: Ambient multi-point green-blue radial backdrop on `PublicLayout` and `DashboardLayout`.
  - **Tier 1 (`.glass-surface`, `.glass-surface-interactive`)**: Frosted translucent content cards with directional sheen, hairline tinted border, and top specular highlight.
  - **Tier 2 (`.glass-elevated`)**: Higher-opacity frosted navigation sidebars, sticky headers, dropdowns, modals, and toasts.
  - **Tier 3 (`.glass-control`, `.glass-pill`, `.glass-hero`)**: Frosted inputs, selects, glass buttons, and luminous green-blue hero banners.
  - **Accessibility & Compatibility Fallbacks**: Includes `@supports not (backdrop-filter: blur(1px))`, `@media (prefers-reduced-transparency: reduce)`, and `@media (prefers-reduced-motion: reduce)` fallbacks.
- **Workspace UI / Web Designer Skills (`.agents/skills/`)**:
  - `ui-design-system-tokens` — Universal token governance, Tailwind bridging, WCAG AA contrast, and anti-drift audits.
  - `liquid-glass-web-design` — Layered translucency, specular borders, GPU-safe blur placement, and reduced-transparency fallbacks.
  - `modern-web-ui-craft` — Display/body/mono typographic hierarchy, spatial rhythm, stateful UI completeness, and non-destructive refactoring.
