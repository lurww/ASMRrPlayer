import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@shared': path.resolve(__dirname, 'shared'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // 测试文件匹配: src 下的 __tests__ 目录 或 *.test.* 文件；主进程存储层单测在 electron/**/__tests__
    include: [
      'src/**/*.test.{ts,tsx}',
      'src/**/__tests__/**/*.{ts,tsx}',
      'electron/**/__tests__/**/*.test.ts',
    ],
    // 主进程存储层直接用 node 环境（不需要 DOM）
    environmentMatchGlobs: [['electron/**', 'node']],
    css: false, // 不处理 CSS (避免 tailwind 干扰)
  },
});
