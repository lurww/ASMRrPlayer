// 悬浮歌词字号：用户偏好持久化在 electron-store，范围限制在这里统一收口。
export const OVERLAY_FONT_KEY = 'overlay.fontSize';
export const OVERLAY_FONT_MIN = 12;
export const OVERLAY_FONT_MAX = 32;
export const OVERLAY_FONT_DEFAULT = 17;

/** 夹取到允许范围；非数字 / NaN 回落到默认值 */
export function clampOverlayFontSize(value: unknown): number {
  if (value === null || value === undefined || value === '') return OVERLAY_FONT_DEFAULT;
  const n = Number(value);
  if (!Number.isFinite(n)) return OVERLAY_FONT_DEFAULT;
  return Math.min(OVERLAY_FONT_MAX, Math.max(OVERLAY_FONT_MIN, Math.round(n)));
}
