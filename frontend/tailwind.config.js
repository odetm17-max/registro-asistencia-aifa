/** @type {import('tailwindcss').Config} */
export default {
  content: {
    relative: true,
    files: ['./index.html', './kiosk.html', './src/**/*.{ts,tsx}'],
  },
  theme: {
    extend: {
      colors: {
        brand: {
          navy: '#1C2A52',
          'navy-deep': '#131F43',
          red: '#C82333',
          'red-dark': '#A51B2A',
          'red-soft': '#FBEAEC',
          mist: '#EDF0F7',
          canvas: '#F8FAFC',
          paper: '#FFFFFF',
          ink: '#1C2438',
          'ink-soft': '#5C677F',
          ok: '#0E9F6E',
          'ok-soft': '#E6F6F0',
        },
        cargo: {
          navy: '#1C2A52',
          'navy-hover': '#131F43',
          red: '#C82333',
          'red-soft': '#FBEAEC',
          'green-soft': '#EDF0F7',
          canvas: '#F8FAFC',
          card: '#FFFFFF',
        },
      },
      fontFamily: {
        sans: ['"DM Sans"', 'system-ui', 'sans-serif'],
        display: ['Manrope', '"DM Sans"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 4px 6px -1px rgb(28 42 82 / 0.08), 0 2px 4px -2px rgb(28 42 82 / 0.05)',
      },
    },
  },
  plugins: [],
};
