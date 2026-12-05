// 顶部更新提示条：展示版本 / 下载进度 / 更新内容，并提供「立即重启更新」。
import { useState } from 'react';
import { updateSummary, useUpdateStore } from '../stores/updateStore';
import ReleaseNotes from './ReleaseNotes';

export default function UpdateBar() {
  const status = useUpdateStore((s) => s.status);
  const dismissed = useUpdateStore((s) => s.dismissed);
  const install = useUpdateStore((s) => s.install);
  const dismiss = useUpdateStore((s) => s.dismiss);
  const [expanded, setExpanded] = useState(false);

  const visible = !dismissed && (
    status.state === 'available' ||
    status.state === 'downloading' ||
    status.state === 'downloaded'
  );
  if (!visible) return null;

  const notes = (status.releaseNotes ?? '').trim();
  const percent = Math.max(0, Math.min(100, status.percent ?? 0));
  const finished = status.state === 'downloaded';

  return (
    <div className="flex-shrink-0 border-b border-primary/25 bg-gradient-to-r from-primary-container/85 via-primary-container/55 to-surface-container/70">
      <div className="flex items-center gap-3 px-6 py-2.5">
        <div className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-primary text-on-primary shadow-md">
          <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 19V5" />
            <path d="m5 12 7-7 7 7" />
          </svg>
          {finished && <span className="absolute inset-0 animate-ping rounded-full bg-primary/40" />}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-semibold text-on-primary-container">{updateSummary(status)}</span>
            {status.state === 'downloading' && (
              <span className="text-[11px] tabular-nums text-on-primary-container/75">{percent}%</span>
            )}
          </div>

          {status.state === 'downloading' ? (
            <div className="mt-1.5 h-1 w-full max-w-md overflow-hidden rounded-full bg-on-primary-container/10">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>
          ) : (
            <p className="mt-0.5 text-[11px] text-on-primary-container/75">
              {finished ? '更新已下载完成，重启应用即可生效' : '正在后台下载，完成后可一键安装'}
            </p>
          )}
        </div>

        {notes && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="flex flex-shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-on-primary-container/90 transition-colors hover:bg-on-primary-container/10"
          >
            {expanded ? '收起更新内容' : '查看更新内容'}
            <svg
              className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
              viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        )}

        {finished && (
          <button
            onClick={() => { void install(); }}
            className="group relative flex-shrink-0 overflow-hidden rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-on-primary shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:brightness-110 active:translate-y-0 active:scale-95"
          >
            <span className="flex items-center gap-1.5">
              <svg
                className="h-3.5 w-3.5 transition-transform duration-500 group-hover:rotate-180"
                viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
              立即重启更新
            </span>
            <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
          </button>
        )}

        <button
          onClick={dismiss}
          title="稍后再说"
          className="flex-shrink-0 rounded-full p-1.5 text-on-primary-container/60 transition-colors hover:bg-on-primary-container/10 hover:text-on-primary-container"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      {expanded && notes && (
        <div className="px-6 pb-3">
          <div className="max-h-44 overflow-y-auto rounded-xl border border-outline-variant/50 bg-surface/85 p-3 shadow-inner">
            <ReleaseNotes text={notes} />
          </div>
        </div>
      )}
    </div>
  );
}
