// 收听时长换算（统计页 / 历史归档共用）
//
// 放在 lib 是为了让 stats 页面与 historyStore 使用同一套规则，
// 避免「页面算出来的时长」和「归档累加的时长」对不上。
import type { HistoryEntry } from '../stores/historyStore';

export const DAY_MS = 86_400_000;

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** 该条目「已听」的秒数：优先实际累计时长；旧记录按最后进度估算 */
export function secondsOf(
  e: Pick<HistoryEntry, 'listenedSeconds' | 'position' | 'duration'>,
): number {
  if (e.listenedSeconds && e.listenedSeconds > 0) return e.listenedSeconds;
  const pos = e.position || 0;
  if (!e.duration || e.duration <= 0) return pos;
  return Math.min(pos, e.duration);
}

/** 把条目的收听时长按日期分发；旧记录（无 dailyListened）归到最后播放日 */
export function forEachListenedDay(
  e: Pick<HistoryEntry, 'dailyListened' | 'playedAt' | 'listenedSeconds' | 'position' | 'duration'>,
  add: (dayStart: number, seconds: number) => void,
): void {
  if (e.dailyListened && Object.keys(e.dailyListened).length > 0) {
    for (const [day, seconds] of Object.entries(e.dailyListened)) {
      const ts = new Date(`${day}T00:00:00`).getTime();
      if (Number.isFinite(ts) && seconds > 0) add(startOfDay(ts), seconds);
    }
    return;
  }
  add(startOfDay(e.playedAt), secondsOf(e));
}
