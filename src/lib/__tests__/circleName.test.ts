import { describe, it, expect } from 'vitest';
import { circleNameOf } from '../circleName';

describe('circleNameOf', () => {
  it('circle 有值时优先', () => {
    expect(circleNameOf({ circle: '社团A', album: '专辑名', title: '作品' })).toBe('社团A');
  });

  it('本地曲目没有 circle 时用专辑名', () => {
    expect(circleNameOf({ album: '社团B', title: '作品名' })).toBe('社团B');
  });

  it('专辑名等于作品名（占位）时不算社团', () => {
    expect(circleNameOf({ album: '作品名', title: '作品名' })).toBe('');
  });

  it('专辑名是 RJ 号时不算社团', () => {
    expect(circleNameOf({ album: 'RJ01730325', title: '作品名' })).toBe('');
  });

  it('「未知专辑」与空值不算社团', () => {
    expect(circleNameOf({ album: '未知专辑', title: '作品名' })).toBe('');
    expect(circleNameOf({})).toBe('');
    expect(circleNameOf({ album: '   ', title: '作品名' })).toBe('');
  });
});
