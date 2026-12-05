// 自动更新（electron-updater）
//
// 设计取舍：
// - 只在打包环境启用。开发模式下没有 app-update.yml / 发布源，检查必然报错，直接返回 unsupported。
// - 检查与下载都交给 electron-updater（autoDownload），渲染进程只负责展示状态 → 主进程推送 EVENTS.UPDATE_STATUS。
// - 仓库是公开的，Release 资产可匿名读取，不需要也不接受 GitHub Token。
// - 用 createRequire 加载：electron-updater 是 CJS 包，在 ESM 主进程里 named import 依赖 cjs-module-lexer 的静态分析，
//   一旦分析不出就变成语法错误，require 更稳。
import { app, BrowserWindow } from 'electron';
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
