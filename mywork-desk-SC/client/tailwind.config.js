export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Manrope', 'system-ui', 'sans-serif'] },
      colors: { navy: { 50: '#EEF2FA', 100: '#D9E2F3', 200: '#B3C4E6', 300: '#7F98CF', 400: '#4D69AE', 500: '#2F4A8A', 600: '#1F3670', 700: '#162A5A', 800: '#0F2048', 900: '#0B1836' } },
      boxShadow: { soft: '0 1px 2px rgba(15,32,72,.05), 0 8px 24px -12px rgba(15,32,72,.18)' },
    },
  },
  plugins: [],
};
