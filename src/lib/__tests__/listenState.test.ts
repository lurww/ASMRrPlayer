import { describe, it, expect } from 'vitest';
import {
  isTrackListened,
  albumKeyOf,
  collectListenedAlbums,
} from '../listenState';
import type { Track } from '@shared/types';

function track(overrides: Partial<Track> = {}): Track {
  return {
    id: 1,
    path: 'C:/music/a.mp3',
    fileName: 'a.mp3',
    title: 'a',
    album: '作品A',
    artist: '社团A',
    duration: 120,
    size: 1,
    format: 'mp3',
    playCount: 0,
    addedAt: 1,
    playbackPosition: 0,
    ...overrides,
  };
}

describe('isTrackListened', () => {
  it('新曲目默认未听', () => {
    expect(isTrackListened(track())).toBe(false);
  });

  it('只播放了一部分（有播放位置 / 最后播放时间）仍算未听', () => {
    expect(isTrackListened(track({ playbackPosition: 30, lastPlayedAt: 1000 }))).toBe(false);
  });

  it('播放到末尾（playCount > 0）才算已听', () => {
    expect(isTrackListened(track({ playCount: 1 }))).toBe(true);
    expect(isTrackListened(track({ playCount: 3 }))).toBe(true);
  });
});

describe('albumKeyOf', () => {
  it('按专辑名 + 艺术家聚合，缺省值有兜底', () => {
    expect(albumKeyOf(track())).toBe('作品A|社团A');
    expect(albumKeyOf(track({ album: undefined, artist: undefined }))).toBe('未知专辑|');
  });
});

describe('collectListenedAlbums', () => {
  it('部分文件已听的专辑不算已听', () => {
    const tracks = [
      track({ id: 1, trackNumber: 1, playCount: 1 }),
      track({ id: 2, trackNumber: 2, playCount: 0 }),
    ];
    expect(collectListenedAlbums(tracks).has('作品A|社团A')).toBe(false);
  });

  it('所有文件都播放到末尾后专辑才变为已听', () => {
    const tracks = [
      track({ id: 1, playCount: 1 }),
      track({ id: 2, playCount: 2 }),
    ];
    expect(collectListenedAlbums(tracks).has('作品A|社团A')).toBe(true);
  });

  it('按专辑分别统计，不受其它专辑影响', () => {
    const tracks = [
      track({ id: 1, album: '作品A', artist: '社团A', playCount: 1 }),
      track({ id: 2, album: '作品A', artist: '社团A', playCount: 1 }),
      track({ id: 3, album: '作品B', artist: '社团B', playCount: 0 }),
    ];
    const listened = collectListenedAlbums(tracks);
    expect(listened.has('作品A|社团A')).toBe(true);
    expect(listened.has('作品B|社团B')).toBe(false);
  });

  it('空库返回空集合', () => {
    expect(collectListenedAlbums([]).size).toBe(0);
  });
});
