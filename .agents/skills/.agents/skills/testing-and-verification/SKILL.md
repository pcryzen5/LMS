---
name: testing-and-verification
description: Plans and runs meaningful tests, validates builds and migrations, reviews diffs, and reports verified facts without fabricating results for the learning-platform SaaS.
---

# Testing and Verification Skill

## Use this skill when
Adding a feature, fixing a bug, changing schemas or API contracts, reviewing a change, preparing a phase report, or claiming that implementation is complete.

## Verification rules
- Never claim a command was run unless it was actually run.
- Never claim a test passed unless its result was observed.
- Distinguish implemented, tested, mocked, manually reviewed, blocked, and unverified.
- Do not infer successful execution from code inspection alone.
- If a command fails, preserve the meaningful error and report the failure; do not hide it by suppressing output or changing the test to make it pass without explaining why.
- Do not weaken tests, disable linting, remove type checks, or skip security assertions merely to get a green build.
- Before running commands that may alter data, inspect what they do and which environment they target.
- Never run destructive database reset, cleanup, deployment, or deletion operations without explicit authorization and an understood target.

## Suggested verification order
Adapt this to scripts that actually exist in `package.json` and the repository:
1. Inspect Git status and the diff.
2. Run formatting/lint checks where configured.
3. Run TypeScript type checks.
4. Run focused unit tests for changed logic.
5. Run API/database integration tests.
6. Run tenant-isolation and authorization tests for protected features.
7. Validate Prisma schema and migration behavior if changed.
8. Run the production build.
9. Run browser end-to-end tests when configured and useful.
10. Review logs/output and list unresolved errors.

Do not assume command names. Inspect `package.json`, scripts, and config files first.

## Test quality
- Test success paths, validation failures, unauthorized users, forbidden access, missing records, duplicates/retries, and external-service failures.
- Prefer deterministic tests and controlled fixtures.
- Avoid tests dependent on production credentials or live paid APIs unless explicitly approved.
- Mock external services at clear boundaries and label those tests as mocked.
- Do not use real student information or production secrets in test fixtures.
- Verify asynchronous jobs and webhook idempotency if the feature uses them.
- Ensure test fixtures are cleaned up safely and cannot touch production data.

## Diff and regression review
- Review all changed files, not only the main component.
- Check for secrets, accidental generated files, unrelated formatting churn, unsafe SQL, missing authorization, broken API contracts, and stale docs.
- Check that existing behavior remains intact.
- Confirm that migrations are added where schema changes require them.
- Update documentation when behavior, configuration, API contracts, or operational requirements change.

## Phase report format
For each development phase, report:
- Implemented features
- Files changed
- Database changes/migrations
- API contract changes
- Commands actually executed
- Test/build results with pass/fail/blocked status
- Integrations tested against a real service versus mocks
- Security checks executed
- Known defects and incomplete acceptance criteria
- Required configuration and next safe action

Use exact language. “Implemented” does not mean “tested.” “Mocked successfully” does not mean “real provider verified.” “Build succeeded” does not mean “the application is production-ready.”
