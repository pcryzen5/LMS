---
name: react-vite-frontend
description: Builds and reviews React + Vite frontend features for the learning-platform SaaS, including accessible UI, routing, forms, API integration, loading/error states, and responsive layouts.
---

# React + Vite Frontend Skill

## Use this skill when
Building or modifying React pages, components, layouts, forms, client-side routing, API calls, dashboards, course experiences, video-player UI, or frontend tests.

## Required workflow
1. Inspect the existing frontend structure, `package.json`, installed dependencies, routing conventions, design system, and adjacent components before editing.
2. Follow the repository's existing conventions where sound. Do not replace working architecture or install a new UI framework without a justified need.
3. State the smallest implementation plan that satisfies the request. Keep scope limited to the currently authorized phase in `AGENTS.md`.
4. Implement real working behavior; do not leave buttons, forms, filters, or navigation as decorative placeholders.
5. Run the relevant lint, type-check, build, and tests that actually exist. Report commands and results accurately.

## Implementation rules
- Use React with Vite. Prefer TypeScript and explicit types. Avoid `any`; if unavoidable, explain the narrow reason and constrain it.
- Keep components focused. Separate page composition, reusable UI, API clients, feature logic, and domain types.
- Do not put database access, secrets, provider API tokens, or authorization logic in browser code.
- Use environment variables with the `VITE_` prefix only for values intended to be public. Never put secrets in Vite client variables.
- Use a central API client for base URL, credentials, request cancellation where useful, and normalized errors.
- Treat frontend permission checks as UX only. The backend must enforce every permission and ownership rule.
- Every data-driven screen needs appropriate loading, empty, error, success, and retry states.
- Validate user input for usability, but never rely on frontend validation as the security boundary.
- Prevent duplicate submissions, stale requests, and state updates from obsolete requests where relevant.
- Make UI responsive for narrow mobile layouts and desktop. Do not assume a particular viewport.
- Use semantic HTML, accessible labels, keyboard interaction, visible focus, sufficient contrast, and meaningful alt text.
- Keep visual styling consistent with the project's established tokens and components. Do not invent a new design system for each screen.
- Avoid hard-coded fake students, scores, progress percentages, video statuses, or analytics in production UI. Use clearly labelled fixtures only in tests or explicitly requested prototypes.

## API integration rules
- Confirm the endpoint and its schema from the implemented backend or current API contract before using it.
- Do not invent routes, response fields, error shapes, or query parameters.
- Parse and handle non-success responses; do not assume every request succeeds.
- Do not trust tenant IDs, role names, prices, completion states, or user IDs coming from editable browser state.
- Avoid logging sensitive personal data, cookies, credentials, signed video tokens, or authorization headers.

## Review checklist
- Does the screen use real API state?
- Are permissions enforced server-side?
- Are empty, loading, error, and retry states implemented?
- Are mobile and keyboard interactions usable?
- Are API errors and duplicate clicks handled?
- Have the available frontend checks actually been run?
