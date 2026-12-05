// 展示层的字段规范化工具
import type { AsmrOneWorkDetails } from '../env.d';

/**
 * 把 asmr.one 的 source_id 规范成「单个 RJ 前缀」的编号。
 * 服务端有些作品返回 "01722913"，有些直接返回 "RJ01722913"，直接拼 "RJ" 会变成 RJRJ...
 */
export function formatRjCode(sourceId?: string | number | null): string | null {
  if (sourceId === undefined || sourceId === null) return null;
  const raw = String(sourceId).trim();
  if (!raw) return null;
  if (/^rj/i.test(raw)) {
    const rest = raw.slice(2).trim();
    return rest ? `RJ${rest}` : raw.toUpperCase();
  }
  return `RJ${raw}`;
}

/**
 * 作品平均分。服务端不同接口字段名不一致（rating / rate_average_2dp / rate_average），
 * 取第一个有效值；没有则返回 undefined。
 */
export function averageRating(work: AsmrOneWorkDetails): number | undefined {
  const w = work as any;
  const raw = w.rating ?? w.rate_average_2dp ?? w.rate_average;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

/**
 * 展示用的文件名清理：
 * - 去掉历史 bug 造成的重复扩展名（`xx.mp3.mp3`）
 * - 去掉重名自动后缀（`xx.mp3 (1).mp3`）
 */
export function formatFileName(name: string): string {
  if (!name) return name;
  const audioExt = '(?:mp3|m4a|wav|flac|ogg|opus|aac|wma|aiff|ape|tak)';
  let out = name;
  // 去重名后缀：`file.mp3 (1).mp3` → `file.mp3`
  out = out.replace(new RegExp(`\\s*\\(\\d+\\)\\.(${audioExt})$`, 'i'), '.$1');
  // 去重复扩展名：`file.mp3.mp3` → `file.mp3`
  out = out.replace(new RegExp(`\\.(${audioExt})\\.(${audioExt})$`, 'i'), '.$1');
  return out;
}
