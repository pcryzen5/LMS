---
name: liquid-glass-web-design
description: >-
  Craft clean, sophisticated Liquid Glass UI surfaces with calibrated
  translucency, specular highlights, green-blue ambient depth, GPU-safe blur
  layers, and accessibility fallbacks. Use when styling cards, navigation
  chrome, modals, drawers, hero banners, pills, or translucent controls.
---

# Liquid Glass Web Design

Design translucent interfaces that feel luminous, legible, and calm—never murky, cluttered, or laggy.

## Three-Tier Elevation Model

1. **Tier 0 — Ambient Canvas (`.glass-canvas`)**:
   - Apply at the layout shell (`DashboardLayout`, `PublicLayout`).
   - Use soft, low-opacity radial gradients of oceanic blue (`rgba(13, 116, 214, 0.10)`), aqua teal (`rgba(18, 165, 163, 0.09)`), and botanical emerald (`rgba(20, 158, 92, 0.08)`) over `--color-canvas-base`.
2. **Tier 1 — Content Surfaces (`.glass-surface`, `.glass-surface-interactive`)**:
   - Standard cards, stat tiles, and content panels.
   - Combine `var(--glass-bg-surface)`, subtle directional sheen (`var(--glass-sheen)`), `backdrop-filter: blur(var(--glass-blur-md)) saturate(var(--glass-saturate))`, a hairline tinted border (`var(--glass-border)`), and a crisp top specular rim (`inset 0 1px 0 var(--glass-highlight-top)`).
3. **Tier 2 — Elevated Chrome (`.glass-elevated`)**:
   - Sticky top navbar, sidebar, dropdown menus, modals, and floating toasts.
   - Higher opacity (`var(--glass-bg-elevated)`), deeper blur (`var(--glass-blur-lg)`), and wider ambient shadow (`var(--shadow-glass-lg)`) so foreground overlays read effortlessly over scrolled content.
4. **Tier 3 — Interactive Controls (`.glass-control`, `.glass-pill`, `.glass-hero`)**:
   - Inputs, selects, glass buttons, active nav pills, and signature green-blue hero banners.

## Stacking Context & Performance Rules

- **Never put `backdrop-filter` on `<main>` or a parent wrapping `position: fixed` modals/drawers** unless modals mount at the viewport root, because `backdrop-filter` creates a new containing block for `fixed` descendants.
- **Never apply `backdrop-filter` to every `<tr>` or large list item**. Apply glass to the outer container (`Card` / table wrapper) and use clean solid/translucent hover tints inside.
- **Never blur PDF canvases, video players, or code editors** (`PdfTextbookStudio`, `VideoLectureTheater`, `CodingLabPage`). Keep media surfaces sharp and crisp; apply glass only to surrounding toolbars/chrome.

## Mandatory Fallbacks

Every glass stylesheet must include:
- `@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))` → high-opacity solid fallback (`rgba(255, 255, 255, 0.96)`).
- `@media (prefers-reduced-transparency: reduce)` → solid `#ffffff` surfaces and `backdrop-filter: none`.
- `@media (prefers-reduced-motion: reduce)` → disable hover lift transforms and non-essential animations.

See [liquid-glass-recipes.md](./references/liquid-glass-recipes.md) for exact CSS recipes and contrast checks.
