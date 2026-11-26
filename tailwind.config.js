/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        suzhal: {
          indigo: '#23386B',
          'indigo-dark': '#1A2C56',
          'indigo-light': '#EEF2F9',
          gold: '#D9A21B',
          'gold-light': '#FDF8EC',
          flour: '#F6F4EF',
          ink: '#1B1F2A',
          muted: '#4A5163',
          border: '#E2E4E9',
          success: '#1E7A4C',
          'success-light': '#EBF7F0',
          warning: '#A85F00',
          'warning-light': '#FEF7EB',
          shortage: '#C2362B',
          'shortage-light': '#FDF2F1',
          variance: '#7A3E94',
          'variance-light': '#F6EEFA',
        },
        brand: {
          50: '#F6F4EF',
          100: '#EEF2F9',
          500: '#D9A21B',
          600: '#23386B',
          700: '#1A2C56',
          800: '#1B1F2A',
          900: '#14213D',
        },
      },
      fontFamily: {
        tamil: ['var(--font-anek-tamil)', 'var(--font-noto-tamil)', '"Noto Sans Tamil"', 'Latha', 'Vijaya', '"Nirmala UI"', 'system-ui', 'sans-serif'],
        sans: ['var(--font-ibm-sans)', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['var(--font-ibm-mono)', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        'suzhal': '12px',
      },
      transitionDuration: {
        'fast': '120ms',
        'normal': '200ms',
        'slow': '320ms',
      },
      transitionTimingFunction: {
        'suzhal': 'cubic-bezier(.2, .8, .2, 1)',
      },
    },
  },
  plugins: [],
};
