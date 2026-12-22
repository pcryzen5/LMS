---
name: modern-web-ui-craft
description: >-
  Apply modern web typography, spatial rhythm, component composition,
  tactile micro-interactions, and stateful UI completeness across React + Vite +
  Tailwind applications. Use when designing or polishing dashboards, forms,
  tables, empty/error states, and responsive layouts without altering behavior.
---

# Modern Web UI Craft

Build interfaces that look intentionally architected, calm, and cohesive across every screen size and user role.

## 1. Typographic Hierarchy

- **Display Headings (`font-display` — Plus Jakarta Sans)**: Use for page titles (`h1`), card titles (`h3`), hero headings, and KPI numbers with tight tracking (`tracking-tight`).
- **UI Body (`font-sans` — Inter)**: Use for navigation, descriptions, tables, and form inputs for clean small-size legibility.
- **Technical Identifiers (`font-mono` — JetBrains Mono)**: Use for slugs, class codes, certificate codes, hex colors, and IDs.
- **Numeric Discipline**: Apply `tabular-nums` to KPI counters, percentages, pagination counts, XP/scores, and billing tables so digits align cleanly without layout jitter.

## 2. Spatial Rhythm & Visual Restraint

- Maintain consistent 4px/8px spacing scales (`gap-4`, `gap-5`, `p-6`, `space-y-6`).
- Group related controls inside clear surface boundaries instead of nesting heavy borders inside borders.
- Keep icon containers uniform (`h-10 w-10 rounded-xl` for KPI icons, `h-8 w-8 rounded-lg` for quick links) with soft tinted fills (`bg-brandBlue-50/90 text-brandBlue-600`, `bg-brandGreen-50/90 text-brandGreen-600`, `bg-brandTeal-50/90 text-brandTeal-600`).

## 3. Stateful UI Completeness

Every data-driven screen must cleanly style all five states:
1. **Loading**: Matching-shape `Skeleton` / `CardSkeleton` using translucent oceanic-mist shimmer.
2. **Empty**: `EmptyState` with clear icon, concise explanation, and single next action.
3. **Error**: `ErrorState` with human-readable message and retry button (never raw stack traces).
4. **Access Denied**: Calm, clear `ForbiddenPage` or 403 card with safe return navigation.
5. **Success**: Cohesive cards, clear CTAs, and non-blocking `ToastProvider` notifications.

## 4. Non-Destructive Refactoring Discipline

- Preserve all React props, TypeScript interfaces, route paths, test IDs, `aria-*` labels, and event handlers.
- Compose shared UI primitives (`Button`, `Card`, `Badge`, `Input`, `Select`, `Modal`, `Tabs`, `Pagination`) via `cn()` rather than duplicating one-off styles.
- Verify `tsc && vite build` and visual rendering in a real browser after styling changes.
