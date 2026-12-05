import { describe, it, expect } from 'vitest';
import {
  LISTENED_THRESHOLD,
  isHistoryEntryListened,
  isHistoryGroupListened,
  matchesListenFilter,
  markEntriesListened,
  markEntriesUnlistened,
} from '../historyListened';

const entry = (position: number, duration: number) => ({ position, duration });

describe('isHistoryEntryListened', () => {
  it('进度达到阈值才算听完', () => {
    expect(LISTENED_THRESHOLD).toBe(0.98);
    expect(isHistoryEntryListened(entry(98, 100))).toBe(true);
    expect(isHistoryEntryListened(entry(100, 100))).toBe(true);
    expect(isHistoryEntryListened(entry(120, 100))).toBe(true);
    expect(isHistoryEntryListened(entry(97, 100))).toBe(false);
    expect(isHistoryEntryListened(entry(0, 100))).toBe(false);
  });

  it('时长未知或非法时不算听完', () => {
    expect(isHistoryEntryListened(entry(10, 0))).toBe(false);
    expect(isHistoryEntryListened(entry(10, -5))).toBe(false);
    expect(isHistoryEntryListened(entry(-3, 100))).toBe(false);
  });
});

describe('isHistoryGroupListened', () => {
  it('组内全部听完才算已收听', () => {
    expect(isHistoryGroupListened({ entries: [entry(100, 100), entry(99, 100)] })).toBe(true);
    expect(isHistoryGroupListened({ entries: [entry(100, 100), entry(50, 100)] })).toBe(false);
    expect(isHistoryGroupListened({ entries: [entry(0, 0)] })).toBe(false);
  });

  it('空分组不算已收听', () => {
    expect(isHistoryGroupListened({ entries: [] })).toBe(false);
  });
});

describe('matchesListenFilter', () => {
  const done = { entries: [entry(100, 100)] };
  const partial = { entries: [entry(100, 100), entry(10, 100)] };

  it('all 恒为真', () => {
    expect(matchesListenFilter(done, 'all')).toBe(true);
    expect(matchesListenFilter(partial, 'all')).toBe(true);
  });

  it('listened 只保留全部听完的分组', () => {
    expect(matchesListenFilter(done, 'listened')).toBe(true);
    expect(matchesListenFilter(partial, 'listened')).toBe(false);
  });

  it('unlistened 只保留未听完的分组', () => {
    expect(matchesListenFilter(done, 'unlistened')).toBe(false);
    expect(matchesListenFilter(partial, 'unlistened')).toBe(true);
  });
});

describe('markEntriesListened', () => {
  const list = [
    { key: 'a', position: 10, duration: 100 },
    { key: 'b', position: 100, duration: 100 },
    { key: 'c', position: 5, duration: 0 },
  ];

  it('只把指定条目置为听完，其余不动', () => {
    const { entries, changed } = markEntriesListened(list, ['a']);
    expect(changed).toBe(true);
    expect(entries.find(e => e.key === 'a')).toEqual({ key: 'a', position: 100, duration: 100 });
    expect(entries.find(e => e.key === 'b')?.position).toBe(100);
    expect(entries.find(e => e.key === 'c')?.position).toBe(5);
  });

  it('不改动原数组', () => {
    markEntriesListened(list, ['a']);
    expect(list[0].position).toBe(10);
  });

  it('时长未知的条目跳过', () => {
    const { entries, changed } = markEntriesListened(list, ['c']);
    expect(changed).toBe(false);
    expect(entries).toBe(list);
  });

  it('已经听完或没有命中时不产生变化', () => {
    expect(markEntriesListened(list, ['b']).changed).toBe(false);
    expect(markEntriesListened(list, ['missing']).changed).toBe(false);
  });
});

describe('markEntriesUnlistened', () => {
  const list = [
    { key: 'a', position: 100, duration: 100 },
    { key: 'b', position: 0, duration: 100 },
    { key: 'c', position: 5, duration: 0 },
  ];

  it('把指定条目进度重置为 0', () => {
    const { entries, changed } = markEntriesUnlistened(list, ['a']);
    expect(changed).toBe(true);
    expect(entries.find(e => e.key === 'a')?.position).toBe(0);
    expect(entries.find(e => e.key === 'b')?.position).toBe(0);
  });

  it('不改动原数组', () => {
    markEntriesUnlistened(list, ['a']);
    expect(list[0].position).toBe(100);
  });

  it('时长未知或本来就为 0 的条目不产生变化', () => {
    expect(markEntriesUnlistened(list, ['c']).changed).toBe(false);
    expect(markEntriesUnlistened(list, ['b']).changed).toBe(false);
  });

  it('没有命中任何条目时返回原数组', () => {
    const result = markEntriesUnlistened(list, ['missing']);
    expect(result.changed).toBe(false);
    expect(result.entries).toBe(list);
  });
});
