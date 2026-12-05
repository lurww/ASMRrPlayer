// === jp-asmr（japaneseasmr.com）数据解析纯函数 ===
// 数据由原项目自建后端 earaasmr.com 提供（非官方 API）：
//   GET /api/jp-asmr/search?q=&limit=&offset=&sort=release
//   GET /api/jp-asmr/tracks?rj=RJxxxxxx
// 音轨树节点与 asmr.one 一致，差异是每部作品共用一条 m3u8，
// 每个曲目靠 streamUrl 的 #eara-chapter=<startMs>,<endMs> 片段裁剪。

/** 搜索结果的标签详情（后端从 DLsite 抓取的多语言标签） */
export interface JpAsmrTagDetail {
  key?: string;
  source?: string;
  originalName?: string;
  /** 语言代码 → 标签名（常见 zh-CN / en） */
  names?: Record<string, string>;
}

/** 后端 /api/jp-asmr/search 的单条作品 */
export interface JpAsmrSearchItem {
  workId?: number;
  rj: string;
  title: string;
  circle?: string;
  cvs?: string[];
  tags?: string[];
  tagDetails?: JpAsmrTagDetail[];
  releaseDate?: string;
  publishedAt?: string;
  mainCoverUrl?: string;
  pageUrl?: string;
  allAges?: boolean;
  source?: string;
}

export interface JpAsmrSearchResponse {
  items: JpAsmrSearchItem[];
  total: number;
  limit: number;
  offset: number;
  sort: string;
  serverTimeEpochMs?: number;
}

/** 映射成播放器内部通用的作品结构（与 AsmrOneWorkDetails 结构兼容） */
export interface JpAsmrWork {
  id: number;
  source_id: string;
  title: string;
  circle?: { name: string };
  vas?: { name: string }[];
  tags?: { name: string }[];
  duration: number;
  mainCoverUrl: string;
  dl_count: number;
  price: number;
  release?: string;
}

/** 曲目 streamUrl 上的章节信息 */
export interface JpAsmrChapter {
  /** 去掉 fragment 后的 m3u8 地址 */
  m3u8Url: string;
  startMs: number;
  /** 最后一章的结束时间为空，表示一直到文件结尾 */
  endMs: number | null;
  fileName?: string;
  downloadUrl?: string;
}

/** 是否是需要 hls.js 的 m3u8 流（fragment 不影响判断） */
export function isHlsStreamUrl(url: string): boolean {
  const base = url.split('#')[0];
  return /\.m3u8(\?|$)/i.test(base);
}

function decodePart(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * 解析 jp-asmr 的章节播放地址：
 * `https://v.weeab0o.xyz/RJ01750186.m3u8#eara-chapter=0,510000&file=01_xxx.m4a&download=https%3A%2F%2F...`
 * 没有 #eara-chapter 片段时返回 null（当作普通整段音频处理）。
 */
export function parseJpAsmrChapterUrl(raw: string): JpAsmrChapter | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;

  const hashIndex = trimmed.indexOf('#');
  if (hashIndex < 0) return null;
  const base = trimmed.slice(0, hashIndex);
  const hash = trimmed.slice(hashIndex + 1);
  if (!hash.startsWith('eara-chapter=')) return null;

  const parts = hash.slice('eara-chapter='.length).split('&');
  const range = parts[0] ?? '';
  const [startRaw, endRaw] = range.split(',');
  const startMs = Number(startRaw);
  if (!Number.isFinite(startMs) || startMs < 0) return null;

  let endMs: number | null = null;
  if (endRaw != null && endRaw.trim() !== '') {
    const parsed = Number(endRaw);
    if (Number.isFinite(parsed) && parsed > startMs) endMs = parsed;
  }

  let fileName: string | undefined;
  let downloadUrl: string | undefined;
  for (const part of parts.slice(1)) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq);
    const value = decodePart(part.slice(eq + 1));
    if (!value) continue;
    if (key === 'file') fileName = value;
    else if (key === 'download') downloadUrl = value;
  }

  return { m3u8Url: base, startMs, endMs, fileName, downloadUrl };
}

/** RJ 号 → asmr.one 风格的数字 id（workId 缺失时兜底） */
function idFromRj(rj: string): number {
  const digits = rj.replace(/[^0-9]/g, '');
  return digits ? Number(digits) : 0;
}

/** 搜索条目 → 播放器通用作品结构 */
export function jpAsmrItemToWork(item: JpAsmrSearchItem): JpAsmrWork {
  const tagNames = (item.tagDetails ?? [])
    .map((t) => (t.names?.['zh-CN'] ?? t.names?.zh ?? t.originalName ?? '').trim())
    .filter(Boolean);
  const tags = tagNames.length > 0 ? tagNames : (item.tags ?? []).map((t) => t.trim()).filter(Boolean);

  const id = Number.isFinite(item.workId) && (item.workId as number) > 0
    ? Number(item.workId)
    : idFromRj(item.rj);

  return {
    id,
    source_id: item.rj,
    title: item.title,
    circle: item.circle ? { name: item.circle } : undefined,
    vas: item.cvs?.length ? item.cvs.map((name) => ({ name })) : undefined,
    tags: tags.length > 0 ? tags.map((name) => ({ name })) : undefined,
    duration: 0,
    mainCoverUrl: item.mainCoverUrl ?? '',
    dl_count: 0,
    price: 0,
    release: item.releaseDate,
  };
}

/** 页码（从 1 开始）→ offset */
export function jpAsmrPageOffset(page: number, pageSize: number): number {
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safeSize = Math.max(1, Math.floor(Number(pageSize) || 20));
  return (safePage - 1) * safeSize;
}
