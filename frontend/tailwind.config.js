const scale = (prefix) => ({
  50: `rgb(var(--rgb-${prefix}-50) / <alpha-value>)`,
  100: `rgb(var(--rgb-${prefix}-100) / <alpha-value>)`,
  200: `rgb(var(--rgb-${prefix}-200) / <alpha-value>)`,
  300: `rgb(var(--rgb-${prefix}-300) / <alpha-value>)`,
  400: `rgb(var(--rgb-${prefix}-400) / <alpha-value>)`,
  500: `rgb(var(--rgb-${prefix}-500) / <alpha-value>)`,
  600: `rgb(var(--rgb-${prefix}-600) / <alpha-value>)`,
  700: `rgb(var(--rgb-${prefix}-700) / <alpha-value>)`,
  800: `rgb(var(--rgb-${prefix}-800) / <alpha-value>)`,
  900: `rgb(var(--rgb-${prefix}-900) / <alpha-value>)`,
});

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: scale('brand-blue'),
        brandBlue: scale('brand-blue'),
        brandGreen: scale('brand-green'),
        brandTeal: scale('brand-teal'),
        ink: {
          primary: 'rgb(var(--rgb-ink-primary) / <alpha-value>)',
          secondary: 'rgb(var(--rgb-ink-secondary) / <alpha-value>)',
          muted: 'rgb(var(--rgb-ink-muted) / <alpha-value>)',
          subtle: 'rgb(var(--rgb-ink-subtle) / <alpha-value>)',
          inverse: 'rgb(var(--rgb-ink-inverse) / <alpha-value>)',
        },
        canvas: {
          base: 'rgb(var(--rgb-canvas-base) / <alpha-value>)',
          subtle: 'rgb(var(--rgb-canvas-subtle) / <alpha-value>)',
        },
        surface: {
          solid: 'rgb(var(--rgb-surface-solid) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        'glass-sm': 'var(--shadow-glass-sm)',
        glass: 'var(--shadow-glass)',
        'glass-lg': 'var(--shadow-glass-lg)',
        'glass-glow': 'var(--shadow-glass-glow)',
      },
      backdropBlur: {
        xs: '6px',
      },
    },
  },
  plugins: [],
};
