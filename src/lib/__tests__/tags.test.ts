import { describe, it, expect } from 'vitest';
import { topTags } from '../tags';
import type { AsmrOneWorkDetails } from '../../env.d';

function makeWork(id: number, tags: string[]): AsmrOneWorkDetails {
  return {
    id,
    source_id: `RJ${id}`,
    title: `Work ${id}`,
    duration: 0,
    mainCoverUrl: '',
    dl_count: 0,
    price: 0,
    tags: tags.map((name) => ({ name })),
  };
}

describe('topTags', () => {
  it('统计出现次数并按次数降序排序', () => {
    const works = [
      makeWork(1, ['舔耳', '低语']),
      makeWork(2, ['舔耳', '睡眠']),
      makeWork(3, ['舔耳', '睡眠']),
    ];
    expect(topTags(works)).toEqual([
      { name: '舔耳', count: 3 },
      { name: '睡眠', count: 2 },
      { name: '低语', count: 1 },
    ]);
  });

  it('忽略空标签与首尾空白，同一作品内重复标签只算一次', () => {
    const works = [makeWork(1, [' 舔耳 ', '', '舔耳', '   '])];
    expect(topTags(works)).toEqual([{ name: '舔耳', count: 1 }]);
  });

  it('按 limit 截断，无标签返回空数组', () => {
    const works = [makeWork(1, ['a', 'b', 'c'])];
    expect(topTags(works, 2)).toHaveLength(2);
    expect(topTags([])).toEqual([]);
    expect(topTags([makeWork(1, [])])).toEqual([]);
  });

  it('次数相同时按名称排序，保证渲染顺序稳定', () => {
    const works = [makeWork(1, ['b']), makeWork(2, ['a'])];
    expect(topTags(works).map((t) => t.name)).toEqual(['a', 'b']);
  });
});
