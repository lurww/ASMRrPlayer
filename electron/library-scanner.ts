// 递归扫描目录，读取音频元数据
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { parseFile } from 'music-metadata';
import { AUDIO_EXTENSIONS } from '../shared/types.js';
import type { Track } from '../shared/types.js';
import { canReuseScanEntry, type ScanCacheEntry } from '../shared/scanCache.js';
import { imageExtFromFormat } from '../shared/mime.js';

// 进程级解析缓存：同一次会话内重复扫描（刷新 / 下载后补扫）跳过未变化的文件
const PARSE_CACHE_MAX = 4000;
const parseCache = new Map<string, ScanCacheEntry>();

interface ScanOptions {
  onProgress?: (current: number, total: number, file: string) => void;
  /** Electron userData 目录，封面缓存将存到这里 */
  coverDir?: string;
  /** 用户取消扫描：在遍历目录 / 处理批次之间检查 */
  signal?: AbortSignal;
}

export const SCAN_CANCELLED = 'SCAN_CANCELLED';

function throwIfCancelled(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const err = new Error('扫描已取消');
  (err as any).code = SCAN_CANCELLED;
  throw err;
}

function isAudioFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase().slice(1);
  return AUDIO_EXTENSIONS.includes(ext as typeof AUDIO_EXTENSIONS[number]);
}

/**
 * 从「下载命名」中解析作品名与曲目名：`<作品名> - <序号> <曲目名>[.ext]`
 * 下载的音频没有内嵌元数据，靠文件名还原作品信息，避免本地库出现「未知专辑」。
 */
export function parseDownloadFileName(fileName: string): { work?: string; track?: string; seq?: number } | null {
  let stem = fileName.replace(/\.[^.]+$/, '');
  // 重名自动追加的 ` (1)` 后缀（`xxx.mp3 (1).mp3`）
  stem = stem.replace(/\s*\(\d+\)$/, '');
  // 兼容历史 bug 产生的双扩展名（xx.mp3.mp3）
  stem = stem.replace(/\.(mp3|m4a|wav|flac|ogg|opus|aac|wma|aiff|ape|tak)$/i, '');
  const m = stem.match(/^(.*?)\s*-\s*(\d{1,3})\s+(.*)$/);
  if (!m) return null;
  const work = m[1].trim();
  const track = m[3].trim();
  if (!work || !track) return null;
  return { work, track, seq: Number(m[2]) };
}

/** 从路径中提取 RJ 号：优先祖先目录名（下载会镜像在线目录结构，RJ 在最上层），其次文件名 */
export function rjCodeFromPath(filePath: string): string | undefined {
  const dirMatch = path.dirname(filePath).match(/RJ\d{4,}/gi);
  if (dirMatch && dirMatch.length > 0) {
    // 路径里可能有多层，取最深的一个（最靠近文件的作品目录）
    return dirMatch[dirMatch.length - 1].toUpperCase();
  }
  const base = path.basename(filePath);
  const fileMatch = base.match(/(RJ\d{4,})/i);
  return fileMatch ? fileMatch[1].toUpperCase() : undefined;
}

function walkDir(dirPath: string, accumulator: string[] = [], signal?: AbortSignal): string[] {
  throwIfCancelled(signal);
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return accumulator;
  }
  for (const entry of entries) {
    // 跳过隐藏文件/文件夹（.DS_Store, .git, .asmrrplayer-covers 等）
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkDir(fullPath, accumulator, signal);
    } else if (entry.isFile() && isAudioFile(fullPath)) {
      accumulator.push(fullPath);
    }
  }
  return accumulator;
}

export async function scanFolderForAudio(
  folderPath: string,
  options: ScanOptions = {}
): Promise<Track[]> {
  const { onProgress, coverDir, signal } = options;

  // 封面缓存目录：优先用传入的 coverDir（Electron userData/covers）
  // 否则 fallback 到系统临时目录（开发测试时没有 Electron）
  const finalCoverDir = coverDir || path.join(os.tmpdir(), 'asmrrplayer-covers');

  // 确保封面目录存在
  try { fs.mkdirSync(finalCoverDir, { recursive: true }); } catch { /* ignore */ }

  // 1. 递归收集所有音频文件
  const allFiles = walkDir(folderPath, [], signal);
  const total = allFiles.length;

  // 2. 并行读取元数据（限制并发数避免 OOM）
  const CONCURRENCY = 8;
  const tracks: Track[] = [];
  let current = 0;

  const chunk = (arr: string[], size: number) => {
    const result: string[][] = [];
    for (let i = 0; i < arr.length; i += size) result.push(arr.slice(i, i + size));
    return result;
  };

  for (const batch of chunk(allFiles, CONCURRENCY)) {
    throwIfCancelled(signal);
    const results = await Promise.allSettled(
      batch.map(async (filePath) => {
        const stats = fs.statSync(filePath);

        // 跳过空文件
        if (stats.size === 0) return null;

        // 文件未变化且封面仍在 → 直接复用上次的解析结果
        const cached = parseCache.get(filePath);
        if (canReuseScanEntry(cached, stats, fs.existsSync)) {
          return { ...cached!.track };
        }

        let metadata: Awaited<ReturnType<typeof parseFile>> | null = null;
        try {
          metadata = await parseFile(filePath, { skipCovers: false });
        } catch {
          // 解析失败：扩展名是音频但实际不是（比如改了后缀的文件），跳过
          return null;
        }

        const fileName = path.basename(filePath);
        const ext = path.extname(fileName).toLowerCase().slice(1);
        const parsedDownload = parseDownloadFileName(fileName);
        const rjCode = rjCodeFromPath(filePath);

        // 尝试提取封面（保存到应用缓存目录）
        let coverPath: string | undefined;
        const coverPicture = metadata?.common.picture?.[0];
        const coverData = coverPicture?.data;
        if (coverData && coverData.length > 0) {
          try {
            // 用音频文件路径的 hash 做封面文件名，避免重名冲突
            const pathHash = crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 16);
            // 扩展名跟随实际图片格式：PNG/WebP 封面不能再硬编码 .jpg
            const coverName = `${pathHash}${imageExtFromFormat(coverPicture?.format)}`;
            coverPath = path.join(finalCoverDir, coverName);
            // 只有封面文件不存在时才写（已缓存则跳过）
            if (!fs.existsSync(coverPath)) {
              fs.writeFileSync(coverPath, Buffer.from(coverData));
            }
          } catch { /* ignore */ }
        }

        const track: Track = {
          id: 0, // 主进程分配
          path: filePath,
          fileName,
          // 与本地库既有条目保持一致：title 用作品名，曲目区分靠 fileName（展开列表里展示）
          title: parsedDownload?.work || metadata?.common.title || fileName.replace(/\.[^.]+$/, ''),
          artist: metadata?.common.artist || metadata?.common.albumartist || undefined,
          album: metadata?.common.album || parsedDownload?.work || rjCode,
          albumId: undefined,
          duration: Math.round(metadata?.format.duration || 0),
          size: stats.size,
          format: ext,
          bitrate: metadata?.format.bitrate ? Math.round(metadata.format.bitrate / 1000) : undefined,
          sampleRate: metadata?.format.sampleRate,
          channels: (metadata?.format as unknown as { channels?: number })?.channels,
          coverPath,
          lyricsPath: undefined,
          trackNumber: metadata?.common.track?.no || parsedDownload?.seq || undefined,
          playCount: 0,
          lastPlayedAt: undefined,
          addedAt: Date.now(),
          playbackPosition: 0,
          // RJ 目录下的文件天然属于该作品，后续「在线优先本地」与 DLsite 补齐都靠它
          sourceId: rjCode,
        };

        // 缓存一份副本：后续合并进曲目库时会改写 id / 播放计数，不能污染缓存
        if (parseCache.size >= PARSE_CACHE_MAX) {
          const oldest = parseCache.keys().next().value;
          if (oldest && oldest !== filePath) parseCache.delete(oldest);
        }
        parseCache.set(filePath, {
          mtimeMs: stats.mtimeMs,
          size: stats.size,
          track: { ...track },
        });

        return track;
      })
    );

    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        tracks.push(r.value);
      } else if (r.status === 'fulfilled' && r.value === null) {
        // 空文件或解析失败被跳过
      } else {
        console.warn('[scanner] 处理失败:', allFiles[current] || '', r.status);
      }
      current++;
      onProgress?.(current, total, allFiles[current - 1] || '');
    }
  }

  return tracks;
}
