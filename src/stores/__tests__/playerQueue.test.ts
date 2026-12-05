import { describe, it, expect, beforeEach } from 'vitest';
import { usePlayerStore } from '../playerStore';
import type { Track } from '@shared/types';

function makeTrack(id: number, extra: Partial<Track> = {}): Track {
  return {
    id,
    path: `/music/${id}.mp3`,
    fileName: `${id}.mp3`,
    title: `Track ${id}`,
    duration: 120,
    size: 0,
    format: 'mp3',
    playCount: 0,
    addedAt: 0,
    playbackPosition: 0,
    ...extra,
  };
}

function seedQueue(ids: number[], currentIndex: number): void {
  const playlist = ids.map((id) => makeTrack(id));
  usePlayerStore.setState({
    playlist,
    currentIndex,
    currentTrack: playlist[currentIndex] ?? null,
    isPlaying: false,
    error: null,
  });
}

beforeEach(() => {
  usePlayerStore.setState({
    playlist: [],
    currentIndex: -1,
    currentTrack: null,
    isPlaying: false,
    error: null,
  });
});

describe('addToQueue', () => {
  it('追加曲目并跳过已在队列中的项', () => {
    seedQueue([1, 2], 0);
    const added = usePlayerStore.getState().addToQueue([makeTrack(2), makeTrack(3)]);
    expect(added).toBe(1);
    expect(usePlayerStore.getState().playlist.map((t) => t.id)).toEqual([1, 2, 3]);
  });

  it('全部重复时返回 0，队列不变', () => {
    seedQueue([1, 2], 0);
    expect(usePlayerStore.getState().addToQueue([makeTrack(1), makeTrack(2)])).toBe(0);
    expect(usePlayerStore.getState().playlist).toHaveLength(2);
  });
});

describe('moveQueueItem', () => {
  it('移动当前曲目时 currentIndex 跟随', () => {
    seedQueue([1, 2, 3], 1); // 正在播 2
    usePlayerStore.getState().moveQueueItem(1, 2);
    expect(usePlayerStore.getState().playlist.map((t) => t.id)).toEqual([1, 3, 2]);
    expect(usePlayerStore.getState().currentIndex).toBe(2);
  });

  it('移动其它曲目经过当前项时 currentIndex 做补偿', () => {
    seedQueue([1, 2, 3], 2); // 正在播 3（索引 2）
    usePlayerStore.getState().moveQueueItem(0, 2); // 1 移到末尾
    expect(usePlayerStore.getState().playlist.map((t) => t.id)).toEqual([2, 3, 1]);
    expect(usePlayerStore.getState().currentIndex).toBe(1); // 3 现在在索引 1
    expect(usePlayerStore.getState().currentTrack?.id).toBe(3);
  });

  it('越界目标会被夹到有效范围', () => {
    seedQueue([1, 2, 3], 0);
    usePlayerStore.getState().moveQueueItem(0, 99);
    expect(usePlayerStore.getState().playlist.map((t) => t.id)).toEqual([2, 3, 1]);
    expect(usePlayerStore.getState().currentIndex).toBe(2);
  });
});

describe('removeQueueItem', () => {
  it('移除当前项之前的曲目时索引前移一位', () => {
    seedQueue([1, 2, 3], 2); // 正在播 3
    usePlayerStore.getState().removeQueueItem(0);
    expect(usePlayerStore.getState().playlist.map((t) => t.id)).toEqual([2, 3]);
    expect(usePlayerStore.getState().currentIndex).toBe(1);
    expect(usePlayerStore.getState().currentTrack?.id).toBe(3);
  });

  it('移除当前项之后的曲目时索引不变', () => {
    seedQueue([1, 2, 3], 0);
    usePlayerStore.getState().removeQueueItem(2);
    expect(usePlayerStore.getState().playlist.map((t) => t.id)).toEqual([1, 2]);
    expect(usePlayerStore.getState().currentIndex).toBe(0);
  });
});
