---
name: postgres-prisma-data-modeling
description: Designs and maintains PostgreSQL schemas and Prisma models, migrations, constraints, indexes, transactions, and tenant-safe data access for the learning-platform SaaS.
---

# PostgreSQL + Prisma Data Modeling Skill

## Use this skill when
Designing tables and relationships, editing `schema.prisma`, writing migrations, creating queries, optimizing database access, or debugging PostgreSQL issues.

## Required workflow
1. Inspect `schema.prisma`, previous migrations, generated-client version, database conventions, and existing data before changing the schema.
2. Understand the domain and ownership for every entity. Document uncertain requirements instead of guessing.
3. Model relations, uniqueness, deletion behavior, and indexes before implementing routes that depend on them.
4. Create a migration using the repository's established Prisma workflow. Review generated SQL when practical.
5. Validate the schema, generate the client if needed, and run migration/integration tests that are available. Report what was actually run.

## Modeling standards
- PostgreSQL is the authoritative relational store for application metadata and learning progress.
- Use explicit foreign keys and appropriate `onDelete` behavior. Do not cascade-delete tenant data or learning history without a justified, documented policy.
- Use unique constraints for real invariants, such as one progress row per student/enrollment/lesson when that is the intended domain rule.
- Add indexes based on actual lookup, join, filtering, sorting, and reporting patterns. Avoid adding indexes without a reason.
- Use suitable data types: timestamps with timezone-aware semantics for instants, integer/bigint for counts as appropriate, decimals for exact money, and explicit enums or constrained strings for meaningful state machines.
- Store money as integer minor units or a well-defined decimal representation, with explicit currency. Never use floating point for money.
- Keep application records separate from large media objects. For Cloudflare Stream, store the provider UID and application-owned metadata; do not store video bytes in PostgreSQL.
- Use explicit lifecycle states and prevent invalid state transitions in service logic and, where practical, database constraints.
- Avoid storing duplicate derived values unless they are needed for performance and have a reliable synchronization strategy.
- Do not create a table solely because it appears in an initial brainstorm. Normalize where useful and document deliberate denormalization.
- Keep migration history immutable. Do not edit an already-applied migration to change the past; create a new migration.
- Never run destructive reset commands against a database with user data. Before destructive migrations, inspect the target environment and require explicit authorization and backups.
- Avoid using Prisma `db push` as a substitute for production migration discipline.

## Tenant isolation in data access
- Every tenant-owned record must have a clear tenant ownership path; use direct `tenantId` fields where they materially improve safe filtering and indexing.
- Scope reads, updates, and deletes using authenticated tenant context and record identity together.
- Never assume a user-supplied `tenantId` is authorized.
- Use composite uniqueness/foreign-key patterns where useful to prevent cross-tenant associations, such as linking a lesson to a course in another tenant.
- Consider PostgreSQL Row-Level Security only if connection/session context, transactions, pooling, migrations, and policies can be implemented and tested correctly. Do not enable incomplete RLS policies.

## Transactions and reliability
- Use transactions for operations that must update multiple related rows atomically.
- Handle unique-constraint and foreign-key errors intentionally.
- Use pagination for list endpoints and avoid unbounded result sets.
- Watch for N+1 queries and use selective includes/selects.
- Never log connection strings, credentials, or sensitive row contents.

## Database verification checklist
- schema validation succeeds
- migration applies on a clean test database
- foreign keys and uniqueness rules match the domain
- tenant boundary tests pass
- destructive behavior is reviewed
- query performance has appropriate pagination and indexes
