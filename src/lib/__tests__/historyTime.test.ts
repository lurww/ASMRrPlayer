import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useHistoryStore, type HistoryEntry } from '../../stores/historyStore';
import type { Track } from '@shared/types';

function entry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    key: 'local:1',
    kind: 'local',
    title: 'a',
    fileName: 'a.mp3',
    duration: 120,
    position: 30,
    playedAt: Date.now(),
    playCount: 2,
    ...overrides,
  };
}

function track(overrides: Partial<Track> = {}): Track {
  return {
    id: 1,
    path: 'C:/music/a.mp3',
    fileName: 'a.mp3',
    title: 'a',
    duration: 120,
    size: 1,
    format: 'mp3',
    playCount: 2,
    addedAt: 1,
    playbackPosition: 30,
    ...overrides,
  };
}

beforeEach(() => {
  useHistoryStore.setState({ entries: [entry({ listenedSeconds: 10 })], loaded: true });
});

describe('historyStore · 实际收听时长累计', () => {
  it('updatePosition 累加 listenedSeconds 与按天拆分', () => {
    const key = 'local:1';
    useHistoryStore.getState().updatePosition(key, 40, 120, 5.2);
    useHistoryStore.getState().updatePosition(key, 45, 120, 3.3);

    const e = useHistoryStore.getState().entries[0];
    expect(e.listenedSeconds).toBeCloseTo(18.5);
    expect(e.position).toBe(45);
    const days = Object.keys(e.dailyListened ?? {});
    expect(days).toHaveLength(1);
    expect(Object.values(e.dailyListened ?? {})[0]).toBeCloseTo(8.5);
  });

  it('不传增量时保持原累计值', () => {
    useHistoryStore.getState().updatePosition('local:1', 90, 120);
    const e = useHistoryStore.getState().entries[0];
    expect(e.listenedSeconds).toBe(10);
    expect(e.dailyListened).toBeUndefined();
  });

  it('record 不丢累计时长', () => {
    useHistoryStore.getState().record(track());
    const e = useHistoryStore.getState().entries[0];
    expect(e.listenedSeconds).toBe(10);
    expect(e.playCount).toBe(3);
  });
});

describe('historyStore · 超出明细上限时归档', () => {
  it('被裁掉的最旧条目把当天时长写入归档', () => {
    useHistoryStore.getState().clear();
    const many: HistoryEntry[] = Array.from({ length: 1000 }, (_, i) => entry({
      key: `local:${i}`,
      playedAt: Date.now() - i * 1000,
      listenedSeconds: 60,
      dailyListened: { '2026-01-05': 60 },
    }));
    useHistoryStore.setState({ entries: many, archivedDaily: {}, loaded: true });

    // 再记录一条 → 1001 条，最旧的一条被裁掉并归档
    useHistoryStore.getState().record(track({ id: 9999 }));

    const s = useHistoryStore.getState();
    expect(s.entries).toHaveLength(1000);
    expect(s.archivedDaily['2026-01-05']).toBe(60);
    // 归档也写到磁盘
    const saveCalls = vi.mocked(window.electronAPI!.store.set!).mock.calls;
    expect(saveCalls.some(([key]) => key === 'historyArchive')).toBe(true);
  });

  it('clear 会同时清空归档', () => {
    useHistoryStore.setState({
      entries: [entry()],
      archivedDaily: { '2026-01-05': 60 },
      loaded: true,
    });
    useHistoryStore.getState().clear();
    expect(useHistoryStore.getState().entries).toHaveLength(0);
    expect(useHistoryStore.getState().archivedDaily).toEqual({});
  });
});
