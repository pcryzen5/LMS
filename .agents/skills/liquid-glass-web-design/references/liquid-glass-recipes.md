# Liquid Glass CSS Recipes & Checklist

## Core Surface Recipe

```css
.glass-surface {
  background-color: var(--glass-bg-surface);
  background-image: var(--glass-sheen);
  -webkit-backdrop-filter: blur(var(--glass-blur-md)) saturate(var(--glass-saturate));
  backdrop-filter: blur(var(--glass-blur-md)) saturate(var(--glass-saturate));
  border: 1px solid var(--glass-border);
  box-shadow:
    inset 0 1px 0 var(--glass-highlight-top),
    inset 0 0 0 1px var(--glass-highlight-inner),
    var(--shadow-glass);
}
```

## Luminous Hero Banner Recipe

```css
.glass-hero {
  background: var(--gradient-hero);
  border: 1px solid rgba(255, 255, 255, 0.28);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.38),
    var(--shadow-glass-lg);
}

.glass-hero-chip {
  background: rgba(255, 255, 255, 0.16);
  -webkit-backdrop-filter: blur(12px) saturate(160%);
  backdrop-filter: blur(12px) saturate(160%);
  border: 1px solid rgba(255, 255, 255, 0.28);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.32);
}
```

## Pre-Ship Visual Checklist

- [ ] Text on `.glass-surface` uses `--color-ink-primary` / `--color-ink-secondary` (never faint gray on translucent glass).
- [ ] White text on `.glass-hero` sits over deep gradient stops (`#0b4f8c` → `#128c55`) with ≥ 4.5:1 contrast.
- [ ] Modals (`Modal.tsx`) cover the full viewport cleanly without clipping inside blurred parents.
- [ ] Reduced-transparency and no-`backdrop-filter` browsers fall back to crisp high-contrast surfaces.
