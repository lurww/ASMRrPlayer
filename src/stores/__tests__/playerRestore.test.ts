import { describe, it, expect, beforeEach, vi } from 'vitest';
import { usePlayerStore } from '../playerStore';
import { useLibraryStore } from '../libraryStore';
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
  vi.restoreAllMocks();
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
