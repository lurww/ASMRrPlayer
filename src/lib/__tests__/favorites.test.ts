import { describe, it, expect } from 'vitest';
import { albumFavoriteKey, toggleFavoriteKey } from '../favorites';

describe('albumFavoriteKey', () => {
  it('按专辑名 + 艺术家生成稳定键', () => {
    expect(albumFavoriteKey({ title: '作品A', artist: '社团A' })).toBe('作品A|社团A');
    expect(albumFavoriteKey({ title: '作品B' })).toBe('作品B|');
  });
});

describe('toggleFavoriteKey', () => {
  it('收藏与取消收藏', () => {
    expect(toggleFavoriteKey([], 'A')).toEqual(['A']);
    expect(toggleFavoriteKey(['A', 'B'], 'C')).toEqual(['A', 'B', 'C']);
    expect(toggleFavoriteKey(['A', 'B'], 'A')).toEqual(['B']);
  });

  it('不修改原数组', () => {
    const list = ['A'];
    toggleFavoriteKey(list, 'B');
    expect(list).toEqual(['A']);
  });
});
