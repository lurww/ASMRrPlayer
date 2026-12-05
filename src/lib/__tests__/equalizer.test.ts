import { describe, it, expect } from 'vitest';
import {
  clampEqGain,
  normalizeEqualizerGains,
  isEqFlat,
  EQ_BANDS,
  EQ_BAND_COUNT,
  EQ_PRESETS,
} from '../equalizer';

describe('EQ 频段定义', () => {
  it('固定 5 个频段', () => {
    expect(EQ_BANDS.map((b) => b.freq)).toEqual([60, 230, 910, 3600, 14000]);
    expect(EQ_BAND_COUNT).toBe(5);
  });
});

describe('clampEqGain', () => {
  it('夹取 -12 ~ +12 并保留一位小数', () => {
    expect(clampEqGain(0)).toBe(0);
    expect(clampEqGain(2.34)).toBe(2.3);
    expect(clampEqGain(-2.36)).toBe(-2.4);
    expect(clampEqGain(20)).toBe(12);
    expect(clampEqGain(-20)).toBe(-12);
  });

  it('非数字回退 0', () => {
    expect(clampEqGain('x')).toBe(0);
    expect(clampEqGain(Number.NaN)).toBe(0);
    expect(clampEqGain(undefined)).toBe(0);
  });
});

describe('normalizeEqualizerGains', () => {
  it('补齐缺失频段并夹取越界值', () => {
    expect(normalizeEqualizerGains([2, -20])).toEqual([2, -12, 0, 0, 0]);
    expect(normalizeEqualizerGains(null)).toEqual([0, 0, 0, 0, 0]);
  });

  it('忽略超出 5 段的额外值', () => {
    expect(normalizeEqualizerGains([1, 2, 3, 4, 5, 6])).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('EQ 预设', () => {
  it('每个预设都是 5 段且在合法范围内', () => {
    for (const preset of EQ_PRESETS) {
      expect(preset.gains).toHaveLength(5);
      expect(preset.gains.every((g) => g >= -12 && g <= 12)).toBe(true);
    }
  });

  it('平直预设判定', () => {
    const flat = EQ_PRESETS.find((p) => p.id === 'flat')!;
    expect(isEqFlat(flat.gains)).toBe(true);
    expect(isEqFlat([0, 0, 1, 0, 0])).toBe(false);
  });
});
