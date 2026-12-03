/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['Cascadia Code', 'Consolas', 'ui-monospace', 'monospace'],
      },
      colors: {
        surface: {
          950: '#080a0f',
          900: '#0e121b',
          850: '#131926',
          800: '#1a2233',
          700: '#263147',
        },
      },
    },
  },
  plugins: [],
}
