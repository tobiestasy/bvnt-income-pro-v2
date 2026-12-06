/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Be Vietnam Pro"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        bvnt: {
          canvas: '#EEF4FB',
          navy: '#0B1B3B',
          navyLight: '#132954',
          gold: '#E5B44B',
          goldHover: '#D4A138',
          royal: '#2563EB',
          sky: '#0EA5E9',
          emerald: '#10B981',
        },
      },
      borderRadius: {
        bento: '20px',
        sidebar: '24px',
      },
      boxShadow: {
        bento: '0 4px 24px rgba(15, 41, 74, 0.06)',
        bentoHover: '0 8px 30px rgba(15, 41, 74, 0.10)',
        elevated: '0 14px 36px -6px rgba(11, 27, 59, 0.18)',
      },
    },
  },
  plugins: [],
};
