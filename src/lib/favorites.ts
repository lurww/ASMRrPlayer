// 专辑收藏：按「专辑名|艺术家」持久化到 electron-store，避免与自动生成的 Album 对象耦合
import type { Album } from '@shared/types';

export const ALBUM_FAVORITES_KEY = 'favoriteAlbums';

export function albumFavoriteKey(album: Pick<Album, 'title' | 'artist'>): string {
  return `${album.title}|${album.artist || ''}`;
}

/** 切换收藏键，返回新数组（不修改入参） */
export function toggleFavoriteKey(keys: string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
}
