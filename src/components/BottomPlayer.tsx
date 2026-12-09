import { useEffect, useRef, useState } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useNowPlayingStore } from '../stores/nowPlayingStore';
import { useSettingsStore } from '../stores/settingsStore';
import { parseTimeInput } from '../lib/timeInput';
import VisualizerPanel from './VisualizerPanel';

function formatTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function BottomPlayer() {
  const {
    currentTrack, isPlaying, currentTime, duration, volume, rate, shuffle, repeat,
    toggle, seek, setVolume, toggleShuffle, cycleRepeat, next, prev, setRate, error, dismissError, abLoop,
    setAbPointAt, effectsNotice, dismissEffectsNotice,
  } = usePlayerStore();
  const albums = useLibraryStore(s => s.albums);
  const visualizerEnabled = useSettingsStore((s) => s.visualizerEnabled);
  const updateSettings = useSettingsStore((s) => s.update);
  const toggleVisualizer = () => { void updateSettings({ visualizerEnabled: !visualizerEnabled }); };

  // 封面优先用曲目自带的（在线作品有 coverUrl），本地曲目回落到库内专辑封面
  const libraryCoverUrl = currentTrack
    ? albums.find(a =>
        a.title === (currentTrack.album || '未知专辑') &&
        a.artist === (currentTrack.artist || '')
      )?.coverUrl
    : undefined;
  const coverUrl = currentTrack?.coverUrl || libraryCoverUrl;

  // 点击当前时间 → 输入 mm:ss / h:mm:ss / 秒数跳转
  const [seekDraft, setSeekDraft] = useState<string | null>(null);
  const commitSeek = () => {
    if (seekDraft === null) return;
    const target = parseTimeInput(seekDraft, duration);
    setSeekDraft(null);
    if (target !== null) seek(target);
  };

  return (
    <footer
      className={`relative flex flex-col flex-shrink-0 bg-surface-container border-t border-outline-variant/40 backdrop-blur-sm transition-[height] duration-200 ${
        visualizerEnabled ? 'h-48' : 'h-24'
      }`}
    >
      {/* 频谱 / 波形可视化：开启后播放栏纵向加高，面板占据上半部分 */}
      {visualizerEnabled && (
        <VisualizerPanel onClose={() => void updateSettings({ visualizerEnabled: false })} />
      )}

      {/* 在线音源无法接效果链：轻提示一次，避免误以为均衡器失效 */}
      {!error && effectsNotice && (
        <div className="absolute -top-10 left-0 right-0 flex justify-center px-4 pointer-events-none">
          <div role="status" className="pointer-events-auto flex items-center gap-3 max-w-2xl w-full px-4 py-2 rounded-lg bg-surface-container-high text-on-surface-variant text-xs shadow-lg border border-outline-variant/50">
            <span className="flex-1 truncate">
              {effectsNotice} 未开放跨域，均衡器 / 频谱等效果已自动跳过
            </span>
            <button
              onClick={dismissEffectsNotice}
              className="flex-shrink-0 px-2 py-0.5 rounded hover:bg-black/10 transition-colors"
              title="关闭提示"
            >
              知道了
            </button>
          </div>
        </div>
      )}

      {/* 播放错误提示 — 悬浮在播放条上方，不改变布局 */}
      {error && (
        <div className="absolute -top-12 left-0 right-0 flex justify-center px-4 pointer-events-none">
          <div role="alert" className="pointer-events-auto flex items-center gap-3 max-w-2xl w-full px-4 py-2 rounded-lg bg-error-container text-on-error-container text-xs shadow-lg">
            <span className="flex-1 truncate" title={error}>⚠️ {error}</span>
            <button
              onClick={dismissError}
              className="flex-shrink-0 px-2 py-0.5 rounded hover:bg-black/10 transition-colors"
              title="关闭提示"
            >
              关闭
            </button>
          </div>
        </div>
      )}
      <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 px-6">
        {/* 左侧：封面 + 作品信息（点击打开「正在播放」详情浮层）
            ASMR 作品标题普遍很长，标题最多两行，其余信息各一行 + 悬浮提示 */}
        <button
          type="button"
          onClick={() => useNowPlayingStore.getState().togglePage()}
          disabled={!currentTrack}
          className="flex items-center gap-3 min-w-0 text-left rounded-lg px-1 py-1 -mx-1 transition-colors hover:bg-surface-container-high disabled:cursor-default disabled:hover:bg-transparent"
          title={currentTrack ? '打开正在播放页面' : undefined}
        >
          <div className="w-14 h-14 rounded-lg overflow-hidden flex-shrink-0 bg-surface-container-highest">
            {currentTrack && coverUrl ? (
              <img
                src={coverUrl}
                alt=""
                className="w-full h-full object-cover"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            ) : currentTrack ? (
              <div className="w-full h-full bg-gradient-to-br from-primary-container to-secondary-container flex items-center justify-center">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--on-primary-container)" strokeWidth="1.8">
                  <circle cx="12" cy="12" r="10" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </div>
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--outline)" strokeWidth="1.5">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <path d="m21 15-5-5L5 21" />
                </svg>
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            {currentTrack ? (
              (() => {
                // 第一行作品名（最多两行）、第二行声优、第三行当前文件名
                const primary = currentTrack.title || currentTrack.fileName;
                const showFileName = !!currentTrack.fileName && currentTrack.fileName !== primary;
                return (
                  <>
                    <p
                      className="text-sm font-semibold text-on-surface leading-snug line-clamp-2"
                      title={primary}
                    >
                      {primary}
                    </p>
                    <p
                      className="text-xs text-on-surface-variant truncate mt-0.5"
                      title={currentTrack.artist || '未知艺术家'}
                    >
                      {currentTrack.artist || '未知艺术家'}
                    </p>
                    {showFileName && (
                      <p
                        className="text-[11px] text-on-surface-variant/70 truncate mt-0.5"
                        title={currentTrack.fileName}
                      >
                        {currentTrack.fileName}
                      </p>
                    )}
                  </>
                );
              })()
            ) : (
              <>
                <p className="text-sm font-semibold text-on-surface-variant truncate">暂无播放</p>
                <p className="text-xs text-on-surface-variant/60 truncate">选择一首音频开始</p>
              </>
            )}
          </div>
        </button>

        {/* 中间：控制 + 进度（固定宽度列，配合左右 1fr 让播放键真正居中） */}
        <div className="flex flex-col items-center gap-1 w-[clamp(320px,38vw,600px)]">
          {/* 控制按钮 */}
          <div className="flex items-center gap-1">
            <button
              onClick={toggleShuffle}
              className={`m3-icon-button w-9 h-9 ${shuffle ? 'text-primary' : ''}`}
              title="随机"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 3 21 3 21 8" />
                <line x1="4" y1="20" x2="21" y2="3" />
                <polyline points="21 16 21 21 16 21" />
                <line x1="15" y1="15" x2="21" y2="21" />
                <line x1="4" y1="4" x2="9" y2="9" />
              </svg>
            </button>

            <button onClick={prev} className="m3-icon-button w-9 h-9" title="上一首">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 6h2v12H6z" />
                <path d="M18 6v12l-8.5-6z" />
              </svg>
            </button>

            <button
              onClick={toggle}
              disabled={!currentTrack}
              className="w-11 h-11 rounded-full bg-primary flex items-center justify-center hover:brightness-105 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              title={isPlaying ? '暂停' : '播放'}
            >
              {isPlaying ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="var(--on-primary)">
                  <rect x="6" y="5" width="4" height="14" rx="1" />
                  <rect x="14" y="5" width="4" height="14" rx="1" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="var(--on-primary)">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>

            <button onClick={next} className="m3-icon-button w-9 h-9" title="下一首">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 18 17.5 12 6 6zM16 6h2v12h-2z" />
              </svg>
            </button>

            <button
              onClick={cycleRepeat}
              className={`m3-icon-button w-9 h-9 ${repeat !== 'off' ? 'text-primary' : ''}`}
              title={`循环: ${repeat}`}
            >
              {repeat === 'one' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="17 1 21 5 17 9" />
                  <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                  <polyline points="7 23 3 19 7 15" />
                  <path d="M21 13v2a4 4 0 0 1-4 4H10" />
                  <text x="10" y="15" fontSize="8" fill="currentColor" stroke="none" fontWeight="bold">1</text>
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="17 1 21 5 17 9" />
                  <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                  <polyline points="7 23 3 19 7 15" />
                  <path d="M21 13v2a4 4 0 0 1-4 4H3" />
                </svg>
              )}
            </button>
          </div>

          {/* 进度条 */}
          <div className="w-full flex items-center gap-2">
            <div className="relative flex-shrink-0 w-14">
              <button
                type="button"
                onClick={() => setSeekDraft(formatTime(currentTime))}
                title="点击跳转到指定时间（支持 mm:ss 或秒数）"
                className="w-full text-[11px] text-on-surface-variant text-right tabular-nums hover:text-primary hover:underline underline-offset-2 decoration-dotted transition-colors"
              >
                {formatTime(currentTime)}
              </button>

              {/* 跳转时间输入面板 */}
              {seekDraft !== null && (
                <div className="absolute bottom-full left-0 mb-3 z-50 flex items-center gap-2 rounded-lg bg-surface-container-high border border-outline-variant shadow-xl px-3 py-2">
                  <span className="text-xs text-on-surface-variant whitespace-nowrap">跳转到</span>
                  <input
                    autoFocus
                    value={seekDraft}
                    onChange={(e) => setSeekDraft(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitSeek();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setSeekDraft(null);
                      }
                    }}
                    placeholder="mm:ss 或秒数"
                    className="w-24 bg-surface-container text-on-surface text-xs tabular-nums rounded-md px-2 py-1 border border-outline-variant focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={commitSeek}
                    className="px-3 py-1 rounded-md bg-primary text-on-primary text-xs hover:brightness-110 transition-all"
                  >
                    确定
                  </button>
                  <button
                    type="button"
                    onClick={() => setSeekDraft(null)}
                    className="px-2 py-1 rounded-md text-xs text-on-surface-variant hover:text-on-surface transition-colors"
                  >
                    取消
                  </button>
                </div>
              )}
            </div>
            <ProgressBar duration={duration} currentTime={currentTime} onSeek={seek} abLoop={abLoop} onSetPointAt={setAbPointAt} />
            <span className="text-[11px] text-on-surface-variant w-12 tabular-nums">{formatTime(duration)}</span>
            <AbLoopButton />
            <button
              type="button"
              onClick={toggleVisualizer}
              title={visualizerEnabled ? '关闭频谱可视化' : '打开频谱可视化'}
              className={`m3-icon-button w-7 h-7 flex-shrink-0 ${visualizerEnabled ? 'text-primary' : ''}`}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 18v-4M9 18V8M14 18V5M19 18v-7" />
              </svg>
            </button>
          </div>
        </div>

        {/* 右侧：倍速 + 音量 */}
        <div className="flex items-center justify-end gap-3">
          <select
            value={rate}
            onChange={(e) => setRate(parseFloat(e.target.value))}
            className="bg-surface-container-high text-on-surface text-xs rounded-md px-2 py-1 border border-outline-variant/50 focus:border-primary focus:outline-none cursor-pointer"
            title="播放速度"
          >
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map(r => (
              <option key={r} value={r}>{r}x</option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-on-surface-variant">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              {volume > 0.3 && <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />}
              {volume > 0.7 && <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />}
            </svg>
            <input
              type="range" min="0" max="1" step="0.01" value={volume}
              onChange={(e) => setVolume(parseFloat(e.target.value))}
              className="w-20 accent-primary"
            />
          </div>

          <SleepTimerButton />
          <QueueButton />
        </div>
      </div>

    </footer>
  );
}

/** 睡眠定时器：到点前 20 秒渐弱并暂停；也可选择「播完当前曲目」 */
const SLEEP_PRESETS = [15, 30, 45, 60, 90];

function SleepTimerButton() {
  const sleepMode = usePlayerStore((s) => s.sleepMode);
  const sleepRemaining = usePlayerStore((s) => s.sleepRemaining);
  const sleepFading = usePlayerStore((s) => s.sleepFading);
  const startSleepTimer = usePlayerStore((s) => s.startSleepTimer);
  const startSleepAtTrackEnd = usePlayerStore((s) => s.startSleepAtTrackEnd);
  const cancelSleepTimer = usePlayerStore((s) => s.cancelSleepTimer);

  const [open, setOpen] = useState(false);
  /** 自定义分钟数输入（支持小数，0.1 = 6 秒） */
  const [customOpen, setCustomOpen] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('30');
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const applyCustom = () => {
    const n = Number(customMinutes);
    if (!Number.isFinite(n) || n <= 0) return;
    startSleepTimer(n);
    setCustomOpen(false);
    setOpen(false);
  };

  // 点击菜单外部关闭
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const active = sleepMode !== null;
  const label = sleepMode === 'track'
    ? '曲末'
    : sleepRemaining !== null
      ? (sleepRemaining >= 60 ? `${Math.ceil(sleepRemaining / 60)}m` : `${sleepRemaining}s`)
      : '';

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => { setCustomOpen(false); setOpen((v) => !v); }}
        className={`h-9 px-2 rounded-full flex items-center gap-1 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors ${
          active ? 'text-primary' : ''
        }`}
        title={
          active
            ? `睡眠定时：${sleepMode === 'track' ? '播完当前曲目' : `剩余 ${label}`}${sleepFading ? '（渐弱中）' : ''}`
            : '睡眠定时器'
        }
      >
        <span className="text-base leading-none">🌙</span>
        {active && <span className="text-[11px] leading-none tabular-nums">{label}</span>}
      </button>

      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-52 rounded-xl bg-surface-container-high border border-outline-variant/60 shadow-xl p-1.5 z-20">
          <p className="px-2 py-1 text-[11px] text-on-surface-variant">到点前 20 秒渐弱并暂停</p>
          {SLEEP_PRESETS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => { startSleepTimer(m); setOpen(false); }}
              className={`w-full text-left px-2 py-1.5 rounded-lg text-xs transition-colors hover:bg-surface-bright hover:text-on-surface ${
                sleepMode === 'time' && sleepRemaining !== null && Math.ceil(sleepRemaining / 60) === m
                  ? 'text-primary'
                  : 'text-on-surface-variant'
              }`}
            >
              {m} 分钟
            </button>
          ))}

          {customOpen ? (
            <div className="flex items-center gap-1 px-2 py-1.5">
              <input
                type="number"
                min={0.1}
                max={600}
                step={0.1}
                value={customMinutes}
                onChange={(e) => setCustomMinutes(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(); }}
                autoFocus
                title="可输入小数，例如 0.1 = 6 秒"
                className="w-16 bg-surface-container rounded-md px-2 py-1 text-xs text-on-surface border border-outline-variant focus:border-primary focus:outline-none tabular-nums"
              />
              <span className="text-[11px] text-on-surface-variant">分钟</span>
              <button
                type="button"
                onClick={applyCustom}
                className="ml-auto px-2 py-1 rounded-md text-[11px] bg-primary text-on-primary hover:brightness-105 transition-colors"
              >
                确定
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setCustomOpen(true)}
              className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-on-surface-variant hover:bg-surface-bright hover:text-on-surface transition-colors"
            >
              自定义…
            </button>
          )}
          <button
            type="button"
            onClick={() => { startSleepAtTrackEnd(); setOpen(false); }}
            className={`w-full text-left px-2 py-1.5 rounded-lg text-xs transition-colors hover:bg-surface-bright hover:text-on-surface ${
              sleepMode === 'track' ? 'text-primary' : 'text-on-surface-variant'
            }`}
          >
            播完当前曲目
          </button>
          {active && (
            <button
              type="button"
              onClick={() => { cancelSleepTimer(); setOpen(false); }}
              className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-error hover:bg-surface-bright transition-colors"
            >
              关闭定时
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 播放栏的队列面板：查看临时队列、跳播、上下移、移除、清空 */
function QueueButton() {
  const queue = usePlayerStore((s) => s.playlist);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playAt = usePlayerStore((s) => s.playAt);
  const moveQueueItem = usePlayerStore((s) => s.moveQueueItem);
  const removeQueueItem = usePlayerStore((s) => s.removeQueueItem);
  const clearQueue = usePlayerStore((s) => s.clearQueue);

  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  // 点击面板外部关闭
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`h-9 px-2 rounded-full flex items-center gap-1 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors ${
          open ? 'bg-surface-container-high text-on-surface' : ''
        }`}
        title="查看播放队列"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M8 6h13M8 12h13M8 18h13" />
          <path d="M3 6h.01M3 12h.01M3 18h.01" />
        </svg>
        <span className="text-[10px] tabular-nums">{queue.length}</span>
      </button>

      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-80 max-h-[60vh] overflow-y-auto rounded-xl bg-surface-container-high border border-outline-variant/60 shadow-2xl p-1.5 z-30">
          <div className="flex items-center justify-between px-2 py-1">
            <p className="text-xs font-medium text-on-surface">播放队列 · {queue.length} 首</p>
            <button
              type="button"
              onClick={() => clearQueue()}
              disabled={queue.length === 0}
              className="text-[11px] text-error hover:underline disabled:opacity-40 disabled:no-underline"
            >
              清空
            </button>
          </div>

          {queue.length === 0 ? (
            <p className="px-2 py-4 text-center text-[11px] text-on-surface-variant">
              队列为空，播放一首后会自动生成
            </p>
          ) : (
            queue.map((t, i) => {
              const isCurrent = i === currentIndex;
              return (
                <div
                  key={`${i}-${t.fileName || t.path}`}
                  className={`flex items-center gap-1 px-1.5 py-1 rounded-lg ${
                    isCurrent ? 'bg-surface-bright' : 'hover:bg-surface-container'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => { void playAt(i); }}
                    className="flex-1 min-w-0 flex items-center gap-2 text-left"
                    title="跳到这里播放"
                  >
                    <span className={`w-5 text-right text-[11px] tabular-nums ${isCurrent ? 'text-primary' : 'text-on-surface-variant'}`}>
                      {isCurrent && isPlaying ? '▶' : i + 1}
                    </span>
                    <span className={`truncate text-xs ${isCurrent ? 'text-primary font-medium' : 'text-on-surface'}`}>
                      {t.fileName || t.title || '未命名'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => moveQueueItem(i, i - 1)}
                    disabled={i === 0}
                    title="上移"
                    className="w-6 h-6 rounded-sm text-[11px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => moveQueueItem(i, i + 1)}
                    disabled={i === queue.length - 1}
                    title="下移"
                    className="w-6 h-6 rounded-sm text-[11px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => removeQueueItem(i)}
                    title="从队列移除"
                    className="w-6 h-6 rounded-sm text-[11px] text-on-surface-variant hover:bg-surface-container-high hover:text-error transition-colors"
                  >
                    ✕
                  </button>
                </div>
              );
            })
          )}

          <p className="px-2 py-1.5 mt-1 text-[11px] text-on-surface-variant border-t border-outline-variant/40">
            追加曲目：在曲目旁点「＋」→ 加入正在播放队列
          </p>
        </div>
      )}
    </div>
  );
}

/** A-B 循环按钮：在播放栏进度条右侧设置 A / B 点 */
function AbLoopButton() {
  const abLoop = usePlayerStore((s) => s.abLoop);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const hasTrack = usePlayerStore((s) => !!s.currentTrack);
  const setAbPoint = usePlayerStore((s) => s.setAbPoint);
  const clearAbLoop = usePlayerStore((s) => s.clearAbLoop);
  const segments = usePlayerStore((s) => s.segments);
  const addSegmentFromAbLoop = usePlayerStore((s) => s.addSegmentFromAbLoop);
  const removeSegment = usePlayerStore((s) => s.removeSegment);
  const playSegment = usePlayerStore((s) => s.playSegment);

  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const active = abLoop !== null;
  const label = abLoop
    ? abLoop.b != null
      ? `${formatTime(abLoop.a)}–${formatTime(abLoop.b)}`
      : `${formatTime(abLoop.a)}–`
    : 'A-B';

  return (
    <div className="relative flex-shrink-0" ref={wrapRef}>
      <button
        type="button"
        disabled={!hasTrack}
        onClick={() => setOpen((v) => !v)}
        className={`h-6 px-1.5 rounded-sm text-[11px] tabular-nums border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
          active
            ? 'border-secondary text-secondary'
            : 'border-outline-variant/50 text-on-surface-variant hover:text-on-surface'
        } ${open ? 'bg-surface-container-high' : ''}`}
        title={abLoop?.b != null
          ? `A-B 循环 ${formatTime(abLoop.a)} – ${formatTime(abLoop.b)}`
          : 'A-B 循环'}
      >
        {label}
      </button>

      {open && (
        <div className="absolute bottom-full right-0 mb-2 w-52 max-h-[70vh] overflow-y-auto rounded-xl bg-surface-container-high border border-outline-variant/60 shadow-2xl p-1.5 z-30">
          <button
            type="button"
            onClick={() => setAbPoint('a')}
            className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-on-surface-variant hover:bg-surface-bright hover:text-on-surface transition-colors"
          >
            设置 A 点（{formatTime(currentTime)}）
          </button>
          <button
            type="button"
            disabled={!abLoop}
            onClick={() => setAbPoint('b')}
            className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-on-surface-variant hover:bg-surface-bright hover:text-on-surface transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            设置 B 点（{formatTime(currentTime)}）
          </button>
          <button
            type="button"
            disabled={!abLoop}
            onClick={() => { clearAbLoop(); setOpen(false); }}
            className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-error hover:bg-surface-bright transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            清除循环
          </button>
          <p className="px-2 py-1 text-[11px] leading-relaxed text-on-surface-variant">
            播放到 B 点会自动跳回 A 点，按曲目记住
          </p>

          {/* 切片：把当前 A-B 区间存为常听片段 */}
          <div className="my-1 border-t border-outline-variant/40" />
          <button
            type="button"
            disabled={abLoop?.b == null}
            onClick={() => addSegmentFromAbLoop()}
            className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-primary hover:bg-surface-bright transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            title={abLoop?.b == null ? '先设置 A 点和 B 点' : '把当前 A-B 区间存为切片'}
          >
            ＋ 存为切片
          </button>
          {segments.length > 0 && (
            <div className="mt-1 border-t border-outline-variant/40 pt-1">
              {segments.map((s) => (
                <div key={s.id} className="flex items-center gap-1 px-1 rounded-lg hover:bg-surface-bright">
                  <button
                    type="button"
                    onClick={() => playSegment(s.id)}
                    className="flex-1 min-w-0 flex items-center gap-1.5 px-1 py-1 text-left"
                    title="播放这个切片"
                  >
                    <span className="text-[11px] text-on-surface truncate">{s.name}</span>
                    <span className="text-[11px] text-on-surface-variant tabular-nums flex-shrink-0">
                      {formatTime(s.start)}–{formatTime(s.end)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSegment(s.id)}
                    className="w-5 h-5 rounded-sm text-[11px] text-on-surface-variant hover:text-error transition-colors flex-shrink-0"
                    title="删除切片"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** 可点击 / 可拖拽 A-B 标记的进度条（加高点击区 + 悬停放大，便于精确拖动） */
export function ProgressBar({ duration, currentTime, onSeek, abLoop, onSetPointAt }: {
  duration: number; currentTime: number; onSeek: (t: number) => void;
  abLoop: { a: number; b: number | null } | null;
  onSetPointAt: (which: 'a' | 'b', time: number, persist?: boolean) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  /** 拖拽中的预览百分比；松手前不真正 seek，避免每次 pointermove 都触发落盘 */
  const [dragPct, setDragPct] = useState<number | null>(null);
  const pct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const displayPct = dragPct ?? pct;
  const dragging = dragPct !== null;

  /** 指针位置 → 0-1 的播放比例（取整到轨道宽度内） */
  const ratioAt = (clientX: number): number => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (duration <= 0 || e.button !== 0) return;
    // 捕获指针：鼠标移出进度条后仍能继续拖动
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragPct(ratioAt(e.clientX) * 100);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragPct(ratioAt(e.clientX) * 100);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const ratio = ratioAt(e.clientX);
    setDragPct(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onSeek(ratio * duration);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    setDragPct(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  /** 键盘操作：←/→ 5 秒（Shift 30 秒）、Home/End 跳到开头 / 结尾 */
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const step = e.shiftKey ? 30 : 5;
    let next: number | null = null;
    if (e.key === 'ArrowLeft') next = currentTime - step;
    else if (e.key === 'ArrowRight') next = currentTime + step;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = duration;
    if (next === null) return;
    e.preventDefault();
    onSeek(Math.max(0, Math.min(duration, next)));
  };

  /** 拖拽 A / B 标记：移动中只更新内存，松手才写盘 */
  const startDrag = (which: 'a' | 'b') => (e: React.PointerEvent) => {
    if (duration <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    const bar = barRef.current;
    if (!bar) return;
    let last = which === 'a' ? (abLoop?.a ?? 0) : (abLoop?.b ?? 0);

    const move = (ev: PointerEvent) => {
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      last = ratio * duration;
      onSetPointAt(which, last, false);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onSetPointAt(which, last, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div
      ref={barRef}
      role="slider"
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(duration > 0 ? (displayPct / 100) * duration : 0)}
      tabIndex={0}
      className={`group relative flex-1 h-6 -my-1 flex items-center cursor-pointer touch-none select-none rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
        dragging ? 'cursor-grabbing' : ''
      }`}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      {/* 背景轨道：悬停 / 拖拽时整体加粗，更容易瞄准 */}
      <div
        className={`absolute inset-x-0 rounded-full bg-surface-container-highest transition-all ${
          dragging ? 'h-2.5' : 'h-1.5 group-hover:h-2'
        }`}
      />
      {/* 已播放部分 */}
      <div
        className={`absolute left-0 bg-primary rounded-full transition-[height] ${
          dragging ? 'h-2.5' : 'h-1.5 group-hover:h-2'
        }`}
        style={{ width: `${displayPct}%` }}
      />
      {/* 拖拽点：悬停出现，拖拽时放大 */}
      <div
        className={`absolute top-1/2 bg-primary rounded-full -translate-x-1/2 -translate-y-1/2 transition-all ${
          dragging
            ? 'w-4 h-4 opacity-100'
            : 'w-3.5 h-3.5 opacity-0 group-hover:opacity-100'
        }`}
        style={{ left: `${displayPct}%` }}
      />

      {/* A-B 循环区间与标记 */}
      {abLoop && duration > 0 && (
        <>
          {abLoop.b != null && (
            <div
              className="absolute h-1 rounded-full pointer-events-none"
              style={{
                left: `${(abLoop.a / duration) * 100}%`,
                width: `${Math.max(0, ((abLoop.b - abLoop.a) / duration) * 100)}%`,
                background: 'color-mix(in srgb, var(--secondary) 35%, transparent)',
              }}
            />
          )}
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={startDrag('a')}
            className="absolute top-0 bottom-0 -translate-x-1/2 w-4 flex items-center justify-center cursor-ew-resize z-10"
            style={{ left: `${(abLoop.a / duration) * 100}%` }}
            title={`A 点 ${formatTime(abLoop.a)}（拖动可调整）`}
          >
            <div className="w-0.5 h-3 rounded bg-secondary hover:w-1 transition-all" />
          </div>
          {abLoop.b != null && (
            <div
              onClick={(e) => e.stopPropagation()}
              onPointerDown={startDrag('b')}
              className="absolute top-0 bottom-0 -translate-x-1/2 w-4 flex items-center justify-center cursor-ew-resize z-10"
              style={{ left: `${(abLoop.b / duration) * 100}%` }}
              title={`B 点 ${formatTime(abLoop.b)}（拖动可调整）`}
            >
              <div className="w-0.5 h-3 rounded bg-secondary hover:w-1 transition-all" />
            </div>
          )}
        </>
      )}
    </div>
  );
}
