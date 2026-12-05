// === asmr.one API 客户端 ===
// 逆向自 https://github.com/eValDoll/EaraAsmrPlayer 的 AsmrOneApi.kt
// 架构: 多端点 fallback (主站 + 100/200/300 镜像) → Electron net.fetch → IPC
// 关键点: 必须用 Electron net.fetch (Chromium 网络栈), 不是 Node 原生 fetch!
// 因为 net.fetch 自动继承系统代理/Clash/V2Ray, Node fetch 不继承

import { net } from 'electron';
import { netFetchWithRetry } from './_http.js';

// === 可用端点 ===
// Android 项目里的镜像: MAIN(asmr.one) + MIRROR_100/200/300 + BACKUP
export const ASMRONE_ENDPOINTS = [
  { id: 'main',      label: 'asmr.one',    url: 'https://api.asmr.one/api' },
  { id: 'mirror100', label: 'asmr-100',    url: 'https://api.asmr-100.com/api' },
  { id: 'mirror200', label: 'asmr-200',    url: 'https://api.asmr-200.com/api' },
  { id: 'mirror300', label: 'asmr-300',    url: 'https://api.asmr-300.com/api' },
] as const;

export type AsmrOneEndpointId = typeof ASMRONE_ENDPOINTS[number]['id'];

// === TypeScript 数据类型 ===
// 映射自 Kotlin 的 data class

export interface AsmrOneCircle { name: string }
export interface AsmrOneArtist { name: string }
export interface AsmrOneTag { name: string }

export interface AsmrOneWorkDetails {
  id: number;
  source_id: string;
  title: string;
  circle?: AsmrOneCircle;
  vas?: AsmrOneArtist[];
  tags?: AsmrOneTag[];
  duration: number;       // 秒
  mainCoverUrl: string;
  dl_count: number;
  price: number;          // JPY 分
}

export interface AsmrOnePagination {
  totalCount: number;
  pageSize: number;
  page: number;
}

export interface AsmrOneSearchResponse {
  works: AsmrOneWorkDetails[];
  pagination: AsmrOnePagination;
}

// Tracks 是递归树结构 (文件夹 → children → 音轨)
export interface AsmrOneTrackNode {
  title?: string;
  name?: string;
  fileName?: string;
  type?: string;
  fileType?: string;
  mimeType?: string;
  duration?: number;
  streamUrl?: string;
  mediaDownloadUrl?: string;
  mediaUrl?: string;
  downloadUrl?: string;
  url?: string;
  children?: AsmrOneTrackNode[];
  child?: AsmrOneTrackNode[];
  items?: AsmrOneTrackNode[];
  tracks?: AsmrOneTrackNode[];
}

// === HTTP 工具 ===

const DEFAULT_TIMEOUT = 15000;

function resolveChildren(node: AsmrOneTrackNode): AsmrOneTrackNode[] {
  return (node.children ?? node.child ?? node.items ?? node.tracks ?? []);
}

function getTitle(n: AsmrOneTrackNode): string {
  return (n.title ?? n.name ?? n.fileName ?? 'Unknown').trim();
}

function getType(n: AsmrOneTrackNode): string {
  return (n.type ?? n.fileType ?? n.mimeType ?? '').toLowerCase();
}

function getPlayUrl(n: AsmrOneTrackNode): string {
  // Kotlin: streamUrl if contains("#eara-chapter=") else mediaDownloadUrl ?: streamUrl
  // 简化: mediaDownloadUrl 优先 (直链), 其次 streamUrl
  return (n.mediaDownloadUrl ?? n.mediaUrl ?? n.downloadUrl ?? n.url ?? n.streamUrl ?? '').trim();
}

// 递归 flatten tracks 树 → 扁平音轨列表
export function flattenTracks(tree: AsmrOneTrackNode[]): AsmrOneTrackNode[] {
  const result: AsmrOneTrackNode[] = [];
  const isAudio = (n: AsmrOneTrackNode) => {
    const t = getType(n);
    // 有音频 URL 就算音轨
    if (getPlayUrl(n)) {
      if (!t) return true;  // 没 type 但有 URL
      return ['mp3', 'm4a', 'flac', 'opus', 'wav', 'aac', 'ogg'].some(x => t.includes(x));
    }
    return false;
  };

  const walk = (nodes: AsmrOneTrackNode[]) => {
    for (const n of nodes) {
      const children = resolveChildren(n);
      if (children.length > 0) {
        walk(children);
      } else if (isAudio(n)) {
        result.push(n);
      } else if (getPlayUrl(n)) {
        // 叶子有 URL 但 type 不认识 — 收进来, 让播放器判断
        result.push(n);
      }
    }
  };
  walk(tree);
  return result;
}

// === API 核心 ===

async function tryFetchWithFallback<T>(
  path: string,
  parse: (json: any) => T,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<{ data: T; endpoint: string }> {
  // 端点顺序: 用户指定的优先 → 其余轮询
  const ordered = ASMRONE_ENDPOINTS.filter(e =>
    preferredEndpoint ? e.id === preferredEndpoint : true
  ).concat(
    ASMRONE_ENDPOINTS.filter(e =>
      preferredEndpoint ? e.id !== preferredEndpoint : false
    )
  );

  let lastError: Error | null = null;

  for (const ep of ordered) {
    try {
      const url = `${ep.url}${path}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);

      // 5xx / 429 / 408 在同一端点内退避重试，避免镜像偶尔抽风就整体判失败
      const res = await netFetchWithRetry(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
      }, {
        onRetry: (attempt, reason) => {
          console.warn(`[asmrOne] ${ep.id} 重试 ${attempt}: ${reason instanceof Error ? reason.message : String(reason)}`);
        },
      });
      clearTimeout(timer);

      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }

      const json = await res.json();
      return { data: parse(json), endpoint: ep.url };
    } catch (err: any) {
      lastError = err;
      // 继续下一个端点
    }
  }

  throw new Error(`asmr.one API 所有端点均不可用: ${lastError?.message ?? '未知错误'}`);
}

// === 公开 API ===

export interface AsmrOneSearchParams {
  keyword: string;
  page?: number;
  order?: 'release' | 'dl_count' | 'rating' | 'price';
  sort?: 'desc' | 'asc';
  preferredEndpoint?: AsmrOneEndpointId;
}

export async function searchWorks(params: AsmrOneSearchParams): Promise<AsmrOneSearchResponse> {
  const { keyword, page = 1, order = 'release', sort = 'desc', preferredEndpoint } = params;
  const q = encodeURIComponent(keyword.trim());
  const path = `/search/${q}?page=${page}&order=${order}&sort=${sort}&subtitle=0`;

  const { data } = await tryFetchWithFallback<AsmrOneSearchResponse>(
    path,
    (json) => ({
      works: json.works ?? [],
      pagination: json.pagination ?? { totalCount: 0, pageSize: 20, page },
    }),
    preferredEndpoint,
  );
  return data;
}

export async function getWorkDetails(
  workId: string,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<AsmrOneWorkDetails | null> {
  const path = `/work/${encodeURIComponent(workId)}`;
  try {
    const { data } = await tryFetchWithFallback<AsmrOneWorkDetails>(
      path,
      (json) => json as AsmrOneWorkDetails,
      preferredEndpoint,
    );
    return data;
  } catch (err: any) {
    // 404 = 作品不存在（返回 null 让调用方降级）；
    // 超时 / 网络错误 / 5xx 继续向上抛，UI 才能提示「重试」而不是把作品当成空
    if (/\bHTTP 404\b/.test(err?.message ?? '')) return null;
    throw err;
  }
}

export async function getTracks(
  workId: string,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<AsmrOneTrackNode[]> {
  const path = `/tracks/${encodeURIComponent(workId)}?v=2`;
  const { data } = await tryFetchWithFallback<AsmrOneTrackNode[]>(
    path,
    (json) => (Array.isArray(json) ? json : (json.tracks ?? [])),
    preferredEndpoint,
  );
  return data;
}

// === 简化: 把作品数据格式化成前端 Album-like 结构 ===

export function workToAlbumLike(w: AsmrOneWorkDetails) {
  return {
    workId: String(w.id),
    sourceId: w.source_id,
    title: w.title,
    artist: w.circle?.name ?? '',
    cv: w.vas?.map(v => v.name).join(', ') ?? '',
    tags: w.tags?.map(t => t.name) ?? [],
    coverUrl: w.mainCoverUrl,
    duration: w.duration,
    dlCount: w.dl_count,
    price: w.price,
  };
}

export { getTitle as getTrackTitle, getType as getTrackType, getPlayUrl as getTrackPlayUrl };

// === 推荐类端点 (需要认证, POST) ===
// 逆向自 asmr.one 主站首页请求
// POST /api/recommender/popular  返回首页热门推荐 (20 条)
// POST /api/recommender/new      返回最新收录

export interface AsmrOnePaginationV2 {
  currentPage: number;
  pageSize: number;
  totalCount: number;
}

export async function getPopular(
  page = 1,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<{ works: AsmrOneWorkDetails[]; pagination: AsmrOnePaginationV2 }> {
  return postWithAuth('/recommender/popular', { page }, preferredEndpoint);
}

export async function getNew(
  page = 1,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<{ works: AsmrOneWorkDetails[]; pagination: AsmrOnePaginationV2 }> {
  return postWithAuth('/recommender/new', { page }, preferredEndpoint);
}

/** 公开标签浏览 GET /works?tag=<名称> —— 不需要登录（与站内标签页一致） */
export async function getWorksByTag(
  tag: string,
  page = 1,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<{ works: AsmrOneWorkDetails[]; pagination: AsmrOnePaginationV2 }> {
  const path = `/works?tag=${encodeURIComponent(tag.trim())}&page=${page}`;
  const { data } = await tryFetchWithFallback(
    path,
    (json) => ({
      works: (json.works ?? []) as AsmrOneWorkDetails[],
      pagination: json.pagination ?? { currentPage: page, pageSize: 20, totalCount: 0 },
    }),
    preferredEndpoint,
  );
  return data;
}

/**
 * 公开作品列表 GET /works —— 不需要登录。
 * order=dl_count 是全局下载榜（未登录时的「热门推荐」回退），order=release 是最新收录。
 */
export async function getWorksPage(
  page = 1,
  order: 'release' | 'dl_count' = 'release',
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<{ works: AsmrOneWorkDetails[]; pagination: AsmrOnePaginationV2 }> {
  const path = `/works?page=${page}&order=${order}`;
  const { data } = await tryFetchWithFallback(
    path,
    (json) => ({
      works: (json.works ?? []) as AsmrOneWorkDetails[],
      pagination: json.pagination ?? { currentPage: page, pageSize: 20, totalCount: 0 },
    }),
    preferredEndpoint,
  );
  return data;
}

// === Phase 4: 用户评价系统 ===
// asmr.one 所有"我的"数据都来自单一端点 GET /review
// 返回字段里每个 work 带有: userRating (1-5星), review_text (文字评论), progress (listened|listening), updated_at, user_name
// 前端 favourites 页面三个 tab 映射:
//   我的评价 → 前端过滤 userRating > 0
//   我的进度 → GET /review?filter=listening + GET /review?filter=listened 合并
//   标记时间 → GET /review 按 updated_at 时间线
export interface AsmrOneReviewWork extends AsmrOneWorkDetails {
  review_count?: number;
  rate_count?: number;
  rate_average_2dp?: number;
  // === /review 端点独有的用户字段 ===
  userRating?: number;      // 用户星评 1-5, 0 或 undefined = 没评价
  review_text?: string | null; // 用户文字评论
  progress?: string | null; // 收听进度
  updated_at?: string;      // 用户最后更新时间 (YYYY-MM-DD)
  user_name?: string;       // 用户名 (冗余)
}

/**
 * GET /review —— 「我的收藏」数据源。
 * filter：all（我的评价）/ marked（想听）/ listening（在听）/ listened（听过）/ replay（重听）/ postponed（搁置）
 * order：updated_at（标记时间）/ rating（评价）/ created_at（发布时间）/ comment_count（评论数量）/
 *        buy_count（售出数量）/ release_date（新作）
 * 以上取值来自 asmr.one 网页端的实际请求。
 */
export async function getMyWorks(
  filter: string = 'all',
  page = 1,
  preferredEndpoint?: AsmrOneEndpointId,
  order?: string,
  sort?: 'asc' | 'desc',
  ageRestriction?: 0 | 1,
  pageSize?: number,
): Promise<{ works: AsmrOneReviewWork[]; pagination: AsmrOnePaginationV2 }> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  if (filter && filter !== 'all') params.set('filter', filter);
  // 服务端支持 pageSize（实测 100 可用）：全量同步时减少页数，避免被页数上限截断
  if (pageSize && pageSize > 0) params.set('pageSize', String(pageSize));
  // order / sort 只在显式传入时才带：/review 传非默认 order 时部分端点会 500
  if (order) {
    params.set('order', order);
    if (sort) params.set('sort', sort);
  }
  if (ageRestriction !== undefined) params.set('age_restriction', String(ageRestriction));
  return getWithAuth(`/review?${params.toString()}`, preferredEndpoint);
}

// PUT /review — 更新评价/进度/评论 (全部可选, work_id 必填)
// 测试验证: rating (1-5), review_text (string/null), progress ('listened'|'listening'|null) 都可以单独或组合设置
export interface UpdateReviewParams {
  workId: number;
  rating?: number;           // 1-5 星, 传 0 或 null 可以清除?
  reviewText?: string | null; // 文字评论
  progress?: string | null;
  preferredEndpoint?: AsmrOneEndpointId;
}

export async function updateReview(params: UpdateReviewParams): Promise<{ message: string }> {
  const auth = getCurrentAuth();
  if (!auth?.token) throw new Error('需要先登录');

  const body: Record<string, any> = { work_id: params.workId };
  if (params.rating !== undefined) body.rating = params.rating;
  if (params.reviewText !== undefined) body.review_text = params.reviewText;
  if (params.progress !== undefined) body.progress = params.progress;

  const ordered = ASMRONE_ENDPOINTS.filter(e =>
    params.preferredEndpoint ? e.id === params.preferredEndpoint : true
  ).concat(
    ASMRONE_ENDPOINTS.filter(e =>
      params.preferredEndpoint ? e.id !== params.preferredEndpoint : false
    )
  );

  let lastError: Error | null = null;
  for (const ep of ordered) {
    try {
      const res = await net.fetch(`${ep.url}/review`, {
        method: 'PUT',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${auth.token}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) { lastError = new Error(`HTTP ${res.status}`); continue; }
      const json: any = await res.json();
      return json as { message: string };
    } catch (err: any) { lastError = err; }
  }
  throw new Error(`updateReview 失败: ${lastError?.message ?? '未知错误'}`);
}

// 向后兼容封装
export const markWorkProgress = (
  workId: number,
  progress: 'listening' | 'listened',
  preferredEndpoint?: AsmrOneEndpointId,
) => updateReview({ workId, progress, preferredEndpoint });

// 带 auth header 的 GET (比 postWithAuth 简化版)
async function getWithAuth<T = any>(
  path: string,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<T> {
  const auth = getCurrentAuth();
  if (!auth?.token) throw new Error('需要先登录 asmr.one 账号');

  const ordered = ASMRONE_ENDPOINTS.filter(e =>
    preferredEndpoint ? e.id === preferredEndpoint : true
  ).concat(
    ASMRONE_ENDPOINTS.filter(e =>
      preferredEndpoint ? e.id !== preferredEndpoint : false
    )
  );

  let lastError: Error | null = null;
  for (const ep of ordered) {
    const url = `${ep.url}${path}`;
    try {
      // 与 tryFetchWithFallback 保持一致：网络挂起时 15 秒超时，避免请求永远 pending
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);
      const res = await netFetchWithRetry(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json',
          'Authorization': `Bearer ${auth.token}`,
        },
      });
      clearTimeout(timer);
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        console.warn(`[asmrOne] GET ${url} → HTTP ${res.status} ${body.slice(0, 300)}`);
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }
      const json: any = await res.json();
      return json as T;
    } catch (err: any) {
      console.warn(`[asmrOne] GET ${url} 失败: ${err?.message ?? err}`);
      lastError = err;
    }
  }
  throw new Error(`getWithAuth 失败: ${lastError?.message ?? '未知错误'}`);
}

// 带 auth 的 POST — token 通过 Authorization header 注入
async function postWithAuth<T = any>(
  path: string,
  body: any,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<T> {
  const auth = getCurrentAuth();
  if (!auth?.token) {
    throw new Error('需要先登录 asmr.one 账号才能访问推荐功能');
  }

  const ordered = ASMRONE_ENDPOINTS.filter(e =>
    preferredEndpoint ? e.id === preferredEndpoint : true
  ).concat(
    ASMRONE_ENDPOINTS.filter(e =>
      preferredEndpoint ? e.id !== preferredEndpoint : false
    )
  );

  let lastError: Error | null = null;

  for (const ep of ordered) {
    // 每个端点最多重试 2 次 (Chromium HTTP/2 偶发 ERR_CONNECTION_CLOSED)
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const url = `${ep.url}${path}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);

        console.log(`[asmrOne postWithAuth] trying ${ep.id} ${path} (attempt ${attempt + 1})`);

        const res = await net.fetch(url, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${auth.token}`,
          },
          body: JSON.stringify(body),
        });
        clearTimeout(timer);

        if (!res.ok) {
          lastError = new Error(`HTTP ${res.status}`);
          console.log(`[asmrOne postWithAuth] ${ep.id} → HTTP ${res.status}`);
          break;  // HTTP 错误不重试, 换端点
        }

        const json: any = await res.json();
        console.log(`[asmrOne postWithAuth] ${ep.id} → OK (works=${json.works?.length ?? 'N/A'})`);
        return json as T;
      } catch (err: any) {
        lastError = err;
        const isNetError = /ERR_|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND/.test(err?.message ?? '');
        console.log(`[asmrOne postWithAuth] ${ep.id} attempt ${attempt + 1} → ${isNetError ? 'NET_ERR' : 'OTHER'}: ${err?.message?.slice(0, 80)}`);
        if (!isNetError) break;
      }
    }
  }

  throw new Error(`所有端点均不可用: ${lastError?.message ?? '未知错误'}`);
}

// === Phase 3.6: 登录认证 ===
// 逆向自 henntaidesu/asmr.one_download login.py
// POST /api/auth/me with form data {name, password}
// Response: { token, user: { loggedIn, recommenderUuid, ... } }

// 存储接口 (从 electron-store 注入, 避免循环 import)
interface AuthStorage {
  setAuth: (auth: AsmrOneAuth | null) => void;
  getAuth: () => AsmrOneAuth | null;
}

export interface AsmrOneAuth {
  token: string;
  recommenderUuid: string;
  username: string;
  loggedInAt: number;
}

let _storage: AuthStorage | null = null;
// 内存态是本次会话的唯一真源：写盘可能失败（受限终端 / 只读配置目录），
// 但不能因为写不了磁盘就让「刚登录成功」立刻失效（此前 getCurrentAuth 每次回读磁盘，
// 写盘失败时登录接口返回 success、后续请求却全是「需要先登录」）。
let _currentAuth: AsmrOneAuth | null = null;

export function initAuthStorage(storage: AuthStorage) {
  _storage = storage;
  _currentAuth = storage.getAuth() ?? null;
}

export function getCurrentAuth(): AsmrOneAuth | null {
  return _currentAuth;
}

function setCurrentAuth(auth: AsmrOneAuth | null): void {
  _currentAuth = auth;
  // 落盘失败只影响下次启动，不影响本次会话
  _storage?.setAuth(auth);
}

export async function loginAsmrOne(
  username: string,
  password: string,
  preferredEndpoint?: AsmrOneEndpointId,
): Promise<{ success: boolean; auth?: AsmrOneAuth; error?: string }> {
  // POST /api/auth/me — form data (不是 JSON!)
  const formData = new URLSearchParams();
  formData.append('name', username);
  formData.append('password', password);

  let lastError: Error | null = null;

  // 尝试端点顺序: 优先用户选的, 然后其他轮询
  const ordered = ASMRONE_ENDPOINTS.filter(e =>
    preferredEndpoint ? e.id === preferredEndpoint : true
  ).concat(
    ASMRONE_ENDPOINTS.filter(e =>
      preferredEndpoint ? e.id !== preferredEndpoint : false
    )
  );

  for (const ep of ordered) {
    try {
      const url = `${ep.url.replace(/\/api$/, '')}/api/auth/me`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);

      const res = await net.fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json',
        },
        body: formData.toString(),
      });
      clearTimeout(timer);

      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }

      const json: any = await res.json();

      // 登录失败 → 返回 error
      if (!json?.user?.loggedIn) {
        return {
          success: false,
          error: json?.error ?? '用户名或密码错误',
        };
      }

      // 登录成功
      const auth: AsmrOneAuth = {
        token: json.token ?? '',
        recommenderUuid: json.user.recommenderUuid ?? '',
        username: username,
        loggedInAt: Date.now(),
      };

      // 持久化（内存 + 磁盘）
      setCurrentAuth(auth);

      return { success: true, auth };
    } catch (err: any) {
      lastError = err;
    }
  }

  return {
    success: false,
    error: `所有端点均不可用: ${lastError?.message ?? '未知错误'}`,
  };
}

export async function logoutAsmrOne(): Promise<void> {
  setCurrentAuth(null);
}

