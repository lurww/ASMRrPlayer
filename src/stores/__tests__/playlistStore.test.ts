import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { usePlaylistStore, trackKeyOf } from '../playlistStore';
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

beforeEach(() => {
  vi.useFakeTimers();
  // 每个用例从干净的 store 开始（loaded=true 避免去读 mock 磁盘）
  usePlaylistStore.setState({ playlists: [], loaded: true });
  vi.mocked(window.electronAPI.store.set).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('trackKeyOf', () => {
  it('本地曲目按库内 id', () => {
    expect(trackKeyOf(makeTrack(7))).toBe('local:7');
  });

  it('在线曲目按作品 id + 文件名（不依赖会重建的临时 id）', () => {
    const t = makeTrack(-1, { sourceWorkId: 1234, fileName: 'Tr1.mp3' } as Partial<Track>);
    expect(trackKeyOf(t)).toBe('online:1234:Tr1.mp3');
  });
});

describe('创建 / 重命名 / 删除', () => {
  it('新建返回 id，默认名按数量编号', () => {
    const id = usePlaylistStore.getState().create();
    expect(id).toMatch(/^pl_/);
    expect(usePlaylistStore.getState().playlists).toHaveLength(1);
    expect(usePlaylistStore.getState().playlists[0].name).toBe('新建列表 1');

    usePlaylistStore.getState().create();
    expect(usePlaylistStore.getState().playlists[1].name).toBe('新建列表 2');
  });

  it('重命名会去空格并更新时间；空名称忽略', () => {
    const id = usePlaylistStore.getState().create('旧名');
    usePlaylistStore.getState().rename(id, '  新名  ');
    const p = usePlaylistStore.getState().playlists[0];
    expect(p.name).toBe('新名');
    expect(p.updatedAt).toBeGreaterThan(p.createdAt - 1);

    const before = p.name;
    usePlaylistStore.getState().rename(id, '   ');
    expect(usePlaylistStore.getState().playlists[0].name).toBe(before);
  });

  it('删除只移除目标列表', () => {
    const a = usePlaylistStore.getState().create('A');
    const b = usePlaylistStore.getState().create('B');
    usePlaylistStore.getState().remove(a);
    expect(usePlaylistStore.getState().playlists.map((p) => p.id)).toEqual([b]);
  });
});

describe('曲目管理', () => {
  it('addTracks 按稳定 key 去重，返回实际新增数', () => {
    const id = usePlaylistStore.getState().create('L');
    const t1 = makeTrack(1);
    const t2 = makeTrack(2);

    expect(usePlaylistStore.getState().addTracks(id, [t1, t2])).toBe(2);
    // 重复加入（包括同 id 的新对象实例）不会重复
    expect(usePlaylistStore.getState().addTracks(id, [makeTrack(1), t2])).toBe(0);
    expect(usePlaylistStore.getState().playlists[0].tracks).toHaveLength(2);
  });

  it('removeTrack 按 key 删除对应曲目', () => {
    const id = usePlaylistStore.getState().create('L');
    usePlaylistStore.getState().addTracks(id, [makeTrack(1), makeTrack(2)]);
    usePlaylistStore.getState().removeTrack(id, 'local:2');
    expect(usePlaylistStore.getState().playlists[0].tracks.map((t) => t.id)).toEqual([1]);
  });

  it('moveTrack 支持上下移，越界会被夹到有效范围', () => {
    const id = usePlaylistStore.getState().create('L');
    usePlaylistStore.getState().addTracks(id, [makeTrack(1), makeTrack(2), makeTrack(3)]);

    usePlaylistStore.getState().moveTrack(id, 2, 0);
    expect(usePlaylistStore.getState().playlists[0].tracks.map((t) => t.id)).toEqual([3, 1, 2]);

    usePlaylistStore.getState().moveTrack(id, 0, 99);
    expect(usePlaylistStore.getState().playlists[0].tracks.map((t) => t.id)).toEqual([1, 2, 3]);
  });
});

describe('持久化', () => {
  it('改动后 800ms 防抖写盘', () => {
    const id = usePlaylistStore.getState().create('L');
    usePlaylistStore.getState().addTracks(id, [makeTrack(1)]);
    expect(window.electronAPI.store.set).not.toHaveBeenCalled();

    vi.advanceTimersByTime(800);
    const calls = vi.mocked(window.electronAPI.store.set).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const [key, value] = calls[calls.length - 1];
    expect(key).toBe('playlists');
    expect((value as any[])[0].tracks).toHaveLength(1);
  });
});
