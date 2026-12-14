import { describe, it, expect, beforeEach, vi } from 'vitest';
import { usePlayerStore } from '../playerStore';
import { useLibraryStore } from '../libraryStore';
import { useSettingsStore } from '../settingsStore';
import { audioEngine } from '../../audio/AudioEngine';
import type { Track } from '@shared/types';

function makeTrack(id: number, extra: Partial<Track> = {}): Track {
  return {
    id,
    path: `/music/${id}.mp3`,
    fileName: `${id}.mp3`,
    title: `Track ${id}`,
    duration: 300,
    size: 0,
    format: 'mp3',
    playCount: 0,
    addedAt: 0,
    playbackPosition: 0,
    ...extra,
  };
}

function mockSnapshot(track: Track, position: number): void {
  vi.mocked(window.electronAPI!.store.get).mockResolvedValueOnce({
    track, position, updatedAt: Date.now(),
  });
}

beforeEach(() => {
  usePlayerStore.setState({
    playlist: [],
    currentIndex: -1,
    currentTrack: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    pendingRestore: null,
    error: null,
  });
  useLibraryStore.setState({ tracks: [] });
  // 恢复行为相关的设置回到默认（开启）
  useSettingsStore.setState({ autoResume: true, rememberPosition: true });
  vi.restoreAllMocks();
  // 清掉上个用例可能没消费的 Once 队列，避免互相干扰
  vi.mocked(window.electronAPI!.store.get).mockReset().mockResolvedValue(undefined);
});

describe('restoreLastPlayback', () => {
  it('恢复在线作品：回填播放条但不自动播放', async () => {
    const track = makeTrack(-1, { path: 'https://example.com/a.mp3', sourceWorkId: 42 });
    mockSnapshot(track, 95);

    await usePlayerStore.getState().restoreLastPlayback();

    const s = usePlayerStore.getState();
    expect(s.currentTrack?.id).toBe(-1);
    expect(s.currentTime).toBe(95);
    expect(s.duration).toBe(300);
    expect(s.isPlaying).toBe(false);
    expect(s.pendingRestore).toEqual({ track, position: 95 });
    expect(s.playlist).toHaveLength(1);
  });

  it('上次听到结尾时回到 0', async () => {
    const track = makeTrack(-1, { path: 'https://example.com/a.mp3' });
    mockSnapshot(track, 299);

    await usePlayerStore.getState().restoreLastPlayback();
    expect(usePlayerStore.getState().currentTime).toBe(0);
  });

  it('本地曲目不在库里时不恢复', async () => {
    mockSnapshot(makeTrack(7), 60);

    await usePlayerStore.getState().restoreLastPlayback();
    expect(usePlayerStore.getState().currentTrack).toBeNull();
  });

  it('本地曲目在库里时正常恢复', async () => {
    const track = makeTrack(7);
    useLibraryStore.setState({ tracks: [track] });
    mockSnapshot(track, 60);

    await usePlayerStore.getState().restoreLastPlayback();
    expect(usePlayerStore.getState().currentTrack?.id).toBe(7);
    expect(usePlayerStore.getState().currentTime).toBe(60);
  });

  it('关闭「自动恢复上次播放」时不回填播放条', async () => {
    useSettingsStore.setState({ autoResume: false });
    mockSnapshot(makeTrack(-1, { path: 'https://example.com/a.mp3' }), 40);

    await usePlayerStore.getState().restoreLastPlayback();

    const s = usePlayerStore.getState();
    expect(s.currentTrack).toBeNull();
    expect(s.pendingRestore).toBeNull();
    expect(s.playlist).toHaveLength(0);
  });

  it('关闭「记住播放位置」时只恢复作品，位置从头开始', async () => {
    useSettingsStore.setState({ rememberPosition: false });
    mockSnapshot(makeTrack(-1, { path: 'https://example.com/a.mp3' }), 40);

    await usePlayerStore.getState().restoreLastPlayback();

    const s = usePlayerStore.getState();
    expect(s.currentTrack?.id).toBe(-1);
    expect(s.currentTime).toBe(0);
    expect(s.pendingRestore?.position).toBe(0);
  });

  it('用户已经开始播放时不覆盖', async () => {
    const playing = makeTrack(9);
    usePlayerStore.setState({ currentTrack: playing });
    mockSnapshot(makeTrack(-1, { path: 'https://example.com/a.mp3' }), 30);

    await usePlayerStore.getState().restoreLastPlayback();
    expect(usePlayerStore.getState().currentTrack?.id).toBe(9);
  });

  it('恢复态下 seek 只更新待恢复位置', async () => {
    const track = makeTrack(-1, { path: 'https://example.com/a.mp3' });
    mockSnapshot(track, 10);
    await usePlayerStore.getState().restoreLastPlayback();

    usePlayerStore.getState().seek(120);
    expect(usePlayerStore.getState().currentTime).toBe(120);
    expect(usePlayerStore.getState().pendingRestore?.position).toBe(120);

    // 超过总时长会被夹到末尾以内
    usePlayerStore.getState().seek(9999);
    expect(usePlayerStore.getState().pendingRestore?.position).toBe(300);
  });

  it('恢复态首次 play 会带位置加载曲目', async () => {
    const track = makeTrack(-1, { path: 'https://example.com/a.mp3' });
    mockSnapshot(track, 88);
    await usePlayerStore.getState().restoreLastPlayback();

    const spy = vi.spyOn(audioEngine, 'playTrack').mockResolvedValue(undefined);
    await usePlayerStore.getState().play();

    expect(spy).toHaveBeenCalledWith(track, 88);
    expect(usePlayerStore.getState().pendingRestore).toBeNull();
  });

  it('恢复态点播放栏播放键（toggle）也能带位置加载曲目', async () => {
    const track = makeTrack(-1, { path: 'https://example.com/a.mp3' });
    mockSnapshot(track, 66);
    await usePlayerStore.getState().restoreLastPlayback();

    const playSpy = vi.spyOn(audioEngine, 'playTrack').mockResolvedValue(undefined);
    const barePlaySpy = vi.spyOn(audioEngine, 'play');

    await usePlayerStore.getState().toggle();

    expect(playSpy).toHaveBeenCalledWith(track, 66);
    // 关键回归点：不能对还没加载 src 的元素直接 play()
    expect(barePlaySpy).not.toHaveBeenCalled();
    expect(usePlayerStore.getState().pendingRestore).toBeNull();
  });

  it('播放中 toggle 只暂停，不会重新加载曲目', async () => {
    const pauseSpy = vi.spyOn(audioEngine, 'pause').mockImplementation(() => {});
    const playSpy = vi.spyOn(audioEngine, 'playTrack');
    usePlayerStore.setState({ isPlaying: true });

    await usePlayerStore.getState().toggle();

    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('恢复时一并恢复该曲目的 A-B 循环与切片', async () => {
    const track = makeTrack(-1, {
      path: 'https://example.com/a.mp3',
      fileName: 'a.mp3',
      sourceWorkId: 42,
    });
    const key = 'online:42:a.mp3';
    vi.mocked(window.electronAPI!.store.get).mockImplementation(async (k: string) => {
      if (k === 'lastPlayback') return { track, position: 30, updatedAt: Date.now() } as never;
      if (k === 'player.abLoops') return { [key]: { a: 10, b: 20 } } as never;
      if (k === 'player.playSegments') {
        return { [key]: [{ id: 's1', name: '切片 1', start: 10, end: 20, createdAt: 1 }] } as never;
      }
      return undefined as never;
    });

    await usePlayerStore.getState().restoreLastPlayback();

    const s = usePlayerStore.getState();
    expect(s.abLoop).toEqual({ a: 10, b: 20 });
    expect(s.segments.map((x) => x.id)).toEqual(['s1']);
    expect(s.segmentsByKey[key]).toHaveLength(1);
  });

  it('播放条有曲目但音频元素里没有时，play 会重新加载而不是对空元素播放', async () => {
    const track = makeTrack(7);
    useLibraryStore.setState({ tracks: [track] });
    usePlayerStore.setState({
      currentTrack: track,
      currentTime: 42,
      pendingRestore: null,
    });

    const playTrackSpy = vi.spyOn(audioEngine, 'playTrack').mockResolvedValue(undefined);
    const barePlaySpy = vi.spyOn(audioEngine, 'play').mockResolvedValue(undefined);
    // 模拟音频元素里没有当前曲目（上次加载失败 / 元素被清空）
    vi.spyOn(audioEngine, 'currentTrackId_', 'get').mockReturnValue(null);

    await usePlayerStore.getState().play();

    expect(playTrackSpy).toHaveBeenCalledWith(track, 42);
    expect(barePlaySpy).not.toHaveBeenCalled();
  });

  it('音频元素已有当前曲目时，play 只续播不重新加载', async () => {
    const track = makeTrack(7);
    usePlayerStore.setState({ currentTrack: track, pendingRestore: null });

    const playTrackSpy = vi.spyOn(audioEngine, 'playTrack').mockResolvedValue(undefined);
    const barePlaySpy = vi.spyOn(audioEngine, 'play').mockResolvedValue(undefined);
    vi.spyOn(audioEngine, 'currentTrackId_', 'get').mockReturnValue(7);

    await usePlayerStore.getState().play();

    expect(playTrackSpy).not.toHaveBeenCalled();
    expect(barePlaySpy).toHaveBeenCalledTimes(1);
  });

  it('恢复 asmr.one 作品时按作品 id 刷新直链', async () => {
    const track = makeTrack(-1, {
      path: 'https://old.example.com/a.mp3',
      fileName: 'a.mp3',
      sourceWorkId: 42,
    });
    mockSnapshot(track, 30);
    vi.mocked(window.electronAPI!.asmrOne.getTracks).mockResolvedValueOnce({
      ok: true,
      data: {
        tree: [{ type: 'audio', fileName: 'a.mp3', title: 'a', mediaStreamUrl: 'https://new.example.com/a.mp3' }],
        flattened: [],
      },
    });

    await usePlayerStore.getState().restoreLastPlayback();
    await vi.waitFor(() => {
      expect(usePlayerStore.getState().currentTrack?.path).toBe('https://new.example.com/a.mp3');
    });
    expect(usePlayerStore.getState().pendingRestore?.track.path).toBe('https://new.example.com/a.mp3');
  });

  it('恢复 jp-asmr 章节时按 RJ 刷新地址（节点只有 title）', async () => {
    const track = makeTrack(-1, {
      path: 'https://v.weeab0o.xyz/RJ1.m3u8#eara-chapter=0,1000',
      fileName: '01.m4a',
      sourceId: 'RJ00000001',
    });
    mockSnapshot(track, 12);
    vi.mocked(window.electronAPI!.jpasmr.getTracks).mockResolvedValueOnce({
      ok: true,
      data: {
        rj: 'RJ00000001',
        tree: [{ type: 'audio', title: '01.m4a', streamUrl: 'https://v.weeab0o.xyz/RJ1.m3u8#eara-chapter=0,2000' }],
      },
    });

    await usePlayerStore.getState().restoreLastPlayback();
    await vi.waitFor(() => {
      expect(usePlayerStore.getState().currentTrack?.path).toContain('eara-chapter=0,2000');
    });
  });

  it('刷新失败时保留快照里的旧地址', async () => {
    const track = makeTrack(-1, { path: 'https://old.example.com/a.mp3', sourceWorkId: 7 });
    mockSnapshot(track, 10);
    vi.mocked(window.electronAPI!.asmrOne.getTracks).mockResolvedValueOnce({ ok: false, error: '网络错误' });

    await usePlayerStore.getState().restoreLastPlayback();
    // 给后台刷新留出微任务时间
    await Promise.resolve();
    await Promise.resolve();
    expect(usePlayerStore.getState().currentTrack?.path).toBe('https://old.example.com/a.mp3');
    expect(usePlayerStore.getState().pendingRestore?.track.path).toBe('https://old.example.com/a.mp3');
  });
});
