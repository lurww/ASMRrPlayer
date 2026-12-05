// 解析「跳转到指定时间」输入：支持纯秒数、mm:ss、h:mm:ss（也接受全角冒号）
export function parseTimeInput(input: string, duration: number): number | null {
  if (!Number.isFinite(duration) || duration <= 0) return null;

  const raw = input.trim().replace(/：/g, ':');
  if (!raw) return null;

  const parts = raw.split(':');
  if (parts.length > 3) return null;

  let total = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i].trim();
    if (!/^\d+(?:\.\d+)?$/.test(part)) return null;
    const value = Number(part);
    // 分 / 秒必须在 0–59，小时不限
    if (i > 0 && value >= 60) return null;
    total = total * 60 + value;
  }

  if (!Number.isFinite(total) || total < 0) return null;
  return Math.min(total, duration);
}
