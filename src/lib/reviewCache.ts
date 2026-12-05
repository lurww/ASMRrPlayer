// 「我的评价」缓存 + 从 asmr.one 同步
//
// 设计要点：
//   1. 内存优先：本次会话以内存 Map 为真源，磁盘只做持久化。
//      这样即使 %APPDATA% 只读（沙箱终端）写盘失败，同步结果在本次会话里依然可用。
//   2. progress 保存服务端的原始值（marked / listening / listened / relisten / on_hold …），
//      显示时再映射成中文，避免因为服务端枚举变化而丢数据。
//   3. 同步状态（时间 / 条数 / 错误）写入 myReviewsMeta，设置页可以展示，便于排查。

import type { AsmrOneReviewWork } from '../env.d';

export interface MyReview {
  rating?: number;
  /** 服务端原始 progress 值，例如 listening / listened / marked / on_hold */
  progress?: string;
  reviewText?: string | null;
  updatedAt: number;
}

export interface SyncMeta {
  at: number;
  count: number;
  pages: number;
  error?: string;
}

export interface SyncReviewsResult {
  count: number;
  pages: number;
}

type ReviewMap = Record<string, MyReview>;

const STORAGE_KEY = 'myReviews';
const META_KEY = 'myReviewsMeta';
/** 安全上限：pageSize=100 时最多 3 万条；超过时明确报错，而不是静默截断 */
const MAX_PAGES = 300;
/** 自动同步的最小间隔；登录后 / 手动同步传 force 跳过 */
const SYNC_TTL_MS = 10 * 60_000;
/** 单页失败重试次数（getWithAuth 内部已做端点轮询，这里再兜一层） */
const PAGE_RETRIES = 2;
/** 服务端支持 pageSize：每页 100 条，2486 条记录只需 25 页（默认 20 条/页会被页数上限截断） */
const SYNC_PAGE_SIZE = 100;
/** 并发取页数：25 页串行约 40s，4 并发约 10s，同时避免触发限流 */
const SYNC_CONCURRENCY = 4;
/** 刚在本地改过的条目，短时间内不被同步结果覆盖 */
const LOCAL_EDIT_GRACE_MS = 120_000;

// === 内存态 ===
let _cache: ReviewMap | null = null;
let _loadPromise: Promise<ReviewMap> | null = null;

async function ensureCache(): Promise<ReviewMap> {
  if (_cache) return _cache;
  if (_loadPromise) return _loadPromise;
  _loadPromise = (async () => {
    let loaded: ReviewMap = {};
    try {
      const raw = await window.electronAPI?.store.get<ReviewMap>(STORAGE_KEY);
      if (raw && typeof raw === 'object') loaded = raw;
    } catch {
      // 读盘失败：本次会话从空缓存开始，但内存态仍然可用
    }
    _cache = loaded;
    return loaded;
  })();
  return _loadPromise;
}

async function persist(): Promise<void> {
  if (!_cache) return;
  try {
    await window.electronAPI?.store.set(STORAGE_KEY, _cache);
  } catch {
    // 写盘失败：本次会话继续用内存态
  }
}

// === 变更通知 / 快照 ===
// 列表页（热门推荐、最新收录、收藏）需要实时显示「是否已评价」，同步或本地改完后通知它们刷新。
const _listeners = new Set<() => void>();

export function onReviewsChanged(cb: () => void): () => void {
  _listeners.add(cb);
  return () => { _listeners.delete(cb); };
}

function notifyChanged(): void {
  for (const cb of _listeners) cb();
}

/** 当前缓存快照（浅拷贝） */
export async function loadAllReviews(): Promise<ReviewMap> {
  return { ...(await ensureCache()) };
}

// === 状态文案 ===
const PROGRESS_LABELS: Record<string, string> = {
  marked: '想听',
  wish: '想听',
  want: '想听',
  want_to_listen: '想听',
  listening: '在听',
  listened: '听过',
  replay: '重听',
  relisten: '重听',
  re_listening: '重听',
  re_listen: '重听',
  postponed: '搁置',
  on_hold: '搁置',
  onhold: '搁置',
  hold: '搁置',
  dropped: '抛弃',
  drop: '抛弃',
};

/** 把服务端 progress 原始值映射成中文；未知值原样返回 */
export function progressLabel(progress?: string | null): string | null {
  if (!progress) return null;
  const key = progress.toLowerCase();
  if (PROGRESS_LABELS[key]) return PROGRESS_LABELS[key];
  if (key.includes('hold')) return '搁置';
  if (key.includes('relist') || (key.includes('listen') && key.includes('re'))) return '重听';
  if (key.includes('listen') && key.includes('ed')) return '听过';
  if (key.includes('listen')) return '在听';
  if (key.includes('mark') || key.includes('wish') || key.includes('want')) return '想听';
  if (key.includes('drop')) return '抛弃';
  return progress;
}

/** 可写的状态选项：label 用于显示，value 是服务端真实取值（取自 asmr.one 网页端请求） */
export const PROGRESS_OPTIONS: { value: string; label: string }[] = [
  { value: 'marked', label: '想听' },
  { value: 'listening', label: '在听' },
  { value: 'listened', label: '听过' },
  { value: 'replay', label: '重听' },
  { value: 'postponed', label: '搁置' },
];

// 同步时记录「中文状态 → 服务端原始值」，写回时优先用真实观察到的值，
// 避免我们猜的枚举和服务端不一致（例如服务端用 wish 而不是 marked）。
const _observedProgress = new Map<string, string>();

/** 某个状态写回 /review 时应提交的值 */
export function progressValueForLabel(label: string): string {
  return _observedProgress.get(label)
    ?? PROGRESS_OPTIONS.find((o) => o.label === label)?.value
    ?? label;
}

// === 读写 ===

/** 读取某作品的本地评价缓存；没有则返回 null */
export async function loadMyReview(workId: number): Promise<MyReview | null> {
  const cache = await ensureCache();
  return cache[String(workId)] ?? null;
}

/** 写入 / 清空某作品的本地评价缓存（review 为 null 表示删除） */
export async function saveMyReview(workId: number, review: MyReview | null): Promise<void> {
  const cache = await ensureCache();
  if (review) {
    cache[String(workId)] = review;
  } else {
    delete cache[String(workId)];
  }
  await persist();
  notifyChanged();
  // 写回成功后让收藏列表缓存同步更新（就地修补 + 标 stale 后台重拉）
  void patchReviewListWork(workId, review);
}

/** 上一次同步的结果（时间 / 条数 / 错误），用于设置页展示 */
export async function getSyncMeta(): Promise<SyncMeta | null> {
  try {
    return (await window.electronAPI?.store.get<SyncMeta>(META_KEY)) ?? null;
  } catch {
    return null;
  }
}

async function writeSyncMeta(meta: SyncMeta): Promise<void> {
  try {
    await window.electronAPI?.store.set(META_KEY, meta);
  } catch {
    // 写盘失败不影响同步本身
  }
}

// === 同步 ===

function toMyReview(raw: AsmrOneReviewWork): { key: string; review: MyReview } | null {
  // 服务端字段名有可能随版本变化（id/work_id、userRating/user_rating、review_text/reviewText），这里都兼容一下
  const w = raw as any;
  const id = Number(w.id ?? w.work_id ?? w.work?.id);
  if (!Number.isFinite(id) || id <= 0) return null;

  const ratingRaw = Number(w.userRating ?? w.user_rating ?? 0);
  const rating = Number.isFinite(ratingRaw) && ratingRaw > 0 ? ratingRaw : undefined;
  const progress = typeof w.progress === 'string' && w.progress.trim()
    ? w.progress.trim()
    : undefined;
  const textRaw = w.review_text ?? w.reviewText;
  const reviewText = typeof textRaw === 'string' && textRaw.trim() ? textRaw : undefined;

  if (!rating && !progress && !reviewText) return null;

  const parsed = Date.parse(w.updated_at ?? w.updatedAt ?? '');
  return {
    key: String(id),
    review: {
      rating,
      progress,
      reviewText,
      updatedAt: Number.isFinite(parsed) ? parsed : Date.now(),
    },
  };
}

let _inflight: Promise<SyncReviewsResult> | null = null;
let _lastSyncAt = 0;

/**
 * 从 asmr.one 拉取「我的评价 / 进度 / 评论」并合并进缓存。
 * - 需要已登录（未登录会抛错）
 * - 并发调用复用同一个请求
 * - 最近 2 分钟内本地改过的条目不会被覆盖
 */
export function syncReviewsFromServer(
  preferredEndpoint?: string,
  force = false,
): Promise<SyncReviewsResult> {
  if (_inflight) return _inflight;
  _inflight = doSync(preferredEndpoint, force).finally(() => { _inflight = null; });
  return _inflight;
}

async function doSync(preferredEndpoint: string | undefined, force: boolean): Promise<SyncReviewsResult> {
  if (!window.electronAPI) throw new Error('预加载脚本未就绪');

  // 自动同步（启动 / 打开详情）遵守 TTL：大账号全量翻页开销大，没必要每次启动都拉一遍。
  // 手动同步与登录后传 force=true。
  if (!force) {
    const meta = await getSyncMeta();
    if (meta && meta.at > 0 && Date.now() - meta.at < SYNC_TTL_MS) {
      _lastSyncAt = meta.at;
      console.log(
        `[ASMRrPlayer] 评价同步跳过（${Math.round((Date.now() - meta.at) / 60_000)} 分钟前已同步 ${meta.count} 条）`
      );
      return { count: meta.count, pages: meta.pages };
    }
  }

  try {
    const fetched = new Map<string, MyReview>();
    let pages = 0;
    let sampleKeys: string[] = [];

    /** 单页拉取：失败退避重试；仍失败则抛出，但已拉到的批次已经落盘 */
    const fetchPage = async (page: number) => {
      let lastError: string = '同步评价失败';
      for (let attempt = 0; attempt < PAGE_RETRIES; attempt++) {
        const res = await window.electronAPI.asmrOne.getMyWorks({
          filter: 'all',
          page,
          pageSize: SYNC_PAGE_SIZE,
          preferredEndpoint,
        });
        if (res.ok) return res.data;
        lastError = res.error || '同步评价失败';
        if (attempt < PAGE_RETRIES - 1) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        }
      }
      throw new Error(`第 ${page} 页：${lastError}`);
    };

    const cache = await ensureCache();

    /** 合并一页数据到缓存（保留本地 2 分钟内修改的条目） */
    const applyWorks = (works: AsmrOneReviewWork[]) => {
      const now = Date.now();
      for (const work of works) {
        const entry = toMyReview(work);
        if (!entry) continue;
        fetched.set(entry.key, entry.review);
        const local = cache[entry.key];
        if (local && now - local.updatedAt < LOCAL_EDIT_GRACE_MS) continue;
        cache[entry.key] = entry.review;
        if (entry.review.progress) {
          const label = progressLabel(entry.review.progress);
          if (label) _observedProgress.set(label, entry.review.progress);
        }
      }
    };

    const first = await fetchPage(1);
    pages = 1;
    const firstWorks = first?.works ?? [];
    if (firstWorks.length > 0) sampleKeys = Object.keys(firstWorks[0]);
    applyWorks(firstWorks);

    const pagination = first?.pagination;
    const totalCount = pagination?.totalCount ?? firstWorks.length;
    const pageSize = pagination?.pageSize || SYNC_PAGE_SIZE;
    const serverPages = Math.max(1, Math.ceil(totalCount / pageSize));
    if (serverPages > MAX_PAGES) {
      throw new Error(
        `评价记录过多（${totalCount} 条），超过单次同步上限 ${MAX_PAGES * pageSize} 条`
      );
    }

    // 分批并发：每批完成即落盘，单页最终失败也不会丢掉之前已同步的数据
    for (let start = 2; start <= serverPages; start += SYNC_CONCURRENCY) {
      const batch: number[] = [];
      for (let p = start; p < start + SYNC_CONCURRENCY && p <= serverPages; p++) batch.push(p);
      const results = await Promise.all(batch.map((p) => fetchPage(p)));
      for (const data of results) {
        applyWorks(data?.works ?? []);
        pages++;
      }
      await persist();
    }
    if (serverPages === 1) await persist();

    // 全量同步成功：服务端已不存在的条目从本地删除，避免缓存随时间膨胀
    // （2 分钟内本地刚改过的条目保留，防止覆盖尚未写回服务端的修改）
    const pruneNow = Date.now();
    for (const key of Object.keys(cache)) {
      if (fetched.has(key)) continue;
      const local = cache[key];
      if (local && pruneNow - local.updatedAt < LOCAL_EDIT_GRACE_MS) continue;
      delete cache[key];
    }
    await persist();

    notifyChanged();

    _lastSyncAt = Date.now();
    await writeSyncMeta({ at: _lastSyncAt, count: fetched.size, pages });
    // 同步下来的是服务端的最新状态，收藏列表缓存可能已过时 → 标 stale 让面板后台重拉
    void markAllReviewListsStale();
    console.log(
      `[ASMRrPlayer] 评价同步完成：${fetched.size} 条 / ${pages} 页` +
      (fetched.size === 0 && sampleKeys.length ? `（首条作品字段：${sampleKeys.join(', ')}）` : '')
    );
    return { count: fetched.size, pages };
  } catch (err: any) {
    const message = err?.message ?? String(err);
    console.warn('[ASMRrPlayer] 评价同步失败:', message);
    // 失败不刷新 at，否则 TTL 会挡住下一次重试；保留上一次成功同步的信息
    const prev = (await getSyncMeta()) ?? null;
    await writeSyncMeta({
      at: prev?.at ?? 0,
      count: prev?.count ?? 0,
      pages: prev?.pages ?? 0,
      error: message,
    });
    throw err;
  }
}

/**
 * 只在缓存「过期」时才同步（默认 5 分钟）。
 * 用于详情页打开某个尚未缓存的作品：避免每开一个作品就翻一遍 /review。
 */
export async function ensureReviewsSynced(
  preferredEndpoint?: string,
  maxAgeMs = 5 * 60_000
): Promise<void> {
  if (Date.now() - _lastSyncAt < maxAgeMs) return;
  await syncReviewsFromServer(preferredEndpoint);
}

// ============================================================
// 收藏列表全量缓存（「我的收藏」面板按 filter 缓存整份列表）
// ============================================================
//
// 更新策略（stale-while-revalidate）：
//   fresh   （< 10 分钟）       直接用缓存，不发请求
//   stale   （10 分钟 ~ 7 天）   先渲染缓存，后台静默重拉，完成后替换
//   expired （> 7 天）/ 无缓存   走骨架屏全量加载；磁盘读到 expired 顺手删除防止膨胀
//
// 失效触发：
//   1. 详情页写回评分/进度 → patchReviewListWork：就地修补对应作品（评分/进度立即可见），
//      再把所有列表缓存标 stale（at=0），面板若打开则静默重拉（跨状态组移动只能靠重拉解决）
//   2. 详情页/设置页同步评价 → markAllReviewListsStale：标 stale + 通知
//   3. 面板手动「刷新」按钮 → 无视新鲜度强制重拉
//   4. 退出登录 → clearReviewListMem 清内存；磁盘按用户名隔离，随 TTL 自然过期

export interface ReviewListEntry {
  /** 拉取完成时间；0 = 强制失效标记（数据保留用于渲染，但必须后台重拉） */
  at: number;
  works: AsmrOneReviewWork[];
}

export type ReviewListFreshness = 'fresh' | 'stale' | 'expired' | 'none';

const LIST_FRESH_MS = 10 * 60_000;
const LIST_EXPIRED_MS = 7 * 24 * 60 * 60_000;
/** 磁盘键索引：写回失效 / 清理时需要遍历所有已缓存的列表键 */
const LIST_INDEX_KEY = 'asmrOne.reviewCacheKeys';

const _listMem = new Map<string, ReviewListEntry>();
/** 用户名可能含 `.`：encodeURIComponent 不编码点号，这里额外替换，避免 electron-store 按 dot 路径解析串键 */
const safeKeyPart = (value: string) => encodeURIComponent(value).replace(/\./g, '%2E');
const listKey = (user: string, filter: string) => `asmrOne.reviewCache.${safeKeyPart(user)}.${filter}`;

/** 从磁盘键索引里摘除某个键（过期清理后调用，避免索引无限增长） */
async function removeFromListIndex(key: string): Promise<void> {
  try {
    const idx = await window.electronAPI?.store.get<string[]>(LIST_INDEX_KEY);
    if (!Array.isArray(idx) || !idx.includes(key)) return;
    await window.electronAPI?.store.set(LIST_INDEX_KEY, idx.filter((k) => k !== key));
  } catch {
    // 索引清理失败不影响读取
  }
}

export function reviewListFreshness(entry: ReviewListEntry | null): ReviewListFreshness {
  if (!entry || !Array.isArray(entry.works) || entry.works.length === 0) return 'none';
  if (entry.at === 0) return 'stale'; // 强制失效标记：保留数据渲染，但需后台重拉
  const age = Date.now() - entry.at;
  if (age < LIST_FRESH_MS) return 'fresh';
  if (age < LIST_EXPIRED_MS) return 'stale';
  return 'expired';
}

/** 内存缓存（同一会话内） */
export function readReviewListMem(user: string, filter: string): ReviewListEntry | null {
  return _listMem.get(listKey(user, filter)) ?? null;
}

/** 磁盘缓存；过期数据顺手删除并视为不存在 */
export async function readReviewListDisk(user: string, filter: string): Promise<ReviewListEntry | null> {
  const key = listKey(user, filter);
  try {
    const raw = await window.electronAPI?.store.get<ReviewListEntry>(key);
    if (raw && Array.isArray(raw.works)) {
      if (reviewListFreshness(raw) === 'expired') {
        void window.electronAPI?.store.delete(key);
        void removeFromListIndex(key);
        return null;
      }
      return raw;
    }
  } catch {
    // 读盘失败按没有缓存处理
  }
  return null;
}

/** 写入内存 + 磁盘，并登记键名到索引 */
export async function writeReviewList(user: string, filter: string, works: AsmrOneReviewWork[]): Promise<void> {
  const key = listKey(user, filter);
  _listMem.set(key, { at: Date.now(), works });
  try {
    await window.electronAPI?.store.set(key, { at: Date.now(), works });
    const idx = (await window.electronAPI?.store.get<string[]>(LIST_INDEX_KEY)) ?? [];
    if (Array.isArray(idx) && !idx.includes(key)) {
      idx.push(key);
      await window.electronAPI?.store.set(LIST_INDEX_KEY, idx);
    }
  } catch {
    // 写盘失败：内存态本次会话仍可用
  }
}

/** 退出登录时清空内存缓存（磁盘按用户名隔离保留，重新登录可秒开） */
export function clearReviewListMem(): void {
  _listMem.clear();
}

// === 失效通知 ===
const _listListeners = new Set<() => void>();

/** 收藏列表缓存被标 stale / 修补时触发；面板订阅后静默重拉当前 filter */
export function onReviewListInvalidated(cb: () => void): () => void {
  _listListeners.add(cb);
  return () => { _listListeners.delete(cb); };
}

function notifyListInvalidated(): void {
  for (const cb of _listListeners) cb();
}

/** 遍历所有列表缓存（内存 ∪ 磁盘索引），mutate 为 null 时只标 stale 不修改内容 */
async function updateAllReviewLists(mutate: ((works: AsmrOneReviewWork[]) => void) | null): Promise<void> {
  let keys: string[] = [];
  try {
    const idx = await window.electronAPI?.store.get<string[]>(LIST_INDEX_KEY);
    if (Array.isArray(idx)) keys = idx;
  } catch {
    // 索引读不到就只用内存里的键
  }
  for (const k of _listMem.keys()) {
    if (!keys.includes(k)) keys.push(k);
  }

  for (const key of keys) {
    const mem = _listMem.get(key);
    if (mem) {
      mutate?.(mem.works);
      mem.at = 0;
    }
    try {
      const raw = await window.electronAPI?.store.get<ReviewListEntry>(key);
      if (raw && Array.isArray(raw.works)) {
        mutate?.(raw.works);
        raw.at = 0;
        await window.electronAPI?.store.set(key, raw);
      }
    } catch {
      // 单键失败不影响其它键
    }
  }
}

/**
 * 写回评价/进度后调用：就地修补所有列表缓存里的对应作品（评分/进度立即可见），
 * 再把全部列表缓存标 stale 并通知面板静默重拉（跨状态组移动只能靠重拉保证一致）。
 */
export async function patchReviewListWork(workId: number, review: MyReview | null): Promise<void> {
  const mutate = (works: AsmrOneReviewWork[]): void => {
    for (const w of works) {
      if (Number(w.id) !== Number(workId)) continue;
      if (review?.rating) w.userRating = review.rating;
      else delete w.userRating;
      w.progress = review?.progress ?? null;
      w.updated_at = new Date(review?.updatedAt ?? Date.now()).toISOString().slice(0, 10);
    }
  };
  await updateAllReviewLists(mutate);
  notifyListInvalidated();
}

/** 评价同步完成后调用：列表缓存可能已过时，标 stale + 通知面板后台重拉 */
export async function markAllReviewListsStale(): Promise<void> {
  await updateAllReviewLists(null);
  notifyListInvalidated();
}
