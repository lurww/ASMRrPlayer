// 本地库「已听 / 未听」状态判定
// 规则：单个文件播放到末尾（playCount +1）才算已听；整张专辑的所有文件都已听才算专辑已听。
import type { Track } from '@shared/types';

/** 已听 = 至少完整播放过一次（playCount 只在播放到末尾时 +1，新曲目默认 0） */
export function isTrackListened(track: Pick<Track, 'playCount'>): boolean {
  return (track.playCount ?? 0) > 0;
}

/** 专辑聚合键：与本地库按「专辑名 + 艺术家」聚合专辑的方式保持一致 */
export function albumKeyOf(track: Pick<Track, 'album' | 'artist'>): string {
  return `${track.album || '未知专辑'}|${track.artist || ''}`;
}

/** 收集所有「已听专辑」的键：专辑内每首曲目都播放到末尾才算 */
export function collectListenedAlbums(tracks: Track[]): Set<string> {
  const state = new Map<string, { total: number; listened: number }>();
  for (const track of tracks) {
    const key = albumKeyOf(track);
    const entry = state.get(key) ?? { total: 0, listened: 0 };
    entry.total += 1;
    if (isTrackListened(track)) entry.listened += 1;
    state.set(key, entry);
  }
  const listened = new Set<string>();
  for (const [key, entry] of state) {
    if (entry.total > 0 && entry.listened === entry.total) listened.add(key);
  }
  return listened;
}
