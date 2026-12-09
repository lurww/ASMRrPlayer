/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // 注意：必须用 rgb(var(--x-rgb) / <alpha-value>) 的形式，
        // Tailwind 才会生成 bg-primary/20、border-outline-variant/30 这类带透明度的类；
        // 写成 var(--x) 时这些类不会被生成（之前统计页热力图看不见就是这个原因）。
        // index.css 里同时保留了 --x（hex）供自定义 CSS 直接使用。
        // === Surface 层级 ===
        surface: {
          DEFAULT: 'rgb(var(--surface-rgb) / <alpha-value>)',
          dim: 'rgb(var(--surface-dim-rgb) / <alpha-value>)',
          bright: 'rgb(var(--surface-bright-rgb) / <alpha-value>)',
          'container-lowest': 'rgb(var(--surface-container-lowest-rgb) / <alpha-value>)',
          'container-low': 'rgb(var(--surface-container-low-rgb) / <alpha-value>)',
          container: 'rgb(var(--surface-container-rgb) / <alpha-value>)',
          'container-high': 'rgb(var(--surface-container-high-rgb) / <alpha-value>)',
          'container-highest': 'rgb(var(--surface-container-highest-rgb) / <alpha-value>)',
        },
        // === Primary ===
        primary: {
          DEFAULT: 'rgb(var(--primary-rgb) / <alpha-value>)',
          on: 'rgb(var(--on-primary-rgb) / <alpha-value>)',
          container: 'rgb(var(--primary-container-rgb) / <alpha-value>)',
          'on-container': 'rgb(var(--on-primary-container-rgb) / <alpha-value>)',
        },
        // === Secondary ===
        secondary: {
          DEFAULT: 'rgb(var(--secondary-rgb) / <alpha-value>)',
          on: 'rgb(var(--on-secondary-rgb) / <alpha-value>)',
          container: 'rgb(var(--secondary-container-rgb) / <alpha-value>)',
          'on-container': 'rgb(var(--on-secondary-container-rgb) / <alpha-value>)',
        },
        // === Tertiary ===
        tertiary: {
          DEFAULT: 'rgb(var(--tertiary-rgb) / <alpha-value>)',
          on: 'rgb(var(--on-tertiary-rgb) / <alpha-value>)',
          container: 'rgb(var(--tertiary-container-rgb) / <alpha-value>)',
          'on-container': 'rgb(var(--on-tertiary-container-rgb) / <alpha-value>)',
        },
        // === Error ===
        error: {
          DEFAULT: 'rgb(var(--error-rgb) / <alpha-value>)',
          on: 'rgb(var(--on-error-rgb) / <alpha-value>)',
          container: 'rgb(var(--error-container-rgb) / <alpha-value>)',
          'on-container': 'rgb(var(--on-error-container-rgb) / <alpha-value>)',
        },
        // === 语义状态色 ===
        // 成功 / 警告不在 M3 角色里，但下载完成、暂停、星级评分需要稳定的语义色相，
        // 单独成对声明，避免直接使用 green/amber 调色板导致亮暗主题下对比度失控。
        success: 'rgb(var(--success-rgb) / <alpha-value>)',
        warning: 'rgb(var(--warning-rgb) / <alpha-value>)',
        // === On-Color 别名 ===
        // 代码统一用 Material 3 的 on-xxx 命名；嵌套在 primary/secondary 下的 on 只会生成
        // primary-on 这类类名，因此这里额外提供顶层 on-xxx，二者指向同一组 CSS 变量。
        'on-primary': 'rgb(var(--on-primary-rgb) / <alpha-value>)',
        'on-primary-container': 'rgb(var(--on-primary-container-rgb) / <alpha-value>)',
        'on-secondary': 'rgb(var(--on-secondary-rgb) / <alpha-value>)',
        'on-secondary-container': 'rgb(var(--on-secondary-container-rgb) / <alpha-value>)',
        'on-tertiary': 'rgb(var(--on-tertiary-rgb) / <alpha-value>)',
        'on-tertiary-container': 'rgb(var(--on-tertiary-container-rgb) / <alpha-value>)',
        'on-error': 'rgb(var(--on-error-rgb) / <alpha-value>)',
        'on-error-container': 'rgb(var(--on-error-container-rgb) / <alpha-value>)',
        // === On-Surface ===
        'on-surface': {
          DEFAULT: 'rgb(var(--on-surface-rgb) / <alpha-value>)',
          variant: 'rgb(var(--on-surface-variant-rgb) / <alpha-value>)',
        },
        // === Outline ===
        outline: {
          DEFAULT: 'rgb(var(--outline-rgb) / <alpha-value>)',
          variant: 'rgb(var(--outline-variant-rgb) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['"Noto Sans SC"', 'system-ui', 'sans-serif']
      },
      // 圆角只允许五档：sm 8 / md 12 / lg 16 / xl 28 / full 9999。
      // 注意 rounded-2xl 仍是 Tailwind 默认 16px，与 lg 像素相同但语义重复，禁止使用；
      // 另外裸 rounded（4px）仅用于徽章 / 角标，不用于容器。
      borderRadius: {
        xl: '28px',
        lg: '16px',
        md: '12px',
        sm: '8px'
      },
      animation: {
        'fade-in': 'fadeIn 0.2s ease-out',
        'slide-up': 'slideUp 0.3s ease-out'
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' }
        },
        slideUp: {
          '0%': { transform: 'translateY(20px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' }
        }
      }
    }
  },
  plugins: []
};
