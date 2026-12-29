/** @type {import('tailwindcss').Config} */

// Every colour comes from a CSS variable defined in src/index.css (:root = light, .dark = dark),
// stored as "r g b" so Tailwind opacity modifiers (bg-ink/10) keep working in both themes.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  // hover: classes apply only where a mouse can hover.
  future: { hoverOnlyWhenSupported: true },
  content: ['./src/**/*.{ts,tsx}', './index.html'],
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: token('accent'), 400: token('accent'), 500: token('accent'), 600: token('accent') },
        'on-primary': token('on-accent'),
        'primary-container': token('surface-2'),
        'on-primary-container': token('ink'),
        gold: token('gold'),
        background: token('bg'),
        'on-background': token('ink'),
        surface: {
          DEFAULT: token('surface'), 950: token('bg'), 900: token('bg'), 800: token('surface-2'),
          700: token('surface'), 600: token('surface-2'), 500: token('line'),
        },
        'surface-container-low': token('surface'),
        'surface-container': token('surface'),
        'surface-container-high': token('surface-2'),
        'surface-container-highest': token('line'),
        'on-surface': token('ink'),
        'on-surface-variant': token('mut'),
        outline: token('mut'),
        'outline-variant': token('line'),
        'status-low': token('low'),
        'on-status-low': token('on-accent'),
        'status-low-text': token('low-text'),
        'status-medium': token('medium'),
        'on-status-medium': token('ink'),
        'status-medium-text': token('medium-text'),
        'status-high': token('high'),
        'on-status-high': token('on-accent'),
        'status-high-text': token('high-text'),
        emergency: token('map-label-water'), // blue in both themes
        accent: { 400: token('accent'), 500: token('accent'), 600: token('accent') },
        success: { 400: token('low-text'), 500: token('low'), 600: token('low') },
        warning: { 400: token('medium-text'), 500: token('medium'), 600: token('medium') },
        danger: { 400: token('high-text'), 500: token('high'), 600: token('high') },
      },
      borderRadius: {
        sm: '4px',
        DEFAULT: 'var(--r-control)',
        md: 'var(--r-control)',
        lg: 'var(--r-panel)',
        xl: 'var(--r-panel)',
        '2xl': 'var(--r-panel)',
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
        'display-lg': ['clamp(32px, 4vw, 48px)', { lineHeight: '1.16', letterSpacing: '-0.02em', fontWeight: '700' }],
        figure: ['32px', { lineHeight: '40px', letterSpacing: '-0.01em', fontWeight: '700' }],
        'headline-lg': ['28px', { lineHeight: '32px', letterSpacing: '-0.01em', fontWeight: '700' }],
        'headline-md': ['24px', { lineHeight: '32px', letterSpacing: '-0.01em', fontWeight: '700' }],
        'headline-sm': ['20px', { lineHeight: '24px', letterSpacing: '-0.01em', fontWeight: '700' }],
        'title-md': ['16px', { lineHeight: '24px', fontWeight: '600' }],
        'body-md': ['16px', { lineHeight: '24px', fontWeight: '400' }],
        'label-lg': ['16px', { lineHeight: '24px', fontWeight: '600' }],
        'label-sm': ['14px', { lineHeight: '20px', fontWeight: '500' }],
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
        card: 'var(--panel-shadow)',
      },
    },
  },
  plugins: [],
};
