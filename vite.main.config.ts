import { defineConfig } from 'vite';
import path from 'node:path';
import { builtinModules } from 'node:module';

// vite-plugin-electron 兼容配置
const nodeBuiltins = [
  ...builtinModules.filter((m) => !m.startsWith('_')),
  ...builtinModules.filter((m) => !m.startsWith('_')).map((m) => `node:${m}`),
  'electron',
  // electron-updater 是 CJS 包，且依赖运行时读取 app-update.yml，保持 external 由 node_modules 提供
  'electron-updater',
  // node-sqlite3-wasm 运行时要在自己目录下找 .wasm（createRequire 加载），不能被 bundle
  'node-sqlite3-wasm'
];

// Electron 主进程独立配置
// 输出 ESM + main.mjs（因为 main.ts 用了 import.meta.url）
export default defineConfig({
  resolve: {
    browserField: false,
    conditions: ['node'],
    mainFields: ['module', 'jsnext:main', 'jsnext']
  },
  define: {
    'process.env': 'process.env'
  },
  build: {
    outDir: 'dist-electron',
    emptyOutDir: true,
    lib: {
      entry: path.resolve(__dirname, 'electron/main.ts'),
      formats: ['es'],
      fileName: () => 'main.mjs'
    },
    rollupOptions: {
      external: nodeBuiltins,
      output: {
        chunkFileNames: '[name]-[hash].mjs',
        assetFileNames: '[name].[ext]'
      }
    }
  }
});
