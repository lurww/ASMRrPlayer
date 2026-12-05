// 自动更新（electron-updater）
//
// 设计取舍：
// - 只在打包环境启用。开发模式下没有 app-update.yml / 发布源，检查必然报错，直接返回 unsupported。
// - 检查与下载都交给 electron-updater（autoDownload），渲染进程只负责展示状态 → 主进程推送 EVENTS.UPDATE_STATUS。
// - 仓库是公开的，Release 资产可匿名读取，不需要也不接受 GitHub Token。
// - 用 createRequire 加载：electron-updater 是 CJS 包，在 ESM 主进程里 named import 依赖 cjs-module-lexer 的静态分析，
//   一旦分析不出就变成语法错误，require 更稳。
import { app, BrowserWindow, net } from 'electron';
import { createRequire } from 'node:module';
import { EVENTS } from '../shared/ipc.js';
import { describeUpdateError } from '../shared/updateErrors.js';
import type { UpdateStatus } from '../shared/types.js';

const nodeRequire = createRequire(import.meta.url);
type UpdaterModule = typeof import('electron-updater');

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

// === 更新内容（Release Notes）===
// 公开仓库：优先用 electron-updater 解析到的 releaseNotes，缺失时按 tag 读取 GitHub Release 正文。
const GITHUB_OWNER = 'lurww';
const GITHUB_REPO = 'ASMRrPlayer';
const notesCache = new Map<string, string>();

/** electron-updater 的 releaseNotes 可能是字符串，也可能是 [{ version, note }] */
function notesFromInfo(info: any): string {
  const raw = info?.releaseNotes;
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((item) => (typeof item === 'string' ? item : item?.note ?? ''))
      .filter(Boolean)
      .join('\n\n')
      .trim();
  }
  return '';
}

/** 公开仓库按 tag 取 Release 正文（匿名可读）；失败时静默返回空，不影响更新本身 */
async function fetchReleaseNotes(version?: string): Promise<string> {
  if (!version) return '';
  const cached = notesCache.get(version);
  if (cached !== undefined) return cached;
  for (const tag of [`v${version}`, version]) {
    try {
      const res = await net.fetch(
        `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tags/${encodeURIComponent(tag)}`,
        { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ASMRrPlayer' } }
      );
      if (!res.ok) continue;
      const json: any = await res.json();
      const body = typeof json?.body === 'string' ? json.body.trim() : '';
      notesCache.set(version, body);
      return body;
    } catch {
      // 网络不可用：降级为不展示更新内容
    }
  }
  notesCache.set(version, '');
  return '';
}

/** 补写更新内容时不要覆盖已推进的状态（可能已经下载完成） */
function publishNotes(version: string | undefined, notes: string): void {
  if (!version || !notes || lastStatus.version !== version) return;
  if (!['available', 'downloading', 'downloaded'].includes(lastStatus.state)) return;
  if (lastStatus.releaseNotes === notes) return;
  publish({ ...lastStatus, releaseNotes: notes });
}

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
    const version = info?.version;
    const notes = notesFromInfo(info);
    publish({
      state: 'available',
      version,
      releaseName: info?.releaseName || undefined,
      releaseNotes: notes || (lastStatus.version === version ? lastStatus.releaseNotes : undefined),
    });
    if (!notes) void fetchReleaseNotes(version).then((text) => publishNotes(version, text));
  });

  autoUpdater.on('update-not-available', (info) => {
    publish({ state: 'latest', version: info?.version });
  });

  autoUpdater.on('download-progress', (progress) => {
    publish({
      state: 'downloading',
      version: lastStatus.version,
      releaseName: lastStatus.releaseName,
      releaseNotes: lastStatus.releaseNotes,
      percent: Math.max(0, Math.min(100, Math.round(progress?.percent ?? 0))),
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    const version = info?.version;
    const notes = notesFromInfo(info);
    publish({
      state: 'downloaded',
      version,
      releaseName: info?.releaseName || lastStatus.releaseName,
      releaseNotes: notes || (lastStatus.version === version ? lastStatus.releaseNotes : undefined),
    });
    if (!notes && !lastStatus.releaseNotes) {
      void fetchReleaseNotes(version).then((text) => publishNotes(version, text));
    }
  });

  autoUpdater.on('error', (err) => {
    const raw = err?.message ?? String(err);
    // 原始错误只进终端，界面上只给一句可操作的说明
    console.warn('[ASMRrPlayer] 更新检查失败:', raw);
    publish({ state: 'error', message: describeUpdateError(raw) });
  });

  // 启动后 20s 再查：别和窗口首屏、库扫描抢网络
  setTimeout(() => { void checkForUpdates(false); }, 20_000);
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

  try {
    await updater.autoUpdater.checkForUpdates();
  } catch (err: any) {
    // 事件里也会推 error，这里兜住 checkForUpdates 抛出的同步异常（例如 app-update.yml 缺失）
    const raw = err?.message ?? String(err);
    console.warn('[ASMRrPlayer] 更新检查失败:', raw);
    publish({ state: 'error', message: describeUpdateError(raw), manual });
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
