// === 在线发现 store (asmr.one) ===
// 搜索整合到 TopBar 全局搜索栏, DiscoverPage 只显示结果
import { create } from 'zustand';
import type {
  AsmrOneWorkDetails,
  AsmrOneTrackNode,
  AsmrOneEndpoint,
  AsmrOneAuth,
} from '../env.d';
import type { DlsiteOrder, DlsiteSearchItem } from '@shared/dlsiteParse';
import { jpAsmrPageOffset, type JpAsmrWork } from '@shared/jpasmr';
import { syncReviewsFromServer } from '../lib/reviewCache';
import { formatRjCode } from '../lib/format';
import {
  mergeWorks,
  normalizeSearchTerms,
  searchWithTerms,
  type SearchOneResult,
  type SearchOperator,
} from '../lib/multiSearch';

export type DiscoverMode = 'popular' | 'new' | 'favourites';
export type AsmrOrder = 'dl_count' | 'release' | 'rating' | 'price';
/** 在线发现的数据来源：asmr.one（默认）/ DLsite 站内搜索 / jp-asmr */
export type DiscoverSource = 'asmrone' | 'dlsite' | 'jpasmr';

export const ORDER_LABELS: Record<AsmrOrder, string> = {
  dl_count: '下载量',
  release: '最新发售',
  rating: '评分',
  price: '价格',
};

export const DL_SITE_ORDER_LABELS: Record<DlsiteOrder, string> = {
  trend: '人气',
  release_date: '最新发售',
  price: '价格从低到高',
};

export const DISCOVER_TABS: { id: DiscoverMode; label: string; icon: string; authRequired: boolean }[] = [
  // 热门：登录后是个性化推荐，未登录显示公开下载榜
  { id: 'popular',    label: '热门推荐', icon: '🔥', authRequired: false },
  { id: 'new',        label: '最新收录', icon: '🆕', authRequired: false },
  { id: 'favourites', label: '我的收藏', icon: '⭐', authRequired: true },
];

export const HOT_KEYWORDS = [
  '耳语', '舔耳', '角色扮演', '睡眠', 'ASMR', '耳舐め',
  '囁き', '黒歴史', '吐息', 'マッサージ', '雑談', '独り言',
];

function normalizePagination(p: any): { totalCount: number; pageSize: number; page: number } {
  return {
    totalCount: p.totalCount ?? 0,
    pageSize: p.pageSize ?? 20,
    page: p.page ?? p.currentPage ?? 1,
  };
}

interface DiscoverStore {
  // === 来源切换 ===
  source: DiscoverSource;
  setSource: (s: DiscoverSource) => void;

  // === DLsite 搜索结果（与 asmr.one 的状态互不覆盖）===
  dlsiteOrder: DlsiteOrder;
  setDlsiteOrder: (o: DlsiteOrder) => void;
  dlsiteWorks: DlsiteSearchItem[];
  dlsitePage: number;
  dlsiteHasMore: boolean;
  dlsiteLoading: boolean;
  dlsiteError: string | null;
  activeDlsiteWork: DlsiteSearchItem | null;
  openDlsiteWork: (item: DlsiteSearchItem) => void;
  closeDlsiteWork: () => void;
  _searchDlsiteNow: () => Promise<void>;

  // === jp-asmr 列表（与 asmr.one 复用 works / pagination / page 状态）===
  /** 拉取 jp-asmr 列表：keyword 为空 = 最新收录；append = 追加下一页 */
  _loadJpAsmrPage: (keyword: string, page: number, append: boolean) => Promise<void>;

  // 认证状态
  auth: AsmrOneAuth | null;
  refreshAuth: () => Promise<void>;
  /** 登录并把结果写进全局 store（TopBar / 发现页立即生效，不需要重启） */
  login: (username: string, password: string) => Promise<{ success: boolean; auth?: AsmrOneAuth; error?: string }>;
  logout: () => Promise<void>;

  // 发现模式 (热门/最新)
  mode: DiscoverMode;
  setMode: (m: DiscoverMode) => Promise<void>;

  // 搜索状态 (由 TopBar 全局搜索栏驱动)
  keyword: string;
  setKeyword: (q: string) => void;   // 立即更新 + debounced 触发
  /** 多关键词匹配逻辑：and = 全部命中；or = 任一命中 */
  searchMode: SearchOperator;
  setSearchMode: (mode: SearchOperator) => void;
  order: AsmrOrder;
  setOrder: (o: AsmrOrder) => void;   // 立即更新 + debounced 触发

  // 当前正在浏览的标签（null = 普通列表 / 搜索）
  activeTag: string | null;
  /** 按标签浏览（公开端点，无需登录）；tag 传 null 表示退出标签浏览 */
  browseTag: (tag: string | null) => Promise<void>;

  // 结果
  works: AsmrOneWorkDetails[];
  pagination: { totalCount: number; pageSize: number; page: number } | null;
  page: number;
  isLoading: boolean;
  loadError: string | null;
  bootstrapped: boolean;

  // 作品详情
  activeWork: AsmrOneWorkDetails | null;
  activeTracks: AsmrOneTrackNode[];
  activeTracksLoading: boolean;
  activeTrackError: string | null;

  // 端点配置
  endpoints: AsmrOneEndpoint[];
  preferredEndpoint: string;

  // actions
  bootstrap: () => Promise<void>;
  loadPage: (append?: boolean) => Promise<void>;
  _searchNow: () => Promise<void>;  // debounce 内部触发
  loadWorkDetails: (work: AsmrOneWorkDetails) => Promise<void>;
  /**
   * 按 RJ 号查作品（本地曲目只有 sourceId，没有 asmr.one 的数值 workId）。
   * 只做查找、不改 store 状态，调用方决定什么时候打开详情。
   */
  findWorkByRj: (rj: string) => Promise<{ ok: boolean; work?: AsmrOneWorkDetails; error?: string }>;
  closeWorkDetails: () => void;
  setPreferredEndpoint: (id: string) => void;
  initEndpoints: () => Promise<void>;
}

// debounce: 500ms 内多次 setKeyword/setOrder 只触发最后一次
let _searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
function triggerDebouncedSearch() {
  if (_searchDebounceTimer) clearTimeout(_searchDebounceTimer);
  _searchDebounceTimer = setTimeout(() => {
    void useDiscoverStore.getState()._searchNow();
  }, 500);
}

/** 单关键词单页查询：把 IPC 结果归一成多关键词搜索需要的结构 */
async function searchOneTerm(
  keyword: string,
  page: number,
  order: AsmrOrder,
  preferredEndpoint: string,
): Promise<SearchOneResult> {
  const api = window.electronAPI;
  if (!api) return { ok: false, error: '预加载脚本未就绪' };
  const res = await api.asmrOne.search({
    keyword,
    page,
    order,
    preferredEndpoint: preferredEndpoint || undefined,
  });
  return res.ok
    ? {
        ok: true,
        works: res.data.works,
        totalCount: res.data.pagination?.totalCount ?? res.data.works.length,
      }
    : { ok: false, error: res.error };
}

/** jp-asmr 每页数量（后端 limit 上限 60） */
const JPASMR_PAGE_SIZE = 24;

/** jp-asmr 单页查询：整串关键字交给后端，不做与/或拆词 */
async function searchJpAsmrPage(keyword: string, page: number) {
  const api = window.electronAPI;
  if (!api) return { ok: false as const, error: '预加载脚本未就绪' };
  const res = await api.jpasmr.search({
    keyword,
    limit: JPASMR_PAGE_SIZE,
    offset: jpAsmrPageOffset(page, JPASMR_PAGE_SIZE),
    sort: 'release',
  });
  return res.ok
    ? { ok: true as const, works: res.data.works as JpAsmrWork[], total: res.data.total }
    : { ok: false as const, error: res.error };
}

export const useDiscoverStore = create<DiscoverStore>((set, get) => ({
  auth: null,
  async refreshAuth() {
    if (!window.electronAPI) return;
    try {
      const a = await window.electronAPI.asmrOne.getAuthStatus();
      set({ auth: a });
    } catch (err) {
      console.error('[discoverStore] refreshAuth 失败:', err);
    }
  },

  async login(username, password) {
    if (!window.electronAPI) return { success: false, error: '预加载脚本未就绪' };
    const res = await window.electronAPI.asmrOne.login({ username, password });
    if (res.success && res.auth) {
      // 立刻同步到全局：TopBar 头像、发现页「热门推荐」的登录判断都读这里
      set({ auth: res.auth, loadError: null });
      // 登录后把服务端已有的评价拉进本地缓存（网页端打的分/进度也能回显）
      const endpoint = get().preferredEndpoint || undefined;
      void syncReviewsFromServer(endpoint, true).catch((err) => {
        console.warn('[discoverStore] 登录后同步评价失败:', err?.message ?? err);
      });
    }
    return res;
  },

  async logout() {
    await window.electronAPI?.asmrOne.logout();
    set({ auth: null, works: [], pagination: null, loadError: null });
  },

  // === 来源 ===
  source: 'asmrone',
  setSource: (s) => {
    if (get().source === s) return;
    // 切换来源时清掉另一侧打开的详情页，避免原生内嵌视图留在窗口上
    set({
      source: s,
      activeWork: null,
      activeTracks: [],
      activeDlsiteWork: null,
      activeTag: null,
      loadError: null,
      dlsiteError: null,
    });
    const kw = get().keyword.trim();
    if (s === 'dlsite') {
      // 空关键字也能浏览：按当前排序加载「ボイス・ASMR」全部作品
      set({ dlsiteLoading: true, dlsiteWorks: [], dlsitePage: 1, dlsiteHasMore: false });
      void get()._searchDlsiteNow();
      return;
    }
    if (s === 'jpasmr') {
      // keyword 为空时后端返回最新收录列表，与「最新」模式语义一致
      set({ page: 1, works: [], pagination: null, isLoading: true, loadError: null });
      set({ keyword: kw });
      void get()._loadJpAsmrPage(kw, 1, false);
      return;
    }
    if (kw) {
      void get()._searchNow();
    } else {
      void get().setMode(get().mode);
    }
  },

  // === DLsite 搜索 ===
  // 默认按最新发售排序
  dlsiteOrder: 'release_date',
  setDlsiteOrder: (o) => {
    if (get().dlsiteOrder === o) return;
    // 排序变化与关键字无关：浏览模式也要重新加载
    set({ dlsiteOrder: o, dlsitePage: 1, dlsiteWorks: [], dlsiteHasMore: false });
    if (get().source === 'dlsite') void get()._searchDlsiteNow();
  },
  dlsiteWorks: [],
  dlsitePage: 1,
  dlsiteHasMore: false,
  dlsiteLoading: false,
  dlsiteError: null,
  activeDlsiteWork: null,
  openDlsiteWork: (item) => set({ activeDlsiteWork: item }),
  closeDlsiteWork: () => set({ activeDlsiteWork: null }),

  async _searchDlsiteNow() {
    const { keyword, dlsiteOrder } = get();
    if (!window.electronAPI) {
      set({ dlsiteLoading: false });
      return;
    }
    set({ dlsiteLoading: true, dlsiteError: null });
    // keyword 为空 = 浏览「ボイス・ASMR」全部作品（按当前排序）
    const res = await window.electronAPI.dlsite.search({ keyword: keyword.trim(), page: 1, order: dlsiteOrder });
    if (res.ok) {
      set({
        dlsiteWorks: res.data.works,
        dlsitePage: res.data.page,
        dlsiteHasMore: res.data.hasMore,
        dlsiteLoading: false,
      });
    } else {
      set({ dlsiteLoading: false, dlsiteError: res.error });
    }
  },

  async _loadJpAsmrPage(keyword, page, append) {
    set({ isLoading: true, loadError: null });
    const res = await searchJpAsmrPage(keyword.trim(), page);
    if (res.ok) {
      const prev = append ? get().works : [];
      set({
        works: append ? mergeWorks([prev, res.works]) : res.works,
        pagination: { totalCount: res.total, pageSize: JPASMR_PAGE_SIZE, page },
        page,
        isLoading: false,
      });
    } else {
      set({ isLoading: false, loadError: res.error });
    }
  },

  mode: 'popular',
  async setMode(m) {
    const { preferredEndpoint } = get();
    set({ mode: m, page: 1, works: [], pagination: null, loadError: null, activeTag: null });

    // 我的收藏：数据由 FavouritesPanel 自行管理（走 /review），这里不请求作品列表
    if (m === 'favourites') {
      set({ isLoading: false });
      return;
    }

    if (m === 'popular') {
      // 未登录时主进程会自动回退到公开下载榜，这里不再拦截
      set({ isLoading: true });
      const res = await window.electronAPI.asmrOne.getPopular({
        page: 1, preferredEndpoint: preferredEndpoint || undefined,
      });
      if (res.ok) {
        set({
          works: res.data.works,
          pagination: normalizePagination(res.data.pagination),
          page: 1,
          isLoading: false,
        });
      } else {
        set({ isLoading: false, loadError: res.error });
      }
    } else if (m === 'new') {
      set({ isLoading: true });
      const res = await window.electronAPI.asmrOne.search({
        keyword: '', page: 1, order: 'release',
        preferredEndpoint: preferredEndpoint || undefined,
      });
      if (res.ok) {
        set({
          works: res.data.works,
          pagination: normalizePagination(res.data.pagination),
          page: 1,
          isLoading: false,
        });
      } else {
        set({ isLoading: false, loadError: res.error });
      }
    }
  },

  keyword: '',
  setKeyword: (q) => {
    // 在作品详情等子页面输入搜索词时先退回列表：否则 keyword 已更新但页面仍停在详情
    if (get().activeWork) get().closeWorkDetails();
    if (get().activeDlsiteWork) get().closeDlsiteWork();

    // DLsite：原样把整串关键字交给站内搜索（它自己处理分词 / 匹配），不做与或拆词
    if (get().source === 'dlsite') {
      const kw = q.trim();
      set({ keyword: q, dlsiteError: null, dlsiteLoading: true, activeTag: null });
      // 清空关键字 = 回到浏览列表，先清掉旧搜索结果避免闪烁
      if (!kw) set({ dlsiteWorks: [], dlsitePage: 1, dlsiteHasMore: false });
      triggerDebouncedSearch();
      return;
    }

    // jp-asmr：整串关键字交给后端；空关键字回到最新收录
    if (get().source === 'jpasmr') {
      const kw = q.trim();
      set({
        keyword: q,
        page: 1,
        pagination: kw ? get().pagination : null,
        loadError: null,
        isLoading: true,
        activeTag: null,
      });
      if (!kw) set({ works: [] });
      triggerDebouncedSearch();
      return;
    }

    const trimmed = q;
    const hasTerms = normalizeSearchTerms(trimmed).length > 0;
    // 有关键词时保留旧结果直到新结果回来（避免每个按键都清空列表闪骨架），
    // 同时立即进入加载态，防止「没有找到匹配」空态闪一下
    set({
      keyword: trimmed,
      page: 1,
      pagination: null,
      loadError: null,
      isLoading: hasTerms,
      // 输入搜索词退出标签浏览，避免「搜索框与列表来源」不一致
      activeTag: null,
    });

    if (hasTerms) {
      // 有关键词 → debounced 搜索
      triggerDebouncedSearch();
    } else {
      // 清空关键词 → 回到当前 mode 的默认列表
      const { mode } = get();
      void get().setMode(mode);
    }
  },

  searchMode: 'and',
  setSearchMode: (mode) => {
    if (get().source === 'dlsite' || get().source === 'jpasmr') return;
    if (get().searchMode === mode) return;
    const hasTerms = normalizeSearchTerms(get().keyword).length > 0;
    // 保留旧结果直到新结果回来，只立刻进入加载态
    set({ searchMode: mode, page: 1, isLoading: hasTerms });
    if (hasTerms) triggerDebouncedSearch();
  },

  // 搜索默认按发售日期（最新发售）排序；用户可在结果页手动切换到其它排序
  order: 'release',
  setOrder: (o) => {
    if (get().source === 'dlsite' || get().source === 'jpasmr') return;
    set({ order: o, page: 1, works: [], pagination: null, loadError: null });
    // 有 keyword 就搜, 没有就按 mode 加载
    if (get().keyword.trim()) {
      triggerDebouncedSearch();
    } else {
      void get().setMode(get().mode);
    }
  },

  activeTag: null,
  async browseTag(tag) {
    const name = tag?.trim() || null;
    if (!name) {
      // 退出标签浏览：回到普通列表（有搜索词则回到搜索结果）
      set({ activeTag: null, page: 1, works: [], pagination: null, loadError: null });
      if (normalizeSearchTerms(get().keyword).length > 0) void get()._searchNow();
      else void get().setMode(get().mode);
      return;
    }
    if (!window.electronAPI) return;
    set({ activeTag: name, page: 1, works: [], pagination: null, isLoading: true, loadError: null });
    const res = await window.electronAPI.asmrOne.getByTag({
      tag: name,
      page: 1,
      preferredEndpoint: get().preferredEndpoint || undefined,
    });
    // 用户可能已经切走，避免旧请求覆盖新列表
    if (get().activeTag !== name) return;
    if (res.ok) {
      set({
        works: res.data.works,
        pagination: normalizePagination(res.data.pagination),
        isLoading: false,
      });
    } else {
      set({ isLoading: false, loadError: res.error });
    }
  },

  works: [],
  pagination: null,
  page: 1,
  isLoading: false,
  loadError: null,
  bootstrapped: false,

  activeWork: null,
  activeTracks: [],
  activeTracksLoading: false,
  activeTrackError: null,

  endpoints: [],
  preferredEndpoint: '',

  setPreferredEndpoint: (id) => {
    set({ preferredEndpoint: id });
    window.electronAPI?.store.set('asmrOne.endpoint', id);
  },

  async initEndpoints() {
    if (!window.electronAPI) {
      console.warn('[discoverStore.initEndpoints] window.electronAPI not available');
      return;
    }
    try {
      const endpoints = await window.electronAPI.asmrOne.getEndpoints();
      console.log('[discoverStore.initEndpoints] got', endpoints.length, 'endpoints:', endpoints);
      const saved = await window.electronAPI.store.get<string>('asmrOne.endpoint');
      set({ endpoints, preferredEndpoint: saved || 'main' });
    } catch (err) {
      console.error('[discoverStore.initEndpoints] FAILED:', err);
    }
  },

  // 实际执行搜索 (debounce 后触发)
  async _searchNow() {
    if (get().source === 'dlsite') {
      await get()._searchDlsiteNow();
      return;
    }
    if (get().source === 'jpasmr') {
      await get()._loadJpAsmrPage(get().keyword, 1, false);
      return;
    }
    const { keyword, order, preferredEndpoint, searchMode } = get();
    const terms = normalizeSearchTerms(keyword);
    if (terms.length === 0) { set({ isLoading: false }); return; }
    if (!window.electronAPI) return;

    set({ isLoading: true, loadError: null });
    const result = await searchWithTerms({
      terms,
      operator: searchMode,
      page: 1,
      searchOne: (term, page) => searchOneTerm(term, page, order, preferredEndpoint),
    });
    if (result.ok) {
      set({
        works: result.works,
        pagination: normalizePagination({ totalCount: result.totalCount, pageSize: 20, page: 1 }),
        page: 1,
        isLoading: false,
      });
    } else {
      set({ isLoading: false, loadError: result.error ?? '搜索失败' });
    }
  },

  // === bootstrap: 首次加载 ===
  async bootstrap() {
    const { bootstrapped, preferredEndpoint } = get();
    if (bootstrapped) return;
    if (!window.electronAPI) return;

    set({ bootstrapped: true, isLoading: true, loadError: null });

    const auth = await window.electronAPI.asmrOne.getAuthStatus();
    set({ auth });

    // 无论是否登录都先展示「热门推荐」：登录 → 个性化；未登录 → 主进程回退公开下载榜
    set({ mode: 'popular' });
    const res = await window.electronAPI.asmrOne.getPopular({
      page: 1, preferredEndpoint: preferredEndpoint || undefined,
    });
    if (res.ok) {
      set({
        works: res.data.works,
        pagination: normalizePagination(res.data.pagination),
        isLoading: false,
      });
    } else {
      set({ isLoading: false, loadError: res.error });
    }
  },

  // === 加载下一页 / 刷新 ===
  async loadPage(append = false) {
    if (get().source === 'jpasmr') {
      const targetPage = append ? get().page + 1 : 1;
      await get()._loadJpAsmrPage(get().keyword, targetPage, append);
      return;
    }
    if (get().source === 'dlsite') {
      if (!window.electronAPI) return;
      const targetPage = append ? get().dlsitePage + 1 : 1;
      set({ dlsiteLoading: true, dlsiteError: null });
      const res = await window.electronAPI.dlsite.search({
        keyword: get().keyword.trim(),
        page: targetPage,
        order: get().dlsiteOrder,
      });
      if (res.ok) {
        const prev = append ? get().dlsiteWorks : [];
        const seen = new Set(prev.map((w) => w.code));
        const merged = [...prev, ...res.data.works.filter((w) => !seen.has(w.code))];
        set({
          dlsiteWorks: merged,
          dlsitePage: res.data.page,
          dlsiteHasMore: res.data.hasMore,
          dlsiteLoading: false,
        });
      } else {
        set({ dlsiteLoading: false, dlsiteError: res.error });
      }
      return;
    }

    const { mode, page, works, preferredEndpoint, keyword, order, searchMode, activeTag } = get();
    if (!window.electronAPI) return;
    const terms = normalizeSearchTerms(keyword);

    // 标签浏览翻页：/works?tag= 分页
    if (activeTag) {
      const targetPage = append ? page + 1 : 1;
      set({ isLoading: true, loadError: null });
      const res = await window.electronAPI.asmrOne.getByTag({
        tag: activeTag,
        page: targetPage,
        preferredEndpoint: preferredEndpoint || undefined,
      });
      if (get().activeTag !== activeTag) return; // 期间已切走
      if (res.ok) {
        set({
          works: append ? mergeWorks([works, res.data.works]) : res.data.works,
          pagination: normalizePagination(res.data.pagination),
          page: targetPage,
          isLoading: false,
        });
      } else {
        set({ isLoading: false, loadError: res.error });
      }
      return;
    }

    if (mode === 'favourites' && terms.length === 0) return; // 收藏面板自带分页

    set({ isLoading: true, loadError: null });
    const targetPage = append ? page + 1 : 1;

    // 有 keyword → 多关键词搜索翻页（与/或）
    if (terms.length > 0) {
      const result = await searchWithTerms({
        terms,
        operator: searchMode,
        page: targetPage,
        searchOne: (term, p) => searchOneTerm(term, p, order, preferredEndpoint),
      });
      if (result.ok) {
        set({
          works: append ? mergeWorks([works, result.works]) : result.works,
          pagination: normalizePagination({ totalCount: result.totalCount, pageSize: 20, page: targetPage }),
          page: targetPage,
          isLoading: false,
        });
      } else {
        set({ isLoading: false, loadError: result.error ?? '搜索失败' });
      }
      return;
    }

    let result: any;

    if (mode === 'popular') {
      // 未登录时主进程自动回退到公开下载榜
      result = await window.electronAPI.asmrOne.getPopular({
        page: targetPage, preferredEndpoint: preferredEndpoint || undefined,
      });
    } else {
      // mode === 'new'
      result = await window.electronAPI.asmrOne.search({
        keyword: '', page: targetPage, order: 'release',
        preferredEndpoint: preferredEndpoint || undefined,
      });
    }

    if (result.ok) {
      const newWorks = append ? [...works, ...result.data.works] : result.data.works;
      set({
        works: newWorks,
        pagination: normalizePagination(result.data.pagination),
        page: targetPage,
        isLoading: false,
      });
    } else {
      set({ isLoading: false, loadError: result.error });
    }
  },

  async loadWorkDetails(work) {
    const { preferredEndpoint } = get();
    set({ activeWork: work, activeTracks: [], activeTracksLoading: true, activeTrackError: null });
    if (!window.electronAPI) return;

    // jp-asmr：作品摘要里已经带着详情所需字段，只需要按 RJ 号拉曲目树
    if (get().source === 'jpasmr') {
      const res = await window.electronAPI.jpasmr.getTracks({ rj: work.source_id });
      if (get().activeWork?.id !== work.id) return; // 期间已切到别的作品
      if (res.ok) {
        set({ activeTracks: res.data.tree, activeTracksLoading: false });
      } else {
        set({ activeTracksLoading: false, activeTrackError: res.error });
      }
      return;
    }
    const endpoint = preferredEndpoint || undefined;

    // 曲目树与作品详情并行拉：列表卡片只有摘要，description / release / rating 等字段只有详情接口才有
    const tracksPromise = window.electronAPI.asmrOne.getTracks({
      workId: String(work.id),
      preferredEndpoint: endpoint,
    });
    const detailsPromise = window.electronAPI.asmrOne
      .getWork({ workId: String(work.id), preferredEndpoint: endpoint })
      .catch(() => null);

    const [tracksRes, detailsRes] = await Promise.all([tracksPromise, detailsPromise]);

    if (tracksRes.ok) {
      set({ activeTracks: tracksRes.data.tree, activeTracksLoading: false });
    } else {
      set({ activeTracksLoading: false, activeTrackError: tracksRes.error });
    }

    // 详情成功就用详情覆盖（列表卡片的字段保留作为兜底）
    if (detailsRes && detailsRes.ok && detailsRes.data) {
      const details = detailsRes.data;
      set((state) => ({
        activeWork: state.activeWork && state.activeWork.id === details.id
          ? { ...state.activeWork, ...details }
          : state.activeWork,
      }));
    }
  },

  async findWorkByRj(rj) {
    const api = window.electronAPI;
    const code = formatRjCode(rj);
    if (!api) return { ok: false, error: '预加载脚本未就绪' };
    if (!code) return { ok: false, error: '缺少 RJ 号' };

    try {
      const res = await api.asmrOne.search({
        keyword: code,
        page: 1,
        order: 'dl_count',
        preferredEndpoint: get().preferredEndpoint || undefined,
      });
      if (!res.ok) return { ok: false, error: res.error || '搜索失败' };

      // 搜索结果可能混入同前缀的其它作品，优先取 source_id 完全匹配的那条
      const upper = code.toUpperCase();
      const match = res.data.works.find((w) => (w.source_id ?? '').toUpperCase() === upper)
        ?? res.data.works[0];
      if (!match) return { ok: false, error: `asmr.one 上没有找到 ${code}` };
      return { ok: true, work: match };
    } catch (err: any) {
      return { ok: false, error: err?.message ?? String(err) };
    }
  },

  closeWorkDetails: () => {
    set({ activeWork: null, activeTracks: [], activeTrackError: null });
  },
}));
