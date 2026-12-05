// 「我的收听」的已收听 / 未收听判断（纯函数，便于单测）
// 口径与页面进度显示一致：duration 已知且进度 ≥ 98% 才算听完。
import type { HistoryEntry } from '../stores/historyStore';

/** 听完阈值：与进度条上的「✓ 100%」保持一致 */
export const LISTENED_THRESHOLD = 0.98;

export type ListenFilter = 'all' | 'listened' | 'unlistened';

export interface ListenableEntry {
  duration: number;
  position: number;
}

export interface ListenableGroup {
  entries: ListenableEntry[];
}

export function isHistoryEntryListened(entry: Pick<HistoryEntry, 'duration' | 'position'>): boolean {
  if (!entry.duration || entry.duration <= 0) return false;
  return entry.position / entry.duration >= LISTENED_THRESHOLD;
}

/** 分组状态：组内全部条目都听完才算「已收听」，否则算「未收听」 */
export function isHistoryGroupListened(group: ListenableGroup): boolean {
  return group.entries.length > 0 && group.entries.every(isHistoryEntryListened);
}

export function matchesListenFilter(group: ListenableGroup, filter: ListenFilter): boolean {
  if (filter === 'all') return true;
  const listened = isHistoryGroupListened(group);
  return filter === 'listened' ? listened : !listened;
}

/**
 * 手动把指定条目标记为已听完：进度直接置为时长。
 * duration 未知（<=0）的条目无法计算进度，跳过；返回新数组与是否有变化。
 */
export function markEntriesListened<T extends ListenableEntry & { key: string }>(
  entries: T[],
  keys: Iterable<string>,
): { entries: T[]; changed: boolean } {
  const keySet = new Set(keys);
  let changed = false;
  const next = entries.map((entry) => {
    if (!keySet.has(entry.key)) return entry;
    if (entry.duration <= 0 || entry.position >= entry.duration) return entry;
    changed = true;
    return { ...entry, position: entry.duration };
  });
  return { entries: changed ? next : entries, changed };
}

/**
 * 手动取消已听：把指定条目的进度重置为 0。
 * 只处理「时长已知且进度 > 0」的条目；返回新数组与是否有变化。
 */
export function markEntriesUnlistened<T extends ListenableEntry & { key: string }>(
  entries: T[],
  keys: Iterable<string>,
): { entries: T[]; changed: boolean } {
  const keySet = new Set(keys);
  let changed = false;
  const next = entries.map((entry) => {
    if (!keySet.has(entry.key)) return entry;
    if (entry.duration <= 0 || entry.position <= 0) return entry;
    changed = true;
    return { ...entry, position: 0 };
  });
  return { entries: changed ? next : entries, changed };
}
