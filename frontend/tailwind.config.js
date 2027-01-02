/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        canvas: '#09090b',
        panel: '#0c0c0f',
      },
      boxShadow: {
        cta: '0 0 20px rgba(16, 185, 129, 0.18)',
        pop: '0 24px 64px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
}
