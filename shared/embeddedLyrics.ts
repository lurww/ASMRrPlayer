// 内嵌歌词（ID3 USLT / Vorbis LYRICS）：从 music-metadata 的 common.lyrics 里挑一条
// music-metadata 不同版本的 lyrics 结构不同，旧版是 string[]，新版是 { text, language }[]

export interface EmbeddedLyrics {
  /** lrc = 带时间轴可同步；txt = 纯文本 */
  format: 'lrc' | 'txt';
  content: string;
}

/** 至少一行 `[mm:ss]` / `[mm:ss.xx]` 形式的 LRC 时间轴 */
export function looksLikeLrc(content: string): boolean {
  return /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/.test(content);
}

function textOf(entry: unknown): string {
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object') {
    const text = (entry as { text?: unknown }).text;
    if (typeof text === 'string') return text;
  }
  return '';
}

/** 去掉 ID3 里常见的 NUL 填充与 CRLF，避免歌词首尾出现空行 */
function normalize(text: string): string {
  return text.replace(/\u0000/g, '').replace(/\r\n?/g, '\n').trim();
}

/**
 * 从音频元数据里取内嵌歌词：
 * - 有多条时优先带时间轴的（能同步滚动），否则取第一条纯文本
 * - 没有内嵌歌词 / 内容为空返回 null
 */
export function pickEmbeddedLyrics(common: { lyrics?: unknown } | null | undefined): EmbeddedLyrics | null {
  const raw = common?.lyrics;
  if (!Array.isArray(raw) || raw.length === 0) return null;

  const texts = raw.map(textOf).map(normalize).filter((t) => t.length > 0);
  if (texts.length === 0) return null;

  const lrc = texts.find(looksLikeLrc);
  if (lrc) return { format: 'lrc', content: lrc };
  return { format: 'txt', content: texts[0] };
}
