// 播放条 / 正在播放页共用的封面解析：
// 在线作品用 track.coverUrl；本地曲目回落到库内专辑封面
import type { Track, Album } from '@shared/types';

export function resolveTrackCover(track: Track | null, albums: Album[]): string | undefined {
  if (!track) return undefined;
  if (track.coverUrl) return track.coverUrl;
  return albums.find(
    (a) => a.title === (track.album || '未知专辑') && a.artist === (track.artist || '')
  )?.coverUrl;
}
