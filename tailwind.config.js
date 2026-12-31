/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#0B0F19',
        surface: '#1E293B',
        grid: '#334155',
        accent: '#F59E0B',
        cash: '#10B981',
        debt: '#EF4444',
      },
      fontFamily: {
        sans: ['Inter', 'Vazirmatn', 'Noto Sans Arabic', 'system-ui', 'sans-serif'],
        ku: ['Vazirmatn', 'Noto Sans Arabic', 'Inter', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontVariantNumeric: { tabular: 'tabular-nums' },
    },
  },
  plugins: [],
}
