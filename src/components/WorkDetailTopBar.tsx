// 作品详情页的第二行工具栏（返回 + RJ + 标题）
// 放在 App 布局里（TopBar 与 <main> 之间），不参与页面滚动，
// 这样无论详情页滚到多深都能直接返回，也不会出现和顶部栏之间的缝隙。

import { useDiscoverStore } from '../stores/discoverStore';
import { formatRjCode } from '../lib/format';

export default function WorkDetailTopBar() {
  const work = useDiscoverStore((s) => s.activeWork);
  const dlsiteWork = useDiscoverStore((s) => s.activeDlsiteWork);
  const closeWorkDetails = useDiscoverStore((s) => s.closeWorkDetails);
  const closeDlsiteWork = useDiscoverStore((s) => s.closeDlsiteWork);

  if (!work && !dlsiteWork) return null;

  // 只展示 DLsite 详情时用 DLsite 条目；否则用 asmr.one 详情
  const dlsite = !work ? dlsiteWork : null;
  const isDlsite = !!dlsite;
  const rjCode = dlsite ? dlsite.code : (work ? formatRjCode(work.source_id) : '');
  const title = dlsite ? dlsite.title : (work?.title ?? '');

  return (
    <div className="h-12 flex-shrink-0 flex items-center gap-3 px-6 bg-surface-container-low border-b border-outline-variant/30">
      <button
        onClick={isDlsite ? closeDlsiteWork : closeWorkDetails}
        className="flex items-center gap-2 text-sm text-on-surface-variant hover:text-primary transition-colors group flex-shrink-0"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="group-hover:-translate-x-0.5 transition-transform"
        >
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        {isDlsite ? '返回 DLsite 列表' : '返回推荐列表'}
      </button>

      {isDlsite && (
        <span className="hidden sm:inline text-[10px] px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant flex-shrink-0">
          DLsite
        </span>
      )}

      {rjCode && (
        <span className="hidden sm:inline text-[11px] font-mono text-on-surface-variant/60 flex-shrink-0">
          {rjCode}
        </span>
      )}

      <span className="hidden md:block flex-1 min-w-0 truncate text-xs text-on-surface-variant/60" title={title}>
        {title}
      </span>

      {isDlsite && dlsite && (
        <button
          onClick={() => window.electronAPI?.shell.openExternal(dlsite.url)}
          className="ml-auto flex-shrink-0 px-2 py-1 rounded text-[11px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
        >
          在浏览器打开 ↗
        </button>
      )}
    </div>
  );
}
