# Token Architecture & Audit Reference

## Space-Separated RGB Triples Pattern

Define RGB channel tokens as space-separated triplets in `frontend/src/styles/tokens.css`:

```css
:root {
  --rgb-brand-blue-600: 13 116 214;
  --color-brand-blue-600: rgb(var(--rgb-brand-blue-600));
}
```

Then expose in `frontend/tailwind.config.js`:

```js
brandBlue: {
  600: 'rgb(var(--rgb-brand-blue-600) / <alpha-value>)',
}
```

This allows `bg-brandBlue-600`, `bg-brandBlue-600/80`, `text-brandBlue-600`, and `border-brandBlue-600/30` to share a single CSS variable source.

## Semantic Token Map

| Role | Token | Purpose |
| :--- | :--- | :--- |
| Canvas | `--color-canvas-base` | Ambient page background (`#eff7f7`) |
| Primary Ink | `--color-ink-primary` | Headings, primary copy (`#0b2230`) |
| Secondary Ink | `--color-ink-secondary` | Descriptions, labels (`#345163`) |
| Muted Ink | `--color-ink-muted` | Captions, metadata (`#5d7888`) |
| Subtle Ink | `--color-ink-subtle` | Placeholders, disabled text (`#7e98a8`) |
| Primary Brand | `--color-brand-blue-600` | Primary actions, links (`#0d74d6`) |
| Bridge Accent | `--color-brand-teal-500` | Active rings, dividers, highlights (`#12a5a3`) |
| Secondary Brand | `--color-brand-green-500` | Confirmations, academic completion (`#149e5c`) |
| Glass Surface | `--glass-bg-surface` | Standard cards (`rgba(255, 255, 255, 0.74)`) |
| Glass Elevated | `--glass-bg-elevated` | Header, sidebar, modals (`rgba(255, 255, 255, 0.84)`) |

## Anti-Drift Audit Commands

PowerShell scan for off-theme Tailwind color classes in `frontend/src`:

```powershell
Select-String -Path (Get-ChildItem -Recurse frontend/src -Include *.tsx,*.ts).FullName -Pattern '\b(indigo|purple|violet|pink|fuchsia)-\d+'
```

Check `frontend/src` for redundant `bg-white` inside `<Card` elements:

```powershell
Select-String -Path (Get-ChildItem -Recurse frontend/src -Include *.tsx).FullName -Pattern '<Card[^>]*bg-white'
```
