import { useEffect, useState } from 'react';
import type { OverlayLyricsPayload } from '../env.d';
import {
  OVERLAY_FONT_DEFAULT,
  OVERLAY_FONT_KEY,
  OVERLAY_FONT_MAX,
  OVERLAY_FONT_MIN,
  clampOverlayFontSize,
} from '../lib/overlayFont';

/**
 * 悬浮歌词窗页面：透明背景 + 置顶小卡片。
 * 内容由主窗口（播放页歌词面板）通过 IPC 推送，这里只负责显示。
 * 配色跟随主窗口主题（html.dark / html.light + index.css 的 CSS 变量）。
 */
export default function LyricsOverlay() {
  const [data, setData] = useState<OverlayLyricsPayload | null>(null);
  /** 歌词字号：悬浮窗可独立调整，持久化后下次打开沿用 */
  const [fontSize, setFontSize] = useState(OVERLAY_FONT_DEFAULT);

  useEffect(() => {
    let alive = true;
    void window.electronAPI?.store.get<number>(OVERLAY_FONT_KEY)
      .then((v) => { if (alive && v != null) setFontSize(clampOverlayFontSize(v)); })
      .catch(() => { /* 用默认字号 */ });
    return () => { alive = false; };
  }, []);

  const changeFontSize = (delta: number) => {
    setFontSize((prev) => {
      const next = clampOverlayFontSize(prev + delta);
      if (next !== prev) {
        void window.electronAPI?.store.set(OVERLAY_FONT_KEY, next).catch(() => { /* 写盘失败不影响本次 */ });
      }
      return next;
    });
  };

  useEffect(() => {
    let alive = true;
    const off = window.electronAPI?.onOverlayData?.((payload) => setData(payload));

    // 主动拉取最后一帧：窗口刚打开时主窗口可能已推送，但页面还没挂载监听
    const req = window.electronAPI?.overlayRequest?.();
    if (req) {
      void req.then((payload) => {
        if (alive && payload) setData(payload);
      }).catch(() => { /* 没有缓存时保持空态 */ });
    }

    return () => { alive = false; off?.(); };
  }, []);

  const theme = data?.theme ?? 'dark';

  // 与主窗口一致的深浅主题切换
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(theme);
  }, [theme]);

  // 半透明毛玻璃卡片：背景/边框/阴影按主题分别取值
  const cardStyle: React.CSSProperties = theme === 'dark'
    ? {
        background: 'color-mix(in srgb, var(--surface-container-low) 92%, transparent)',
        borderColor: 'rgba(255, 255, 255, 0.10)',
        boxShadow: '0 16px 48px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.28)',
      }
    : {
        background: 'rgba(255, 255, 255, 0.90)',
        borderColor: 'rgba(40, 28, 70, 0.10)',
        boxShadow: '0 16px 48px rgba(60, 50, 90, 0.20), 0 2px 8px rgba(60, 50, 90, 0.10)',
      };

  const activeIdx = data ? data.lines.findIndex((l) => l.active) : -1;

  return (
    <div
      className="h-full w-full p-2"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      <div
        className="h-full w-full rounded-2xl border px-4 py-3 flex flex-col gap-2 overflow-hidden"
        style={{ ...cardStyle, backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' }}
      >
        {/* 顶部：曲目信息 + 关闭 */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium text-on-surface truncate" title={data?.title}>
              {data?.title || '等待播放'}
            </p>
            {data?.subtitle && (
              <p className="text-[10px] text-on-surface-variant truncate mt-0.5">{data.subtitle}</p>
            )}
          </div>
          {/* 字号调整：只影响悬浮窗，独立于播放页的歌词字号 */}
          <div
            className="flex-shrink-0 flex items-center gap-0.5"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <button
              type="button"
              onClick={() => changeFontSize(-1)}
              disabled={fontSize <= OVERLAY_FONT_MIN}
              className="w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-35 disabled:cursor-default"
              title="减小歌词字号"
            >
              A−
            </button>
            <button
              type="button"
              onClick={() => changeFontSize(1)}
              disabled={fontSize >= OVERLAY_FONT_MAX}
              className="w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-35 disabled:cursor-default"
              title="增大歌词字号"
            >
              A+
            </button>
          </div>
          <button
            type="button"
            onClick={() => { void window.electronAPI?.overlayClose(); }}
            className="flex-shrink-0 w-6 h-6 rounded-lg flex items-center justify-center text-[11px] text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            title="关闭悬浮歌词"
          >
            ✕
          </button>
        </div>

        {/* 中部：当前行及其上下文 */}
        <div className="flex-1 min-h-0 flex flex-col justify-center gap-1">
          {data?.lines?.length ? (
            data.lines.map((l, i) => {
              const distance = activeIdx >= 0 ? Math.abs(i - activeIdx) : 2;
              return (
                <p
                  key={i}
                  className={`relative pl-2.5 truncate ${
                    l.active
                      ? 'font-bold text-primary'
                      : 'text-on-surface-variant'
                  }`}
                  style={{
                    fontSize: Math.max(10, l.active ? fontSize : fontSize - 4),
                    lineHeight: 1.4,
                    opacity: l.active ? 1 : distance === 1 ? 0.7 : 0.45,
                    filter: l.active ? undefined : `blur(${distance === 1 ? 0.5 : 1}px)`,
                  }}
                  title={l.text}
                >
                  {l.active && (
                    <span
                      aria-hidden
                      className="absolute left-0 top-[3px] bottom-[3px] w-[2px] rounded-full"
                      style={{ background: 'var(--primary)' }}
                    />
                  )}
                  {l.text}
                </p>
              );
            })
          ) : (
            <p className="text-on-surface-variant" style={{ fontSize: Math.max(10, fontSize - 4) }}>
              {data ? '当前作品暂无同步字幕' : '等待播放…'}
            </p>
          )}
        </div>

        {/* 底部：播放状态 */}
        {data && (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ background: data.playing ? 'var(--primary)' : 'var(--on-surface-variant)' }}
            />
            <span className="text-[10px] text-on-surface-variant">
              {data.playing ? '正在播放' : '已暂停'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
