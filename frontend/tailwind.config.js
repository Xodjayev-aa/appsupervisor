/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      // Theme tokens resolve through CSS variables (see index.css :root[data-theme=...]),
      // so the whole UI flips cleanly between obsidian dark and crisp light while
      // keeping the exact same emerald #10B981 accent in both.
      colors: {
        canvas: 'rgb(var(--canvas-rgb) / <alpha-value>)',
        panel: 'rgb(var(--panel-rgb) / <alpha-value>)',
        raise: 'rgb(var(--raise-rgb) / <alpha-value>)',
        ink: 'rgb(var(--ink-rgb) / <alpha-value>)',
        inksoft: 'rgb(var(--inksoft-rgb) / <alpha-value>)',
        inkfaint: 'rgb(var(--inkfaint-rgb) / <alpha-value>)',
        inkdim: 'rgb(var(--inkdim-rgb) / <alpha-value>)',
        line: 'rgb(var(--line-rgb) / <alpha-value>)',
      },
      boxShadow: {
        cta: '0 0 20px rgba(16, 185, 129, 0.18)',
        pop: '0 24px 64px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
}
