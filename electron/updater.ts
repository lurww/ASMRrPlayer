// 自动更新（electron-updater）
//
// 设计取舍：
// - 只在打包环境启用。开发模式下没有 app-update.yml / 发布源，检查必然报错，直接返回 unsupported。
// - 检查与下载都交给 electron-updater（autoDownload），渲染进程只负责展示状态 → 主进程推送 EVENTS.UPDATE_STATUS。
// - 用 createRequire 加载：electron-updater 是 CJS 包，在 ESM 主进程里 named import 依赖 cjs-module-lexer 的静态分析，
//   一旦分析不出就变成语法错误，require 更稳。
import { app, BrowserWindow, safeStorage } from 'electron';
import { createRequire } from 'node:module';
import { EVENTS } from '../shared/ipc.js';
import { describeUpdateError } from '../shared/updateErrors.js';
import type { UpdateStatus } from '../shared/types.js';

const nodeRequire = createRequire(import.meta.url);
type UpdaterModule = typeof import('electron-updater');

// 私有仓库：GitHub 源必须带 token 才能读到 Release 资产（匿名请求直接 404）
// 仓库信息与 package.json → build.publish 保持一致
const GITHUB_OWNER = 'lurww';
const GITHUB_REPO = 'ASMRrPlayer';
const TOKEN_ENC = 'update.githubTokenEnc';
const TOKEN_PLAIN = 'update.githubToken';

interface TokenStore {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
  delete: (key: string) => void;
}

let tokenStore: TokenStore | null = null;

export function initUpdaterStore(store: TokenStore): void {
  tokenStore = store;
}

/** token 来源：环境变量（方便调试）→ 加密落盘（设置页填写）→ 旧版明文 */
function resolveTokenInfo(): { token: string; source: 'env' | 'store' | 'none' } {
  const envToken = process.env.ASMRRPLAYER_GH_TOKEN || process.env.GH_TOKEN;
  if (envToken && envToken.trim()) return { token: envToken.trim(), source: 'env' };
  if (!tokenStore) return { token: '', source: 'none' };
  const enc = tokenStore.get(TOKEN_ENC);
  if (typeof enc === 'string' && enc) {
    try {
      return { token: safeStorage.decryptString(Buffer.from(enc, 'base64')), source: 'store' };
    } catch {
      return { token: '', source: 'none' };
    }
  }
  const legacy = tokenStore.get(TOKEN_PLAIN);
  return typeof legacy === 'string' && legacy
    ? { token: legacy, source: 'store' }
    : { token: '', source: 'none' };
}

function resolveToken(): string {
  return resolveTokenInfo().token;
}

/** 保存 GitHub Token；传空串表示清除 */
export function saveUpdateToken(raw: string): boolean {
  if (!tokenStore) return false;
  const token = raw.trim();
  if (!token) {
    tokenStore.delete(TOKEN_ENC);
    tokenStore.delete(TOKEN_PLAIN);
    return true;
  }
  if (safeStorage.isEncryptionAvailable()) {
    try {
      tokenStore.set(TOKEN_ENC, safeStorage.encryptString(token).toString('base64'));
      tokenStore.delete(TOKEN_PLAIN);
      return true;
    } catch {
      // 加密不可用时降级（功能优先）
    }
  }
  tokenStore.set(TOKEN_PLAIN, token);
  return true;
}

/** 只回传「是否已配置 + 尾号 + 来源」，token 本身不下发到渲染进程 */
export function updateTokenStatus(): { configured: boolean; hint: string; source: 'env' | 'store' | 'none' } {
  const { token, source } = resolveTokenInfo();
  if (!token) return { configured: false, hint: '', source: 'none' };
  return {
    configured: true,
    hint: token.length > 4 ? `****${token.slice(-4)}` : '****',
    source,
  };
}

let updaterModule: UpdaterModule | null = null;
let moduleLoadFailed = false;

function getUpdater(): UpdaterModule | null {
  if (updaterModule) return updaterModule;
  if (moduleLoadFailed) return null;
  try {
    updaterModule = nodeRequire('electron-updater') as UpdaterModule;
    return updaterModule;
  } catch (err: any) {
    moduleLoadFailed = true;
    console.warn('[ASMRrPlayer] electron-updater 加载失败，自动更新不可用:', err?.message ?? err);
    return null;
  }
}

let initialized = false;
let checking = false;
/** 最近一次状态：渲染进程首次挂载时通过 APP_CHECK_UPDATE 或直接读这份快照 */
let lastStatus: UpdateStatus = { state: 'idle' };

function publish(status: UpdateStatus): void {
  lastStatus = status;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(EVENTS.UPDATE_STATUS, status);
  }
}

export function getUpdateStatus(): UpdateStatus {
  return lastStatus;
}

/** 启动时调用一次：绑定事件 + 延迟做一次静默检查 */
export function initUpdater(): void {
  if (initialized) return;
  initialized = true;

  if (!app.isPackaged) {
    publish({ state: 'unsupported', message: '开发模式不检查更新' });
    return;
  }

  const updater = getUpdater();
  if (!updater) {
    publish({ state: 'unsupported', message: '更新模块不可用' });
    return;
  }

  const { autoUpdater } = updater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // 默认 logger 会往 stdout 打一堆 DEBUG，打包后没人看；只保留 warn / error
  autoUpdater.logger = {
    info: () => {},
    debug: () => {},
    warn: (...args: unknown[]) => console.warn('[updater]', ...args),
    error: (...args: unknown[]) => console.error('[updater]', ...args),
  };

  autoUpdater.on('checking-for-update', () => publish({ state: 'checking' }));

  autoUpdater.on('update-available', (info) => {
    publish({ state: 'available', version: info?.version });
  });

  autoUpdater.on('update-not-available', (info) => {
    publish({ state: 'latest', version: info?.version });
  });

  autoUpdater.on('download-progress', (progress) => {
    publish({
      state: 'downloading',
      version: lastStatus.version,
      percent: Math.max(0, Math.min(100, Math.round(progress?.percent ?? 0))),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    publish({ state: 'downloaded', version: info?.version });
  });

  autoUpdater.on('error', (err) => {
    const raw = err?.message ?? String(err);
    // 原始错误只进终端，界面上只给一句可操作的说明
    console.warn('[ASMRrPlayer] 更新检查失败:', raw);
    publish({ state: 'error', message: describeUpdateError(raw, Boolean(resolveToken())) });
  });

  // 启动后 20s 再查：别和窗口首屏、库扫描抢网络
  setTimeout(() => { void checkForUpdates(false); }, 20_000);
}

/** 有 token 时用显式 feed 覆盖 app-update.yml；没有则沿用打包生成的配置 */
function applyFeed(updater: UpdaterModule): void {
  const token = resolveToken();
  if (!token) return;
  try {
    updater.autoUpdater.setFeedURL({
      provider: 'github',
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
      private: true,
      token,
    });
  } catch (err: any) {
    console.warn('[ASMRrPlayer] 设置更新源失败:', err?.message ?? err);
  }
}

/** 手动 / 自动检查更新；返回值是当前状态快照 */
export async function checkForUpdates(manual: boolean): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    publish({ state: 'unsupported', message: '开发模式不检查更新', manual });
    return lastStatus;
  }
  const updater = getUpdater();
  if (!updater) {
    publish({ state: 'unsupported', message: '更新模块不可用', manual });
    return lastStatus;
  }
  if (checking) return lastStatus;

  checking = true;
  publish({ state: 'checking', manual });

  applyFeed(updater);
  try {
    await updater.autoUpdater.checkForUpdates();
  } catch (err: any) {
    // 事件里也会推 error，这里兜住 checkForUpdates 抛出的同步异常（例如 app-update.yml 缺失）
    const raw = err?.message ?? String(err);
    console.warn('[ASMRrPlayer] 更新检查失败:', raw);
    publish({ state: 'error', message: describeUpdateError(raw, Boolean(resolveToken())), manual });
  } finally {
    checking = false;
  }
  return lastStatus;
}

/** 退出并安装已下载的更新；调用失败返回 false（例如还没下载完） */
export function installUpdate(): boolean {
  const updater = getUpdater();
  if (!updater || lastStatus.state !== 'downloaded') return false;
  try {
    // isSilent = false（显示安装界面），isForceRunAfter = true（装完自动启动）
    setImmediate(() => updater.autoUpdater.quitAndInstall(false, true));
    return true;
  } catch (err: any) {
    console.error('[ASMRrPlayer] 安装更新失败:', err?.message ?? err);
    return false;
  }
}
