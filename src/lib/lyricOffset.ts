// 字幕偏移（秒）：按曲目记忆并持久化到 electron-store，重启后仍生效。
// 悬浮歌词同步与播放页歌词面板共用这一份数据。
import type { Track } from '@shared/types';

export const lyricOffsetByTrack = new Map<string, number>();

/** 在线曲目的 id 是每次构列表时新建的负数，用作品 id + 文件名才能跨次播放稳定 */
export const trackKeyOf = (t: Track | null) =>
  (t ? `${t.sourceWorkId ?? t.id}|${t.fileName || t.path}` : '');

const LYRIC_OFFSETS_KEY = 'player.lyricOffsets';

let _offsetsLoaded: Promise<void> | null = null;

/** 首次使用歌词面板时把持久化的偏移读进内存（只读一次） */
export function loadLyricOffsetsOnce(): Promise<void> {
  if (_offsetsLoaded) return _offsetsLoaded;
  _offsetsLoaded = (async () => {
    try {
      const saved = await window.electronAPI?.store.get<Record<string, number>>(LYRIC_OFFSETS_KEY);
      if (!saved || typeof saved !== 'object') return;
      for (const [k, v] of Object.entries(saved)) {
        const n = Number(v);
        if (Number.isFinite(n)) lyricOffsetByTrack.set(k, n);
      }
    } catch {
      // 读盘失败按「没有历史偏移」处理
    }
  })();
  return _offsetsLoaded;
}

export function persistLyricOffsets(): void {
  const obj: Record<string, number> = {};
  for (const [k, v] of lyricOffsetByTrack) obj[k] = v;
  window.electronAPI?.store.set(LYRIC_OFFSETS_KEY, obj).catch(() => { /* 写盘失败不影响当前会话 */ });
}

export function formatOffset(sec: number): string {
  const sign = sec > 0 ? '+' : sec < 0 ? '−' : '';
  return `${sign}${Math.abs(sec).toFixed(1)}s`;
}

export function offsetForTrack(track: Track | null): number {
  const key = trackKeyOf(track);
  return key ? (lyricOffsetByTrack.get(key) ?? 0) : 0;
}
