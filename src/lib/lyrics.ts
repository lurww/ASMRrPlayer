// 解析歌词 / 字幕文件：LRC / VTT / SRT / ASS 走同步显示，其它格式按纯文本显示

export interface LyricLine {
  time: number; // 秒
  text: string;
}

/** 在线作品里可能出现的字幕扩展名 */
export const SUBTITLE_EXTENSIONS = ['vtt', 'lrc', 'srt', 'ass', 'ssa', 'sub'] as const;

/** 取文件扩展名（小写）；无扩展名返回 '' */
export function fileExtOf(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : '';
}

/** 判断是否字幕文件（按扩展名） */
export function isSubtitleFile(name: string): boolean {
  return (SUBTITLE_EXTENSIONS as readonly string[]).includes(fileExtOf(name));
}

/**
 * 解析 LRC：
 *   [mm:ss.xx]歌词
 *   [mm:ss]歌词
 * 忽略 [ti:] / [ar:] 等元信息标签与空行。
 */
export function parseLrc(content: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of content.split(/\r?\n/)) {
    const match = raw.match(/^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/);
    if (!match) continue;
    const minutes = Number(match[1]);
    const seconds = Number(match[2]);
    const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
    const text = match[4].trim();
    if (!text) continue;
    lines.push({ time: minutes * 60 + seconds + fraction, text });
  }
  return lines.sort((a, b) => a.time - b.time);
}

/** 解析字幕时间戳：00:00:01.000 / 00:00:01,000 / 0:00:01.00 / 00:01.000 */
function parseCueTime(raw: string): number | null {
  const m = raw.trim().match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return null;
  const hours = Number(m[1] ?? 0);
  const minutes = Number(m[2]);
  const seconds = Number(m[3]);
  const fraction = Number(`0.${m[4]}`);
  return hours * 3600 + minutes * 60 + seconds + fraction;
}

/**
 * 解析 VTT / SRT：按空行分块，每块含一行 `起 --> 止`，其后为正文。
 * 兼容 WEBVTT 头、SRT 序号、<i>/<v 声> 等标签与多行正文。
 */
export function parseCueSubtitles(content: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const blocks = content.replace(/^\uFEFF/, '').split(/\r?\n\s*\r?\n/);
  for (const block of blocks) {
    const rows = block.split(/\r?\n/).map((r) => r.trim());
    const timeIdx = rows.findIndex((r) => r.includes('-->'));
    if (timeIdx < 0) continue;
    const start = parseCueTime(rows[timeIdx].split('-->')[0]);
    if (start === null) continue;
    const text = rows
      .slice(timeIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')   // <i> / <v 声优> 等
      .trim();
    if (text) lines.push({ time: start, text });
  }
  return lines.sort((a, b) => a.time - b.time);
}

/** 解析 ASS / SSA：按 Format 行的字段顺序定位 Start 与 Text */
export function parseAss(content: string): LyricLine[] {
  const lines: LyricLine[] = [];
  let startIdx = 1;   // 默认 Format: Layer, Start, End, ...（Start 是第 2 个字段）
  let textIdx = 9;    // 默认 Text 是第 10 个字段

  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    const fmt = line.match(/^Format:\s*(.+)$/i);
    if (fmt) {
      const fields = fmt[1].split(',').map((f) => f.trim().toLowerCase());
      const s = fields.indexOf('start');
      const t = fields.indexOf('text');
      if (s >= 0) startIdx = s;
      if (t >= 0) textIdx = t;
      continue;
    }
    if (!/^Dialogue:/i.test(line)) continue;

    // Text 字段里可能有逗号：只切到 textIdx，剩下整体作为正文
    const body = line.replace(/^Dialogue:\s*/i, '');
    const parts = body.split(',');
    if (parts.length <= textIdx) continue;
    const start = parseCueTime(parts[startIdx] ?? '');
    if (start === null) continue;
    const text = parts
      .slice(textIdx)
      .join(',')
      .replace(/\{[^}]*\}/g, '')     // {\i1} 等样式覆盖
      .replace(/\\[Nn]/g, '\n')       // \N 换行
      .replace(/\\h/g, ' ')
      .trim();
    if (text) lines.push({ time: start, text });
  }
  return lines.sort((a, b) => a.time - b.time);
}

/**
 * 按字幕格式解析成时间轴歌词；无法同步解析（如纯文本）返回空数组。
 * format 取小写扩展名：lrc / vtt / srt / ass / ssa。
 */
export function parseTimedText(content: string, format: string): LyricLine[] {
  switch (format.toLowerCase()) {
    case 'lrc':
      return parseLrc(content);
    case 'vtt':
    case 'srt':
      return parseCueSubtitles(content);
    case 'ass':
    case 'ssa':
      return parseAss(content);
    // MicroDVD（.sub）是「帧号」时间轴，没有帧率就无法换算成秒，交给纯文本兜底
    default:
      return [];
  }
}

/** 根据扩展名选解析器；返回格式名（大写，用于 UI 展示）与歌词行 */
export function parseSubtitle(
  content: string,
  fileName: string,
): { format: string; lines: LyricLine[] } {
  const ext = fileExtOf(fileName);
  return { format: ext.toUpperCase() || 'TXT', lines: parseTimedText(content, ext) };
}


/** 去掉 VTT / SRT / ASS / MicroDVD 的结构信息，只保留正文（用于纯文本展示） */
export function stripCueFormat(content: string): string {
  return content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((raw) => {
      const line = raw.trim();
      // ASS/SSA 的 Dialogue 行：正文是第 10 个逗号字段，保留它而不是整行丢弃
      const dialogue = line.match(/^Dialogue:\s*(.*)$/i);
      if (!dialogue) return line;
      return dialogue[1]
        .split(',')
        .slice(9)
        .join(',')
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\[Nn]/g, ' ')
        .replace(/\\h/g, ' ')
        .trim();
    })
    .filter((line) => {
      if (!line) return true;
      if (/^WEBVTT/i.test(line)) return false;
      if (/^\d+$/.test(line)) return false;                 // SRT 序号
      if (line.includes('-->')) return false;               // 时间轴
      if (/^\[.*\]$/.test(line)) return false;              // ASS/SSA 段头 [Script Info] / [Events]
      if (/^(Format|Style|PlayResX|PlayResY|ScriptType|Timer|Collisions|WrapStyle|ScaledMargin|Comment|Layer):/i.test(line)) return false;
      return true;
    })
    .map((line) => line.replace(/^\{\d+\}\{\d+\}/, '').trim())   // MicroDVD {start}{end} 帧号
    .join('\n')
    .replace(/<[^>]+>/g, '')                              // <i> / <v 声> 等
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
