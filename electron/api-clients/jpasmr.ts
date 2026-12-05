// === jp-asmr（japaneseasmr.com）数据客户端 ===
// 数据经原项目自建后端 earaasmr.com 提供；net.fetch 继承系统代理，与 asmr.one 一致。
// 后端地址可通过环境变量 EARA_JPASMR_API 覆盖（例如镜像 / 本地调试）。
import { netFetchWithRetry } from './_http.js';
import type {
  JpAsmrSearchItem,
  JpAsmrSearchResponse,
} from '../../shared/jpasmr.js';
import type { AsmrOneTrackNode } from './asmrone.js';

const DEFAULT_BASE = 'https://earaasmr.com';
const BASE_URL = (process.env.EARA_JPASMR_API || DEFAULT_BASE).replace(/\/+$/, '');

const UA = 'EaraAsmrOneAvailability/1.2.4';
const TIMEOUT = 20_000;

export interface JpAsmrTracksResult {
  tree: AsmrOneTrackNode[];
  rj: string;
  pageUrl?: string;
  fetchedAt?: string;
  lastError?: string;
}

interface RawTracksResponse {
  rj?: string;
  workId?: number;
  pageUrl?: string;
  trackTree?: AsmrOneTrackNode[];
  fetchedAt?: string;
  lastError?: string;
}

// 搜索 / 音轨各自的小缓存：翻页、返回列表时不重复打后端
const searchCache = new Map<string, { at: number; result: JpAsmrSearchResponse }>();
const SEARCH_CACHE_TTL = 60_000;
const tracksCache = new Map<string, { at: number; result: JpAsmrTracksResult }>();
const TRACKS_CACHE_TTL = 10 * 60_000;

function headers(): Record<string, string> {
  return {
    'User-Agent': UA,
    'X-Listen-Together-App': 'com.asmr.player/1.2.4',
    Accept: 'application/json',
  };
}

function withTimeout(): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

/** 关键字搜索（q 为空 = 最新收录列表） */
export async function searchJpAsmr(params: {
  keyword?: string;
  limit?: number;
  offset?: number;
  sort?: string;
}): Promise<JpAsmrSearchResponse> {
  const q = (params.keyword ?? '').trim();
  const limit = Math.max(1, Math.min(60, Math.floor(params.limit ?? 24)));
  const offset = Math.max(0, Math.floor(params.offset ?? 0));
  const sort = params.sort ?? 'release';
  const query = `/api/jp-asmr/search?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}&sort=${encodeURIComponent(sort)}`;

  const cached = searchCache.get(query);
  if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL) return cached.result;

  const { signal, done } = withTimeout();
  try {
    const res = await netFetchWithRetry(`${BASE_URL}${query}`, { headers: headers(), signal }, { attempts: 2 });
    if (!res.ok) throw new Error(`jp-asmr 搜索失败：HTTP ${res.status}`);
    const json = await res.json() as Partial<JpAsmrSearchResponse>;
    const items = Array.isArray(json.items) ? json.items as JpAsmrSearchItem[] : [];
    const result: JpAsmrSearchResponse = {
      items,
      total: Number(json.total ?? 0),
      limit: Number(json.limit ?? limit),
      offset: Number(json.offset ?? offset),
      sort: String(json.sort ?? sort),
      serverTimeEpochMs: json.serverTimeEpochMs,
    };
    if (searchCache.size > 80) searchCache.clear();
    searchCache.set(query, { at: Date.now(), result });
    return result;
  } finally {
    done();
  }
}

/** 按 RJ 号拉取曲目树（后端已缓存同一条 m3u8 的章节信息） */
export async function getJpAsmrTracks(rjRaw: string): Promise<JpAsmrTracksResult> {
  const rj = (rjRaw ?? '').trim().toUpperCase();
  if (!rj) throw new Error('缺少 RJ 号');

  const cached = tracksCache.get(rj);
  if (cached && Date.now() - cached.at < TRACKS_CACHE_TTL) {
    if (cached.result.tree.length > 0) return cached.result;
  }

  const { signal, done } = withTimeout();
  try {
    const res = await netFetchWithRetry(
      `${BASE_URL}/api/jp-asmr/tracks?rj=${encodeURIComponent(rj)}`,
      { headers: headers(), signal },
      { attempts: 2 },
    );
    if (!res.ok) throw new Error(`jp-asmr 曲目获取失败：HTTP ${res.status}`);

    const json = await res.json() as RawTracksResponse;
    // 后端抓取作品失败时会把原因放在 lastError，同时 trackTree 为空数组
    const tree = Array.isArray(json.trackTree) ? json.trackTree : [];
    const lastError = json.lastError?.trim() || undefined;
    if (tree.length === 0 && lastError) {
      throw new Error(`jp-asmr 曲目抓取失败：${lastError}`);
    }

    const result: JpAsmrTracksResult = {
      tree,
      rj: String(json.rj ?? rj),
      pageUrl: json.pageUrl,
      fetchedAt: json.fetchedAt,
      lastError,
    };
    if (tracksCache.size > 60) tracksCache.clear();
    tracksCache.set(rj, { at: Date.now(), result });
    return result;
  } finally {
    done();
  }
}

export { BASE_URL as JPASMR_BASE_URL };
