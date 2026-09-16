/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/**/*.{html,ts}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          light: '#f4f5f7',
          DEFAULT: '#2c3e50',
          dark: '#1a252f',
        }
      }
    },
  },
  plugins: [],
}
