// 切片（PlaySegment）纯逻辑：把常听片段从当前 A-B 区间保存下来，便于反复播放。
// 只处理数据，不依赖 store / DOM，便于单测。

export interface PlaySegment {
  id: string;
  /** 显示名，默认「切片 N」 */
  name: string;
  start: number;
  end: number;
  createdAt: number;
}

/** 切片最短长度（秒），避免误存零长度片段 */
export const SEGMENT_MIN_LENGTH = 0.3;

/** 规范化区间：起点不小于 0，终点至少比起点晚 MIN_LENGTH；非法输入返回 null */
export function normalizeRange(start: number, end: number): { start: number; end: number } | null {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const s = Math.max(0, start);
  const e = Math.max(s + SEGMENT_MIN_LENGTH, end);
  if (!(e > s)) return null;
  return { start: s, end: e };
}

/** 未命名的下一个「切片 N」：跳过已用的序号 */
export function nextSegmentName(list: PlaySegment[]): string {
  const used = new Set(list.map((s) => s.name));
  let i = 1;
  while (used.has(`切片 ${i}`)) i++;
  return `切片 ${i}`;
}

/**
 * 追加一个切片：
 * - 区间非法 → 原样返回
 * - 与已有切片范围几乎相同（< 0.05s 偏差）→ 不重复添加
 * - 结果按起点排序
 */
export function addSegment(
  list: PlaySegment[],
  start: number,
  end: number,
  now = Date.now(),
): PlaySegment[] {
  const range = normalizeRange(start, end);
  if (!range) return list;

  const duplicated = list.some(
    (s) => Math.abs(s.start - range.start) < 0.05 && Math.abs(s.end - range.end) < 0.05,
  );
  if (duplicated) return list;

  const seg: PlaySegment = {
    id: `seg-${Math.round(range.start * 1000)}-${Math.round(range.end * 1000)}-${now}`,
    name: nextSegmentName(list),
    start: range.start,
    end: range.end,
    createdAt: now,
  };
  return [...list, seg].sort((a, b) => a.start - b.start);
}

export function removeSegment(list: PlaySegment[], id: string): PlaySegment[] {
  return list.filter((s) => s.id !== id);
}

/** 重命名切片：空名字视作无效（保持原样），名字未变化时返回原数组 */
export function renameSegment(list: PlaySegment[], id: string, name: string): PlaySegment[] {
  const trimmed = name.trim();
  if (!trimmed) return list;
  let changed = false;
  const next = list.map((s) => {
    if (s.id !== id || s.name === trimmed) return s;
    changed = true;
    return { ...s, name: trimmed };
  });
  return changed ? next : list;
}

/** 校验持久化数据（坏数据直接丢弃，避免渲染时崩） */
export function isValidSegment(v: unknown): v is PlaySegment {
  if (!v || typeof v !== 'object') return false;
  const s = v as Partial<PlaySegment>;
  return typeof s.id === 'string'
    && typeof s.name === 'string'
    && typeof s.start === 'number'
    && typeof s.end === 'number'
    && typeof s.createdAt === 'number'
    && Number.isFinite(s.start)
    && Number.isFinite(s.end)
    && s.start >= 0
    && s.end > s.start;
}

/** 从持久化值里筛出合法切片 */
export function sanitizeSegments(v: unknown): PlaySegment[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isValidSegment).sort((a, b) => a.start - b.start);
}
