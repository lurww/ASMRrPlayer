import { describe, it, expect } from 'vitest';
import {
  OVERLAY_FONT_DEFAULT,
  OVERLAY_FONT_MAX,
  OVERLAY_FONT_MIN,
  clampOverlayFontSize,
} from '../overlayFont';

describe('clampOverlayFontSize', () => {
  it('范围内的值取整后原样返回', () => {
    expect(clampOverlayFontSize(17)).toBe(17);
    expect(clampOverlayFontSize(18.4)).toBe(18);
  });

  it('超出范围时夹到上下限', () => {
    expect(clampOverlayFontSize(1)).toBe(OVERLAY_FONT_MIN);
    expect(clampOverlayFontSize(999)).toBe(OVERLAY_FONT_MAX);
  });

  it('非法值回落到默认字号', () => {
    expect(clampOverlayFontSize(undefined)).toBe(OVERLAY_FONT_DEFAULT);
    expect(clampOverlayFontSize(null)).toBe(OVERLAY_FONT_DEFAULT);
    expect(clampOverlayFontSize('abc')).toBe(OVERLAY_FONT_DEFAULT);
    expect(clampOverlayFontSize(Number.NaN)).toBe(OVERLAY_FONT_DEFAULT);
  });
});
