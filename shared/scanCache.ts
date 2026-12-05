// 扫描增量复用策略：文件未变化（mtime + size 相同）且封面仍存在时，直接复用上次解析结果
// 避免每次「刷新本地库」都重新解析全部音频标签（几百首时会明显卡顿）

import type { Track } from './types.js';

export interface ScanStats {
  mtimeMs: number;
  size: number;
}

export interface ScanCacheEntry {
  mtimeMs: number;
  size: number;
  track: Track;
}

/** 文件本身是否未变化 */
export function isScanCacheHit(
  entry: ScanCacheEntry | null | undefined,
  stats: ScanStats,
): boolean {
  return !!entry && entry.mtimeMs === stats.mtimeMs && entry.size === stats.size;
}

/**
 * 是否可以直接复用缓存：
 * 文件未变化，且上次提取出的封面文件仍然存在（否则封面会变成裂图，需要重新解析）。
 */
export function canReuseScanEntry(
  entry: ScanCacheEntry | null | undefined,
  stats: ScanStats,
  coverExists: (coverPath: string) => boolean,
): boolean {
  if (!isScanCacheHit(entry, stats)) return false;
  const cover = entry!.track.coverPath;
  return !cover || coverExists(cover);
}
