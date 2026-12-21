/** @type {import('tailwindcss').Config} */
// Colours: indigo brand on Tailwind's cool slate greys. Type: Manrope.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 300: '#a5b4fc', 400: '#818cf8', 500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#312e81', 900: '#1e1b4b' },
        // Accent classes (copper-*) use the same indigo so the whole UI stays one colour family.
        copper: { 50: '#eef2ff', 100: '#e0e7ff', 200: '#c7d2fe', 300: '#a5b4fc', 400: '#818cf8', 500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#312e81', 900: '#1e1b4b' },
      },
      fontFamily: {
        sans: ['"Manrope Variable"', 'Manrope', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Noto Sans Arabic"', 'sans-serif'],
        serif: ['"Instrument Serif"', 'Georgia', '"Times New Roman"', 'serif'],
      },
      borderRadius: { card: '20px' },
      boxShadow: {
        soft: '0 1px 2px rgba(15,23,42,.04), 0 10px 32px rgba(15,23,42,.06)',
        lift: '0 24px 64px rgba(15,23,42,.16)',
        copper: '0 8px 24px rgba(79,70,229,.30)',
      },
    },
  },
  plugins: [],
};
