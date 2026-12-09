import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { WorkCard } from './DiscoverPage';
import { useDiscoverStore } from '../stores/discoverStore';
import { progressLabel, onReviewListInvalidated } from '../lib/reviewCache';
import type { AsmrOneReviewWork } from '../env.d';

/**
 * asmr.one 收藏/评价面板（内嵌在「在线发现」页）
 *
 * 默认进入「我的进度 → 想听」。
 * 进度 tab 按服务端分页取数（一次只拉当前页），不再为了本地排序把全部收藏翻一遍；
 * 排序只作用于当前页。「我的评价」需要按 userRating 过滤，仍会全量拉取（显式切换过去时才做）。
 *
 * 请求参数取自 asmr.one 网页端实测：
 *  filter = marked(想听) / listening(在听) / listened(听过) / replay(重听) / postponed(搁置)
 *  ⚠️ /review 带非默认 order 时部分端点会 500，因此请求默认不带 order / sort。
 */
type TabId = 'rating' | 'progress';

const TABS: { id: TabId; label: string; icon: string; desc: string }[] = [
  { id: 'progress', label: '我的进度', icon: '📖', desc: '按收听状态筛选（默认想听）' },
  { id: 'rating',   label: '我的评价', icon: '⭐', desc: '你打过分的作品' },
];

/** 5 个收听状态 → 服务端 filter 取值 */
const PROGRESS_FILTERS = [
  { value: 'marked',    label: '想听' },
  { value: 'listening', label: '在听' },
  { value: 'listened',  label: '听过' },
  { value: 'replay',    label: '重听' },
  { value: 'postponed', label: '搁置' },
] as const;

type ProgressValue = typeof PROGRESS_FILTERS[number]['value'];

/** 排序选项（本地排序；/review 的 order 参数不可靠） */
const SORTS = [
  { id: 'updated_at',    label: '标记时间' },
  { id: 'rating',        label: '评价' },
  { id: 'created_at',    label: '发布时间' },
  { id: 'comment_count', label: '评论数量' },
  { id: 'buy_count',     label: '售出数量' },
  { id: 'all_ages',      label: '全年龄新作' },
  { id: 'nsfw',          label: '18禁新作' },
] as const;

type SortId = typeof SORTS[number]['id'];

/** 「更新于 x 前」的相对时间文案 */
function formatAgo(at: number): string {
  const s = Math.max(0, Math.floor((Date.now() - at) / 1000));
  if (s < 60) return '刚刚';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

/** 本地排序：服务端 order 参数不可靠，列表只在已加载的数据内排序 */
function sortWorks(list: AsmrOneReviewWork[], sortId: SortId, sortDir: 'asc' | 'desc'): AsmrOneReviewWork[] {
  const arr = [...list];
  const ts = (v?: string) => {
    const t = Date.parse(v ?? '');
    return Number.isFinite(t) ? t : 0;
  };
  const num = (v: unknown): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const rateOf = (w: AsmrOneReviewWork) => num(w.userRating ?? w.rate_average_2dp ?? (w as any).rating);
  const reviewsOf = (w: AsmrOneReviewWork) =>
    num((w as any).review_count ?? (w as any).comment_count ?? (w as any).rate_count);
  const salesOf = (w: AsmrOneReviewWork) =>
    num((w as any).dl_count ?? (w as any).buy_count ?? (w as any).dlf_count);
  const dir = sortDir === 'asc' ? -1 : 1;

  switch (sortId) {
    case 'rating':
      arr.sort((a, b) => dir * (rateOf(b) - rateOf(a)));
      break;
    case 'created_at':
      arr.sort((a, b) => dir * (ts(b.release) - ts(a.release)));
      break;
    case 'comment_count':
      arr.sort((a, b) => dir * (reviewsOf(b) - reviewsOf(a)));
      break;
    case 'buy_count':
      arr.sort((a, b) => dir * (salesOf(b) - salesOf(a)));
      break;
    case 'all_ages':
      return arr.filter(w => w.nsfw === false).sort((a, b) => dir * (ts(b.release) - ts(a.release)));
    case 'nsfw':
      return arr.filter(w => w.nsfw === true).sort((a, b) => dir * (ts(b.release) - ts(a.release)));
    case 'updated_at':
    default:
      arr.sort((a, b) => dir * (ts(b.updated_at) - ts(a.updated_at)));
      break;
  }
  return arr;
}

/** 进度页内存缓存：切换 tab / 翻回上一页时秒开，60s 内不重复请求 */
const PROGRESS_CACHE_TTL = 60_000;
interface ProgressPageCache {
  at: number;
  works: AsmrOneReviewWork[];
  total: number;
  pageSize: number;
}
const progressPageCache = new Map<string, ProgressPageCache>();

/**
 * 「我的评价」全量缓存：大账号有数千条，从详情返回 / 切 tab 都重拉会明显变慢。
 * 10 分钟内复用；评价被修改或手动刷新时强制重拉。
 */
const RATING_CACHE_TTL = 10 * 60_000;
interface RatingCacheEntry {
  key: string;
  at: number;
  works: AsmrOneReviewWork[];
  pageSize: number;
}
let ratingCache: RatingCacheEntry | null = null;

/** 面板视图状态：进入作品详情会卸载本组件，返回时用这份快照恢复到上次的 tab / 筛选 / 页码 / 滚动位置 */
const savedView = {
  tab: 'progress' as TabId,
  progressFilter: 'marked' as ProgressValue,
  sortId: 'updated_at' as SortId,
  sortDir: 'desc' as 'asc' | 'desc',
  page: 1,
  scrollTop: 0,
};

export default function FavouritesPanel() {
  const [tab, setTab] = useState<TabId>(savedView.tab);
  const [progressFilter, setProgressFilter] = useState<ProgressValue>(savedView.progressFilter);
  const [sortId, setSortId] = useState<SortId>(savedView.sortId);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(savedView.sortDir);

  // 进度 tab：当前页数据（服务端分页）
  const [progressWorks, setProgressWorks] = useState<AsmrOneReviewWork[]>([]);
  // 评价 tab：全量数据（需要按 userRating 过滤，无法按页过滤）
  const [ratingWorks, setRatingWorks] = useState<AsmrOneReviewWork[] | null>(null);
  const ratingLoaded = useRef(false);

  const [page, setPage] = useState(savedView.page);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cacheAt, setCacheAt] = useState<number | null>(null);
  /** 请求序号：切 tab / 翻页时丢弃过期响应 */
  const requestSeq = useRef(0);
  /** 滚动容器：返回详情时按快照恢复位置 */
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const auth = useDiscoverStore(s => s.auth);
  const refreshAuth = useDiscoverStore(s => s.refreshAuth);
  const preferredEndpoint = useDiscoverStore(s => s.preferredEndpoint);
  const loadWorkDetails = useDiscoverStore(s => s.loadWorkDetails);

  const user = auth?.username ?? 'anon';

  /** 进度 tab：只拉当前页（不再全量翻页） */
  const fetchProgressPage = useCallback(async (filter: ProgressValue, pageNo: number, force = false) => {
    const api = window.electronAPI;
    if (!api) {
      setError('预加载脚本未就绪');
      return;
    }
    const key = `${user}|${filter}|${pageNo}`;
    if (!force) {
      const cached = progressPageCache.get(key);
      if (cached && Date.now() - cached.at < PROGRESS_CACHE_TTL) {
        setProgressWorks(cached.works);
        setPageSize(cached.pageSize);
        setTotalCount(cached.total);
        setCacheAt(cached.at);
        setLoading(false);
        setError(null);
        return;
      }
    }

    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.asmrOne.getMyWorks({ filter, page: pageNo, preferredEndpoint });
      if (seq !== requestSeq.current) return;
      if (!res.ok || !res.data) {
        setError(res.ok ? '加载失败' : (res.error ?? '加载失败'));
        setProgressWorks([]);
        return;
      }
      const size = res.data.pagination?.pageSize || 20;
      const total = res.data.pagination?.totalCount ?? (res.data.works?.length ?? 0);
      const works = res.data.works ?? [];
      // 数据变少时（例如取消了收藏）最后一页可能已不存在：回退到有效页
      const maxPage = Math.max(1, Math.ceil(total / size));
      if (pageNo > maxPage) {
        setPage(maxPage);
        return;
      }
      progressPageCache.set(key, { at: Date.now(), works, total, pageSize: size });
      setProgressWorks(works);
      setPageSize(size);
      setTotalCount(total);
      setCacheAt(Date.now());
    } catch (e: any) {
      if (seq === requestSeq.current) setError(e?.message ?? '网络错误');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [preferredEndpoint, user]);

  /**
   * 评价 tab：需要全量后才能准确分页（客户端按 userRating 过滤）。
   * 只有显式切到「我的评价」才执行；并发降到 4，避免触发限流。
   */
  const fetchRatingAll = useCallback(async (force = false) => {
    const api = window.electronAPI;
    if (!api) {
      setError('预加载脚本未就绪');
      return;
    }
    const cacheKey = `${user}|${preferredEndpoint ?? ''}`;
    if (!force) {
      if (ratingLoaded.current) return;
      if (ratingCache && ratingCache.key === cacheKey && Date.now() - ratingCache.at < RATING_CACHE_TTL) {
        setRatingWorks(ratingCache.works);
        setPageSize(ratingCache.pageSize);
        setCacheAt(ratingCache.at);
        setError(null);
        setLoading(false);
        ratingLoaded.current = true;
        return;
      }
    }

    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const first = await api.asmrOne.getMyWorks({ filter: 'all', page: 1, pageSize: 100, preferredEndpoint });
      if (seq !== requestSeq.current) return;
      if (!first.ok || !first.data) {
        setError(first.ok ? '加载失败' : (first.error ?? '加载失败'));
        setRatingWorks([]);
        return;
      }

      const size = first.data.pagination?.pageSize || 20;
      const total = first.data.pagination?.totalCount ?? 0;
      // pageSize=100 时 2500 条只需 25 页；上限 300 页（3 万条）防止异常数据
      const pages = Math.max(1, Math.min(300, Math.ceil(total / size)));
      // 只保留打过分的作品：大账号全量返回后不必把几千条无评分记录留在内存里
      const isRated = (w: AsmrOneReviewWork) => Number(w.userRating ?? 0) > 0;
      let all = (first.data.works ?? []).filter(isRated);
      setPageSize(size);
      setRatingWorks([...all]);
      setCacheAt(Date.now());
      setLoading(false);

      const CONCURRENCY = 4;
      for (let start = 2; start <= pages; start += CONCURRENCY) {
        const batch: number[] = [];
        for (let p = start; p < start + CONCURRENCY && p <= pages; p++) batch.push(p);
        const results = await Promise.all(
          batch.map(p => api.asmrOne.getMyWorks({ filter: 'all', page: p, pageSize: 100, preferredEndpoint }).catch(() => null))
        );
        if (seq !== requestSeq.current) return;
        for (const r of results) {
          if (r && r.ok && r.data) all = all.concat((r.data.works ?? []).filter(isRated));
        }
        setRatingWorks([...all]);
      }
      ratingLoaded.current = true;
      ratingCache = { key: cacheKey, at: Date.now(), works: all, pageSize: size };
    } catch (e: any) {
      if (seq === requestSeq.current) setError(e?.message ?? '网络错误');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [preferredEndpoint, user]);

  // 记住视图状态：进入作品详情会卸载面板，返回时从这里恢复
  useEffect(() => {
    savedView.tab = tab;
    savedView.progressFilter = progressFilter;
    savedView.sortId = sortId;
    savedView.sortDir = sortDir;
    savedView.page = page;
  }, [tab, progressFilter, sortId, sortDir, page]);

  // 从作品详情返回：等列表数据渲染完成后再恢复滚动位置（加载骨架时高度不足会被夹到 0）
  const loadedCount = tab === 'rating' ? (ratingWorks?.length ?? 0) : progressWorks.length;
  useEffect(() => {
    if (loading) return;
    const el = scrollRef.current;
    if (!el) return;
    const top = savedView.scrollTop;
    if (top <= 0) return;
    const id = requestAnimationFrame(() => {
      if (el.isConnected) el.scrollTop = top;
    });
    return () => cancelAnimationFrame(id);
  }, [loading, tab, progressFilter, page, sortId, sortDir, loadedCount]);

  // 进入「我的收藏」时刷新一次账号状态，避免 bootstrap 之后登录而面板仍显示未登录
  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  // 登出 / 未登录：清空本地状态与缓存
  useEffect(() => {
    if (auth?.token) return;
    progressPageCache.clear();
    ratingCache = null;
    ratingLoaded.current = false;
    setProgressWorks([]);
    setRatingWorks(null);
    setPage(1);
    setTotalCount(0);
    setCacheAt(null);
    setError(null);
    setLoading(false);
  }, [auth?.token]);

  // tab / 状态 / 页码变化时取数
  useEffect(() => {
    if (!auth?.token) return;
    if (tab === 'progress') void fetchProgressPage(progressFilter, page);
    else void fetchRatingAll();
  }, [auth?.token, tab, progressFilter, page, fetchProgressPage, fetchRatingAll]);

  // 详情页写回评价 / 进度后，列表缓存失效：清内存缓存并重拉当前视图
  useEffect(() => {
    if (!auth?.token) return;
    return onReviewListInvalidated(() => {
      progressPageCache.clear();
      ratingCache = null;
      ratingLoaded.current = false;
      if (tab === 'progress') void fetchProgressPage(progressFilter, page, true);
      else void fetchRatingAll(true);
    });
  }, [auth?.token, tab, progressFilter, page, fetchProgressPage, fetchRatingAll]);

  /** 手动刷新：无视缓存重拉当前视图 */
  const handleRefresh = () => {
    progressPageCache.clear();
    ratingCache = null;
    ratingLoaded.current = false;
    if (tab === 'progress') void fetchProgressPage(progressFilter, page, true);
    else void fetchRatingAll(true);
  };

  const ratingFiltered = useMemo(
    () => (ratingWorks ?? []).filter(w => (w.userRating ?? 0) > 0),
    [ratingWorks]
  );

  const displayWorks = useMemo(() => {
    const list = tab === 'rating' ? ratingFiltered : progressWorks;
    return sortWorks(list, sortId, sortDir);
  }, [tab, ratingFiltered, progressWorks, sortId, sortDir]);

  const totalPages = tab === 'rating'
    ? Math.max(1, Math.ceil(displayWorks.length / pageSize))
    : Math.max(1, Math.ceil(totalCount / pageSize));

  const pageItems = tab === 'rating'
    ? displayWorks.slice((page - 1) * pageSize, page * pageSize)
    : displayWorks;

  /** 主动切换视图时放弃旧的滚动位置，回到列表顶部 */
  const resetScroll = () => {
    savedView.scrollTop = 0;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const goPage = (next: number) => {
    resetScroll();
    setPage(Math.max(1, Math.min(totalPages, next)));
  };

  const handleTab = (t: TabId) => { resetScroll(); setTab(t); setPage(1); };
  const handleProgressFilter = (f: ProgressValue) => { resetScroll(); setProgressFilter(f); setPage(1); };
  const handleSort = (s: SortId) => { resetScroll(); setSortId(s); if (tab === 'rating') setPage(1); };
  const handleSortDir = () => {
    resetScroll();
    setSortDir(d => (d === 'desc' ? 'asc' : 'desc'));
    if (tab === 'rating') setPage(1);
  };

  const handleOpenWork = (work: AsmrOneReviewWork) => {
    loadWorkDetails(work);
  };

  // ============ 未登录提示 ============
  if (!auth?.token) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="m3-surface p-8 text-center max-w-md space-y-4">
          <div className="text-5xl">🔒</div>
          <h2 className="text-lg font-semibold text-on-surface">需要登录 asmr.one</h2>
          <p className="text-sm text-on-surface-variant">
            请前往 设置 → 在线账号 登录后，才能查看您的评价和收听进度。
          </p>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('navigate:settings'))}
            className="px-4 py-2 rounded-full bg-primary text-on-primary text-sm font-medium hover:brightness-105 transition-colors"
          >
            去设置 →
          </button>
        </div>
      </div>
    );
  }

  const filterLabel = PROGRESS_FILTERS.find(f => f.value === progressFilter)?.label ?? '';
  const summary = tab === 'rating'
    ? `共 ${ratingFiltered.length.toLocaleString()} 件评价`
    : `「${filterLabel}」共 ${totalCount.toLocaleString()} 条`;

  const noData = tab === 'progress' ? progressWorks.length === 0 : ratingFiltered.length === 0;

  // ============ 首次加载 / 错误 ============
  if (error && noData) {
    return (
      <div className="space-y-4">
        <PanelHeader auth={user} summary={summary} cacheAt={cacheAt} refreshing={loading} onRefresh={handleRefresh} />
        <PanelToolbar
          tab={tab} onTab={handleTab}
          progressFilter={progressFilter} onProgressFilter={handleProgressFilter}
          sortId={sortId} onSort={handleSort}
          sortDir={sortDir} onToggleSortDir={handleSortDir}
        />
        <div className="flex items-center justify-center min-h-[300px]">
          <div className="m3-surface p-6 text-center space-y-3">
            <div className="text-3xl">⚠️</div>
            <p className="text-error font-medium">{error}</p>
            <button
              onClick={handleRefresh}
              className="px-4 py-2 rounded-full bg-primary text-on-primary text-sm font-medium"
            >
              重试
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (loading && noData) {
    return (
      <div className="space-y-4">
        <PanelToolbar
          tab={tab} onTab={handleTab}
          progressFilter={progressFilter} onProgressFilter={handleProgressFilter}
          sortId={sortId} onSort={handleSort}
          sortDir={sortDir} onToggleSortDir={handleSortDir}
        />
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="space-y-3 animate-pulse">
              <div className="aspect-square rounded-lg bg-surface-container" />
              <div className="h-3 w-3/4 bg-surface-container rounded-sm" />
              <div className="h-2 w-1/2 bg-surface-container rounded-sm" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const emptyText = tab === 'rating'
    ? '还没有评价过的作品\n在作品详情页给喜欢的作品打星吧'
    : `没有处于「${filterLabel}」状态的作品`;

  return (
    <div
      ref={scrollRef}
      onScroll={(e) => { savedView.scrollTop = e.currentTarget.scrollTop; }}
      className="h-full overflow-y-auto pb-2"
    >
      <div className="space-y-4">
        <PanelHeader
          auth={user} summary={summary}
          cacheAt={cacheAt} refreshing={loading} onRefresh={handleRefresh}
        />

        <PanelToolbar
          tab={tab} onTab={handleTab}
          progressFilter={progressFilter} onProgressFilter={handleProgressFilter}
          sortId={sortId} onSort={handleSort}
          sortDir={sortDir} onToggleSortDir={handleSortDir}
        />

        {error && !noData && (
          <p className="text-xs text-error">刷新失败：{error}（当前显示的是上次加载的数据）</p>
        )}

        {pageItems.length === 0 ? (
          <div className="flex items-center justify-center min-h-[260px]">
            <div className="text-center space-y-2 text-on-surface-variant">
              <div className="text-4xl">{tab === 'rating' ? '⭐' : '📖'}</div>
              {emptyText.split('\n').map((line, i) => <p key={i}>{line}</p>)}
            </div>
          </div>
        ) : tab === 'rating' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {pageItems.map(w => (
              <div key={w.id}>
                <WorkCard work={w as any} onClick={() => handleOpenWork(w)} />
                {w.userRating ? (
                  <div
                    className="mt-2 flex items-center gap-0.5 text-xs"
                    title={`我的评分：${w.userRating} 星`}
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <span
                        key={n}
                        className={n <= Math.round(w.userRating ?? 0) ? 'text-warning' : 'text-outline-variant/40'}
                      >
                        ★
                      </span>
                    ))}
                    <span className="ml-1 text-on-surface-variant">{w.userRating}</span>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {pageItems.map(w => {
              const state = progressLabel(w.progress);
              return (
                <div key={w.id}>
                  <WorkCard work={w as any} onClick={() => handleOpenWork(w)} />
                  {state && (
                    <div className="mt-2 flex items-center gap-1 text-xs text-on-surface-variant">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />
                      {state}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* 分页：进度 tab 由服务端分页，评价 tab 在本地分页 */}
        <div className="flex items-center justify-center gap-3 pt-1">
          <button
            onClick={() => goPage(page - 1)}
            disabled={page <= 1 || loading}
            className="px-3 py-1.5 rounded-lg bg-surface-container text-sm text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            上一页
          </button>
          <span className="text-xs text-on-surface-variant tabular-nums">
            第 {page} / {totalPages} 页 · 共 {(tab === 'rating' ? ratingFiltered.length : totalCount).toLocaleString()} 件
            {loading ? ' · 加载中…' : ''}
          </span>
          <button
            onClick={() => goPage(page + 1)}
            disabled={page >= totalPages || loading}
            className="px-3 py-1.5 rounded-lg bg-surface-container text-sm text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            下一页
          </button>
        </div>
        {tab === 'progress' && sortId !== 'updated_at' && (
          <p className="text-center text-[11px] text-on-surface-variant/70">排序仅作用于当前页</p>
        )}
      </div>
    </div>
  );
}

// ============ 子组件 ============

function PanelHeader({ auth, summary, cacheAt, refreshing, onRefresh }: {
  auth: string;
  summary: string;
  cacheAt: number | null;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-sm font-medium text-on-surface-variant">
        asmr.one 账号：<span className="text-on-surface">{auth}</span>
      </h2>
      <div className="flex items-center gap-3">
        <span className="text-xs text-on-surface-variant">{summary}</span>
        {cacheAt && (
          <span className="text-xs text-on-surface-variant/70">更新于 {formatAgo(cacheAt)}</span>
        )}
        <button
          onClick={onRefresh}
          disabled={refreshing}
          title="无视缓存，重新拉取当前列表"
          className="px-2.5 py-1 rounded-lg bg-surface-container text-xs text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-1"
        >
          <span className={refreshing ? 'animate-spin inline-block' : ''}>⟳</span>
          {refreshing ? '刷新中…' : '刷新'}
        </button>
      </div>
    </div>
  );
}

/**
 * 工具栏：左侧 [我的进度 | 我的评价] + 进度状态筛选，右侧「排序」下拉
 */
function PanelToolbar({
  tab, onTab, progressFilter, onProgressFilter, sortId, onSort, sortDir, onToggleSortDir,
}: {
  tab: TabId;
  onTab: (t: TabId) => void;
  progressFilter: ProgressValue;
  onProgressFilter: (f: ProgressValue) => void;
  sortId: SortId;
  onSort: (s: SortId) => void;
  sortDir: 'asc' | 'desc';
  onToggleSortDir: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 space-y-2">
        {/* tabs */}
        <div className="flex items-center gap-2 flex-wrap">
          {TABS.map(t => (
            <button
              key={t.id}
              onClick={() => onTab(t.id)}
              title={t.desc}
              className={`px-4 py-2 rounded-full text-sm flex items-center gap-2 transition-colors ${
                tab === t.id
                  ? 'bg-primary text-on-primary font-medium'
                  : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              <span>{t.icon}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* 进度状态筛选（仅「我的进度」） */}
        {tab === 'progress' && (
          <div className="flex flex-wrap gap-2">
            {PROGRESS_FILTERS.map(f => {
              const active = progressFilter === f.value;
              return (
                <button
                  key={f.value}
                  onClick={() => onProgressFilter(f.value)}
                  title={`只看「${f.label}」状态`}
                  className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
                    active
                      ? 'bg-primary-container text-on-primary-container font-medium'
                      : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 排序下拉 + 正序/倒序切换（与 tab 同一行右侧） */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <span className="text-xs text-on-surface-variant">排序</span>
        <select
          value={sortId}
          onChange={(e) => onSort(e.target.value as SortId)}
          className="bg-surface-container text-on-surface text-sm rounded-lg px-3 py-1.5 border border-outline-variant focus:border-primary focus:outline-none cursor-pointer"
        >
          {SORTS.map(s => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <button
          onClick={onToggleSortDir}
          title={sortDir === 'desc' ? '当前：倒序（点击切换为正序）' : '当前：正序（点击切换为倒序）'}
          className="px-2.5 py-1.5 rounded-lg bg-surface-container text-sm text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors flex items-center gap-1"
        >
          <span className="text-base leading-none">{sortDir === 'desc' ? '↓' : '↑'}</span>
          {sortDir === 'desc' ? '倒序' : '正序'}
        </button>
      </div>
    </div>
  );
}
