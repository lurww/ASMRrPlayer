import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useLibraryStore } from '../libraryStore';
import { useHistoryStore, type HistoryEntry } from '../historyStore';
import type { Track } from '@shared/types';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 1,
    path: 'C:/music/1.mp3',
    fileName: '1.mp3',
    title: 'Track 1',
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

function makeHistoryEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    key: 'local:1',
    kind: 'local',
    title: 'Track 1',
    trackId: 1,
    trackPath: 'C:/music/1.mp3',
    duration: 120,
    position: 30,
    playedAt: 1,
    playCount: 1,
    ...overrides,
  };
}

beforeEach(() => {
  useLibraryStore.setState({ tracks: [makeTrack()], albums: [] });
  useHistoryStore.setState({ entries: [], loaded: true });
  vi.mocked(window.electronAPI.library.updateTrack).mockClear();
});

describe('markTrackListened', () => {
  it('把未听曲目标记为已听：播放次数至少 1，进度记为末尾', () => {
    useLibraryStore.getState().markTrackListened(1);

    const track = useLibraryStore.getState().tracks[0];
    expect(track.playCount).toBe(1);
    expect(track.playbackPosition).toBe(120);
    expect(track.lastPlayedAt).toBeTypeOf('number');
  });

  it('已听曲目不会被重复计数（保留原有播放次数）', () => {
    useLibraryStore.setState({ tracks: [makeTrack({ playCount: 3, playbackPosition: 0 })] });

    useLibraryStore.getState().markTrackListened(1);

    expect(useLibraryStore.getState().tracks[0].playCount).toBe(3);
  });

  it('通过 IPC 持久化，并同步渲染进程内存', () => {
    useLibraryStore.getState().markTrackListened(1);

    expect(window.electronAPI.library.updateTrack).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ playCount: 1, playbackPosition: 120 }),
    );
  });

  it('同步「我的收听」里的进度到 100%', () => {
    useHistoryStore.setState({ entries: [makeHistoryEntry()], loaded: true });

    useLibraryStore.getState().markTrackListened(1);

    const entry = useHistoryStore.getState().entries[0];
    expect(entry.position).toBe(120);
    expect(entry.duration).toBe(120);
  });

  it('时长为 0 时仍标记为已听，但不会写非法的播放位置', () => {
    useLibraryStore.setState({ tracks: [makeTrack({ duration: 0 })] });

    useLibraryStore.getState().markTrackListened(1);

    const track = useLibraryStore.getState().tracks[0];
    expect(track.playCount).toBe(1);
    expect(track.playbackPosition).toBe(0);
  });

  it('批量标记只处理未听曲目', () => {
    useLibraryStore.setState({
      tracks: [
        makeTrack({ id: 1 }),
        makeTrack({ id: 2, fileName: '2.mp3', playCount: 2, playbackPosition: 0 }),
      ],
      albums: [],
    });

    useLibraryStore.getState().markTracksListened([1, 2, 999]);

    expect(window.electronAPI.library.updateTrack).toHaveBeenCalledTimes(1);
    expect(window.electronAPI.library.updateTrack).toHaveBeenCalledWith(1, expect.anything());
    const second = useLibraryStore.getState().tracks.find(t => t.id === 2)!;
    expect(second.playCount).toBe(2);
    expect(second.playbackPosition).toBe(0);
  });

  it('未知曲目 id 不产生任何写入', () => {
    useLibraryStore.getState().markTrackListened(999);

    expect(window.electronAPI.library.updateTrack).not.toHaveBeenCalled();
    expect(useLibraryStore.getState().tracks[0].playCount).toBe(0);
  });
});
