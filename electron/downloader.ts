// === 下载管理器 ===
// 用 net.fetch（Chromium 网络栈，继承系统代理/DNS）拉流，pipeline 写入磁盘。
// 健壮性约定：
//  - 并发上限 2，其余排队（queued → downloading）
//  - 先写 <dest>.part，成功后再 rename；中断 / 取消 / 失败都保留 .part，重试时用 Range 续传
//  - 服务器不支持 Range（返回 200）或区间不匹配时自动从头重写
//  - pipeline 带背压，避免大文件把内存拉满

import { net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { EVENTS } from '../shared/ipc.js';
import { partPathFor, parseUnsatisfiedRangeTotal, planDownloadResume } from './download-resume.js';
import { canPauseDownload, canResumeDownload, canCancelDownload } from '../shared/downloadControls.js';

import type { DownloadState, DownloadTask, DownloadWorkMeta } from '../shared/types.js';

// 简化版 Store (从 electron-store 注入, 避免循环 import)
interface DownloadStorage {
  load: () => DownloadTask[];
  save: (tasks: DownloadTask[]) => void;
}

const MAX_CONCURRENT = 2;

let storage: DownloadStorage | null = null;
let webContents: Electron.WebContents | null = null;
let onCompleted: ((task: DownloadTask) => void) | null = null;

const tasks = new Map<string, DownloadTask>();
const activeControllers = new Map<string, AbortController>();
const pending: string[] = [];
let running = 0;

export function initDownloader(
  store: DownloadStorage,
  wc: Electron.WebContents,
  completedHook?: (task: DownloadTask) => void,
) {
  storage = store;
  webContents = wc;
  onCompleted = completedHook ?? null;
  // 恢复历史任务：传输中的任务标记为中断（保留 .part 可续传）；用户主动暂停的保持暂停
  for (const t of store.load()) {
    if (t.state === 'downloading' || t.state === 'queued') {
      t.state = 'error';
      t.error = '上次下载被中断，点击重试可继续（已下载部分会保留）';
    }
    if (t.state !== 'completed') {
      const partSize = statSize(partPathFor(t.destPath));
      if (partSize > 0) t.received = partSize;
    }
    tasks.set(t.id, t);
  }
}

/** 已存在的文件大小（不存在 / 不是文件都算 0） */
function statSize(filePath: string): number {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

function persist() {
  if (storage) storage.save(Array.from(tasks.values()));
}

function send(evt: string, payload: any) {
  if (webContents && !webContents.isDestroyed()) {
    webContents.send(evt, payload);
  }
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
}

/** 扩展名规范化：显式扩展名 → 标题自带扩展名 → URL 扩展名 → .mp3 */
function normalizeExt(suggestedExt: string | undefined, url: string, title?: string): string {
  const clean = (raw: string): string => {
    const ext = raw.startsWith('.') ? raw : '.' + raw;
    return ext.length > 1 && ext.length <= 6 ? ext.toLowerCase() : '';
  };
  if (suggestedExt) {
    const ext = clean(suggestedExt);
    if (ext) return ext;
  }
  // 非音频文件（图片 / 字幕 / 文本）的下载地址常常没有扩展名，文件名才是唯一线索
  if (title) {
    const ext = clean(path.extname(title));
    if (ext) return ext;
  }
  try {
    const urlExt = clean(path.extname(new URL(url).pathname));
    if (urlExt) return urlExt;
  } catch { /* URL 非法时下面统一报错 */ }
  return '.mp3';
}

function validateUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('无效的下载地址');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`不支持的下载协议: ${parsed.protocol}`);
  }
  return parsed;
}

export function listDownloads(): DownloadTask[] {
  return Array.from(tasks.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function getDownload(id: string): DownloadTask | undefined {
  return tasks.get(id);
}

export function cancelDownload(id: string): boolean {
  const task = tasks.get(id);
  if (!task || !canCancelDownload(task.state)) return false;

  const queueIdx = pending.indexOf(id);
  if (queueIdx >= 0) pending.splice(queueIdx, 1);

  const controller = activeControllers.get(id);
  task.state = 'cancelled';
  task.error = undefined;
  task.received = 0;
  if (controller) {
    // 先改状态再 abort：runDownload 的 catch 会在流关闭后清理 .part
    controller.abort();
    activeControllers.delete(id);
  } else {
    // 没有传输中的流（排队 / 已暂停），直接丢弃已下载部分
    void cleanupPart(partPathFor(task.destPath));
  }
  persist();
  send(EVENTS.DOWNLOAD_PROGRESS, { id, state: 'cancelled', received: 0, total: task.total });
  return true;
}

/** 暂停：停掉传输并保留 .part，稍后可继续 */
export function pauseDownload(id: string): boolean {
  const task = tasks.get(id);
  if (!task || !canPauseDownload(task.state)) return false;

  const queueIdx = pending.indexOf(id);
  if (queueIdx >= 0) pending.splice(queueIdx, 1);

  const controller = activeControllers.get(id);
  task.state = 'paused';
  task.error = undefined;
  if (controller) {
    controller.abort();
    activeControllers.delete(id);
  }
  persist();
  send(EVENTS.DOWNLOAD_PROGRESS, { id, state: 'paused', received: task.received, total: task.total });
  return true;
}

/** 继续已暂停的任务（与失败重试共用一套入队逻辑） */
export function resumeDownload(id: string): DownloadTask | null {
  const task = tasks.get(id);
  if (!task || !canResumeDownload(task.state)) return null;
  return retryDownload(id);
}

/** 删除任务记录：进行中的先取消并清理 .part；已下载到磁盘的文件不动 */
export function removeDownload(id: string): boolean {
  const task = tasks.get(id);
  if (!task) return false;
  if (canCancelDownload(task.state)) cancelDownload(id);
  tasks.delete(id);
  persist();
  return true;
}

/** 重试失败 / 取消的任务（复用原 destPath 与 .part，有已下载部分时自动续传） */
export function retryDownload(id: string): DownloadTask | null {
  const task = tasks.get(id);
  if (!task || !canResumeDownload(task.state)) return null;

  const partSize = statSize(partPathFor(task.destPath));
  task.state = 'queued';
  task.received = partSize;
  task.error = undefined;
  task.completedAt = undefined;
  pending.push(id);
  persist();
  send(EVENTS.DOWNLOAD_PROGRESS, { id, state: 'queued', received: partSize, total: task.total });
  pump();
  return task;
}

export function clearCompleted(): number {
  let removed = 0;
  for (const [id, t] of tasks) {
    if (t.state === 'completed' || t.state === 'cancelled' || t.state === 'error') {
      // 未完成的记录被清掉时，对应的 .part 也没人续传了，一并删除
      if (t.state !== 'completed') {
        try { fs.rmSync(partPathFor(t.destPath), { force: true }); } catch { /* 删不掉就留着 */ }
      }
      tasks.delete(id);
      removed++;
    }
  }
  persist();
  return removed;
}

export async function startDownload(
  url: string,
  title: string,
  destDir: string,
  suggestedExt?: string,
  workMeta?: DownloadWorkMeta,
): Promise<DownloadTask> {
  validateUrl(url);
  if (!destDir) throw new Error('下载目录为空');
  await fs.promises.mkdir(destDir, { recursive: true });

  const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ext = normalizeExt(suggestedExt, url, title);
  let baseTitle = sanitizeFileName(title);
  // 标题里已经带了同一扩展名（旧逻辑把 fileName 直接当标题）→ 去掉，避免 xx.mp3.mp3
  if (baseTitle.toLowerCase().endsWith(ext.toLowerCase())) {
    baseTitle = baseTitle.slice(0, -ext.length);
  }
  const fileName = sanitizeFileName(baseTitle) + ext;
  const destPath = path.join(destDir, fileName);

  // 下载前先看目标目录：已有同名文件 → 直接跳过。
  // 之前用 uniquePath 会自动改名成「xxx (1).mp3」，导致同一文件被重复下载多份。
  if (fs.existsSync(destPath)) {
    const stat = fs.statSync(destPath);
    return {
      id, url, title, destPath,
      received: stat.size, total: stat.size,
      state: 'completed',
      createdAt: Date.now(), completedAt: Date.now(),
      workMeta, skipped: true,
    };
  }

  const task: DownloadTask = {
    id, url, title, destPath, workMeta,
    received: 0, total: 0,
    state: 'queued',
    createdAt: Date.now(),
  };
  tasks.set(id, task);
  pending.push(id);
  persist();
  send(EVENTS.DOWNLOAD_PROGRESS, { id, state: 'queued', received: 0, total: 0 });
  pump();

  return task;
}

function pump() {
  while (running < MAX_CONCURRENT && pending.length > 0) {
    const id = pending.shift()!;
    const task = tasks.get(id);
    if (!task || task.state !== 'queued') continue;
    running++;
    runDownload(id).catch(() => { /* 状态已在 runDownload 内更新 */ });
  }
}

async function cleanupPart(tmpPath: string) {
  try {
    await fs.promises.rm(tmpPath, { force: true });
  } catch { /* 清理失败不影响任务状态 */ }
}

const DOWNLOAD_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/** 有已下载部分时带上 Range，让服务器只回传剩余字节 */
async function fetchWithRange(url: string, signal: AbortSignal, partSize: number): Promise<Response> {
  const headers: Record<string, string> = { 'User-Agent': DOWNLOAD_UA };
  if (partSize > 0) headers.Range = `bytes=${partSize}-`;
  return net.fetch(url, { signal, headers });
}

function finishTask(task: DownloadTask, received: number, total: number): void {
  task.state = 'completed';
  task.received = received;
  task.total = total || received;
  task.completedAt = Date.now();
  persist();
  send(EVENTS.DOWNLOAD_COMPLETE, { id: task.id, filePath: task.destPath, title: task.title });
  try { onCompleted?.(task); } catch { /* 入库回调失败不影响下载结果 */ }
}

async function runDownload(id: string) {
  const task = tasks.get(id);
  if (!task) { running = Math.max(0, running - 1); return; }

  const controller = new AbortController();
  activeControllers.set(id, controller);
  const tmpPath = partPathFor(task.destPath);
  // 已下载的字节数：续传时作为进度基数，也决定是否发 Range
  let received = statSize(tmpPath);
  task.state = 'downloading';
  task.received = received;
  task.error = undefined;
  persist();
  send(EVENTS.DOWNLOAD_PROGRESS, { id, state: 'downloading', received, total: task.total });

  try {
    let partSize = received;
    let res = await fetchWithRange(task.url, controller.signal, partSize);

    // 416 = 请求区间越界：只有远端总大小正好等于 .part 时才算「已下完」，否则丢掉重下
    if (res.status === 416 && partSize > 0) {
      const remoteTotal = parseUnsatisfiedRangeTotal(res.headers.get('content-range'));
      if (remoteTotal !== null && remoteTotal === partSize) {
        await fs.promises.rename(tmpPath, task.destPath);
        finishTask(task, partSize, partSize);
        return;
      }
      await cleanupPart(tmpPath);
      partSize = 0;
      received = 0;
      try { await res.body?.cancel(); } catch { /* 丢弃旧响应体 */ }
      res = await fetchWithRange(task.url, controller.signal, 0);
    }
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

    const readLength = (): number => Number(res.headers.get('content-length') ?? 0);
    let plan = planDownloadResume({
      partSize,
      status: res.status,
      contentRange: res.headers.get('content-range'),
      contentLength: readLength(),
    });

    // 服务器返回的续传区间对不上 → 丢掉 .part，重新请求完整文件
    if (plan.mismatch) {
      await cleanupPart(tmpPath);
      partSize = 0;
      try { await res.body.cancel(); } catch { /* 丢弃旧响应体 */ }
      res = await fetchWithRange(task.url, controller.signal, 0);
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      plan = planDownloadResume({
        partSize: 0,
        status: res.status,
        contentRange: res.headers.get('content-range'),
        contentLength: readLength(),
      });
    }

    // 服务器忽略了 Range（200）→ 从头写
    if (!plan.append && partSize > 0) await cleanupPart(tmpPath);
    received = plan.append ? partSize : 0;
    task.received = received;
    task.total = plan.total ?? 0;
    persist();
    send(EVENTS.DOWNLOAD_PROGRESS, { id, state: 'downloading', received, total: task.total });

    await fs.promises.mkdir(path.dirname(task.destPath), { recursive: true });

    let lastReport = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        received += chunk.length;
        task.received = received;
        const now = Date.now();
        if (now - lastReport > 200) {
          send(EVENTS.DOWNLOAD_PROGRESS, { id, state: 'downloading', received, total: task.total });
          lastReport = now;
        }
        cb(null, chunk);
      },
    });

    // pipeline 自带背压：读取速度会被慢写入（磁盘）自然限速
    await pipeline(
      Readable.fromWeb(res.body as any),
      counter,
      // 续传时追加；从头写时截断（'w' 会清空旧文件）
      fs.createWriteStream(tmpPath, { flags: plan.append ? 'a' : 'w' }),
    );

    await fs.promises.rename(tmpPath, task.destPath);
    finishTask(task, received, task.total);
  } catch (err: any) {
    if (
      err?.name === 'AbortError' ||
      (task.state as DownloadState) === 'cancelled' ||
      (task.state as DownloadState) === 'paused'
    ) {
      // 暂停：保留 .part 以便继续；取消：丢弃已下载部分
      if ((task.state as DownloadState) === 'cancelled') await cleanupPart(tmpPath);
      return;
    }
    // 一个字都没写成功时不留空壳文件；已经写了部分则保留，重试继续
    if (received === 0) await cleanupPart(tmpPath);
    task.state = 'error';
    task.error = err?.message ?? String(err);
    persist();
    send(EVENTS.DOWNLOAD_ERROR, { id, error: task.error });
  } finally {
    activeControllers.delete(id);
    running = Math.max(0, running - 1);
    pump();
  }
}
