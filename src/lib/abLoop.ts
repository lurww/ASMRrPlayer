// A-B 循环的纯逻辑：便于单测，playerStore 只负责接线

export type AbLoop = { a: number; b: number | null };

/** B 点至少要比 A 点晚多少秒 */
export const AB_MIN_GAP = 0.3;

/** 设置 A 点：若已有 B 点且仍晚于新 A，则保留；否则丢弃 B */
export function withPointA(time: number, loop: AbLoop | null): AbLoop {
  const a = Math.max(0, time);
  const keepB = loop?.b != null && loop.b > a ? loop.b : null;
  return { a, b: keepB };
}

/** 设置 B 点：没有 A 点时返回 null（不生效）；B 不早于 A + AB_MIN_GAP */
export function withPointB(time: number, loop: AbLoop | null): AbLoop | null {
  if (!loop) return null;
  const b = Math.max(time, loop.a + AB_MIN_GAP);
  return { a: loop.a, b };
}

/** 播放进度越过 B 点时需要回到 A 点；tolerance 抵消 timeupdate 的采样间隔 */
export function shouldLoopBack(time: number, loop: AbLoop | null, tolerance = 0.05): boolean {
  return !!loop && loop.b != null && time >= loop.b - tolerance;
}

/** 校验持久化数据，丢弃结构不合法 / a >= b 的记录 */
export function isValidAbLoop(v: unknown): v is { a: number; b: number } {
  if (!v || typeof v !== 'object') return false;
  const { a, b } = v as { a?: unknown; b?: unknown };
  return typeof a === 'number' && typeof b === 'number'
    && Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b > a;
}
