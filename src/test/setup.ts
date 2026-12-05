import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// 模拟 window.electronAPI — 测试渲染组件时不依赖 Electron IPC
const mockElectronAPI = {
  dialog: { selectFolder: vi.fn(), selectFiles: vi.fn() },
  shell: { openExternal: vi.fn() },
  app: {
    getUserDataPath: vi.fn().mockResolvedValue('/tmp'),
    getVersion: vi.fn().mockResolvedValue('0.1.0'),
    getStorageStatus: vi.fn().mockResolvedValue({ writable: true, userDataPath: '/tmp' }),
    shutdownSystem: vi.fn().mockResolvedValue(true),
    checkUpdate: vi.fn().mockResolvedValue({ state: 'unsupported', message: '测试环境' }),
    installUpdate: vi.fn().mockResolvedValue(false),
    setUpdateToken: vi.fn().mockResolvedValue(true),
    updateTokenStatus: vi.fn().mockResolvedValue({ configured: false, hint: '', source: 'none' }),
    exportBackup: vi.fn().mockResolvedValue({ ok: false }),
    importBackup: vi.fn().mockResolvedValue({ ok: false }),
    onUpdateStatus: vi.fn(() => vi.fn()),
    onTrayCommand: vi.fn(() => vi.fn()),
  },
  media: {
    probeCors: vi.fn().mockResolvedValue(false),
  },
  library: {
    scanFolder: vi.fn().mockResolvedValue([]),
    cancelScan: vi.fn().mockResolvedValue(true),
    refresh: vi.fn().mockResolvedValue([]),
    addScanPath: vi.fn().mockResolvedValue([]),
    getScanPaths: vi.fn().mockResolvedValue([]),
    getAllTracks: vi.fn().mockResolvedValue([]),
    getAllAlbums: vi.fn().mockResolvedValue([]),
    getTrack: vi.fn(),
    updateTrack: vi.fn().mockResolvedValue(true),
    getAudioUrl: vi.fn().mockImplementation((p: string) => `local-media://${Buffer.from(p).toString('hex')}`),
    search: vi.fn().mockResolvedValue([]),
  },
  ai: {
    translate: vi.fn().mockResolvedValue({ ok: true, lines: [] }),
    setApiKey: vi.fn().mockResolvedValue(true),
    keyStatus: vi.fn().mockResolvedValue({ configured: false, hint: '' }),
    testApiKey: vi.fn().mockResolvedValue({ ok: false, error: 'not implemented' }),
  },
  dlsite: {
    search: vi.fn().mockResolvedValue({ ok: true, data: { works: [], page: 1, hasMore: false } }),
    getWork: vi.fn().mockResolvedValue({ ok: true, data: null }),
    embedOpen: vi.fn().mockResolvedValue({ ok: true, data: true }),
    embedBounds: vi.fn().mockResolvedValue(true),
    embedClose: vi.fn().mockResolvedValue(true),
  },
  jpasmr: {
    search: vi.fn().mockResolvedValue({ ok: true, data: { works: [], total: 0, limit: 24, offset: 0 } }),
    getTracks: vi.fn().mockResolvedValue({ ok: true, data: { tree: [], rj: '' } }),
  },
  store: {
    get: vi.fn().mockResolvedValue(undefined),
    set: vi.fn().mockResolvedValue(true),
    delete: vi.fn().mockResolvedValue(true),
  },
  asmrOne: {
    search: vi.fn().mockResolvedValue({ ok: true, data: { works: [], pagination: { currentPage: 1, pageSize: 20, totalCount: 0 } } }),
    getWork: vi.fn().mockResolvedValue({ ok: true, data: null }),
    getTracks: vi.fn().mockResolvedValue({ ok: true, data: { tree: [], flattened: [] } }),
    getEndpoints: vi.fn().mockResolvedValue([]),
    login: vi.fn().mockResolvedValue({ success: false, error: 'not implemented' }),
    logout: vi.fn().mockResolvedValue(false),
    getAuthStatus: vi.fn().mockResolvedValue(null),
    getPopular: vi.fn().mockResolvedValue({ ok: true, data: { works: [], pagination: { currentPage: 1, pageSize: 20, totalCount: 0 } } }),
    getNew: vi.fn().mockResolvedValue({ ok: true, data: { works: [], pagination: { currentPage: 1, pageSize: 20, totalCount: 0 } } }),
    getByTag: vi.fn().mockResolvedValue({ ok: true, data: { works: [], pagination: { currentPage: 1, pageSize: 20, totalCount: 0 } } }),
    getMyWorks: vi.fn().mockResolvedValue({ ok: true, data: { works: [], pagination: { currentPage: 1, pageSize: 20, totalCount: 0 } } }),
    markProgress: vi.fn().mockResolvedValue({ ok: true, data: { message: 'ok' } }),
  },
  download: {
    start: vi.fn().mockResolvedValue({ ok: false, error: 'not implemented' }),
    list: vi.fn().mockResolvedValue([]),
    cancel: vi.fn().mockResolvedValue(false),
    pause: vi.fn().mockResolvedValue(false),
    resume: vi.fn().mockResolvedValue({ ok: false, error: 'not implemented' }),
    retry: vi.fn().mockResolvedValue({ ok: false, error: 'not implemented' }),
    showInFolder: vi.fn().mockResolvedValue(false),
    listWorkFiles: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    clearCompleted: vi.fn().mockResolvedValue(0),
    remove: vi.fn().mockResolvedValue(true),
  },
  // 主进程 net.fetch 代理 — 跨域文件预览
  fetchUrl: vi.fn().mockResolvedValue({ ok: true, base64: '', contentType: 'text/plain', size: 0 }),
  onScanProgress: vi.fn(() => vi.fn()),
  onScanComplete: vi.fn(() => vi.fn()),
  onScanError: vi.fn(() => vi.fn()),
  onDownloadProgress: vi.fn(() => vi.fn()),
  onDownloadComplete: vi.fn(() => vi.fn()),
  onDownloadError: vi.fn(() => vi.fn()),
  platform: process.platform,
};

// 注入到 globalThis (env.d.ts 声明的 window.electronAPI)
(globalThis as any).window = globalThis;
window.electronAPI = mockElectronAPI;
