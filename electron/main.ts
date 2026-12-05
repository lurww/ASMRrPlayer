// Electron 主进程入口
import { app, BrowserWindow, WebContentsView, ipcMain, dialog, shell, protocol, net, session, safeStorage, screen, Tray, Menu, Notification, nativeImage } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { exec } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import type { Stats } from 'node:fs';
import { IPC, EVENTS } from '../shared/ipc.js';
import { KvStore } from './storage/kv.js';
import { LibraryDb } from './storage/library-db.js';
import { buildBackup, parseBackup, restoreDataFiles } from './storage/backup.js';
import { migrateLegacyStore } from './storage/legacy.js';
import { LibraryWatcher, shouldIgnoreLibraryEvent } from './library-watch.js';
import type { Track } from '../shared/types.js';
import {
  searchWorks,
  getWorkDetails,
  getTracks,
  flattenTracks,
  ASMRONE_ENDPOINTS,
  getPopular,
  getNew,
  getWorksPage,
  getWorksByTag,
  type AsmrOneAuth,
} from './api-clients/asmrone.js';
import {
  initDownloader,
  startDownload as _startDownload,
  listDownloads,
  cancelDownload,
  pauseDownload,
  resumeDownload,
  retryDownload,
  removeDownload,
  getDownload,
  clearCompleted,
} from './downloader.js';
import type { DownloadWorkMeta } from '../shared/types.js';
import { getWorkByCode, searchWorks as searchDlsiteWorks } from './api-clients/dlsite.js';
import { searchJpAsmr, getJpAsmrTracks } from './api-clients/jpasmr.js';
import { jpAsmrItemToWork } from '../shared/jpasmr.js';
import {
  initAiStore,
  translateLines,
  saveApiKey,
  apiKeyStatus,
  testApiKey,
} from './ai/translator.js';
import { parseFile } from 'music-metadata';
import { pickEmbeddedLyrics, type EmbeddedLyrics } from '../shared/embeddedLyrics.js';
import { mimeTypeFor } from '../shared/mime.js';
import { checkForUpdates, getUpdateStatus, initUpdater, initUpdaterStore, installUpdate, saveUpdateToken, updateTokenStatus } from './updater.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;

// Windows 系统媒体键 / 媒体面板（SMTC）支持；必须在 app ready 之前设置
app.commandLine.appendSwitch('enable-features', 'HardwareMediaKeyHandling,MediaSessionService');

// 注意：终端乱码的修复**不在**这里 —— Electron 是 GUI 子系统进程，它的 stdout 是
// npm/cmd 建立的管道而不是控制台；在这里 execSync('chcp 65001') 只会改到一个
// 新建的隐藏控制台，可见终端（默认 GBK 代码页）解码不变，中文/日文日志仍然乱码。
// 正确做法是在 package.json 的 predev/prebuild 里执行 `chcp 65001`：
// npm 用附着在可见终端上的 cmd.exe 执行 scripts，chcp 会真正切换该控制台的代码页，
// 且对整个终端会话持续生效（包括后续 vite / electron 的 UTF-8 输出）。

// === 便携 / 受限环境逃生口 ===
// 某些终端（IDE 内嵌终端、沙箱终端）会把 %APPDATA% 设为只读，Electron 写配置会直接 EPERM。
// 此时可用 ASMRRPLAYER_USER_DATA_DIR 把配置目录指到可写位置，例如 ASMRRPLAYER_USER_DATA_DIR=./.asmrrplayer-data
const userDataOverride = process.env.ASMRRPLAYER_USER_DATA_DIR;
if (userDataOverride) {
  const resolvedUserData = path.resolve(userDataOverride);
  try {
    fs.mkdirSync(resolvedUserData, { recursive: true });
    app.setPath('userData', resolvedUserData);
  } catch (err: any) {
    console.error('[ASMRrPlayer] ASMRRPLAYER_USER_DATA_DIR 不可用，继续使用默认目录:', err?.message ?? err);
  }
}

// === 存储实例（延迟到 app.whenReady 后初始化）===
// 配置拆成 data/*.json（settings / state / cache / secure），曲库在 data/library.db
let kv: KvStore | null = null;
let libraryDb: LibraryDb | null = null;
let dataDir = '';
let allTracks: Track[] = [];
let scanPaths: string[] = [];
let trackIdCounter = 1;

let mainWindow: BrowserWindow | null = null;
/** 托盘实例：存在时关闭窗口只隐藏，不退出 */
let tray: Tray | null = null;
/** 是否正在真正退出（区分「关闭窗口」与「退出应用」） */
let isQuitting = false;

const isDev = Boolean(VITE_DEV_SERVER_URL);

// === 启动诊断日志（仅开发环境）===
// 主进程如果「静默退出」，终端里可能什么都看不到（stdout 没接到管道）。
// 这里额外写一份到临时目录，出问题时先看它：%TEMP%\asmrrplayer-startup.log
const startupLogFile = path.join(os.tmpdir(), 'asmrrplayer-startup.log');

/** 调试日志：打包后不输出，避免生产环境日志噪音（错误仍用 console.error） */
function debugLog(...args: unknown[]): void {
  if (!app.isPackaged) console.log(...args);
}

function startupLog(msg: string): void {
  if (app.isPackaged) return;
  try {
    fs.appendFileSync(startupLogFile, `${new Date().toISOString()} [pid ${process.pid}] ${msg}\n`);
  } catch { /* ignore */ }
  debugLog(`[ASMRrPlayer] ${msg}`);
}

startupLog(`main module loaded (dev=${isDev}, packaged=${app.isPackaged})`);

// 注意：这里**不**注册全局 uncaughtException / unhandledRejection 拦截。
// 之前为了压掉 EPERM 写盘失败的模态框加过，但那是把「所有未捕获异常」都吞掉，
// 会掩盖真正的启动/逻辑错误。写盘失败已经在 safeStoreSet() 里就地处理，不需要全局兜底。

// === 单实例锁（仅生产模式）===
// 双开会让两个进程并发写同一份数据（后写覆盖先写），播放位置 / 下载队列 / 历史都会丢。
// 但开发模式下 vite-plugin-electron 会重启 Electron：旧进程还没退干净时，新进程拿不到锁会直接 app.quit()，
// 而插件的 `child.once('exit', process.exit)` 会把整个 vite 一起带退 —— 现象就是 `npm run dev` 直接结束、窗口不出现。
// 所以开发模式跳过单实例锁，生命周期交给插件管理。
const gotSingleInstanceLock = isDev || app.requestSingleInstanceLock();
startupLog(`single-instance lock acquired=${gotSingleInstanceLock} (dev=${isDev})`);

if (!gotSingleInstanceLock) {
  console.error('[ASMRrPlayer] 已有 ASMRrPlayer 实例在运行，本次启动退出。若确认没有运行中的实例，请先结束残留的 electron.exe 再重试。');
  startupLog('lock not acquired -> app.quit()');
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

// Windows 通知 / 托盘的应用标识（否则通知会显示 electron.app 的默认名称）
if (process.platform === 'win32') app.setAppUserModelId('com.asmrrplayer.pc');

// === 媒体文件白名单 ===
// local-media: 协议只允许读取「库内音轨」+「封面缓存目录」，避免渲染进程借协议读取任意文件
let allowedFiles = new Set<string>();
const allowedRoots: string[] = [];
let coversDir = '';

function normalizePath(p: string): string {
  // Windows 路径大小写不敏感；统一 resolve + lowercase 后比较
  return path.resolve(p).toLowerCase();
}

function rebuildAllowedFiles(): void {
  const next = new Set<string>();
  for (const t of allTracks) {
    if (t.path) next.add(normalizePath(t.path));
  }
  allowedFiles = next;
}

function isAllowedMediaPath(filePath: string): boolean {
  const resolved = normalizePath(filePath);
  if (allowedFiles.has(resolved)) return true;
  return allowedRoots.some((root) => {
    const r = normalizePath(root);
    return resolved === r || resolved.startsWith(r + path.sep);
  });
}

// === 高频更新的落盘节流 ===
// 渲染进程每 10s 上报一次播放位置；主进程最多 60s 写一次盘，退出前强制 flush。
// 曲库在 SQLite 里，单条更新只 UPDATE 一行，不再重写整个曲库。
const TRACKS_FLUSH_INTERVAL_MS = 60_000;
/** 结构性变更（扫描 / 刷新 / 删除路径）→ 全量重写曲库表 */
let tracksFullDirty = false;
/** 单条变更（播放位置 / 收藏 / 元数据补齐）→ 只 upsert 这些 id */
const dirtyTrackIds = new Set<number>();
let lastTracksFlushAt = 0;
let tracksFlushTimer: ReturnType<typeof setTimeout> | null = null;

function markTracksDirty(): void {
  tracksFullDirty = true;
  dirtyTrackIds.clear();
}

/** 只标记指定曲目需要写回（高频路径） */
function markTracksDirtyByIds(ids: Iterable<number>): void {
  if (tracksFullDirty) return;
  for (const id of ids) dirtyTrackIds.add(id);
  scheduleTracksFlush();
}

function scheduleTracksFlush(): void {
  if (tracksFlushTimer) return;
  const wait = Math.max(0, TRACKS_FLUSH_INTERVAL_MS - (Date.now() - lastTracksFlushAt));
  tracksFlushTimer = setTimeout(() => {
    tracksFlushTimer = null;
    flushTracks();
  }, wait);
}

function flushTracks(): void {
  if (!libraryDb || (!tracksFullDirty && dirtyTrackIds.size === 0)) return;
  const full = tracksFullDirty;
  const ids = full ? [] : [...dirtyTrackIds];
  lastTracksFlushAt = Date.now();
  // 写失败（磁盘满 / 杀软占用 / 受限终端里 %APPDATA% 只读）不能让主进程崩，
  // 保留 dirty 标记，等下一次心跳再试。
  const ok = full
    ? libraryDb.replaceTracks(allTracks)
    : libraryDb.upsertTracks(ids.map((id) => allTracks.find((t) => t.id === id)).filter((t): t is Track => !!t));
  if (!ok) return;
  if (full) {
    tracksFullDirty = false;
    dirtyTrackIds.clear();
  } else {
    for (const id of ids) dirtyTrackIds.delete(id);
  }
}

function reportWriteFailure(key: string, err: any): void {
  storageWritable = false;
  if (!persistenceErrorLogged) {
    persistenceErrorLogged = true;
    console.error(
      `[ASMRrPlayer] failed to persist "${key}" (${err?.code ?? 'UNKNOWN'}: ${err?.message ?? err}).` +
      `\n  Cannot write to ${app.getPath('userData')}; playback positions / settings / downloads / history will NOT be saved.` +
      '\n  Typical cause: sandboxed terminal (IDE embedded / file sandbox) or read-only directory.' +
      ' Run in a normal Windows terminal, or set ASMRRPLAYER_USER_DATA_DIR to a writable folder.'
    );
    startupLog(`store.set(${key}) failed: ${err?.code ?? err?.message ?? err}`);
  }
}

/** 配置目录当前是否可写（启动自检 + 每次写盘结果都会更新），渲染进程通过 IPC 读取并显示提示 */
let persistenceErrorLogged = false;
let storageWritable = true;

function safeStoreSet(key: string, value: unknown): boolean {
  if (!kv) return false;
  try {
    // 实际写盘由 JsonFile 合并节流完成：成功 / 失败通过 onWriteOk / onWriteError 回调反映到 storageWritable
    kv.set(key, value);
    return true;
  } catch (err: any) {
    reportWriteFailure(key, err);
    return false;
  }
}

function safeStoreDelete(key: string): boolean {
  if (!kv) return false;
  try {
    return kv.delete(key);
  } catch (err: any) {
    console.error(`[ASMRrPlayer] 删除 ${key} 失败:`, err?.code ?? err?.message ?? err);
    return false;
  }
}

// === asmr.one 凭据存储 ===
// token 落盘前用 Electron safeStorage（Windows 上是 DPAPI，绑定当前用户）加密；
// 旧版本留下的明文 asmrOne.auth 会在读取时自动迁移成 asmrOne.authEnc。
//
// ⚠️ 加密副本的键保持为 AUTH_KEY 的兄弟键（asmrOne.authEnc），不要改成 'asmrOne.auth.enc'：
// 老版本就是这么存的，改键名会让已有登录态失效，需要重新登录一次。
const AUTH_KEY = 'asmrOne.auth';
const AUTH_ENC_KEY = 'asmrOne.authEnc';

function readStoredAuth(): AsmrOneAuth | null {
  if (!kv) return null;

  const enc = kv.get<string>(AUTH_ENC_KEY);
  if (typeof enc === 'string' && enc) {
    try {
      return JSON.parse(safeStorage.decryptString(Buffer.from(enc, 'base64'))) as AsmrOneAuth;
    } catch (err: any) {
      console.error('[ASMRrPlayer] 解密 asmr.one 凭据失败，按未登录处理:', err?.message ?? err);
      return null;
    }
  }

  // 旧版明文 → 迁移
  const legacy = kv.get<AsmrOneAuth>(AUTH_KEY) ?? null;
  if (legacy) {
    writeStoredAuth(legacy);
    // 只有加密副本确实写成功才删明文；降级写回明文时必须保留，否则下次启动会丢登录态。
    // 注意 AUTH_ENC_KEY 与 AUTH_KEY 同级，这里的删除不会波及加密副本。
    if (kv.get(AUTH_ENC_KEY)) safeStoreDelete(AUTH_KEY);
  }
  return legacy;
}

function writeStoredAuth(auth: AsmrOneAuth | null): void {
  if (!kv) return;
  if (!auth) {
    safeStoreDelete(AUTH_ENC_KEY);
    safeStoreDelete(AUTH_KEY);
    return;
  }
  if (safeStorage.isEncryptionAvailable()) {
    try {
      const blob = safeStorage.encryptString(JSON.stringify(auth)).toString('base64');
      if (safeStoreSet(AUTH_ENC_KEY, blob)) safeStoreDelete(AUTH_KEY);
      return;
    } catch (err: any) {
      console.error('[ASMRrPlayer] 加密 asmr.one 凭据失败，降级为明文存储:', err?.message ?? err);
    }
  }
  // 系统不支持加密时降级（保证功能可用）
  safeStoreSet(AUTH_KEY, auth);
}

// === 自定义协议: local-media: ===
// 用 HEX 编码（只有 0-9 a-f），避免 Electron URL host 强制小写导致 base64 解码失败
function encodeMediaUrl(filePath: string): string {
  const hex = Buffer.from(filePath, 'utf-8').toString('hex');
  return `local-media:${hex}`;
}

function decodeMediaUrl(localUrl: string): string | null {
  try {
    // 去掉 scheme 前缀 + 尾部斜杠（Electron 可能追加）
    let hex = localUrl.replace(/^local-media:\/?\/?/, '');
    hex = hex.replace(/\/+$/, '');
    // URL decode（路径里的特殊字符可能被编码）
    hex = decodeURIComponent(hex);
    // 只接受合法 hex，避免把畸形 URL 交给 Buffer 静默截断
    if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
    return Buffer.from(hex, 'hex').toString('utf-8');
  } catch (e) {
    console.error('[local-media] 解码失败:', localUrl, e);
    return null;
  }
}

/** 解析 Range 头（支持 bytes=0- / bytes=100-200 / bytes=-500），非法返回 null */
function parseRangeHeader(range: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return null;

  const [, startStr, endStr] = match;
  let start: number;
  let end: number;

  if (startStr === '' && endStr !== '') {
    // bytes=-500 → 最后 500 字节
    const suffixLength = Number(endStr);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else if (startStr === '') {
    return null;
  } else {
    start = Number(startStr);
    end = endStr === '' ? size - 1 : Math.min(Number(endStr), size - 1);
  }

  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (start < 0 || start >= size || end < start) return null;
  return { start, end };
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'local-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, bypassCSP: true, corsEnabled: true } }
]);

// 文件扩展名 → MIME 类型映射见 shared/mime.ts（渲染层测试可覆盖）

// === 窗口尺寸 / 位置记忆 ===
// 记住用户调整后的窗口大小与位置；最大化状态单独记，下次启动保持。
const WINDOW_STATE_KEY = 'windowState';
const WINDOW_MIN_WIDTH = 800;
const WINDOW_MIN_HEIGHT = 600;

type SavedWindowState = {
  x?: number; y?: number;
  width?: number; height?: number;
  maximized?: boolean;
};

/**
 * 读取上次的窗口状态：
 * - 尺寸限制在 [最小尺寸, 主屏工作区] 之间，避免外接屏拔掉后窗口比当前屏幕还大
 * - 位置只在仍落在某个显示器的可见范围内时使用，否则交给系统默认摆放
 */
function readWindowState(): { width: number; height: number; x?: number; y?: number; maximized: boolean } {
  const fallback = { width: 1280, height: 800, maximized: false };
  const saved = kv?.get<SavedWindowState>(WINDOW_STATE_KEY);
  if (!saved || typeof saved !== 'object') return fallback;

  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const rawW = Number(saved.width);
  const rawH = Number(saved.height);
  const width = Math.min(
    Math.max(WINDOW_MIN_WIDTH, Number.isFinite(rawW) ? Math.round(rawW) : fallback.width),
    workArea.width,
  );
  const height = Math.min(
    Math.max(WINDOW_MIN_HEIGHT, Number.isFinite(rawH) ? Math.round(rawH) : fallback.height),
    workArea.height,
  );

  const x = Number(saved.x);
  const y = Number(saved.y);
  const hasPos = Number.isFinite(x) && Number.isFinite(y);
  // 至少 80×40 的窗口区域落在某个屏幕内，才认为位置可用
  const onScreen = hasPos && screen.getAllDisplays().some((d) => {
    const b = d.bounds;
    return x + 80 > b.x && x < b.x + b.width - 80 && y + 40 > b.y && y < b.y + b.height - 40;
  });

  return {
    width,
    height,
    ...(onScreen ? { x: Math.round(x), y: Math.round(y) } : {}),
    maximized: !!saved.maximized,
  };
}

let windowStateTimer: ReturnType<typeof setTimeout> | null = null;

/** 保存当前窗口状态（最大化时用 getNormalBounds，保证下次还原尺寸正确） */
function saveWindowState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized() || mainWindow.isFullScreen()) return;
  const normal = mainWindow.getNormalBounds();
  safeStoreSet(WINDOW_STATE_KEY, { ...normal, maximized: mainWindow.isMaximized() });
}

function scheduleSaveWindowState(): void {
  if (windowStateTimer) clearTimeout(windowStateTimer);
  windowStateTimer = setTimeout(() => {
    windowStateTimer = null;
    saveWindowState();
  }, 400);
}

function createWindow() {
  const saved = readWindowState();
  mainWindow = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    ...(saved.x !== undefined && saved.y !== undefined ? { x: saved.x, y: saved.y } : {}),
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    frame: true,
    backgroundColor: '#1c1b1f',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      // 渲染进程只通过 window.electronAPI 访问主进程能力；开启 nodeIntegration 会让任意 XSS 变成任意文件读取 / RCE
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      // 后台播放时窗口可能被最小化 / 完全遮挡：关闭节流，保证歌词推送、进度更新继续
      backgroundThrottling: false
    }
  });

  // 恢复上次的最大化状态
  if (saved.maximized) mainWindow.maximize();

  // 记住窗口尺寸 / 位置：拖动或缩放后 400ms 落盘，关闭时再补一次（防抖未触发的情况）
  mainWindow.on('resize', scheduleSaveWindowState);
  mainWindow.on('move', scheduleSaveWindowState);
  mainWindow.on('close', (event) => {
    if (windowStateTimer) { clearTimeout(windowStateTimer); windowStateTimer = null; }
    saveWindowState();
    // 配置写盘是 400ms 合并的，关窗时立即落盘（before-quit 早于窗口 close，来不及带上这次状态）
    kv?.flushSync();
    // 有托盘时关闭窗口只是隐藏，应用继续在后台播放
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  if (VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // 站外链接交给系统浏览器；禁止应用窗口被导航到站外页面，也禁止开无 preload 的子窗口
  const isInternalUrl = (url: string): boolean =>
    VITE_DEV_SERVER_URL ? url.startsWith(VITE_DEV_SERVER_URL) : url.startsWith('file://');

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isInternalUrl(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });

  // 把渲染进程 console 转储到主进程终端 — 方便抓 React crash
  mainWindow.webContents.on('console-message', (_e, level, msg, line, source) => {
    const tag = ['DEBUG', 'INFO', 'WARN', 'ERROR'][level] ?? 'LOG';
    if (level >= 2) debugLog(`[Renderer ${tag}] ${msg}${line ? ` (${source}:${line})` : ''}`);
  });
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error(`[Renderer CRASH] reason=${details.reason} exitCode=${details.exitCode}`);
  });

  mainWindow.on('closed', () => { destroyDlsiteView(); mainWindow = null; });
}

/** 显示并聚焦主窗口（托盘 / 第二实例共用） */
function showMainWindow(): void {
  if (!mainWindow) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/** 系统托盘：菜单命令转发给渲染进程，播放控制仍由 playerStore 统一处理 */
function createTray(): void {
  if (tray) return;
  const iconPath = path.join(app.getAppPath(), 'build', 'tray.png');
  const image = nativeImage.createFromPath(iconPath);
  try {
    tray = new Tray(image);
  } catch (err: any) {
    console.warn('[ASMRrPlayer] 托盘图标加载失败:', err?.message ?? err);
    return;
  }
  tray.setToolTip('ASMRrPlayer');
  const send = (command: 'toggle' | 'prev' | 'next') => {
    mainWindow?.webContents.send(EVENTS.TRAY_COMMAND, command);
  };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示 ASMRrPlayer', click: showMainWindow },
    { type: 'separator' },
    { label: '播放 / 暂停', click: () => send('toggle') },
    { label: '上一首', click: () => send('prev') },
    { label: '下一首', click: () => send('next') },
    { type: 'separator' },
    { label: '退出', click: () => { isQuitting = true; app.quit(); } },
  ]));
  tray.on('click', showMainWindow);
}

// === 主进程 IPC handlers ===
import { SCAN_CANCELLED, scanFolderForAudio, parseDownloadFileName, rjCodeFromPath } from './library-scanner.js';

ipcMain.handle(IPC.DIALOG_SELECT_FOLDER, async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle(IPC.DIALOG_SELECT_FILES, async (_event, filters?: Electron.FileFilter[]) => {
  if (!mainWindow) return [];
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: filters || [{ name: '音频文件', extensions: ['mp3', 'flac', 'ogg', 'wav', 'aac', 'opus', 'm4a', 'wma', 'aiff', 'ape', 'tak'] }]
  });
  if (result.canceled) return [];
  return result.filePaths;
});

ipcMain.handle(IPC.SHELL_OPEN_EXTERNAL, async (_event, url: string) => {
  await shell.openExternal(url);
  return true;
});

ipcMain.handle(IPC.APP_GET_USER_DATA_PATH, () => app.getPath('userData'));
ipcMain.handle(IPC.APP_GET_VERSION, () => app.getVersion());
// === 自动更新 ===
ipcMain.handle(IPC.APP_CHECK_UPDATE, (_event, manual?: boolean) => checkForUpdates(manual === true));
ipcMain.handle(IPC.APP_INSTALL_UPDATE, () => {
  // 托盘模式下 close 会拦截退出；安装更新必须真的退出
  if (!installUpdate()) return false;
  isQuitting = true;
  return true;
});
ipcMain.handle(IPC.APP_SET_UPDATE_TOKEN, (_event, token?: string) => saveUpdateToken(String(token ?? '')));
ipcMain.handle(IPC.APP_UPDATE_TOKEN_STATUS, () => updateTokenStatus());

// === 数据备份 / 恢复 ===
// 备份内容 = 整个 data 目录（library.db + settings/state/cache/secure.json）。
// 导入前把当前 data 目录整体复制到 data.bak-<时间戳>，出问题可以手工换回来。
function legacyDataFilePath(): string {
  return path.join(app.getPath('userData'), 'eara-data.json');
}

ipcMain.handle(IPC.APP_EXPORT_BACKUP, async () => {
  try {
    if (!kv) return { ok: false, error: '数据存储尚未初始化' };
    // 先把待写入的曲目与配置落盘，避免导出的备份缺最新数据
    flushTracks();
    kv.flushSync();
    const res = await dialog.showSaveDialog({
      title: '导出 ASMRrPlayer 数据备份',
      defaultPath: `asmrrplayer-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false };
    const manifest = buildBackup(dataDir);
    fs.writeFileSync(res.filePath, JSON.stringify(manifest), 'utf8');
    return { ok: true, path: res.filePath };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
});

ipcMain.handle(IPC.APP_IMPORT_BACKUP, async () => {
  try {
    if (!kv) return { ok: false, error: '数据存储尚未初始化' };
    const res = await dialog.showOpenDialog({
      title: '选择 ASMRrPlayer 数据备份',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false };
    const file = res.filePaths[0];
    const raw = fs.readFileSync(file, 'utf8');

    // 先把待写入内容解析完，格式不对时不动现有数据
    let manifest: ReturnType<typeof parseBackup> | null = null;
    let legacyStore: Record<string, unknown> | null = null;
    try {
      manifest = parseBackup(raw);
    } catch {
      // 兼容上一版备份：整个 electron-store 文件（tracks/settings/... 在顶层）
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: '不是有效的 ASMRrPlayer 备份文件' };
      }
      legacyStore = parsed as Record<string, unknown>;
    }

    // 关库 → 留档当前数据 → 写入备份 → 重新开库
    libraryDb?.close();
    if (fs.existsSync(dataDir)) {
      try {
        fs.cpSync(dataDir, `${dataDir}.bak-${Date.now()}`, { recursive: true });
      } catch {
        /* 留档失败不阻塞导入 */
      }
    }
    if (manifest) {
      restoreDataFiles(dataDir, manifest.files);
      kv.reloadAll();
    } else if (legacyStore) {
      const tmp = path.join(app.getPath('userData'), `eara-data.import-${Date.now()}.json`);
      fs.writeFileSync(tmp, raw, 'utf8');
      migrateLegacyStore(tmp, kv, libraryDb, { overwrite: true });
      kv.reloadAll();
      try { fs.unlinkSync(tmp); } catch { /* 临时文件删不掉不影响恢复 */ }
    }

    libraryDb?.open();
    const snapshot = libraryDb?.loadAll() ?? { tracks: [], scanPaths: [], downloads: [] };
    allTracks = snapshot.tracks;
    scanPaths = snapshot.scanPaths;
    trackIdCounter = allTracks.length > 0 ? Math.max(...allTracks.map(t => t.id)) + 1 : 1;
    rebuildAllowedFiles();
    syncLibraryWatcher();
    mainWindow?.webContents.send(EVENTS.SCAN_COMPLETE, { tracks: allTracks });
    return { ok: true, path: file };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
});

ipcMain.handle(IPC.APP_GET_STORAGE_STATUS, () => ({
  writable: storageWritable,
  userDataPath: app.getPath('userData'),
}));

ipcMain.handle(IPC.APP_SHUTDOWN, async () => {
  if (process.platform !== 'win32') return false;
  try {
    // 延迟 60 秒，给用户取消的机会（取消命令：shutdown /a）
    exec('shutdown /s /t 60', (err) => {
      if (err) console.error('[ASMRrPlayer] 关机命令执行失败:', err.message);
    });
    return true;
  } catch (err: any) {
    console.error('[ASMRrPlayer] 关机命令执行失败:', err?.message ?? err);
    return false;
  }
});

// === 库扫描 ===
/** 当前扫描的取消控制器（同一时间只允许一个扫描任务） */
let scanController: AbortController | null = null;

interface ScanMergeOptions {
  /** 是否落盘并刷新媒体白名单（目录监听批量处理时只写一次） */
  persist?: boolean;
  /** 是否向渲染进程广播扫描进度 / 完成事件 */
  notify?: boolean;
  progress?: boolean;
}

/** 扫描一个目录并把结果合并进 allTracks（复用给手动扫描、目录监听与下载完成入库） */
async function scanAndMergeFolder(
  folderPath: string,
  signal?: AbortSignal,
  opts: ScanMergeOptions = {},
): Promise<Track[]> {
  if (!mainWindow || !kv) return [];
  const { persist = true, notify = true, progress = true } = opts;
  const tracks = await scanFolderForAudio(folderPath, {
    coverDir: coversDir,
    signal,
    onProgress: progress
      ? (current, total, file) => {
          mainWindow?.webContents.send(EVENTS.SCAN_PROGRESS, { current, total, file });
        }
      : undefined,
  });

  const existingPaths = new Set(allTracks.map(t => t.path));
  const newTracks: Track[] = [];
  for (const t of tracks) {
    if (!existingPaths.has(t.path)) {
      t.id = trackIdCounter++;
      newTracks.push(t);
      existingPaths.add(t.path);
    } else {
      const existing = allTracks.find(x => x.path === t.path)!;
      t.id = existing.id;
      t.playCount = existing.playCount;
      t.playbackPosition = existing.playbackPosition;
      t.lastPlayedAt = existing.lastPlayedAt;
      t.favorite = existing.favorite;

      // 保留此前由 DLsite / asmr.one / 下载回调补齐的信息。
      // 重新扫描只读文件内嵌元数据（下载的音频通常没有标签），直接覆盖会把已有的
      // 社团名（album）、声优、封面缓存全部冲掉 → 表现为「刷新后专辑名又变回作品名、封面丢失」。
      if (albumIsPlaceholder(t) && existing.album && !albumIsPlaceholder(existing)) {
        t.album = existing.album;
      }
      if (!t.circle && existing.circle) t.circle = existing.circle;
      if (!t.artist && existing.artist) t.artist = existing.artist;
      if (!t.sourceId && existing.sourceId) t.sourceId = existing.sourceId;
      if (!t.coverPath && existing.coverPath && fs.existsSync(existing.coverPath)) {
        t.coverPath = existing.coverPath;
      }
      // 扫描得到的 title 常常是文件名（占位值），此时沿用之前补齐的作品名
      const stem = t.fileName ? path.basename(t.fileName, path.extname(t.fileName)) : '';
      const titleIsPlaceholder = !t.title || t.title === t.fileName || t.title === stem;
      if (titleIsPlaceholder && existing.title && existing.title !== existing.fileName) {
        t.title = existing.title;
      }

      newTracks.push(t);
    }
  }

  const newPaths = new Set(tracks.map(t => t.path));
  allTracks = [...allTracks.filter(t => !newPaths.has(t.path)), ...newTracks];
  if (persist) {
    // 扫描不频繁，直接落盘并刷新媒体白名单（新文件立即可播放）
    rebuildAllowedFiles();
    markTracksDirty();
    flushTracks();
  }

  if (notify) mainWindow.webContents.send(EVENTS.SCAN_COMPLETE, { tracks: allTracks });
  return allTracks;
}

ipcMain.handle(IPC.LIBRARY_SCAN_FOLDER, async (_event, folderPath: string) => {
  scanController?.abort();
  const controller = new AbortController();
  scanController = controller;
  try {
    return await scanAndMergeFolder(folderPath, controller.signal);
  } catch (err: any) {
    if (err?.code === SCAN_CANCELLED) {
      // 取消时保留已经合并的结果：扫描是分批的，前面完成的部分不应丢
      mainWindow?.webContents.send(EVENTS.SCAN_COMPLETE, { tracks: allTracks });
      return allTracks;
    }
    throw err;
  } finally {
    if (scanController === controller) scanController = null;
  }
});

ipcMain.handle(IPC.LIBRARY_CANCEL_SCAN, () => {
  scanController?.abort();
  scanController = null;
  return true;
});

// === 目录监听：扫描路径内文件增删改后增量刷新本地库 ===
const WATCH_DEBOUNCE_MS = 1500;
let libraryWatcher: LibraryWatcher | null = null;
/** 等待处理的变更路径（合并 1.5s 内的连续事件） */
const pendingWatchPaths = new Set<string>();
let watchTimer: ReturnType<typeof setTimeout> | null = null;
let watchBusy = false;
let watchPendingRerun = false;

/** 设置里 `watchLibrary` 默认开启，显式 false 才关闭 */
function watchLibraryEnabled(): boolean {
  const settings = kv?.get<{ watchLibrary?: boolean }>('settings');
  return settings?.watchLibrary !== false;
}

function syncLibraryWatcher(): void {
  if (!libraryWatcher) return;
  libraryWatcher.sync(watchLibraryEnabled() ? scanPaths : []);
}

function scheduleWatchFlush(): void {
  if (watchTimer) return;
  watchTimer = setTimeout(() => {
    watchTimer = null;
    const batch = [...pendingWatchPaths];
    pendingWatchPaths.clear();
    if (batch.length > 0) void applyLibraryFsChanges(batch);
  }, WATCH_DEBOUNCE_MS);
  watchTimer.unref?.();
}

/** 批量处理监听事件：只扫描受影响的目录，一次落盘、一次广播 */
async function applyLibraryFsChanges(changedPaths: string[]): Promise<void> {
  if (!mainWindow || !libraryDb) return;
  // 正在扫描时先记下，等扫描结束再补一次（扫描本身也会覆盖这些变更）
  if (scanController || watchBusy) {
    for (const p of changedPaths) pendingWatchPaths.add(p);
    watchPendingRerun = true;
    scheduleWatchFlush();
    return;
  }
  watchBusy = true;
  const dirs = new Set<string>();
  for (const p of changedPaths) {
    try {
      const stat = fs.statSync(p);
      dirs.add(stat.isDirectory() ? p : path.dirname(p));
    } catch {
      // 文件已删除：用父目录做存在性清理
      dirs.add(path.dirname(p));
    }
  }

  try {
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      try {
        await scanAndMergeFolder(dir, undefined, { persist: false, notify: false, progress: false });
      } catch (err: any) {
        if (err?.code !== SCAN_CANCELLED) {
          console.warn(`[ASMRrPlayer] 目录监听扫描失败 ${dir}:`, err?.message ?? err);
        }
      }
    }

    // 清理这些目录下已在磁盘上删除的曲目（scanAndMergeFolder 只做新增 / 更新）
    const prefixes = [...dirs].map((dir) => path.resolve(dir) + path.sep);
    const removedIds = new Set(
      allTracks
        .filter((t) => {
          const p = path.resolve(t.path);
          return prefixes.some((prefix) => p.startsWith(prefix)) && !fs.existsSync(t.path);
        })
        .map((t) => t.id),
    );
    if (removedIds.size > 0) {
      allTracks = allTracks.filter((t) => !removedIds.has(t.id));
      debugLog(`[ASMRrPlayer] watcher: removed ${removedIds.size} missing track(s)`);
    }

    rebuildAllowedFiles();
    markTracksDirty();
    flushTracks();
    mainWindow?.webContents.send(EVENTS.SCAN_COMPLETE, { tracks: allTracks });
  } finally {
    watchBusy = false;
    if (watchPendingRerun) {
      watchPendingRerun = false;
      scheduleWatchFlush();
    }
  }
}

function initLibraryWatcher(): void {
  if (libraryWatcher) return;
  libraryWatcher = new LibraryWatcher({
    onEvent: (root, relPath) => {
      if (!relPath || shouldIgnoreLibraryEvent(relPath)) return;
      pendingWatchPaths.add(path.join(root, relPath));
      scheduleWatchFlush();
    },
    onError: (err, root) => {
      console.warn(`[ASMRrPlayer] 目录监听不可用 ${root}:`, (err as any)?.message ?? err);
    },
  });
  syncLibraryWatcher();
}

/**
 * 刷新本地库：重新扫描全部扫描路径 + 清理磁盘上已不存在的曲目。
 * scanAndMergeFolder 只做「新增 / 更新」，不会移除外部删掉的文件，所以这里补一轮存在性检查。
 */
ipcMain.handle(IPC.LIBRARY_REFRESH, async () => {
  if (!mainWindow || !kv) return allTracks;

  scanController?.abort();
  const controller = new AbortController();
  scanController = controller;
  try {
    for (const p of [...scanPaths]) {
      if (controller.signal.aborted) break;
      try {
        await scanAndMergeFolder(p, controller.signal);
      } catch (err: any) {
        if (err?.code === SCAN_CANCELLED) break;
        console.warn(`[ASMRrPlayer] refresh scan failed for ${p}: ${err?.message ?? err}`);
      }
    }
  } finally {
    if (scanController === controller) scanController = null;
  }

  const missing = allTracks.filter((t) => !fs.existsSync(t.path));
  if (missing.length > 0) {
    const missingPaths = new Set(missing.map((t) => t.path));
    allTracks = allTracks.filter((t) => !missingPaths.has(t.path));
    debugLog(`[ASMRrPlayer] refresh: dropped ${missing.length} missing track(s)`);
  }

  rebuildAllowedFiles();
  markTracksDirty();
  flushTracks();
  mainWindow.webContents.send(EVENTS.SCAN_COMPLETE, { tracks: allTracks });
  // 刷新后异步补齐新文件的作品信息（DLsite → asmr.one），不阻塞页面响应；
  // tracksNeedEnrich 会跳过已补齐的条目，正常情况下几乎零开销
  setTimeout(() => { void enrichLibraryMetaFromSources(); }, 100);
  return allTracks;
});

ipcMain.handle(IPC.LIBRARY_ADD_SCAN_PATH, async (_event, folderPath: string) => {
  if (!kv) return scanPaths;
  if (!scanPaths.includes(folderPath)) {
    scanPaths.push(folderPath);
    libraryDb?.setScanPaths(scanPaths);
    syncLibraryWatcher();
  }
  return scanPaths;
});

/** 删除扫描路径，并移除该目录下已入库的曲目（磁盘音频文件不动） */
ipcMain.handle(IPC.LIBRARY_REMOVE_SCAN_PATH, async (_event, folderPath: string) => {
  if (!kv || !folderPath) return { scanPaths, removedTracks: 0 };
  const target = path.resolve(folderPath);
  scanPaths = scanPaths.filter(p => path.resolve(p) !== target);
  libraryDb?.setScanPaths(scanPaths);
  syncLibraryWatcher();

  // 仍被其它保留路径覆盖的曲目要保留（例如删掉父目录 Music，但 Music/ASMRrPlayer 还在）
  const keptRoots = scanPaths.map(p => path.resolve(p));
  const before = allTracks.length;
  allTracks = allTracks.filter(t => {
    const p = path.resolve(t.path);
    const underRemoved = p.startsWith(target + path.sep);
    if (!underRemoved) return true;
    return keptRoots.some(root => p.startsWith(root + path.sep));
  });
  const removedTracks = before - allTracks.length;

  if (removedTracks > 0) {
    rebuildAllowedFiles();
    markTracksDirty();
    flushTracks();
    mainWindow?.webContents.send(EVENTS.SCAN_COMPLETE, { tracks: allTracks });
  }
  return { scanPaths, removedTracks };
});

ipcMain.handle(IPC.LIBRARY_GET_SCAN_PATHS, async () => scanPaths);
ipcMain.handle(IPC.LIBRARY_GET_ALL_TRACKS, async () => allTracks);

/** 「专辑名|艺术家」→ 稳定的 32 位无符号 id（FNV-1a），曲目增删不会改变 */
function stableAlbumId(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

ipcMain.handle(IPC.LIBRARY_GET_ALL_ALBUMS, async () => {
  const albumMap = new Map<string, { title: string; artist?: string; tracks: Track[] }>();
  for (const track of allTracks) {
    const key = `${track.album || '未知专辑'}|${track.artist || ''}`;
    if (!albumMap.has(key)) {
      albumMap.set(key, { title: track.album || '未知专辑', artist: track.artist, tracks: [] });
    }
    albumMap.get(key)!.tracks.push(track);
  }
  return Array.from(albumMap.entries()).map(([key, a]) => {
    // 专辑 id 必须稳定：用「专辑名|艺术家」的 32 位哈希，而不是遍历序号。
    // 否则曲目增删会改变顺序，导致 LibraryPage 的展开状态 / React key 抖动。
    const coverPath = a.tracks.find(t => t.coverPath)?.coverPath;
    return {
      id: stableAlbumId(key),
      title: a.title,
      artist: a.artist,
      coverPath,
      coverUrl: coverPath ? encodeMediaUrl(coverPath) : undefined,
      tags: [] as string[],
      trackCount: a.tracks.length,
      totalDuration: a.tracks.reduce((s, t) => s + t.duration, 0),
      addedAt: Math.min(...a.tracks.map(t => t.addedAt)),
      lastPlayedAt: Math.max(...a.tracks.filter(t => t.lastPlayedAt).map(t => t.lastPlayedAt || 0), 0) || undefined,
      favorite: false,
      source: 'local' as const
    };
  });
});

ipcMain.handle(IPC.LIBRARY_GET_TRACK, async (_event, id: number) => {
  return allTracks.find(t => t.id === id) || null;
});

ipcMain.handle(IPC.LIBRARY_UPDATE_TRACK, async (_event, id: number, patch: Partial<Track>) => {
  if (!kv) return null;
  const idx = allTracks.findIndex(t => t.id === id);
  if (idx !== -1) {
    allTracks[idx] = { ...allTracks[idx], ...patch };
    if (patch.path) rebuildAllowedFiles();
    // 播放位置每 10s 上报一次，不能每次都写盘 — 只标记这一行，交给节流器
    markTracksDirtyByIds([id]);
    return allTracks[idx];
  }
  return null;
});

ipcMain.handle(IPC.LIBRARY_GET_AUDIO_URL, async (_event, filePath: string) => {
  // 只允许库内音轨 / 封面目录，避免渲染进程借协议探测任意路径是否存在
  if (!isAllowedMediaPath(filePath)) return null;
  if (!fs.existsSync(filePath)) return null;
  return encodeMediaUrl(filePath);
});

// 读取音频同目录的歌词 / 字幕文件。
// 匹配顺序：同名时间轴字幕 → 目录内唯一字幕 → 音频内嵌歌词 → 同名 .txt（常是台本，最后兜底）。
// 不再要求曲目已入库：下载后立即播放（还没刷新本地库）也能读到字幕。
const LYRICS_EXTS = ['.lrc', '.vtt', '.srt', '.ass', '.ssa', '.sub'];
// 唯一兜底时不把 .txt 算进去：作品里的 .txt 常是台本而不是歌词，误当歌词会很吵
const SUBTITLE_ONLY_EXTS = ['.lrc', '.vtt', '.srt', '.ass', '.ssa', '.sub'];
const AUDIO_FILE_EXTS = new Set(['.mp3', '.m4a', '.flac', '.opus', '.wav', '.aac', '.ogg', '.wma']);

// 内嵌歌词解析缓存：解析整个音频文件较慢，按「路径 + mtime + size」复用结果
const EMBEDDED_LYRICS_CACHE_MAX = 200;
const embeddedLyricsCache = new Map<string, {
  mtimeMs: number;
  size: number;
  result: EmbeddedLyrics | null;
}>();

async function readEmbeddedLyrics(filePath: string): Promise<EmbeddedLyrics | null> {
  let stats: Stats;
  try {
    stats = await fs.promises.stat(filePath);
  } catch {
    return null;
  }

  const cached = embeddedLyricsCache.get(filePath);
  if (cached && cached.mtimeMs === stats.mtimeMs && cached.size === stats.size) {
    return cached.result;
  }

  let result: EmbeddedLyrics | null = null;
  try {
    // 只要标签，不要时长 / 封面：避免把整段音频解码
    const meta = await parseFile(filePath, { duration: false, skipCovers: true });
    result = pickEmbeddedLyrics(meta.common);
  } catch {
    result = null;
  }

  if (embeddedLyricsCache.size >= EMBEDDED_LYRICS_CACHE_MAX) {
    const oldest = embeddedLyricsCache.keys().next().value;
    if (oldest) embeddedLyricsCache.delete(oldest);
  }
  embeddedLyricsCache.set(filePath, { mtimeMs: stats.mtimeMs, size: stats.size, result });
  return result;
}

ipcMain.handle(IPC.LIBRARY_GET_LYRICS, async (_event, filePath: string) => {
  if (!filePath || !fs.existsSync(filePath)) return null;
  // 仅允许音频文件查同目录歌词，避免该通道被当成任意文件读取
  if (!AUDIO_FILE_EXTS.has(path.extname(filePath).toLowerCase())) return null;

  const dir = path.dirname(filePath);
  const fullName = path.basename(filePath).toLowerCase();                        // 01.mp3
  const stem = path.basename(filePath, path.extname(filePath)).toLowerCase();    // 01

  let entries: string[];
  try {
    entries = await fs.promises.readdir(dir);
  } catch {
    return null;
  }

  const readAs = async (name: string) => {
    try {
      const buf = await fs.promises.readFile(path.join(dir, name));
      let content = new TextDecoder('utf-8').decode(buf);
      // 日系作品的字幕常是 Shift-JIS / CP932：按 UTF-8 解出替换字符时改用 Shift_JIS
      if (content.includes('\uFFFD')) {
        try { content = new TextDecoder('shift_jis').decode(buf); } catch { /* 保留 UTF-8 结果 */ }
      }
      return { format: path.extname(name).slice(1).toLowerCase(), content };
    } catch {
      return null;
    }
  };

  // 1) 与音频同名的歌词 / 字幕
  for (const ext of LYRICS_EXTS) {
    const candidates = [stem + ext, fullName + ext];
    const hit = entries.find((name) => candidates.includes(name.toLowerCase()));
    if (hit) return readAs(hit);
  }

  // 2) 目录里只有一个字幕文件 → 视为整个作品的字幕
  const subs = entries.filter((name) => SUBTITLE_ONLY_EXTS.includes(path.extname(name).toLowerCase()));
  if (subs.length === 1) return readAs(subs[0]);

  // 3) 音频文件内嵌歌词（ID3 USLT / Vorbis LYRICS）：比同名 .txt（多是台本）更可能是真歌词
  const embedded = await readEmbeddedLyrics(filePath);
  if (embedded) return embedded;

  // 4) 同名 .txt 最后兜底（用于没有字幕时按纯文本展示台本）
  const txtCandidates = [stem + '.txt', fullName + '.txt'];
  const txt = entries.find((name) => txtCandidates.includes(name.toLowerCase()));
  if (txt) return readAs(txt);

  return null;
});

// 批量检查路径是否仍存在：用于「我的收听」自动清理已删除本地文件的记录。
// 只做存在性检查，不读取内容；检查异常时按「存在」处理，宁可保留记录也不误删。
ipcMain.handle(IPC.LIBRARY_FILTER_EXISTING_PATHS, async (_event, paths: string[]) => {
  if (!Array.isArray(paths)) return [];
  const unique = [...new Set(paths.filter((p): p is string => typeof p === 'string' && !!p))];
  return unique.filter((p) => {
    try { return fs.existsSync(p); } catch { return true; }
  });
});

// === 睡眠定时器（主进程定时） ===
// 渲染进程的 setInterval 在窗口最小化/后台会被 Chromium 节流甚至冻结，导致到点不触发；
// 主进程的 Node 定时器不受影响，这里负责「开始渐弱」与「到点停止」两个事件。
const SLEEP_FADE_MS = 20_000;
let sleepFadeTimer: ReturnType<typeof setTimeout> | null = null;
let sleepEndTimer: ReturnType<typeof setTimeout> | null = null;

function clearSleepTimers(): void {
  if (sleepFadeTimer) { clearTimeout(sleepFadeTimer); sleepFadeTimer = null; }
  if (sleepEndTimer) { clearTimeout(sleepEndTimer); sleepEndTimer = null; }
}

ipcMain.handle(IPC.PLAYER_SLEEP_TIMER_SET, async (_event, ms: number | null) => {
  clearSleepTimers();
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return true;

  const fadeIn = Math.max(0, ms - SLEEP_FADE_MS);
  if (fadeIn > 0) {
    sleepFadeTimer = setTimeout(() => {
      sleepFadeTimer = null;
      mainWindow?.webContents.send(EVENTS.SLEEP_TIMER_FADE);
    }, fadeIn);
  }
  sleepEndTimer = setTimeout(() => {
    sleepEndTimer = null;
    mainWindow?.webContents.send(EVENTS.SLEEP_TIMER_END);
  }, ms);
  return true;
});

// === 悬浮歌词窗（透明置顶小窗） ===
const OVERLAY_BOUNDS_KEY = 'overlay.bounds';
let overlayWindow: BrowserWindow | null = null;
let overlaySaveTimer: ReturnType<typeof setTimeout> | null = null;
/** 最后一帧歌词快照：页面尚未加载完成时先缓存，加载后补发，避免"打开后空白很久" */
let overlayLastPayload: unknown = null;

type SavedOverlayBounds = { x: number; y: number; width: number; height: number };

function saveOverlayBounds(win: BrowserWindow): void {
  if (overlaySaveTimer) clearTimeout(overlaySaveTimer);
  overlaySaveTimer = setTimeout(() => {
    overlaySaveTimer = null;
    if (win.isDestroyed() || win.isMinimized()) return;
    kv?.set(OVERLAY_BOUNDS_KEY, win.getBounds());
  }, 400);
}

function createOverlayWindow(): BrowserWindow {
  const saved = kv?.get<SavedOverlayBounds>(OVERLAY_BOUNDS_KEY);
  const width = Math.max(280, Math.round(saved?.width ?? 460));
  const height = Math.max(100, Math.round(saved?.height ?? 170));
  const x = Number(saved?.x);
  const y = Number(saved?.y);
  // 显示器拔插 / 分辨率变化后，旧坐标可能落在屏幕外：至少要有 120×80 可见才沿用
  const visible = Number.isFinite(x) && Number.isFinite(y) && screen.getAllDisplays().some((d) => {
    const b = d.workArea;
    return x + 120 > b.x && x < b.x + b.width - 120 && y + 80 > b.y && y < b.y + b.height - 80;
  });
  const primary = screen.getPrimaryDisplay().workArea;
  const fallbackX = Math.round(primary.x + (primary.width - width) / 2);
  const fallbackY = Math.round(primary.y + primary.height - height - 120);

  const win = new BrowserWindow({
    width,
    height,
    x: visible ? Math.round(x) : fallbackX,
    y: visible ? Math.round(y) : fallbackY,
    minWidth: 280,
    minHeight: 100,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    resizable: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    title: 'ASMRrPlayer 歌词',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  // screen-saver 层级：盖住大多数全屏/置顶窗口
  win.setAlwaysOnTop(true, 'screen-saver');

  // 透明窗口的 ready-to-show 在部分平台不触发，用 did-finish-load 兜底显示
  let revealed = false;
  const reveal = () => {
    if (revealed || win.isDestroyed()) return;
    revealed = true;
    win.show();
  };
  win.once('ready-to-show', reveal);
  win.webContents.once('did-finish-load', () => {
    reveal();
    // 页面加载完成时立即补发最后一帧（打开瞬间的推送会早于页面就绪）
    if (overlayLastPayload != null && !win.isDestroyed()) {
      win.webContents.send(EVENTS.OVERLAY_DATA, overlayLastPayload);
    }
  });

  if (VITE_DEV_SERVER_URL) {
    void win.loadURL(`${VITE_DEV_SERVER_URL}/lyrics-overlay.html`);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/lyrics-overlay.html'));
  }

  win.on('move', () => saveOverlayBounds(win));
  win.on('resize', () => saveOverlayBounds(win));
  win.on('closed', () => {
    if (overlayWindow === win) overlayWindow = null;
    mainWindow?.webContents.send(EVENTS.OVERLAY_VISIBILITY, false);
  });

  return win;
}

ipcMain.handle(IPC.OVERLAY_OPEN, () => {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    overlayWindow = createOverlayWindow();
  } else {
    overlayWindow.show();
    overlayWindow.focus();
  }
  mainWindow?.webContents.send(EVENTS.OVERLAY_VISIBILITY, true);
  return true;
});

ipcMain.handle(IPC.OVERLAY_CLOSE, () => {
  overlayWindow?.close();
  overlayWindow = null;
  return true;
});

ipcMain.handle(IPC.OVERLAY_UPDATE, (_event, payload: unknown) => {
  overlayLastPayload = payload;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send(EVENTS.OVERLAY_DATA, payload);
  }
  return true;
});

ipcMain.handle(IPC.OVERLAY_REQUEST, () => overlayLastPayload);

// === Phase 2: 搜索 ===
ipcMain.handle(IPC.LIBRARY_SEARCH, async (_event, query: string) => {
  const q = query.trim().toLowerCase();
  if (!q) return allTracks;
  return allTracks.filter(t =>
    (t.title && t.title.toLowerCase().includes(q)) ||
    (t.artist && t.artist.toLowerCase().includes(q)) ||
    (t.album && t.album.toLowerCase().includes(q)) ||
    (t.fileName && t.fileName.toLowerCase().includes(q))
  );
});

// === Phase 2.5: 配置键值读写（按域路由到 data/*.json，渲染进程持久化） ===
ipcMain.handle(IPC.STORE_GET, async (_event, key: string) => {
  if (!kv) return null;
  return kv.get(key) ?? null;
});

ipcMain.handle(IPC.STORE_SET, async (_event, key: string, value: unknown) => {
  const ok = safeStoreSet(key, value);
  // 目录监听的开关就存在 settings 里，写入后立即按新值重挂监听
  if (key === 'settings') syncLibraryWatcher();
  return ok;
});

ipcMain.handle(IPC.STORE_DELETE, async (_event, key: string) => {
  return safeStoreDelete(key);
});

// === Phase 3: asmr.one API ===
ipcMain.handle(IPC.API_ASMRONE_SEARCH, async (_event, params: {
  keyword: string; page?: number; order?: string; preferredEndpoint?: string;
}) => {
  try {
    const data = await searchWorks({
      keyword: params.keyword,
      page: params.page ?? 1,
      order: (params.order as any) ?? 'release',
      preferredEndpoint: params.preferredEndpoint as any,
    });
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'asmr.one API 不可用' };
  }
});

ipcMain.handle(IPC.API_ASMRONE_GET_WORK, async (_event, params: {
  workId: string; preferredEndpoint?: string;
}) => {
  try {
    const data = await getWorkDetails(params.workId, params.preferredEndpoint as any);
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? '获取作品失败' };
  }
});

ipcMain.handle(IPC.API_ASMRONE_GET_TRACKS, async (_event, params: {
  workId: string; preferredEndpoint?: string;
}) => {
  try {
    const tree = await getTracks(params.workId, params.preferredEndpoint as any);
    const flattened = flattenTracks(tree);
    return { ok: true, data: { tree, flattened } };
  } catch (err: any) {
    console.error('[IPC api:asmrOneGetTracks] FAIL:', err?.message);
    return { ok: false, error: err?.message ?? '获取曲目失败' };
  }
});

ipcMain.handle(IPC.API_ASMRONE_ENDPOINTS, () => {
  debugLog('[IPC api:asmrOneEndpoints] called, returning', ASMRONE_ENDPOINTS.length, 'endpoints');
  return ASMRONE_ENDPOINTS;
});

// === Phase 3.7: 推荐 (需要登录 token) ===
ipcMain.handle(IPC.API_ASMRONE_POPULAR, async (_event, params: { page?: number; preferredEndpoint?: string }) => {
  try {
    const auth = getCurrentAuth();
    debugLog(`[asmrOne] getPopular auth=${auth?.username ?? 'NONE'} hasToken=${!!auth?.token}`);
    // 登录后走个性化推荐；未登录回退到公开的全局下载榜（GET /works?order=dl_count）
    const data = auth?.token
      ? await getPopular(params.page ?? 1, params.preferredEndpoint as any)
      : await getWorksPage(params.page ?? 1, 'dl_count', params.preferredEndpoint as any);
    return { ok: true, data };
  } catch (err: any) {
    console.error('[asmrOne] getPopular FAIL:', err?.message);
    return { ok: false, error: err?.message ?? '获取热门失败' };
  }
});

ipcMain.handle(IPC.API_ASMRONE_NEW, async (_event, params: { page?: number; preferredEndpoint?: string }) => {
  try {
    const auth = getCurrentAuth();
    debugLog(`[asmrOne] getNew auth=${auth?.username ?? 'NONE'} hasToken=${!!auth?.token}`);
    const data = await getNew(params.page ?? 1, params.preferredEndpoint as any);
    return { ok: true, data };
  } catch (err: any) {
    console.error('[asmrOne] getNew FAIL:', err?.message);
    return { ok: false, error: err?.message ?? '获取最新失败' };
  }
});

// 公开标签浏览（GET /works?tag=），无需登录
ipcMain.handle(IPC.API_ASMRONE_BY_TAG, async (_event, params: {
  tag: string; page?: number; preferredEndpoint?: string;
}) => {
  try {
    const tag = String(params?.tag ?? '').trim();
    if (!tag) return { ok: true, data: { works: [], pagination: { currentPage: 1, pageSize: 20, totalCount: 0 } } };
    const data = await getWorksByTag(tag, params?.page ?? 1, params?.preferredEndpoint as any);
    return { ok: true, data };
  } catch (err: any) {
    console.error('[asmrOne] getByTag FAIL:', err?.message);
    return { ok: false, error: err?.message ?? '标签浏览失败' };
  }
});

// === Phase 3.6: asmr.one 登录 ===
import { loginAsmrOne, logoutAsmrOne, getCurrentAuth, initAuthStorage, getMyWorks, updateReview } from './api-clients/asmrone.js';

ipcMain.handle(IPC.API_ASMRONE_LOGIN, async (_event, params: {
  username: string; password: string; preferredEndpoint?: string;
}) => {
  try {
    const result = await loginAsmrOne(
      params.username,
      params.password,
      params.preferredEndpoint as any,
    );
    if (result.success && result.auth) {
      debugLog(`[ASMRrPlayer] asmr.one login ok: ${result.auth.username}`);
    } else {
      debugLog(`[ASMRrPlayer] asmr.one login failed: ${result.error}`);
    }
    return result;
  } catch (err: any) {
    return { success: false, error: err?.message ?? '登录请求失败' };
  }
});

ipcMain.handle(IPC.API_ASMRONE_LOGOUT, async () => {
  await logoutAsmrOne();
  debugLog('[ASMRrPlayer] asmr.one logged out');
  return true;
});

ipcMain.handle(IPC.API_ASMRONE_AUTH_STATUS, () => {
  return getCurrentAuth();
});

// === Phase 3: 下载 ===
/** 下载目录优先级：请求值 → settings.downloadPath → <音乐目录>/ASMRrPlayer */
function resolveDownloadDir(requested?: string): string {
  const trimmed = requested?.trim();
  if (trimmed) return trimmed;
  try {
    const saved = (kv?.get('settings') as any)?.downloadPath;
    if (typeof saved === 'string' && saved.trim()) return saved.trim();
  } catch { /* 读取设置失败时走兜底目录 */ }
  return path.join(app.getPath('music'), 'ASMRrPlayer');
}

/** 子目录名（如 RJ 号）清洗：去掉路径非法字符，避免跳出下载根目录 */
function sanitizeFolderName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 60) || '未命名';
}

/**
 * 下载文件所在的「作品根目录」= 最近的、名字就是 RJ 号的祖先目录。
 * 下载会镜像在线目录结构（<下载根>/<RJ>/<folder>/<sub>/file），
 * 入库 / 元数据回填 / 扫描路径都应该以 RJ 目录为单位，而不是文件所在的子目录。
 */
function findWorkRootDir(filePath: string): string {
  let dir = path.dirname(filePath);
  for (let i = 0; i < 4; i++) {
    if (/^RJ\d{4,}$/i.test(path.basename(dir))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.dirname(filePath);
}

/** 启动时按文件名回填下载曲目的作品信息（历史入库没有走下载回调，字段是旧的） */
function backfillLibraryMeta() {
  let changed = 0;
  for (const t of allTracks) {
    const parsed = parseDownloadFileName(t.fileName || path.basename(t.path));
    const rj = rjCodeFromPath(t.path);

    if (rj && !t.sourceId) {
      t.sourceId = rj;
      changed++;
    }
    if (parsed) {
      // 文件名是「作品名 - 序号 曲目名」→ 说明是本应用下载的无标签文件。
      // title 统一成作品名（与本地库既有条目一致），曲目名仍保留在 fileName 里。
      if (parsed.work && t.title !== parsed.work) {
        t.title = parsed.work;
        changed++;
      }
      if (parsed.work && (!t.album || t.album === t.fileName || (rj && t.album === rj))) {
        t.album = parsed.work;
        changed++;
      }
      if (parsed.seq && !t.trackNumber) {
        t.trackNumber = parsed.seq;
        changed++;
      }
    } else if (rj && !t.album) {
      t.album = rj;
      changed++;
    }
  }
  if (changed > 0) {
    markTracksDirty();
    flushTracks();
    debugLog(`[ASMRrPlayer] backfilled metadata for ${changed} field(s)`);
  }
}

/** 把远程封面缓存到本地 covers 目录，返回可被 local-media 协议访问的路径 */
async function cacheRemoteCover(url?: string): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const ext = (() => {
      try {
        const extname = path.extname(new URL(url).pathname).toLowerCase();
        return /^\.(jpg|jpeg|png|webp|gif)$/.test(extname) ? extname : '.jpg';
      } catch { return '.jpg'; }
    })();
    const hash = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16);
    const file = path.join(coversDir, `${hash}${ext}`);
    if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;

    const res = await net.fetch(url);
    if (!res.ok) return undefined;
    const buf = Buffer.from(await res.arrayBuffer());
    // 封面只接受合理尺寸，避免误拉大图
    if (buf.length === 0 || buf.length > 8 * 1024 * 1024) return undefined;
    await fs.promises.writeFile(file, buf);
    return file;
  } catch {
    return undefined;
  }
}

/** album 看起来是占位值（空 / 等于作品名 / 等于文件名 / 等于 RJ 号）→ 需要换成社团名 */
function albumIsPlaceholder(t: Track): boolean {
  const album = (t.album ?? '').trim();
  if (!album) return true;
  const title = (t.title ?? '').trim();
  const stem = t.fileName ? path.basename(t.fileName, path.extname(t.fileName)).trim() : '';
  if (title && album === title) return true;
  if (stem && album === stem) return true;
  return !!(t.sourceId && album.toUpperCase() === t.sourceId.toUpperCase());
}

function tracksNeedEnrich(list: Track[]): boolean {
  return list.some(t => albumIsPlaceholder(t) || !t.artist || !t.coverPath);
}

/**
 * 把作品元数据写回一组曲目。
 * strict=true 时只补「占位值」，绝不覆盖本地文件里已有的 ID3 信息。
 */
function applyWorkMetaToTracks(list: Track[], meta: DownloadWorkMeta, coverPath: string | undefined, strict: boolean) {
  let changed = false;
  for (const t of list) {
    const fileStem = t.fileName ? path.basename(t.fileName, path.extname(t.fileName)) : '';
    const titleIsPlaceholder = !t.title || t.title === t.fileName || t.title === fileStem;

    // 下载目录内统一用作品名作 title（曲目名保留在 fileName）
    if (meta.title && (!strict || titleIsPlaceholder) && t.title !== meta.title) {
      t.title = meta.title;
      changed = true;
    }
    // album = 社团名；仅在占位（空 / 作品名 / 文件名 / RJ 号）时才替换
    if (albumIsPlaceholder(t) || !strict) {
      const nextAlbum = meta.circle || meta.title;
      if (nextAlbum && t.album !== nextAlbum) {
        t.album = nextAlbum;
        changed = true;
      }
    }
    // 社团名单独存一份：本地曲目的 album 就是社团名，但 UI 有不少地方按 circle 显示
    if (meta.circle && !t.circle) {
      t.circle = meta.circle;
      changed = true;
    }
    if (meta.artist && !t.artist) {
      t.artist = meta.artist;
      changed = true;
    }
    if (meta.sourceId && !t.sourceId) {
      t.sourceId = meta.sourceId.toUpperCase();
      changed = true;
    }
    if (coverPath && !t.coverPath) {
      t.coverPath = coverPath;
      changed = true;
    }
  }
  if (changed) {
    rebuildAllowedFiles();
    // 只写回这批被补齐的曲目，不重写整库（启动后最多会补 30 组）
    markTracksDirtyByIds(list.map((t) => t.id));
    flushTracks();
    mainWindow?.webContents.send(EVENTS.SCAN_COMPLETE, { tracks: allTracks });
  }
}

/** 把作品元数据写回指定目录下的本地曲目（下载完成时使用） */
function applyWorkMetaToDir(dir: string, meta?: DownloadWorkMeta, coverPath?: string, strict = false) {
  if (!meta) return;
  const prefix = path.resolve(dir) + path.sep;
  const list = allTracks.filter(t => path.resolve(t.path).startsWith(prefix));
  if (list.length > 0) applyWorkMetaToTracks(list, meta, coverPath, strict);
}

/** 用 asmr.one 反查作品信息（按 RJ 号或作品名） */
async function fetchAsmrOneMeta(title?: string, sourceId?: string) {
  const keyword = sourceId || title;
  if (!keyword) return null;
  const res = await searchWorks({ keyword });
  const norm = (s: string) => s.trim().toLowerCase();
  let hit = sourceId
    ? res.works.find(w => String((w as any).source_id ?? '').toUpperCase() === sourceId.toUpperCase())
    : undefined;
  if (!hit && title) hit = res.works.find(w => norm(w.title) === norm(title));
  if (!hit) return null;
  const details = await getWorkDetails(String(hit.id));
  if (!details) return null;
  return {
    title: details.title ?? hit.title,
    artist: (details.vas ?? []).map(v => v.name).filter(Boolean).join(', ') || undefined,
    circle: details.circle?.name || undefined,
    sourceId: details.source_id ? String(details.source_id).toUpperCase() : (sourceId ?? undefined),
    coverUrl: details.mainCoverUrl || undefined,
  };
}

/**
 * 给一组曲目补齐作品信息。
 * 优先级：本地文件元数据（已有值不覆盖）→ DLsite → asmr.one
 */
async function enrichTracksMeta(list: Track[], title?: string, sourceId?: string) {
  const rj = sourceId?.trim().toUpperCase();
  if (!tracksNeedEnrich(list)) return;

  // 1) DLsite：社团名（album）+ 作品名 + 声优 + 封面
  if (rj) {
    const d = await getWorkByCode(rj);
    if (d) {
      const coverPath = await cacheRemoteCover(d.coverUrl);
      applyWorkMetaToTracks(list, {
        title: d.title,
        circle: d.circle,
        artist: d.vas?.length ? d.vas.join(', ') : undefined,
        sourceId: rj,
      }, coverPath, true);
    }
  }

  // 2) asmr.one 兜底：补声优 / 社团 / 封面
  if (tracksNeedEnrich(list)) {
    const a = await fetchAsmrOneMeta(title, rj);
    if (a) {
      const coverPath = await cacheRemoteCover(a.coverUrl);
      applyWorkMetaToTracks(list, a, coverPath, true);
    }
  }
}

/** 下载目录补齐（下载完成回调使用） */
async function enrichDirMeta(dir: string, title?: string, sourceId?: string) {
  const prefix = path.resolve(dir) + path.sep;
  const list = allTracks.filter(t => path.resolve(t.path).startsWith(prefix));
  if (list.length === 0) return;
  const rj = sourceId?.trim().toUpperCase() || path.basename(dir).match(/(RJ\d{4,})/i)?.[0]?.toUpperCase();
  await enrichTracksMeta(list, title, rj);
}

/** 启动后补齐全库：按 RJ 号分组（同一目录可能平铺多个作品），先 DLsite 再 asmr.one */
async function enrichLibraryMetaFromSources() {
  const groups = new Map<string, Track[]>();
  let filledSourceId = 0;
  for (const t of allTracks) {
    // 本地库的目录名或文件名都可能带 RJ 号
    const rj = t.sourceId?.toUpperCase() || rjCodeFromPath(t.path);
    if (!rj) continue;
    if (!t.sourceId) {
      t.sourceId = rj;
      filledSourceId++;
    }
    const list = groups.get(rj);
    if (list) list.push(t);
    else groups.set(rj, [t]);
  }
  if (filledSourceId > 0) {
    markTracksDirty();
    flushTracks();
  }

  let processed = 0;
  for (const [rj, list] of groups) {
    if (processed >= 30) break;
    processed++;
    const head = list[0];
    const parsed = parseDownloadFileName(head.fileName || path.basename(head.path));
    try {
      await enrichTracksMeta(list, parsed?.work || head.title, rj);
    } catch { /* 单个作品失败不影响其它 */ }
  }
  debugLog(`[ASMRrPlayer] metadata enrichment done: ${processed} RJ group(s)`);
}

ipcMain.handle(IPC.DOWNLOAD_START, async (_event, params: {
  url: string; title: string; destDir?: string; subDir?: string; suggestedExt?: string;
  /** 在线文件树里的目录链（根在上），下载时按同结构建目录 */
  folderPath?: string[];
  workMeta?: DownloadWorkMeta;
}) => {
  try {
    const root = resolveDownloadDir(params.destDir);
    // 最上层固定是 RJ 号目录，其下镜像在线文件的目录结构：<下载根>/<RJ>/<folder>/<sub>/<file>
    const base = params.subDir ? path.join(root, sanitizeFolderName(params.subDir)) : root;
    const segments = Array.isArray(params.folderPath)
      ? params.folderPath.map((s) => sanitizeFolderName(String(s ?? '')))
      : [];
    const destDir = segments.length > 0 ? path.join(base, ...segments) : base;
    const task = await _startDownload(
      params.url,
      params.title,
      destDir,
      params.suggestedExt,
      params.workMeta,
    );
    return { ok: true, data: task };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? '启动下载失败' };
  }
});

ipcMain.handle(IPC.DOWNLOAD_LIST, () => listDownloads());
ipcMain.handle(IPC.DOWNLOAD_CANCEL, (_event, id: string) => cancelDownload(id));
ipcMain.handle(IPC.DOWNLOAD_PAUSE, (_event, id: string) => pauseDownload(id));
ipcMain.handle(IPC.DOWNLOAD_RESUME, (_event, id: string) => {
  const task = resumeDownload(id);
  if (!task) return { ok: false, error: '任务无法继续' };
  return { ok: true, data: task };
});
ipcMain.handle(IPC.DOWNLOAD_RETRY, (_event, id: string) => {
  const task = retryDownload(id);
  if (!task) return { ok: false, error: '任务不存在' };
  return { ok: true, data: task };
});
ipcMain.handle(IPC.DOWNLOAD_REMOVE, (_event, id: string) => removeDownload(id));
ipcMain.handle(IPC.DOWNLOAD_SHOW_IN_FOLDER, (_event, id: string) => {
  const task = getDownload(id);
  if (!task || !fs.existsSync(task.destPath)) return false;
  shell.showItemInFolder(task.destPath);
  return true;
});
// 读取某个作品（RJ 号）下载目录下已有的文件名，用于在线页面标记「已下载」
// 下载会镜像在线目录结构，所以这里必须递归查找（否则子目录里的文件会被判定为未下载）
async function collectDownloadedFiles(dir: string, out: string[] = []): Promise<string[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (err: any) {
    if (err?.code === 'ENOENT') return out;
    throw err;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectDownloadedFiles(full, out);
    } else if (entry.isFile() && !entry.name.endsWith('.part')) {
      out.push(entry.name);
    }
  }
  return out;
}

ipcMain.handle(IPC.DOWNLOAD_LIST_WORK_FILES, async (_event, params: {
  rjCode: string; destDir?: string;
}) => {
  try {
    const folder = path.join(resolveDownloadDir(params.destDir), sanitizeFolderName(params.rjCode));
    return { ok: true, data: await collectDownloadedFiles(folder) };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? '读取下载目录失败' };
  }
});
ipcMain.handle(IPC.DOWNLOAD_CLEAR, () => clearCompleted());

// === Phase 3.6: 跨域文件预览代理 ===
// 渲染进程 fetch() 被 Chromium CORS 策略拦截 (api.asmr.one 只放 www.asmr.one)
// 主进程 net.fetch 走 Chromium 网络栈, 不受渲染进程 origin 限制
const MAX_FETCH_URL_SIZE = 5 * 1024 * 1024; // 5MB 上限 (防止误拉大文件爆内存)
ipcMain.handle(IPC.API_FETCH_URL, async (_event, url: string) => {
  try {
    // 与下载器一致的 UA：asmr.one 的素材 CDN 对空 UA 可能直接 403，字幕文件也走这个通道
    const res = await net.fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}`, status: res.status };
    }
    const contentLength = res.headers.get('content-length');
    if (contentLength && Number(contentLength) > MAX_FETCH_URL_SIZE) {
      return { ok: false, error: `文件过大 (${contentLength} bytes > 5MB 限制)` };
    }
    // 用 arrayBuffer 拿完整二进制, 再转 base64 避免编码问题
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_FETCH_URL_SIZE) {
      return { ok: false, error: `文件过大 (${buf.byteLength} bytes > 5MB 限制)` };
    }
    const base64 = Buffer.from(buf).toString('base64');
    const contentType = res.headers.get('content-type') ?? '';
    return { ok: true, base64, contentType, size: buf.byteLength };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
});

// === 在线音频效果链：CORS 探测 ===
// MediaElementAudioSourceNode 对「未放行 CORS 的媒体」会输出静音，所以接入效果链前
// 先用主进程确认 CDN 是否允许跨域（拿不到 ACAO 就保持元素直出）。
// 用一段 1 字节的 Range 请求，避免把整首音频拉进主进程。
ipcMain.handle(IPC.MEDIA_PROBE_CORS, async (_event, url: string) => {
  try {
    const parsed = new URL(String(url ?? ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const res = await net.fetch(parsed.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Range: 'bytes=0-1',
        Origin: 'null',
      },
    });
    const acao = res.headers.get('access-control-allow-origin');
    try { await res.body?.cancel(); } catch { /* 只探测头，立即释放响应体 */ }
    if (!res.ok || !acao) return false;
    return acao.trim() === '*' || acao.trim() === 'null';
  } catch {
    return false;
  }
});

// === Phase 8.2: AI 字幕翻译（DeepSeek）===
// Key 只在主进程读写；渲染进程只能拿到「是否已配置 + 尾号」
ipcMain.handle(IPC.AI_KEY_STATUS, () => apiKeyStatus());

ipcMain.handle(IPC.AI_SET_KEY, (_event, key: string) => {
  const ok = saveApiKey(String(key ?? ''));
  debugLog(`[ASMRrPlayer] ai api key ${ok ? (String(key ?? '').trim() ? 'saved' : 'cleared') : 'save failed'}`);
  return ok;
});

ipcMain.handle(IPC.AI_TEST_KEY, async (_event, key?: string) => testApiKey(key));

ipcMain.handle(IPC.AI_TRANSLATE, async (_event, params: {
  lines: string[];
  target?: 'zh' | 'en';
}) => {
  const lines = Array.isArray(params?.lines) ? params.lines.map((l) => String(l ?? '')) : [];
  if (lines.length === 0) return { ok: true, data: { lines: [] } };
  const result = await translateLines(lines, params?.target === 'en' ? 'en' : 'zh');
  return result.ok ? { ok: true, data: { lines: result.lines } } : { ok: false, error: result.error };
});

// === DLsite 关键字搜索（在线发现的「来源 = DLsite」）===
ipcMain.handle(IPC.API_DLSITE_SEARCH, async (_event, params: {
  keyword: string;
  page?: number;
  order?: 'trend' | 'release_date' | 'price';
}) => {
  try {
    const result = await searchDlsiteWorks(
      String(params?.keyword ?? ''),
      Number(params?.page ?? 1),
      params?.order ?? 'trend',
    );
    return { ok: true, data: result };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'DLsite 搜索失败' };
  }
});

// === DLsite 作品信息（「正在播放」页的 dlsite 详情 tab）===
// 复用库元数据补齐用的 getWorkByCode：进程内缓存，同一 RJ 只抓一次
ipcMain.handle(IPC.API_DLSITE_GET_WORK, async (_event, code: string) => {
  try {
    return { ok: true, data: await getWorkByCode(String(code ?? '')) };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'DLsite 查询失败' };
  }
});

// === DLsite 页面内嵌（原生 WebContentsView）===
// 为什么不用 <webview>：渲染进程的 CSP 里没有 frame-src（由 default-src 'self' 兜底），
// 而 <webview> 内部仍按「嵌入式 frame」的方式挂载页面，会被 CSP / 站点自身的 X-Frame-Options 拦掉 → 页面空白。
// WebContentsView 是窗口的原生子视图，不参与 frame 判定，也不受渲染进程 CSP 影响，渲染真实网页最稳。
let dlsiteView: WebContentsView | null = null;

type EmbedRect = { x: number; y: number; width: number; height: number };

function isDlsitePageUrl(url: string): boolean {
  return /^https:\/\/([a-z0-9-]+\.)?dlsite\.com\//i.test(url);
}

function clampRect(r?: Partial<EmbedRect>): EmbedRect {
  const num = (v: unknown): number => (Number.isFinite(v as number) ? (v as number) : 0);
  return {
    x: Math.max(0, Math.round(num(r?.x))),
    y: Math.max(0, Math.round(num(r?.y))),
    width: Math.max(0, Math.round(num(r?.width))),
    height: Math.max(0, Math.round(num(r?.height))),
  };
}

function createDlsiteView(): WebContentsView {
  const view = new WebContentsView({
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  const wc = view.webContents;

  // 站外链接一律交给系统浏览器，避免在内嵌面板里浏览任意站点
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (isDlsitePageUrl(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
    // -3 = ERR_ABORTED（页面内部跳转），不算失败
    if (!isMainFrame || code === -3) return;
    console.error(`[ASMRrPlayer] dlsite embed load failed: ${desc} (${code})`);
  });

  mainWindow?.contentView.addChildView(view);
  return view;
}

function destroyDlsiteView(): void {
  if (!dlsiteView) return;
  const view = dlsiteView;
  dlsiteView = null;
  try { mainWindow?.contentView.removeChildView(view); } catch { /* 窗口已销毁 */ }
  try { view.webContents.close(); } catch { /* 已关闭 */ }
}

ipcMain.handle(IPC.DLSITE_EMBED_OPEN, async (_event, params: {
  url: string;
  rect?: Partial<EmbedRect>;
  reload?: boolean;
}) => {
  if (!mainWindow) return { ok: false, error: '窗口未就绪' };
  if (!isDlsitePageUrl(params.url)) return { ok: false, error: '只允许内嵌 DLsite 页面' };

  if (!dlsiteView) dlsiteView = createDlsiteView();
  dlsiteView.setBounds(clampRect(params.rect));

  const current = dlsiteView.webContents.getURL();
  if (params.reload || current !== params.url) {
    void dlsiteView.webContents.loadURL(params.url).catch((err: any) => {
      console.error(`[ASMRrPlayer] dlsite embed loadURL failed: ${err?.message ?? err}`);
    });
  }
  return { ok: true, data: true };
});

ipcMain.handle(IPC.DLSITE_EMBED_BOUNDS, (_event, rect: Partial<EmbedRect>) => {
  if (!dlsiteView) return false;
  dlsiteView.setBounds(clampRect(rect));
  return true;
});

ipcMain.handle(IPC.DLSITE_EMBED_CLOSE, () => {
  destroyDlsiteView();
  return true;
});

// === jp-asmr（japaneseasmr.com，数据经 earaasmr.com 后端）===
ipcMain.handle(IPC.API_JPASMR_SEARCH, async (_event, params: {
  keyword?: string; limit?: number; offset?: number; sort?: string;
}) => {
  try {
    const res = await searchJpAsmr({
      keyword: String(params?.keyword ?? ''),
      limit: params?.limit,
      offset: params?.offset,
      sort: params?.sort,
    });
    return {
      ok: true,
      data: {
        works: res.items.map(jpAsmrItemToWork),
        total: res.total,
        limit: res.limit,
        offset: res.offset,
      },
    };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'jp-asmr 搜索失败' };
  }
});

ipcMain.handle(IPC.API_JPASMR_TRACKS, async (_event, params: { rj: string }) => {
  try {
    const res = await getJpAsmrTracks(String(params?.rj ?? ''));
    return {
      ok: true,
      data: { tree: res.tree, rj: res.rj, pageUrl: res.pageUrl, lastError: res.lastError },
    };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'jp-asmr 曲目获取失败' };
  }
});

// === Phase 4: 用户收听历史 IPC ===
ipcMain.handle(IPC.API_ASMRONE_MY_WORKS, async (_event, params: {
  filter?: 'listening' | 'listened' | 'marked' | 'replay' | 'postponed' | 'all';
  page?: number;
  order?: string;
  sort?: 'asc' | 'desc';
  ageRestriction?: 0 | 1;
  preferredEndpoint?: string;
}) => {
  try {
    debugLog(
      `[asmrOne] review query: filter=${params.filter ?? 'all'} order=${params.order ?? '-'} ` +
      `sort=${params.sort ?? '-'} age=${params.ageRestriction ?? '-'} page=${params.page ?? 1}`
    );
    const data = await getMyWorks(
      params.filter ?? 'all',
      params.page ?? 1,
      params.preferredEndpoint as any,
      params.order,
      params.sort,
      params.ageRestriction,
    );
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? '获取收听历史失败' };
  }
});

ipcMain.handle(IPC.API_ASMRONE_MARK_PROGRESS, async (_event, params: {
  workId: number;
  progress?: string | null;
  rating?: number;
  reviewText?: string | null;
  preferredEndpoint?: string;
}) => {
  try {
    const data = await updateReview({
      workId: params.workId,
      progress: params.progress,
      rating: params.rating,
      reviewText: params.reviewText,
      preferredEndpoint: params.preferredEndpoint as any,
    });
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? '更新评价失败' };
  }
});

// === App Lifecycle ===
app.whenReady().then(async () => {
  // 拿不到单实例锁的进程已经 app.quit()，这里直接返回，避免再创建窗口 / 抢写同一个数据文件
  if (!gotSingleInstanceLock) return;
  startupLog('whenReady fired');

  // ⚡ 关键修复: 显式让 Chromium 用系统代理 (Clash/V2Ray)
  // net.fetch 走 Chromium 网络栈, 必须确保 session 继承系统代理
  const defaultSession = session.defaultSession;
  await defaultSession.setProxy({ mode: 'system' });
  const proxyInfo = await defaultSession.resolveProxy('https://api.asmr.one/api/search/test');
  debugLog(`[ASMRrPlayer] Chromium session proxy: ${proxyInfo || 'DIRECT'} (mode=system)`);
  debugLog(`[ASMRrPlayer] network stack: net.fetch (Chromium, inherits system proxy/DNS)`);

  // jp-asmr 音源 / 封面的防盗链与跨源限制：
  // - v.weeab0o.xyz（m3u8 / ts 分片）、pic.weeabo0.xyz（封面）不带 Referer 直接 403
  // - 这些响应没有 Access-Control-Allow-Origin，渲染进程里的 hls.js 跨源 XHR 会被 CORS 拦
  // 只对白名单 host 注入，避免影响其它站点
  const JPASMR_REFERER = 'https://japaneseasmr.com/';
  const JPASMR_HOSTS = /^https:\/\/(?:v\.weeab0o\.xyz|pic\.weeabo0\.xyz|japaneseasmr\.com|ts\.buzzheavier\.com)\//i;

  defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    if (!JPASMR_HOSTS.test(details.url)) {
      callback({});
      return;
    }
    const requestHeaders = details.requestHeaders;
    // 头名大小写不固定，先清掉旧的再写入统一写法
    for (const key of Object.keys(requestHeaders)) {
      if (key.toLowerCase() === 'referer') delete requestHeaders[key];
    }
    requestHeaders['Referer'] = JPASMR_REFERER;
    callback({ requestHeaders });
  });

  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (!JPASMR_HOSTS.test(details.url)) {
      callback({});
      return;
    }
    const responseHeaders = details.responseHeaders ?? {};
    const existing = Object.keys(responseHeaders).find((k) => k.toLowerCase() === 'access-control-allow-origin');
    if (existing) delete responseHeaders[existing];
    responseHeaders['Access-Control-Allow-Origin'] = ['*'];
    callback({ responseHeaders });
  });

  // 0. 初始化拆分存储（data/*.json）与 SQLite 曲库（data/library.db）
  //    配置目录按域拆分后，写一个设置不会再把整个曲库重写一遍
  dataDir = path.join(app.getPath('userData'), 'data');
  kv = new KvStore(dataDir, {
    onWriteError: (err, domain, filePath) => reportWriteFailure(`${domain} (${path.basename(filePath)})`, err),
    onWriteOk: () => {
      if (storageWritable) return;
      storageWritable = true;
      persistenceErrorLogged = false;
      console.warn('[ASMRrPlayer] persistence recovered');
    },
  });

  libraryDb = new LibraryDb(path.join(dataDir, 'library.db'), {
    onError: (err, action) => {
      console.error(`[ASMRrPlayer] library.db ${action} 失败:`, (err as any)?.message ?? err);
      startupLog(`library.db ${action} failed: ${(err as any)?.message ?? err}`);
    },
  });
  if (!libraryDb.open()) {
    console.error('[ASMRrPlayer] SQLite 曲库不可用，本次以空曲库启动（配置仍可读写）');
    libraryDb = null;
  }

  // 0.5 旧版单文件存储迁移：eara-data.json → data/*.json + data/library.db
  //     迁移成功后旧文件改名为 .migrated-*，保留作为回退
  {
    const legacyPath = legacyDataFilePath();
    if (fs.existsSync(legacyPath)) {
      const r = migrateLegacyStore(legacyPath, kv, libraryDb);
      if (r.ok) console.log(`[ASMRrPlayer] 已迁移旧数据: ${r.tracks} 首曲目 / ${r.keys} 项配置`);
      startupLog(`legacy migration: ok=${r.ok} tracks=${r.tracks} keys=${r.keys}`);
    }
  }

  const snapshot = libraryDb?.loadAll() ?? { tracks: [], scanPaths: [], downloads: [] };
  allTracks = snapshot.tracks;
  scanPaths = snapshot.scanPaths;
  trackIdCounter = allTracks.length > 0 ? Math.max(...allTracks.map(t => t.id)) + 1 : 1;
  // 旧入库数据可能还是「未知专辑 / 文件名」：启动时按文件名回填（纯内存，秒级）
  backfillLibraryMeta();
  debugLog(`[ASMRrPlayer] loaded ${allTracks.length} tracks, ${scanPaths.length} scan path(s)`);

  // 1.2 媒体白名单：封面目录 + 库内音轨（必须在任何播放请求之前就绪）
  coversDir = path.join(app.getPath('userData'), 'covers');
  try { fs.mkdirSync(coversDir, { recursive: true }); } catch { /* ignore */ }
  allowedRoots.push(coversDir);
  rebuildAllowedFiles();
  debugLog(`[ASMRrPlayer] media allowlist: ${allowedFiles.size} track(s), ${allowedRoots.length} root(s)`);

  // 1.3 写权限自检：受限终端里 %APPDATA% 可能只读，提前明确告警，
  //     而不是等 60s 后写盘失败弹一个看不懂的 JS 错误框
  try {
    const probePath = path.join(app.getPath('userData'), '.write-probe');
    fs.writeFileSync(probePath, 'ok');
    fs.unlinkSync(probePath);
    storageWritable = true;
  } catch (err: any) {
    storageWritable = false;
    console.error(
      `[ASMRrPlayer] WARNING: userData is NOT writable: ${app.getPath('userData')} (${err?.code ?? err?.message ?? err}).\n` +
      '  Playback positions / settings / downloads / history will NOT be saved.\n' +
      '  Typical cause: sandboxed terminal (IDE embedded / file sandbox) or read-only directory.\n' +
      '  Run in a normal Windows terminal, or set ASMRRPLAYER_USER_DATA_DIR to a writable folder.'
    );
    startupLog(`userData NOT writable: ${err?.code ?? err?.message ?? err}`);
  }

  // 1.4 初始化 AI 翻译存储（API Key 加密落盘，译文缓存走 cache.json）
  initAiStore({
    get: (key) => kv?.get(key),
    set: (key, value) => { safeStoreSet(key, value); },
    delete: (key) => { safeStoreDelete(key); },
  });

  // 1.45 初始化自动更新的 GitHub Token 存储（私有仓库必需，同样加密落盘）
  initUpdaterStore({
    get: (key) => kv?.get(key),
    set: (key, value) => { safeStoreSet(key, value); },
    delete: (key) => { safeStoreDelete(key); },
  });

  // 1.5 初始化 asmr.one auth 存储（加密落盘，旧明文自动迁移）
  initAuthStorage({
    setAuth: (auth) => { writeStoredAuth(auth); },
    getAuth: () => readStoredAuth(),
  });
  const savedAuth = readStoredAuth();
  if (savedAuth?.token) {
    debugLog(`[ASMRrPlayer] asmr.one session restored: ${savedAuth.username}`);
  }

  // 2. 注册 local-media 协议 handler
  //    - 只服务白名单内的文件（库内音轨 + 封面目录），其余一律 403
  //    - Range 请求走 fs.createReadStream，绝不把整个文件读进内存（大 FLAC 来回 seek 会爆内存）
  protocol.handle('local-media', async (request) => {
    const filePath = decodeMediaUrl(request.url);
    if (!filePath || !isAllowedMediaPath(filePath)) {
      return new Response('Forbidden', { status: 403 });
    }

    let stat: Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      return new Response('Not Found', { status: 404 });
    }
    if (!stat.isFile()) return new Response('Not Found', { status: 404 });

    const contentType = mimeTypeFor(filePath);
    const range = request.headers.get('range');

    if (range) {
      // 支持 Range 请求（seek 时浏览器会发）
      const parsed = parseRangeHeader(range, stat.size);
      if (!parsed) {
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${stat.size}` }
        });
      }
      const stream = fs.createReadStream(filePath, { start: parsed.start, end: parsed.end });
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
        status: 206,
        headers: {
          'Content-Type': contentType,
          'Content-Length': (parsed.end - parsed.start + 1).toString(),
          'Content-Range': `bytes ${parsed.start}-${parsed.end}/${stat.size}`,
          'Accept-Ranges': 'bytes',
          // Web Audio（MediaElementAudioSourceNode）要求 CORS 干净的媒体资源
          'Access-Control-Allow-Origin': '*'
        }
      });
    }

    // 正常返回完整文件（同样是流式）
    const stream = fs.createReadStream(filePath);
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': stat.size.toString(),
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*'
      }
    });
  });

  // 3. 创建窗口
  createWindow();
  createTray();
  // 3.1 目录监听：扫描路径内新增 / 删除文件后增量刷新（可在设置 → 音乐库关闭）
  initLibraryWatcher();
  startupLog(`window created (devUrl=${VITE_DEV_SERVER_URL ?? 'none'})`);

  // 3.5 自动更新：绑定 electron-updater（打包环境才真正检查）
  initUpdater();
  startupLog(`updater initialized (status=${getUpdateStatus().state})`);

  // 4. 初始化下载管理器（等待 mainWindow 创建完成后再绑定 webContents）
  if (mainWindow && kv) {
    initDownloader(
      {
        load: () => libraryDb?.readDownloads() ?? [],
        save: (tasks) => { libraryDb?.setDownloads(tasks); },
      },
      mainWindow.webContents,
      // 下载完成后把作品目录（RJ 号）加入扫描路径并增量入库 → 库列表即时出现新专辑
      (task) => {
        const dir = findWorkRootDir(task.destPath);
        if (Notification.isSupported()) {
          new Notification({
            title: '下载完成',
            body: task.workMeta?.title || path.basename(dir) || '作品已下载',
          }).show();
        }
        if (!scanPaths.includes(dir)) {
          scanPaths.push(dir);
          libraryDb?.setScanPaths(scanPaths);
          syncLibraryWatcher();
        }
        void (async () => {
          try {
            await scanAndMergeFolder(dir);
            // 下载的音频没有内嵌标签：先用作品元数据回填（含封面），缺失时再按 DLsite → asmr.one 补齐
            const coverPath = await cacheRemoteCover(task.workMeta?.coverUrl);
            applyWorkMetaToDir(dir, task.workMeta, coverPath);
            await enrichDirMeta(dir, task.workMeta?.title, task.workMeta?.sourceId);
          } catch (err: any) {
            console.error('[downloader] post-download import failed:', err?.message ?? err);
          }
        })();
      },
    );
    debugLog('[ASMRrPlayer] download manager initialized');
    // 历史下载补齐（非阻塞，失败忽略）
    setTimeout(() => { void enrichLibraryMetaFromSources(); }, 2000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  // 有托盘时保持后台运行，用户可从托盘重新打开窗口
  if (process.platform !== 'darwin' && !tray) app.quit();
});

// 退出前把节流中的播放位置与配置强制落盘（最多丢最后 60s 的位置更新）
app.on('before-quit', () => {
  isQuitting = true;
  libraryWatcher?.close();
  if (watchTimer) {
    clearTimeout(watchTimer);
    watchTimer = null;
  }
  if (tracksFlushTimer) {
    clearTimeout(tracksFlushTimer);
    tracksFlushTimer = null;
  }
  flushTracks();
  kv?.flushSync();
  libraryDb?.close();
});

// 兜底：窗口关闭后才产生的配置写入（例如窗口状态）也要落盘
app.on('will-quit', () => {
  kv?.flushSync();
});
