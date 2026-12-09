// 发现页面 — 搜索整合到 TopBar 全局搜索栏
// 有关键词 → 显示搜索结果 + 排序 tabs
// 无关键词 → 按 mode (热门/最新) 显示
import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  useDiscoverStore, ORDER_LABELS, DISCOVER_TABS, HOT_KEYWORDS, DL_SITE_ORDER_LABELS,
} from '../stores/discoverStore';
import type { DiscoverMode, DiscoverSource } from '../stores/discoverStore';
import { useReviewStore } from '../stores/reviewStore';
import { progressLabel } from '../lib/reviewCache';
import WorkDetailPage from './WorkDetailPage';
import FavouritesPanel from './FavouritesPanel';
import { isWorkIdTerm, normalizeSearchTerms } from '../lib/multiSearch';
import { activateOnKeyDown } from '../lib/a11y';
import DlsiteEmbed from '../components/DlsiteEmbed';
import { topTags } from '../lib/tags';
import type { AsmrOneWorkDetails, AsmrOneAuth } from '../env.d';
import type { AsmrOrder } from '../stores/discoverStore';
import type { DlsiteOrder, DlsiteSearchItem } from '@shared/dlsiteParse';

function formatDuration(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '--:--';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function DiscoverPage() {
  const {
    mode, setMode, auth,
    keyword, setKeyword, order, setOrder,
    searchMode, setSearchMode,
    works, pagination, page,
    isLoading, loadError, bootstrapped,
    activeWork,
    bootstrap, loadPage,
    refreshAuth,
    source, setSource,
    dlsiteOrder, setDlsiteOrder,
    dlsiteWorks, dlsitePage, dlsiteHasMore,
    dlsiteLoading, dlsiteError,
    activeDlsiteWork,
    activeTag, browseTag,
  } = useDiscoverStore();

  // === 首次挂载 ===
  useEffect(() => {
    useDiscoverStore.getState().initEndpoints();
    useDiscoverStore.getState().refreshAuth();
  }, []);

  useEffect(() => {
    const preferredEndpoint = useDiscoverStore.getState().preferredEndpoint;
    if (preferredEndpoint && !bootstrapped) {
      bootstrap();
    }
  }, [bootstrapped]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!bootstrapped) bootstrap();
    }, 800);
    return () => clearTimeout(t);
  }, []);

  // 登录后自动 refresh
  useEffect(() => {
    const handler = () => refreshAuth();
    window.addEventListener('asmrOne:authChanged', handler);
    return () => window.removeEventListener('asmrOne:authChanged', handler);
  }, []);

  const isDlsite = source === 'dlsite';
  const isJpasmr = source === 'jpasmr';
  const terms = normalizeSearchTerms(keyword);
  const hasKeyword = keyword.trim().length > 0;
  const multiTerm = terms.length > 1;
  // 多个不同 RJ 号在「与」下互斥，提前提示用户切到「或」
  const idOnlyAnd = multiTerm && searchMode === 'and' && terms.every(isWorkIdTerm);

  const handleHotKeyword = (kw: string) => {
    // 直接写 store — TopBar 会同步显示, 500ms debounced auto-search
    setKeyword(kw);
  };

  const handleOpenWork = (work: AsmrOneWorkDetails) => {
    useDiscoverStore.getState().loadWorkDetails(work);
  };

  // 进入详情后列表容器会被卸载（DiscoverPage 改为渲染 WorkDetailPage）。
  // 记住滚动位置，返回时恢复到上次浏览的位置，而不是回到顶部第一屏。
  const savedScrollTop = useRef(0);
  const attachListScroll = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const top = savedScrollTop.current;
    if (top <= 0) return;
    // 等列表内容渲染完成再恢复（返回时 works 仍在 store 里，高度通常立即足够）
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (node.isConnected) node.scrollTop = top;
      });
    });
  }, []);

  const handleLoadMore = () => loadPage(true);

  const hasMore = isDlsite
    ? dlsiteHasMore
    : (pagination ? page < (pagination.totalCount / pagination.pageSize) : false);
  const isInitialLoading = isDlsite
    ? (dlsiteLoading && dlsiteWorks.length === 0)
    : isJpasmr
      ? (isLoading && works.length === 0)
      : (isLoading && works.length === 0 && !bootstrapped);

  // === 条件路由: 有 activeWork 就进详情页 ===
  if (activeWork) {
    return <WorkDetailPage />;
  }

  // DLsite 详情：应用内内嵌作品页（原生 WebContentsView），返回栏由 WorkDetailTopBar 提供
  if (activeDlsiteWork) {
    return (
      <div className="h-full min-h-0 flex flex-col">
        <DlsiteEmbed url={activeDlsiteWork.url} />
      </div>
    );
  }

  // 动态标题
  const sectionTitle = activeTag && !isDlsite
    ? `# ${activeTag}`
    : hasKeyword
      ? `🔍 搜索: "${keyword}"`
      : (isDlsite
        ? `🛒 DLsite · ${DL_SITE_ORDER_LABELS[dlsiteOrder]}`
        : isJpasmr
          ? '🎌 jp-asmr 最新收录'
          : (mode === 'popular' ? '🔥 热门推荐' : '🆕 最新收录'));

  // 顶部固定区（服务器 / 模式 tabs / 热搜词 / 搜索排序）——不随作品列表滚动
  const toolbar = (
    <div className="flex-shrink-0 space-y-4 pb-4">
      <SourceSwitch source={source} onSelect={setSource} />

      {/* asmr.one 专有：服务器切换 + 模式 tabs（热点词在所有来源都可用） */}
      {source === 'asmrone' && (
        <>
          <EndpointQuickSwitch />
          {/* 有关键词时隐藏模式 tabs（TopBar 已显示搜索意图） */}
          {!hasKeyword && (
            <DiscoverModeTabs auth={auth} mode={mode} onSelect={setMode} />
          )}
        </>
      )}

      {/* asmr.one：从当前列表聚合高频标签，点一下按标签浏览（公开端点） */}
      {source === 'asmrone' && !hasKeyword && (
        <TagCloud
          works={works}
          activeTag={activeTag}
          onSelect={(tag) => { void browseTag(tag); }}
          onClear={() => { void browseTag(null); }}
        />
      )}

      <div className="flex flex-wrap gap-2">
        <span className="text-xs text-on-surface-variant self-center mr-1">🔥 热门:</span>
        {HOT_KEYWORDS.map(kw => (
          <button
            key={kw}
            onClick={() => handleHotKeyword(kw)}
            className={`px-3 py-1 rounded-full text-xs transition-colors ${
              hasKeyword && keyword.trim() === kw
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container'
            }`}
          >
            {kw}
          </button>
        ))}
      </div>

      {/* 搜索排序 + 多关键词匹配逻辑（DLsite 无关键字时也要能切人气 / 最新 / 低价） */}
      {(hasKeyword || isDlsite) && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1 border-b border-outline-variant">
            {/* asmr.one 支持与/或拆词；DLsite / jp-asmr 由后端自行匹配 */}
            {source === 'asmrone' && (
              <div className="flex items-center gap-1 pr-3 mr-1">
                <span className="text-xs text-on-surface-variant">匹配</span>
                {(['and', 'or'] as const).map((op) => (
                  <button
                    key={op}
                    onClick={() => setSearchMode(op)}
                    title={op === 'and' ? '所有关键词都必须命中' : '任一关键词命中即可'}
                    className={`px-2.5 py-1 rounded-full text-xs transition-colors ${
                      searchMode === op
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container'
                    }`}
                  >
                    {op === 'and' ? '与' : '或'}
                  </button>
                ))}
              </div>
            )}

            {isDlsite
              ? (Object.keys(DL_SITE_ORDER_LABELS) as DlsiteOrder[]).map((o) => {
                  const active = dlsiteOrder === o;
                  return (
                    <button
                      key={o}
                      onClick={() => setDlsiteOrder(o)}
                      className={`px-4 py-2 text-sm font-medium transition-colors relative ${
                        active ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {DL_SITE_ORDER_LABELS[o]}
                      {active && (
                        <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-t" />
                      )}
                    </button>
                  );
                })
              : isJpasmr
                ? <span className="px-4 py-2 text-sm text-on-surface-variant">按最新发售排序</span>
                : (Object.keys(ORDER_LABELS) as AsmrOrder[]).map((o) => {
                  const active = order === o;
                  return (
                    <button
                      key={o}
                      onClick={() => setOrder(o)}
                      className={`px-4 py-2 text-sm font-medium transition-colors relative ${
                        active ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {ORDER_LABELS[o]}
                      {active && (
                        <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-t" />
                      )}
                    </button>
                  );
                })}
            {hasKeyword && (
              <button
                onClick={() => setKeyword('')}
                className="ml-auto text-xs text-on-surface-variant hover:text-error px-3 py-2"
              >
                ✕ 清除搜索
              </button>
            )}
          </div>

          {isDlsite ? (
            <div className="text-xs text-on-surface-variant">
              {hasKeyword
                ? '在 DLsite「ボイス・ASMR」分类中搜索 · 关键字按整串提交'
                : 'DLsite「ボイス・ASMR」分类 · 未输入关键字时按当前排序浏览全部作品'}
            </div>
          ) : isJpasmr ? (
            <div className="text-xs text-on-surface-variant">
              在 jp-asmr 中搜索 · 关键字按整串提交（支持 RJ 号 / 作品名）
            </div>
          ) : multiTerm && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant">
              <span>
                已识别 {terms.length} 个关键词 · 用空格或逗号分隔，
                {searchMode === 'and' ? '需全部命中' : '任一命中即可'}
              </span>
              {idOnlyAnd && (
                <span className="text-error">
                  多个不同 RJ 号在「与」下不会同时命中，切换「或」可显示全部输入的作品
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // === 我的收藏：asmr.one 账号的评价 / 进度 / 标记时间（独立数据源）===
  if (source === 'asmrone' && mode === 'favourites' && !hasKeyword) {
    return (
      <div className="flex h-full flex-col">
        {/* 收藏模式只保留服务器切换 + 模式 tabs（热搜词与搜索排序不属于这里） */}
        <div className="flex-shrink-0 space-y-4 pb-4">
          <SourceSwitch source={source} onSelect={setSource} />
          <EndpointQuickSwitch />
          <DiscoverModeTabs auth={auth} mode={mode} onSelect={setMode} />
        </div>
        {/* 滚动容器由 FavouritesPanel 自己管理（需要在数据渲染完成后恢复位置）；
            外层保留 overflow 以便未登录 / 加载态在小窗口下也能滚动 */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <FavouritesPanel />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {toolbar}

      {/* 只有作品列表滚动；顶部服务器 / tabs / 热搜词固定 */}
      <div
        ref={attachListScroll}
        onScroll={(e) => { savedScrollTop.current = e.currentTarget.scrollTop; }}
        className="flex-1 min-h-0 overflow-y-auto pb-2"
      >

      {/* === 错误提示 === */}
      {(isDlsite ? dlsiteError : loadError) && (
        <div className="m3-surface p-4 border border-error text-error rounded-lg">
          <div className="flex items-center justify-between">
            <span>⚠️ {isDlsite ? dlsiteError : loadError}</span>
            <button
              onClick={() => loadPage(false)}
              className="text-xs underline hover:no-underline"
            >
              重试
            </button>
          </div>
        </div>
      )}

      {/* === 骨架屏 === */}
      {isInitialLoading && !(isDlsite ? dlsiteError : loadError) && (
        <section className="space-y-4">
          <div className="h-8 w-48 bg-surface-container rounded-sm animate-pulse" />
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="space-y-3">
                <div className="aspect-square rounded-lg bg-surface-container animate-pulse" />
                <div className="h-4 w-3/4 bg-surface-container rounded-sm animate-pulse" />
                <div className="h-3 w-1/2 bg-surface-container rounded-sm animate-pulse" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* === 作品网格 === */}
      {!isInitialLoading && (isDlsite ? dlsiteWorks.length > 0 : works.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold text-on-surface">
              {sectionTitle}
              {isDlsite ? (
                <span className="text-sm font-normal text-on-surface-variant ml-2">
                  第 {dlsitePage} 页 · {dlsiteWorks.length} 件
                </span>
              ) : pagination?.totalCount ? (
                <span className="text-sm font-normal text-on-surface-variant ml-2">
                  共 {pagination.totalCount.toLocaleString()} 件
                </span>
              ) : null}
            </h3>
            {(isDlsite ? dlsiteLoading : isLoading) && (
              <span className="text-xs text-on-surface-variant">加载中...</span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {isDlsite
              ? dlsiteWorks.map((item) => (
                  <DlsiteWorkCard
                    key={item.code}
                    item={item}
                    onClick={() => useDiscoverStore.getState().openDlsiteWork(item)}
                  />
                ))
              : works.map((w) => (
                  <WorkCard key={w.id} work={w} onClick={() => handleOpenWork(w)} showReview />
                ))}
          </div>
          {hasMore && (
            <button
              onClick={handleLoadMore}
              disabled={isDlsite ? dlsiteLoading : isLoading}
              className="w-full py-3 rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high disabled:opacity-50"
            >
              {(isDlsite ? dlsiteLoading : isLoading) ? '加载中...' : '加载更多'}
            </button>
          )}
        </section>
      )}

      {/* === 空状态 === */}
      {!isInitialLoading
        && (isDlsite ? dlsiteWorks.length === 0 && !dlsiteLoading : works.length === 0 && !isLoading)
        && !(isDlsite ? dlsiteError : loadError) && (
        <div className="m3-surface p-12 text-center max-w-md mx-auto">
          <div className="text-5xl mb-4">{hasKeyword ? '🔍' : (isDlsite ? '🛒' : isJpasmr ? '🎌' : '🎧')}</div>
          <p className="text-on-surface-variant mb-2">
            {hasKeyword
              ? `没有找到匹配 "${keyword}" 的作品`
              : isDlsite
                ? 'DLsite 暂未返回作品，可切换排序或重试'
                : isJpasmr
                  ? '输入关键字搜索 jp-asmr'
                  : '暂无内容'}
          </p>
          {hasKeyword && (
            <button
              onClick={() => setKeyword('')}
              className="mt-2 text-sm text-primary hover:underline"
            >
              清除搜索, 返回浏览
            </button>
          )}
        </div>
      )}
      </div>
    </div>
  );
}

// === 子组件 ===

function DiscoverModeTabs({ auth, mode, onSelect }: {
  auth: AsmrOneAuth | null;
  mode: DiscoverMode;
  onSelect: (m: DiscoverMode) => void;
}) {
  return (
    <div className="flex items-center gap-1 border-b border-outline-variant">
      {DISCOVER_TABS.map(tab => {
        const needsAuth = tab.authRequired && !auth?.token;
        const active = mode === tab.id;
        return (
          <button
            key={tab.id}
            onClick={() => {
              if (needsAuth) {
                window.dispatchEvent(new CustomEvent('navigate:settings'));
                return;
              }
              onSelect(tab.id);
            }}
            disabled={needsAuth}
            className={`px-4 py-2 text-sm font-medium transition-colors relative ${
              active ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'
            } ${needsAuth ? 'opacity-50 cursor-not-allowed' : ''}`}
            title={needsAuth ? '需要登录 asmr.one 账号' : ''}
          >
            {tab.icon} {tab.label}
            {needsAuth && <span className="ml-1">🔒</span>}
            {active && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-t" />
            )}
          </button>
        );
      })}
    </div>
  );
}

/** 标签云：聚合当前结果里的高频标签，点击按标签浏览 */
function TagCloud({ works, activeTag, onSelect, onClear }: {
  works: AsmrOneWorkDetails[];
  activeTag: string | null;
  onSelect: (tag: string) => void;
  onClear: () => void;
}) {
  const tags = useMemo(() => topTags(works, 18), [works]);
  if (tags.length === 0 && !activeTag) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-on-surface-variant mr-1">🏷️ 标签:</span>
      {activeTag && (
        <button
          onClick={onClear}
          className="px-3 py-1 rounded-full text-xs bg-primary text-on-primary hover:brightness-105 transition-colors"
          title="退出标签浏览"
        >
          # {activeTag} ✕
        </button>
      )}
      {tags.filter((t) => t.name !== activeTag).map((tag) => (
        <button
          key={tag.name}
          onClick={() => onSelect(tag.name)}
          title={`按「${tag.name}」浏览（当前列表中出现 ${tag.count} 次）`}
          className="px-3 py-1 rounded-full text-xs bg-surface-container text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container transition-colors"
        >
          {tag.name}
        </button>
      ))}
    </div>
  );
}

/** 在线发现的数据来源切换（asmr.one / DLsite） */
function SourceSwitch({ source, onSelect }: {
  source: DiscoverSource;
  onSelect: (s: DiscoverSource) => void;
}) {
  const options: { id: DiscoverSource; label: string; desc: string }[] = [
    { id: 'asmrone', label: 'asmr.one', desc: '推荐 / 标签 / 在线播放 / 下载' },
    { id: 'dlsite', label: 'DLsite', desc: '人气 / 最新发售 / 低价榜（ボイス・ASMR）' },
    { id: 'jpasmr', label: 'jp-asmr', desc: 'japaneseasmr.com 检索 / 在线播放' },
  ];
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-on-surface-variant mr-1">来源:</span>
      {options.map((o) => {
        const active = source === o.id;
        return (
          <button
            key={o.id}
            onClick={() => onSelect(o.id)}
            title={o.desc}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              active
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** DLsite 搜索结果卡片（点击进入应用内嵌作品页） */
function DlsiteWorkCard({ item, onClick }: { item: DlsiteSearchItem; onClick: () => void }) {
  const vas = item.vas?.join(', ') ?? '';
  // 0 円是免费作品，要显示「無料」而不是「¥0」
  const price = item.price == null ? '' : item.price === 0 ? '無料' : `¥${item.price.toLocaleString()}`;
  const volume = item.dlCount != null ? `销量 ${item.dlCount.toLocaleString()}` : '';

  return (
    <div
      role="button"
      tabIndex={0}
      className="group cursor-pointer clickable-row"
      onClick={onClick}
      onKeyDown={activateOnKeyDown(onClick)}
    >
      <div className="aspect-square rounded-lg overflow-hidden mb-3 relative bg-surface-container group-hover:scale-[1.02] transition-transform">
        {item.coverUrl ? (
          <img
            src={item.coverUrl}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary-container to-secondary-container">
            <span className="text-3xl">🛒</span>
          </div>
        )}
        <div className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/55 text-[10px] text-white">
          {item.code}
        </div>
        {item.workType && (
          <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/55 text-[10px] text-white max-w-[85%] truncate">
            {item.workType}
          </div>
        )}
      </div>
      <h4 className="text-sm font-medium text-on-surface truncate" title={item.title}>{item.title}</h4>
      <p className="text-xs text-on-surface-variant truncate" title={item.circle}>
        {item.circle || vas || '-'}
      </p>
      {(price || volume) && (
        <p className="text-[11px] text-on-surface-variant/80 mt-1 tabular-nums">
          {[price, volume].filter(Boolean).join(' · ')}
        </p>
      )}
    </div>
  );
}

function EndpointQuickSwitch() {
  const endpoints = useDiscoverStore((s) => s.endpoints);
  const preferredEndpoint = useDiscoverStore((s) => s.preferredEndpoint);
  const setPreferredEndpoint = useDiscoverStore((s) => s.setPreferredEndpoint);

  const labels = ['asmr.one', 'asmr-100', 'asmr-200', 'asmr-300'];

  if (endpoints.length === 0) return null;

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-on-surface-variant mr-1">服务器:</span>
      {endpoints.map((ep, i) => {
        const active = preferredEndpoint === ep.id || (!preferredEndpoint && i === 0);
        return (
          <button
            key={ep.id}
            onClick={() => setPreferredEndpoint(ep.id)}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              active
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
            }`}
          >
            {labels[i] ?? ep.id}
            {i === 0 && <span className="opacity-60 ml-1">主</span>}
          </button>
        );
      })}
    </div>
  );
}

export function WorkCard({
  work, onClick, showReview,
}: { work: AsmrOneWorkDetails; onClick: () => void; showReview?: boolean }) {
  const cv = work.vas?.map(v => v.name).join(', ') ?? '';
  // 已评价的作品在标题下方显示「星级 / 收听状态」，用来区分听过还是没听过
  const review = useReviewStore((s) => s.reviews[String(work.id)]);
  const hasReviewMark = !!showReview && !!review && (!!review.rating || !!review.progress);

  return (
    <div
      role="button"
      tabIndex={0}
      className="group cursor-pointer clickable-row"
      onClick={onClick}
      onKeyDown={activateOnKeyDown(onClick)}
    >
      <div className="aspect-square rounded-lg overflow-hidden mb-3 relative bg-surface-container group-hover:scale-[1.02] transition-transform">
        {work.mainCoverUrl ? (
          <img
            src={work.mainCoverUrl}
            alt={work.title}
            loading="lazy"
            className="w-full h-full object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary-container to-secondary-container">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-on-primary-container/30">
              <circle cx="12" cy="12" r="10" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </div>
        )}
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center">
          <button type="button" tabIndex={-1} aria-hidden="true" className="w-12 h-12 rounded-full bg-primary flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" className="text-on-primary">
              <path d="M8 5v14l11-7z" />
            </svg>
          </button>
        </div>
        <div className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/50 text-[10px] text-white">
          {formatDuration(work.duration)}
        </div>
      </div>
      <h4 className="text-sm font-medium text-on-surface truncate">{work.title}</h4>
      <p className="text-xs text-on-surface-variant truncate">{cv || work.circle?.name || '-'}</p>
      {hasReviewMark && (
        <p className="mt-1 flex items-center gap-1.5 text-[11px] leading-none" title="我的评价">
          {review?.rating ? (
            <span className="text-warning font-medium">★ {review.rating}</span>
          ) : null}
          {review?.progress ? (
            <span className="text-on-surface-variant">{progressLabel(review.progress)}</span>
          ) : null}
        </p>
      )}
    </div>
  );
}
