---
name: express-api-security
description: Designs, implements, and reviews secure Node.js + Express REST APIs, including validation, authentication, authorization, errors, rate limits, and integration boundaries.
---

# Express API Security Skill

## Use this skill when
Creating or changing Express routes, middleware, controllers, services, authentication, authorization, API schemas, uploads, webhooks, or provider integrations.

## Required workflow
1. Inspect the existing Express app, route registration, middleware ordering, validation library, auth/session design, database layer, and error handling before changing files.
2. Follow the architecture already established in this repository unless there is a concrete defect. Do not create duplicate middleware or competing API conventions.
3. Define the route contract, required permission, input validation, data access, failure cases, and tests before implementation.
4. Implement the smallest safe change, then run relevant tests and checks. Never claim tests passed unless they were run and their output was inspected.

## Security requirements
- Validate route parameters, query parameters, headers, and request bodies with the repository's validation approach. Reject malformed data with stable error codes.
- Authenticate before accessing protected resources and authorize every operation on the server.
- Prevent broken object-level authorization (IDOR): verify the authenticated principal has access to the specific record and its tenant. Knowing an ID is never proof of access.
- Apply least privilege and deny by default for protected routes. Do not treat hidden frontend controls as authorization.
- Use parameterized database operations through the ORM; never concatenate untrusted input into SQL.
- Use centralized error handling. Public errors must not expose stack traces, SQL, secrets, filesystem paths, tokens, or internal provider payloads.
- Apply appropriate rate limits to authentication, password recovery, upload URL issuance, expensive reporting, AI, and other abuse-prone endpoints.
- Enforce request size limits and safe content-type policies.
- Configure CORS narrowly for known frontend origins. Do not use permissive wildcard CORS with credentialed requests.
- If cookies authenticate requests, review CSRF controls, SameSite, HttpOnly, Secure-in-production, session expiry, and revocation behavior.
- Store password hashes using an appropriate modern password-hashing library. Never log or store plaintext passwords.
- Keep secrets in server-side environment configuration or a secret manager. Never hard-code secrets or expose them in frontend bundles.
- Use transactions where multi-step changes must be atomic; rely on database constraints for invariants as well as application validation.
- Make sensitive/retryable operations idempotent where possible.
- Log security-relevant events without logging passwords, complete tokens, signing keys, or unnecessary student data.

## External services and webhooks
- Consult current official provider documentation before choosing endpoints, headers, signature algorithms, request fields, or response fields.
- Verify webhook signatures against the exact raw request body if required by the provider. Check timestamp/replay protections when documented and process duplicate events idempotently.
- Do not trust a frontend redirect or client-provided status as proof of a provider-side event.
- Use timeouts, bounded retries, and sanitized errors for external calls. Never create infinite retry loops.
- If credentials are absent, build only the safe interface/configuration path and report the integration as unconfigured. Do not fabricate success.

## API contract
- Keep endpoints versioned as the repository specifies (currently `/api/v1`).
- Use consistent status codes, response envelopes, and error codes based on existing project conventions.
- Do not invent endpoints or fields: verify from route implementation, schemas, tests, or official docs.
- Update API documentation and tests with contract changes.

## Security verification checklist
- unauthenticated access is rejected where required
- roles and object ownership are checked server-side
- tenant A cannot read or change tenant B data
- invalid input and oversized payloads are rejected
- secrets and internal details are not exposed in errors/logs
- duplicate requests/webhook deliveries are safe
- tests exercise denial paths as well as success paths
