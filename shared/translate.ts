// AI 字幕翻译的纯逻辑（无 Electron / 网络依赖，便于单测）
//
// 设计要点：
// - 只翻译「文本行」，时间轴由调用方保留，所以翻译结果按行号一一对应；
// - 长字幕按行数分批，避免单次请求过大 / 超时；
// - 请求要求模型输出 JSON 数组，解析时容错（Markdown 代码块、行号前缀、数量不符）。

/** 单次请求最多翻译多少行（DeepSeek 单次输出上限约 4k token，30 行留足余量） */
export const TRANSLATE_BATCH_SIZE = 30;

/** 翻译目标语言 */
export type TranslateTarget = 'zh' | 'en';

const TARGET_NAME: Record<TranslateTarget, string> = {
  zh: '简体中文',
  en: 'English',
};

export interface TranslateBatch {
  /** 本批在原始字幕里的起始行号（0-based），用于回填 */
  offset: number;
  lines: string[];
}

/** 把字幕按批切开；空行保留占位（保证行号对齐，空行不送去翻译） */
export function chunkLyrics(lines: string[], size = TRANSLATE_BATCH_SIZE): TranslateBatch[] {
  const batches: TranslateBatch[] = [];
  const step = Math.max(1, Math.floor(size));
  for (let i = 0; i < lines.length; i += step) {
    batches.push({ offset: i, lines: lines.slice(i, i + step) });
  }
  return batches;
}

/** 系统提示词：强调逐行对应、保留语气、只输出 JSON */
export function buildSystemPrompt(target: TranslateTarget): string {
  return [
    `你是专业的 ASMR 音声字幕翻译。把用户给出的日文字幕逐行翻译成${TARGET_NAME[target]}。`,
    '要求：',
    '1. 必须逐行对应，行数与输入完全一致，不合并、不拆分、不新增、不省略；',
    '2. 保留原文的语气词与拟声（如「あぁ」「んっ」译为对应的中文/英文拟声）；',
    '3. 不添加解释、不翻译说话人标记以外的内容；',
    '4. 输入为空字符串的行，输出也必须是空字符串；',
    '5. 严格只输出 JSON 数组，例如 ["第一行","第二行"]，不要 Markdown 代码块或任何其它文字。',
  ].join('\n');
}

/** 用户消息：用 JSON 数组传入，避免模型把行号当正文 */
export function buildUserPrompt(lines: string[]): string {
  return JSON.stringify(lines);
}

/** 严格 JSON.parse 失败时的兜底：从可能带 Markdown 代码块 / 前后说明的文本里抠出数组 */
function extractJsonArray(raw: string): string[] | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const candidate = fenced ?? trimmed;

  const tryParse = (text: string): string[] | null => {
    try {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) return null;
      return parsed.map((v) => (typeof v === 'string' ? v : String(v ?? '')));
    } catch {
      return null;
    }
  };

  const direct = tryParse(candidate);
  if (direct) return direct;

  // 退化：截取第一个 '[' 到最后一个 ']'
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start >= 0 && end > start) return tryParse(candidate.slice(start, end + 1));
  return null;
}

/**
 * 解析模型输出，返回与 src 等长的译文数组。
 * 数量不符时按能对上的部分对齐，其余用空串占位（调用方据此判断是否可用）。
 */
export function parseTranslatedLines(raw: string, src: string[]): string[] {
  const arr = extractJsonArray(raw);
  if (!arr) return src.map(() => '');
  return src.map((_, i) => {
    const v = arr[i];
    if (typeof v !== 'string') return '';
    // 原文为空 → 译文也应为空（模型偶尔会自作主张补内容）
    if (!src[i].trim()) return '';
    return v.trim();
  });
}

/** 译文是否全部可用（空原文字段允许为空） */
export function isTranslationComplete(translated: string[], src: string[]): boolean {
  if (translated.length !== src.length) return false;
  return src.every((s, i) => (s.trim() ? translated[i].trim().length > 0 : true));
}

/** 翻译缓存的键：目标语言 + 文本哈希（同一句字幕在多个作品里可复用） */
export function translationCacheKey(texts: string[], target: TranslateTarget): string {
  // FNV-1a 32 位，足够做本地缓存键（碰撞最多导致一次错误回显，不会影响其它数据）
  let h = 0x811c9dc5;
  const joined = `${target}\u0000${texts.join('\u0001')}`;
  for (let i = 0; i < joined.length; i += 1) {
    h ^= joined.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${target}-${(h >>> 0).toString(16)}-${texts.length}`;
}
