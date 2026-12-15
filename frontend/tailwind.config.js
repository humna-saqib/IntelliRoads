/** @type {import('tailwindcss').Config} */

// Every colour comes from a CSS variable defined in src/index.css (:root = light, .dark = dark),
// stored as "r g b" so Tailwind opacity modifiers (bg-ink/10) keep working in both themes.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}', './index.html'],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#34D399',
          400: '#6EE7B7',
          500: '#34D399',
          600: '#10B981',
        },
        'on-primary': '#042419',
        'primary-container': '#134E3A',
        'on-primary-container': '#D1FAE5',
        'accent-soft': '#6EE7B7',
        background: '#121416',
        'on-background': '#F4F4F5',
        surface: {
          DEFAULT: '#121416',
          950: '#0E1012',
          900: '#121416',
          800: '#16191C',
          700: '#1C1F23',
          600: '#24282D',
          500: '#2E333A',
        },
        'surface-container-low': '#16191C',
        'surface-container': '#1C1F23',
        'surface-container-high': '#24282D',
        'surface-container-highest': '#2E333A',
        'on-surface': '#F4F4F5',
        'on-surface-variant': '#A1A1AA',
        outline: '#52525B',
        'outline-variant': '#3F3F46',
        'status-low': '#22C55E',
        'on-status-low': '#052E16',
        'status-low-text': '#4ADE80',
        'status-medium': '#F59E0B',
        'on-status-medium': '#451A03',
        'status-medium-text': '#FBBF24',
        'status-high': '#EF4444',
        'on-status-high': '#3C0909',
        'status-high-text': '#F87171',
        accent: {
          400: '#6EE7B7',
          500: '#34D399',
          600: '#134E3A',
        },
        success: {
          400: '#4ADE80',
          500: '#22C55E',
          600: '#16A34A',
        },
        warning: {
          400: '#FBBF24',
          500: '#F59E0B',
          600: '#D97706',
        },
        danger: {
          400: '#F87171',
          500: '#EF4444',
          600: '#DC2626',
        },
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: '8px',
        md: '12px',
        lg: '16px',
        xl: '20px',
        '2xl': '20px',
        full: '9999px',
      },
      spacing: {
        'gutter-xs': '4px',
        'gutter-sm': '8px',
        'gutter-md': '16px',
        'gutter-lg': '24px',
        'gutter-xl': '32px',
        section: '24px',
        'page-margin': '24px',
      },
      fontFamily: {
        sans: ['"Inter"', 'system-ui', 'sans-serif'],
        display: ['"Inter"', 'sans-serif'],
        headline: ['"Inter"', 'sans-serif'],
        title: ['"Inter"', 'sans-serif'],
        body: ['"Inter"', 'sans-serif'],
        label: ['"Inter"', 'sans-serif'],
      },
      fontSize: {
        'display-lg': ['32px', { lineHeight: '38px', letterSpacing: '-0.5px', fontWeight: '700' }],
        'headline-lg': ['22px', { lineHeight: '30px', letterSpacing: '-0.25px', fontWeight: '600' }],
        'headline-md': ['18px', { lineHeight: '26px', letterSpacing: '-0.15px', fontWeight: '600' }],
        'title-md': ['15px', { lineHeight: '22px', letterSpacing: '0px', fontWeight: '600' }],
        'body-md': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '400' }],
        'label-lg': ['14px', { lineHeight: '20px', letterSpacing: '0px', fontWeight: '600' }],
        'label-sm': ['12px', { lineHeight: '16px', letterSpacing: '0.25px', fontWeight: '600' }],
      },
      transitionDuration: {
        'state-change': '150ms',
      },
      transitionDelay: {
        'state-change': '0ms',
      },
      transitionTimingFunction: {
        'state-change': 'ease-out',
      },
      animation: {
        'pulse-slow': 'pulse 4s cubic-bezier(0.4,0,0.6,1) infinite',
        'fade-in': 'fadeIn 0.25s ease-out',
      },
      keyframes: {
        fadeIn: {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      boxShadow: {
        'glass-card': 'inset 0 1px 0 0 rgba(255, 255, 255, 0.14), 0 12px 32px -8px rgba(0, 0, 0, 0.45)',
        'glow-green': '0 0 15px rgba(34, 197, 94, 0.25)',
        'glow-red': '0 0 15px rgba(239, 68, 68, 0.25)',
        'glow-yellow': '0 0 15px rgba(245, 158, 11, 0.25)',
        card: 'inset 0 1px 0 0 rgba(255, 255, 255, 0.14), 0 12px 32px -8px rgba(0, 0, 0, 0.45)',
        'card-hover': 'inset 0 1px 0 0 rgba(255, 255, 255, 0.18), 0 16px 36px -8px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
};
