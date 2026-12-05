import { describe, it, expect } from 'vitest';
import { accentCssVars, pickAccent, relativeLuminance } from '../coverColor';

/** 生成一张 4×4 的纯色 RGBA 图 */
function solid(r: number, g: number, b: number, count = 16, alpha = 255): Uint8ClampedArray {
  const data = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = alpha;
  }
  return data;
}

function concat(...parts: Uint8ClampedArray[]): Uint8ClampedArray {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8ClampedArray(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

describe('pickAccent', () => {
  it('灰度封面返回 null（没有可用色相，保留主题默认色）', () => {
    expect(pickAccent(solid(128, 128, 128), true)).toBeNull();
    expect(pickAccent(solid(128, 128, 128), false)).toBeNull();
  });

  it('面积更大的高饱和色胜出，而不是最大的浅色背景', () => {
    const background = solid(240, 240, 235, 90);
    const subject = solid(200, 40, 90, 60);
    const accent = pickAccent(concat(background, subject), true);
    expect(accent).not.toBeNull();
    expect(accent!.r).toBeGreaterThan(accent!.b);
    expect(accent!.r).toBeGreaterThan(accent!.g);
  });

  it('深色主题得到浅色强调色，亮色主题得到深色强调色', () => {
    const pixels = solid(120, 40, 60);
    const dark = pickAccent(pixels, true)!;
    const light = pickAccent(pixels, false)!;
    expect(relativeLuminance(dark)).toBeGreaterThan(relativeLuminance(light));
    expect(relativeLuminance(dark)).toBeGreaterThan(0.25);
    expect(relativeLuminance(light)).toBeLessThan(0.35);
  });

  it('全透明像素返回 null', () => {
    expect(pickAccent(solid(200, 40, 90, 16, 0), true)).toBeNull();
  });
});

describe('accentCssVars', () => {
  it('输出 primary 的 hex 与三通道变量', () => {
    const vars = accentCssVars({ r: 16, g: 32, b: 48 });
    expect(vars['--primary']).toBe('#102030');
    expect(vars['--primary-rgb']).toBe('16 32 48');
    expect(vars['--on-primary']).toBe('#ffffff');
  });

  it('浅色强调色改用深色文字', () => {
    const vars = accentCssVars({ r: 240, g: 230, b: 200 });
    expect(vars['--on-primary']).toBe('#201a2b');
  });

  it('null 返回空对象（调用方据此恢复默认色）', () => {
    expect(accentCssVars(null)).toEqual({});
  });
});
