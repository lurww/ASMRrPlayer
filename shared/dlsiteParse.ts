// DLsite 搜索结果 HTML 解析（纯函数，渲染进程与主进程共用）
//
// 为什么放 shared：主进程负责抓页面，解析逻辑必须能单独写测试。
// DLsite 页面结构变化时只需要改这一份；抓取失败/结构变动都返回空数组，不抛错。

export type DlsiteOrder = 'trend' | 'release_date' | 'price';

export interface DlsiteSearchItem {
  code: string;              // RJxxxx
  title: string;
  circle?: string;           // 社团 / 品牌
  vas?: string[];            // 声优 / 作者
  coverUrl?: string;         // 240x240 封面
  url: string;               // 作品页
  price?: number;            // 日元；0 = 免费（undefined = 页面没给价格）
  dlCount?: number;          // 销量
  ratingCount?: number;      // 评价数
  workType?: string;         // ボイス・ASMR / ゲーム …
}

export const DLSITE_PAGE_SIZE = 30;

/**
 * 构造 DLsite 「ボイス・ASMR」列表页地址。
 * 关键字为空时去掉 keyword 段 —— 相当于浏览分类全部作品（按 order 排序），
 * 这是「不输入关键字也能看人气 / 最新 / 低价榜」的关键。
 */
export function buildDlsiteSearchUrl(
  keyword: string,
  page = 1,
  order: DlsiteOrder = 'trend',
): string {
  const kw = keyword.trim();
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const sort = order === 'release_date' || order === 'price' ? order : 'trend';
  const kwPart = kw ? `/keyword/${encodeURIComponent(kw)}` : '';
  return `https://www.dlsite.com/maniax/fsr/=/language/jp/work_type/SOU${kwPart}/order%5B0%5D/${sort}/per_page/${DLSITE_PAGE_SIZE}/page/${safePage}`;
}

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&apos;/g, "'");
}

function stripHtml(input: string): string {
  return decodeEntities(input.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function toNumber(raw?: string): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw.replace(/[^\d]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * 价格专用：0 円是有效的（免费作品），不能像销量那样把 0 当成缺失。
 * 页面没有价格节点时返回 undefined。
 */
function toPrice(raw?: string): number | undefined {
  if (raw == null) return undefined;
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return undefined;
  const n = Number(digits);
  return Number.isFinite(n) ? n : undefined;
}

/** 从一段搜索结果条目里解析作品信息；结构不符时返回 null */
function parseItem(code: string, chunk: string): DlsiteSearchItem | null {
  // 标题：优先 a 的 title 属性（未被截断），回退链接文字
  const titleRaw =
    chunk.match(/<dd class="work_name">[\s\S]*?<a[^>]*title="([^"]+)"/)?.[1]
    ?? chunk.match(/<dd class="work_name">[\s\S]*?<a[^>]*>([^<]+)<\/a>/)?.[1]
    ?? '';
  const title = stripHtml(titleRaw);
  if (!title) return null;

  const url = chunk.match(/href="(https:\/\/www\.dlsite\.com\/[^"]*\/work\/=\/product_id\/RJ[0-9]+\.html)"/)?.[1]
    ?? `https://www.dlsite.com/maniax/work/=/product_id/${code}.html`;

  const circleRaw = chunk.match(/<dd class="maker_name">[\s\S]*?<a[^>]*>([^<]+)<\/a>/)?.[1] ?? '';
  const circle = stripHtml(circleRaw) || undefined;

  // 声优：maker_name 里的 author span（可能存在多个）
  const vas: string[] = [];
  const authorBlock = chunk.match(/<span class="author">([\s\S]*?)<\/span>/)?.[1] ?? '';
  const authorRe = /<a[^>]*>([^<]+)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = authorRe.exec(authorBlock)) !== null) {
    const name = stripHtml(m[1]);
    if (name && !vas.includes(name)) vas.push(name);
  }

  // 封面：thumb-candidates 里第一个 jpg（webp 兼容性略差，统一用 jpg）
  const coverPath = chunk.match(/\/\/img\.dlsite\.jp\/resize\/[^'"\s]+?\.jpg/)?.[0]
    ?? chunk.match(/\/\/img\.dlsite\.jp\/modpub\/[^'"\s]+?\.jpg/)?.[0];

  const workType = chunk.match(/class="work_category[^"]*"><a[^>]*>([^<]+)<\/a>/)?.[1];

  return {
    code,
    title,
    circle,
    vas: vas.length > 0 ? vas : undefined,
    coverUrl: coverPath ? `https:${coverPath}` : undefined,
    url,
    price: toPrice(chunk.match(/<span class="work_price_base">([\d,]+)<\/span>/)?.[1]),
    dlCount: toNumber(chunk.match(/class="_dl_count_[^"]*">([\d,]+)<\/span>/)?.[1]),
    ratingCount: toNumber(chunk.match(/class="star_rating[^"]*">\(([\d,]+)\)<\/div>/)?.[1]),
    workType: workType ? stripHtml(workType) : undefined,
  };
}

/** 解析 DLsite 搜索结果页；返回按页面顺序排列的作品（最多一页） */
export function parseDlsiteSearchHtml(html: string): DlsiteSearchItem[] {
  if (!html) return [];
  const marks: { code: string; index: number }[] = [];
  const re = /data-list_item_product_id="(RJ[0-9]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) marks.push({ code: m[1], index: m.index });

  const items: DlsiteSearchItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < marks.length; i += 1) {
    const start = marks[i].index;
    const end = i + 1 < marks.length ? marks[i + 1].index : html.length;
    const item = parseItem(marks[i].code, html.slice(start, end));
    if (item && !seen.has(item.code)) {
      seen.add(item.code);
      items.push(item);
    }
  }
  return items;
}
