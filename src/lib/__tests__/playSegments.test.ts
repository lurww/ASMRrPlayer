import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  normalizeRange, nextSegmentName, addSegment, removeSegment, renameSegment, isValidSegment, sanitizeSegments,
  SEGMENT_MIN_LENGTH, type PlaySegment,
} from '../playSegments';
import { usePlayerStore } from '../../stores/playerStore';
import type { Track } from '@shared/types';

const seg = (id: string, start: number, end: number, name = id): PlaySegment =>
  ({ id, name, start, end, createdAt: 1 });

/** 最小可用曲目（本地曲目：切片键为 local:<id>） */
const trackOf = (id: number): Track => ({
  id, path: `C:/music/${id}.mp3`, fileName: `${id}.mp3`, title: '作品名',
  duration: 120, size: 1, format: 'mp3', playCount: 0, addedAt: 1, playbackPosition: 0,
});

describe('renameSegment', () => {
  const list = [seg('a', 0, 10), seg('b', 10, 20), seg('c', 20, 30)];

  it('只改目标切片的名称', () => {
    const next = renameSegment(list, 'b', '  高潮  ');
    expect(next.find((s) => s.id === 'b')?.name).toBe('高潮');
    expect(next.find((s) => s.id === 'a')?.name).toBe('a');
    expect(next).not.toBe(list);
  });

  it('空名称保持原样（返回原数组）', () => {
    expect(renameSegment(list, 'b', '   ')).toBe(list);
  });

  it('名称未变化时返回原数组', () => {
    expect(renameSegment(list, 'a', 'a')).toBe(list);
  });

  it('id 不存在时返回原数组', () => {
    expect(renameSegment(list, 'missing', 'x')).toBe(list);
  });
});

describe('normalizeRange', () => {
  it('正常范围原样返回', () => {
    expect(normalizeRange(10, 30)).toEqual({ start: 10, end: 30 });
  });

  it('负起点夹到 0', () => {
    expect(normalizeRange(-5, 8)).toEqual({ start: 0, end: 8 });
  });

  it('终点过早时抬到最小长度', () => {
    expect(normalizeRange(10, 10)).toEqual({ start: 10, end: 10 + SEGMENT_MIN_LENGTH });
  });

  it('非数字输入返回 null', () => {
    expect(normalizeRange(Number.NaN, 10)).toBeNull();
    expect(normalizeRange(1, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('nextSegmentName', () => {
  it('空列表从「切片 1」开始', () => {
    expect(nextSegmentName([])).toBe('切片 1');
  });

  it('跳过已用序号，优先补空缺', () => {
    expect(nextSegmentName([seg('a', 0, 1, '切片 1'), seg('b', 2, 3, '切片 3')])).toBe('切片 2');
  });
});

describe('addSegment', () => {
  it('追加并按起点排序', () => {
    const list = addSegment([], 30, 50, 100);
    const next = addSegment(list, 5, 10, 101);
    expect(next.map((s) => s.start)).toEqual([5, 30]);
    expect(next[0].name).toBe('切片 2'); // 已存在「切片 1」
  });

  it('完全重复的范围不再添加', () => {
    const list = addSegment([], 10, 20, 100);
    expect(addSegment(list, 10, 20, 200)).toHaveLength(1);
    expect(addSegment(list, 10.01, 20.01, 200)).toHaveLength(1); // 0.05s 内视为重复
  });

  it('非法范围不改变列表', () => {
    expect(addSegment([], Number.NaN, 5)).toHaveLength(0);
  });
});

describe('removeSegment', () => {
  it('按 id 删除', () => {
    const list = [seg('a', 0, 5), seg('b', 6, 9)];
    expect(removeSegment(list, 'a').map((s) => s.id)).toEqual(['b']);
  });
});

describe('isValidSegment / sanitizeSegments', () => {
  it('校验合法结构', () => {
    expect(isValidSegment(seg('a', 1, 2))).toBe(true);
    expect(isValidSegment({ ...seg('a', 1, 2), end: 0 })).toBe(false);
    expect(isValidSegment(null)).toBe(false);
    expect(isValidSegment({ id: 'a', name: 'x', start: '1', end: 2, createdAt: 1 })).toBe(false);
  });

  it('过滤坏数据并按起点排序', () => {
    const raw = [seg('b', 20, 30), { id: 'bad' }, seg('a', 5, 10)];
    expect(sanitizeSegments(raw).map((s) => s.id)).toEqual(['a', 'b']);
    expect(sanitizeSegments('nope')).toEqual([]);
  });
});

// === playerStore 集成（不触及音频） ===
beforeEach(() => {
  vi.clearAllMocks();
  (window.electronAPI.store.get as any).mockReset().mockResolvedValue(undefined);
  (window.electronAPI.store.set as any).mockReset().mockResolvedValue(true);
  usePlayerStore.setState({
    currentTrack: null,
    currentTime: 0,
    duration: 120,
    abLoop: null,
    segments: [],
    segmentsByKey: {},
    segmentTracks: {},
    isPlaying: false,
    playlist: [],
    currentIndex: -1,
  });
});

describe('playerStore 切片动作', () => {
  it('没有 A-B 区间时不能保存切片', () => {
    expect(usePlayerStore.getState().addSegmentFromAbLoop()).toBe(false);
    expect(usePlayerStore.getState().segments).toHaveLength(0);
  });

  it('用 A-B 区间保存切片并去重', () => {
    usePlayerStore.setState({ abLoop: { a: 10, b: 30 } });
    expect(usePlayerStore.getState().addSegmentFromAbLoop()).toBe(true);
    const first = usePlayerStore.getState().segments;
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ start: 10, end: 30 });

    // 同一个 A-B 再存一次 → 不重复
    expect(usePlayerStore.getState().addSegmentFromAbLoop()).toBe(true);
    expect(usePlayerStore.getState().segments).toHaveLength(1);
  });

  it('删除切片', () => {
    usePlayerStore.setState({ abLoop: { a: 10, b: 30 } });
    usePlayerStore.getState().addSegmentFromAbLoop();
    const id = usePlayerStore.getState().segments[0].id;

    usePlayerStore.getState().removeSegment(id);
    expect(usePlayerStore.getState().segments).toHaveLength(0);
  });

  it('播放切片会把 A-B 区间设为该切片', () => {
    usePlayerStore.setState({ abLoop: { a: 10, b: 30 } });
    usePlayerStore.getState().addSegmentFromAbLoop();
    const target = usePlayerStore.getState().segments[0];

    usePlayerStore.setState({ abLoop: null });
    usePlayerStore.getState().playSegment(target.id);

    expect(usePlayerStore.getState().abLoop).toEqual({ a: target.start, b: target.end });
  });
});

describe('playerStore 切片记录（切片记录页）', () => {
  it('loadSegments 读取切片与曲目快照，过滤坏数据', async () => {
    (window.electronAPI.store.get as any).mockImplementation(async (key: string) => {
      if (key === 'player.playSegments') {
        return { 'local:7': [seg('a', 1, 5), { id: 'bad' }], 'local:8': [] };
      }
      if (key === 'player.segmentTracks') {
        return { 'local:7': trackOf(7), 'local:9': null };
      }
      return undefined;
    });
    await usePlayerStore.getState().loadSegments();

    expect(Object.keys(usePlayerStore.getState().segmentsByKey)).toEqual(['local:7']);
    expect(usePlayerStore.getState().segmentsByKey['local:7']).toHaveLength(1);
    expect(Object.keys(usePlayerStore.getState().segmentTracks)).toEqual(['local:7']);
    expect(usePlayerStore.getState().segmentTracks['local:7'].path).toBe('C:/music/7.mp3');
  });

  it('保存 / 删除切片时同步 segmentsByKey 与曲目快照', () => {
    const t = trackOf(7);
    usePlayerStore.setState({ currentTrack: t, abLoop: { a: 10, b: 20 } });

    expect(usePlayerStore.getState().addSegmentFromAbLoop()).toBe(true);
    const list = usePlayerStore.getState().segmentsByKey['local:7'];
    expect(list).toHaveLength(1);
    expect(usePlayerStore.getState().segmentTracks['local:7']).toEqual(t);

    usePlayerStore.getState().removeSegment(list[0].id);
    expect(usePlayerStore.getState().segmentsByKey['local:7']).toBeUndefined();
    expect(usePlayerStore.getState().segmentTracks['local:7']).toBeUndefined();
  });

  it('removeSegmentByKey 可删除非当前曲目的切片，并清掉空快照', () => {
    const list = [seg('a', 1, 5), seg('b', 8, 12)];
    usePlayerStore.setState({
      currentTrack: trackOf(1),
      segmentsByKey: { 'local:7': list },
      segmentTracks: { 'local:7': trackOf(7) },
    });

    usePlayerStore.getState().removeSegmentByKey('local:7', 'a');
    expect(usePlayerStore.getState().segmentsByKey['local:7']).toHaveLength(1);
    expect(usePlayerStore.getState().segmentTracks['local:7']).toBeDefined();

    usePlayerStore.getState().removeSegmentByKey('local:7', 'b');
    expect(usePlayerStore.getState().segmentsByKey['local:7']).toBeUndefined();
    expect(usePlayerStore.getState().segmentTracks['local:7']).toBeUndefined();
    // 不影响当前曲目自身的切片列表
    expect(usePlayerStore.getState().segments).toEqual([]);
  });

  it('playSegmentOf 在当前曲目上套用切片区间', async () => {
    const t = trackOf(7);
    const list = addSegment([], 10, 30, 100);
    usePlayerStore.setState({
      currentTrack: t,
      playlist: [t],
      currentIndex: 0,
      segments: list,
      segmentsByKey: { 'local:7': list },
      isPlaying: true,
    });

    await usePlayerStore.getState().playSegmentOf(t, list[0].id);
    expect(usePlayerStore.getState().abLoop).toEqual({ a: 10, b: 30 });
  });

  it('playSegmentOf 忽略不存在的切片', async () => {
    const t = trackOf(7);
    usePlayerStore.setState({ currentTrack: t, abLoop: null, segmentsByKey: {} });

    await usePlayerStore.getState().playSegmentOf(t, 'missing');
    expect(usePlayerStore.getState().abLoop).toBeNull();
  });
});
