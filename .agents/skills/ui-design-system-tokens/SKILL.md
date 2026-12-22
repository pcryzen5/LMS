---
name: ui-design-system-tokens
description: >-
  Define, govern, and audit universal CSS custom properties and Tailwind design
  tokens for color, typography, surfaces, spacing, radii, shadows, and motion.
  Use when creating or updating themes, unifying multi-page color palettes,
  preventing visual drift, or verifying WCAG AA contrast across components.
---

# UI Design System & Universal Tokens

Maintain a **single source of truth** for visual design tokens across the React + Vite + Tailwind frontend. Every color, glass surface, elevation shadow, radius, font stack, and motion curve originates in CSS custom properties and maps directly into Tailwind utilities.

## Architecture

1. **CSS Token Layer (`frontend/src/styles/tokens.css`)**:
   - Define `:root` primitives and semantic aliases:
     - `--color-brand-blue-50..900` (Oceanic Cobalt) and `--rgb-brand-blue-*`
     - `--color-brand-green-50..900` (Botanical Emerald) and `--rgb-brand-green-*`
     - `--color-brand-teal-50..900` (Aqua Bridge) and `--rgb-brand-teal-*`
     - `--color-canvas-base`, `--color-canvas-subtle`, `--color-surface-solid`, `--color-surface-muted`
     - `--color-ink-primary`, `--color-ink-secondary`, `--color-ink-muted`, `--color-ink-subtle`, `--color-ink-inverse`
     - `--color-status-*` for success, info, warning, and danger
     - `--glass-*`, `--gradient-*`, `--shadow-*`, `--radius-*`, `--font-*`, `--ease-liquid`, `--duration-*`, `--focus-ring`
2. **Tailwind Bridge (`frontend/tailwind.config.js`)**:
   - Map `brand`, `brandBlue`, `brandGreen`, `brandTeal`, `ink`, `surface`, and `glass` color scales to `rgb(var(--rgb-*) / <alpha-value>)` so Tailwind opacity modifiers (`bg-brandBlue-600/80`, `border-brandTeal-300/60`) resolve from the universal tokens.
   - Map `fontFamily.display`, `fontFamily.sans`, `fontFamily.mono`, and `boxShadow.glass*`.

## Non-Negotiable Rules

- **Never hardcode raw hex/RGB values in components or pages** except inside `tokens.css` or explicit user-customizable tenant brand previews (`TenantSettingsPage`).
- **Keep semantic separation**:
  - Brand/navigation/CTA accents → `brandBlue-*`, `brandTeal-*`, `brandGreen-*`, or `var(--gradient-brand)`.
  - Status feedback → emerald for success, oceanic blue/teal for info, amber solely for warnings or XP/streak gamification, crimson/red solely for errors/destructive actions.
  - Off-theme hues (`indigo-*`, `purple-*`, `violet-*`, `pink-*`) are disallowed in UI chrome.
- **WCAG AA Contrast**:
  - Primary body text (`--color-ink-primary` `#0b2230`) on light glass surfaces must maintain ≥ 4.5:1 contrast.
  - Muted metadata (`--color-ink-muted` `#5d7888`) is reserved for ≥ 12px secondary labels on light surfaces; use `--color-ink-secondary` (`#345163`) for body paragraphs and form labels.
- **Anti-Drift Audit**:
  Run a repo-wide scan after UI edits to ensure no off-theme color classes or raw `bg-white` card overrides crept back in. See [token-architecture.md](./references/token-architecture.md) for the full token dictionary and audit commands.
