/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    "./src/**/*.{html,ts}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          light: '#f8fafc',
          DEFAULT: '#4f46e5',
          dark: '#0f172a',
        }
      }
    },
  },
  plugins: [],
}
