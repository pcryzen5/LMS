---
name: saas-multitenancy-rbac
description: Implements and reviews multi-tenant SaaS boundaries, organization membership, RBAC/permissions, invitations, tenant-aware queries, and role-specific educational workflows.
---

# SaaS Multi-Tenancy and RBAC Skill

## Use this skill when
Changing tenants, organizations, members, invitations, roles, permissions, course ownership, enrollment access, teacher/student/guardian access, platform administration, or tenant-level quotas.

## Core security model
The platform is a multi-tenant educational SaaS. Default roles are `PLATFORM_ADMIN`, `TENANT_OWNER`, `TENANT_ADMIN`, `TEACHER`, `STUDENT`, and `PARENT_GUARDIAN`, unless the repository documents an authorized change.

- The user identity is not the same thing as a tenant membership.
- Platform-wide authority is not the same thing as tenant administration.
- A tenant ID from a URL, query, body, local storage, or client state is untrusted until validated against the authenticated principal's active membership and permissions.
- Deny by default when permission is missing or ambiguous.
- Frontend hiding is for usability only. Every protected API operation must enforce permission on the backend.

## Required authorization sequence
For each protected operation:
1. Authenticate the request.
2. Resolve the active tenant using trusted session/auth context and validated membership.
3. Check that the principal's membership is active.
4. Check the action-level permission or role policy.
5. Load the target resource using tenant scope as part of the query when applicable.
6. Check relationship-specific rules (for example, teacher assigned to course, student enrolled in course, guardian linked to student).
7. Perform the operation and record an audit event for sensitive changes.

Do not load a global object by ID and assume its tenant ownership later if the query can be tenant-scoped safely.

## Education-specific rules
- Teachers may access only their assigned or otherwise explicitly authorized courses and learners.
- Students may access only published content permitted by tenant policy and their enrollment/subscription entitlement.
- Guardians may see only approved fields for explicitly verified linked students.
- Tenant admins may administer their tenant, not other tenants.
- Platform admins use a separate, audited path for platform operations. Avoid broad access to student content by default.
- Subscription status and plan entitlements must be checked server-side for gated capabilities.
- Course completion, quiz grades, certificate issuance, and payment status must be derived or verified by server-controlled state, never trusted directly from the frontend.

## Data model and isolation
- Give tenant-owned records a clear ownership path and use direct `tenantId` where useful for robust query filtering.
- Add constraints that prevent invalid cross-tenant relationships when practical.
- Invitations must be scoped to a tenant, expire, and be single-use.
- Make membership changes and invitation acceptance transactional where needed.
- Ensure uniqueness constraints match the business meaning, including handling archived/deleted rows deliberately.
- Avoid tenant identifiers in public errors when that could reveal another organization's existence.

## Testing requirements
For each new tenant-scoped feature, test at minimum:
- unauthenticated caller
- authenticated user with no tenant membership
- user from a different tenant
- user in the correct tenant with insufficient permission
- authorized role/member
- inactive/suspended membership
- guessed or substituted resource IDs
- relationship-specific restriction (teacher assignment, student enrollment, guardian link)

Never report isolation as verified unless these tests or equivalent checks were actually executed.
