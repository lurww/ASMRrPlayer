// 5 段参数均衡器：频段定义、增益规整与预设
export const EQ_MIN_GAIN = -12;
export const EQ_MAX_GAIN = 12;

export const EQ_BANDS = [
  { freq: 60, label: '60Hz' },
  { freq: 230, label: '230Hz' },
  { freq: 910, label: '910Hz' },
  { freq: 3600, label: '3.6kHz' },
  { freq: 14000, label: '14kHz' },
] as const;

export const EQ_BAND_COUNT = EQ_BANDS.length;

export const DEFAULT_EQUALIZER_GAINS: number[] = [0, 0, 0, 0, 0];

export type EqPresetId = 'flat' | 'asmr' | 'vocal' | 'bass' | 'treble';

export interface EqPreset {
  id: EqPresetId;
  label: string;
  gains: number[];
}

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', label: '平直', gains: [0, 0, 0, 0, 0] },
  { id: 'asmr', label: 'ASMR', gains: [0, 2, 4, 2, -1] },
  { id: 'vocal', label: '人声', gains: [-2, 1, 4, 2, -2] },
  { id: 'bass', label: '低音增强', gains: [5, 3, 0, -1, -2] },
  { id: 'treble', label: '高音增强', gains: [-2, -1, 1, 3, 5] },
];

/** 单个频段增益：非数字回退 0，夹取 -12 ~ +12 dB */
export function clampEqGain(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.round(Math.min(EQ_MAX_GAIN, Math.max(EQ_MIN_GAIN, n)) * 10) / 10;
}

/** 规整为固定 5 段的增益数组；缺失 / 非法频段回退默认值 */
export function normalizeEqualizerGains(raw: unknown, fallback = DEFAULT_EQUALIZER_GAINS): number[] {
  const source = Array.isArray(raw) ? raw : [];
  return Array.from({ length: EQ_BAND_COUNT }, (_, i) =>
    clampEqGain(source[i] ?? fallback[i] ?? 0),
  );
}

/** 是否所有频段都是 0dB */
export function isEqFlat(gains: number[]): boolean {
  return gains.every((g) => Math.abs(g) < 0.05);
}
