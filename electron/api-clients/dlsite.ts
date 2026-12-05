// DLsite 作品信息客户端
// 用途：下载的音频没有内嵌标签，按 RJ 号从 DLsite 作品页抓标题 / 社团，统一本地库显示。
// 只解析 <title> 与 og:image，页面结构变化时不会把整条链路弄崩（失败返回 null）。

import { netFetchWithRetry } from './_http.js';
import {
  DLSITE_PAGE_SIZE,
  buildDlsiteSearchUrl,
  parseDlsiteSearchHtml,
  type DlsiteOrder,
  type DlsiteSearchItem,
} from '../../shared/dlsiteParse.js';

export interface DlsiteSearchResult {
  works: DlsiteSearchItem[];
  page: number;
  hasMore: boolean;
}

export interface DlsiteWorkMeta {
  code: string;          // RJxxxxxx
  title?: string;        // 作品名
  circle?: string;       // 社团 / 品牌 → album
  vas?: string[];        // 声优 → artist
  coverUrl?: string;     // 封面（og:image）
  url?: string;          // 命中的作品页地址（分类可能是 maniax / girls / soft）
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// 进程级缓存：同一 RJ 只请求一次（含失败结果）
const cache = new Map<string, DlsiteWorkMeta | null>();

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&apos;/g, "'");
}

function stripHtml(input: string): string {
  return decodeEntities(input.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** `<title>作品名 [社团名] | DLsite ...</title>` → 作品名 + 社团（缺失时回退页面元素） */
function parseWorkPage(code: string, html: string): DlsiteWorkMeta | null {
  const rawTitle = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '';
  const ogTitle = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1]
    ?? html.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:title"/i)?.[1]
    ?? '';
  const decoded = decodeEntities(rawTitle.trim() || ogTitle.trim()).trim();
  if (!decoded) return null;

  const head = decoded.split('|')[0].trim();
  if (!head) return null;

  const bracket = head.match(/^(.+?)\s*\[(.+?)\]\s*$/);
  let title = (bracket ? bracket[1] : head).trim();
  let circle = bracket ? bracket[2].trim() : undefined;

  // 年龄确认页 / 错误页：标题只有站名，视为未找到
  if (/^dlsite/i.test(title) || title.length < 2) return null;
  // 只做 trim：作品名可能以【期間限定】【50%OFF】等前缀开头，不能把这些括号剥掉
  title = title.trim();
  if (circle) circle = circle.trim();

  // 标题里没带社团时，从页面元素补（maker_name / 社团主页链接）
  if (!circle) {
    const makerRaw =
      html.match(/<span[^>]+id="maker_name"[^>]*>([\s\S]*?)<\/span>/i)?.[1]
      ?? html.match(/<a[^>]+href="[^"]*\/circle\/profile\/[^"]*"[^>]*>([\s\S]*?)<\/a>/i)?.[1];
    const maker = makerRaw ? stripHtml(makerRaw) : '';
    if (maker) circle = maker;
  }

  // 声优：作品页作者链接
  const vas: string[] = [];
  const authorRe = /<a[^>]+href="[^"]*\/author\/[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = authorRe.exec(html)) !== null) {
    const name = stripHtml(m[1]);
    if (name && name.length <= 40 && !vas.includes(name)) vas.push(name);
  }

  if (!title) return null;

  const coverUrl = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1]
    ?? html.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:image"/i)?.[1];

  return {
    code,
    title,
    circle: circle || undefined,
    vas: vas.length > 0 ? vas : undefined,
    coverUrl,
  };
}

// 搜索结果页缓存：翻页 / 来回切换排序时不重复抓同一页（60 秒后失效）
const searchCache = new Map<string, { at: number; result: DlsiteSearchResult }>();
const SEARCH_CACHE_TTL = 60_000;

/**
 * 「ボイス・ASMR」列表 / 搜索结果（与播放器定位一致）。
 * keyword 为空 = 浏览分类全部作品（按 order 排序）。
 * 失败抛错由 IPC 层转成 { ok:false, error }；解析不到作品时返回空数组。
 */
export async function searchWorks(
  keyword: string,
  page = 1,
  order: DlsiteOrder = 'trend',
): Promise<DlsiteSearchResult> {
  const kw = keyword.trim();
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const url = buildDlsiteSearchUrl(kw, safePage, order);

  const cached = searchCache.get(url);
  if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL) return cached.result;

  const res = await netFetchWithRetry(url, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'ja-JP,ja;q=0.9',
      Accept: 'text/html,application/xhtml+xml',
    },
  }, { attempts: 2 });

  if (!res.ok) throw new Error(`DLsite 搜索失败：HTTP ${res.status}`);

  const html = await res.text();
  const works = parseDlsiteSearchHtml(html);
  const result: DlsiteSearchResult = {
    works,
    page: safePage,
    hasMore: works.length >= DLSITE_PAGE_SIZE,
  };
  if (searchCache.size > 60) searchCache.clear();
  searchCache.set(url, { at: Date.now(), result });
  return result;
}

/** 按 RJ 号查询 DLsite 作品信息；查不到返回 null（不会抛错） */
export async function getWorkByCode(rawCode: string): Promise<DlsiteWorkMeta | null> {
  const trimmed = rawCode.trim();
  if (!trimmed) return null;
  const code = /^RJ/i.test(trimmed) ? trimmed.toUpperCase() : `RJ${trimmed}`;

  if (cache.has(code)) return cache.get(code)!;

  // 同人音声多在 maniax，也有 girls / soft 分类，逐个尝试
  for (const category of ['maniax', 'girls', 'soft']) {
    const url = `https://www.dlsite.com/${category}/work/=/product_id/${code}.html`;
    try {
      const res = await netFetchWithRetry(url, {
        headers: {
          'User-Agent': UA,
          'Accept-Language': 'ja-JP,ja;q=0.9',
          'Accept': 'text/html,application/xhtml+xml',
        },
      }, { attempts: 2 });
      if (!res.ok) continue;
      const html = await res.text();
      const meta = parseWorkPage(code, html);
      if (meta) {
        meta.url = url;
        console.log(`[dlsite] ${code} → ${meta.title ?? '?'} / ${meta.circle ?? '?'}`);
        cache.set(code, meta);
        return meta;
      }
    } catch {
      // 网络失败或代理不可用 → 尝试下一个分类
    }
  }

  console.log(`[dlsite] ${code} → not found`);
  cache.set(code, null);
  return null;
}
