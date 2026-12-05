// 「正在播放」全屏页 —— 传统播放器布局：左侧封面/作品信息/进度/控制，右侧歌词
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useNowPlayingStore } from '../stores/nowPlayingStore';
import { useDiscoverStore } from '../stores/discoverStore';

import { resolveTrackCover } from '../lib/trackCover';
import DlsiteEmbed from '../components/DlsiteEmbed';
import { formatRjCode } from '../lib/format';
import { circleNameOf } from '../lib/circleName';
import { useLyrics } from '../hooks/useLyrics';
import {
  formatOffset,
  lyricOffsetByTrack,
  loadLyricOffsetsOnce,
  persistLyricOffsets,
  trackKeyOf,
} from '../lib/lyricOffset';
import type { Track } from '@shared/types';
import type { DlsiteWorkMeta, AsmrOneWorkDetails } from '../env.d';

/** 歌词字号（px）：全局偏好，持久化到 electron-store */
const LYRIC_FONT_KEY = 'player.lyricFontSize';
const LYRIC_FONT_MIN = 12;
const LYRIC_FONT_MAX = 24;
const LYRIC_FONT_DEFAULT = 15;

export default function NowPlayingPage() {
  // 只订阅 currentTrack：播放进度（currentTime）由 LyricsView 内部订阅，
  // 避免 timeupdate 每秒多次重渲染封面 / DLsite 面板等整页内容
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const albums = useLibraryStore((s) => s.albums);
  const closePage = useNowPlayingStore((s) => s.closePage);

  // 右侧面板：歌词 / DLsite 详情（切歌时回到歌词）
  const [detailTab, setDetailTab] = useState<'lyrics' | 'dlsite'>('lyrics');

  const coverUrl = resolveTrackCover(currentTrack, albums);
  const rjCode = currentTrack?.sourceId ? formatRjCode(currentTrack.sourceId) : null;
  const circleName = currentTrack ? circleNameOf(currentTrack) : '';

  // Esc 返回
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePage(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closePage]);

  useEffect(() => { setDetailTab('lyrics'); }, [currentTrack?.id]);

  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  /**
   * 跳转到发现页的 asmr.one 作品详情。
   * 本地曲目通常只有 RJ 号（sourceId），没有 asmr.one 的数值 id，需要先按 RJ 搜一次；
   * 全部走应用内详情，不再打开浏览器。
   */
  const openAsmrOneDetail = async () => {
    if (!currentTrack || detailBusy) return;
    const workId = currentTrack.sourceWorkId;
    if (!workId && !rjCode) return;

    setDetailBusy(true);
    setDetailError(null);
    try {
      let work: AsmrOneWorkDetails | null = null;
      if (workId && window.electronAPI) {
        const res = await window.electronAPI.asmrOne.getWork({ workId: String(workId) });
        if (res.ok && res.data) work = res.data;
      }
      if (!work && rjCode) {
        const res = await useDiscoverStore.getState().findWorkByRj(rjCode);
        if (!res.ok || !res.work) throw new Error(res.error ?? `未找到 ${rjCode} 对应的 asmr.one 作品`);
        work = res.work;
      }
      if (!work) throw new Error('未找到对应的 asmr.one 作品');

      // 详情页的曲目加载按来源分支，先切回 asmr.one，避免沿用上次的 jp-asmr / DLsite 来源
      useDiscoverStore.setState({ source: 'asmrone', activeTag: null });
      closePage();
      window.dispatchEvent(new CustomEvent('navigate:discover'));
      // App 只在离开「发现」时才 closeWorkDetails，这里可以直接打开
      void useDiscoverStore.getState().loadWorkDetails(work);
    } catch (err: any) {
      // 没跳转成功就留在当前页，把原因显示在按钮下面
      setDetailError(err?.message ?? '打开失败');
    } finally {
      setDetailBusy(false);
    }
  };

  return (
    <div className="h-full flex flex-col gap-5 animate-fade-in">
      {/* 顶部返回栏 */}
      <div className="flex items-center justify-between flex-shrink-0">
        <button
          onClick={closePage}
          className="flex items-center gap-2 text-sm text-on-surface-variant hover:text-primary transition-colors group"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="group-hover:-translate-x-0.5 transition-transform">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          返回
        </button>
        <span className="text-xs text-on-surface-variant">正在播放</span>
      </div>

      {!currentTrack ? (
        <div className="m3-surface p-16 text-center">
          <div className="text-5xl mb-4">🎧</div>
          <p className="text-on-surface-variant mb-2">还没有正在播放的曲目</p>
          <p className="text-xs text-on-surface-variant">在本地库或在线发现里播放一首，这里会显示作品信息与歌词</p>
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid gap-6 md:grid-cols-[320px_1fr]">
          {/* 左：封面 / AsmrOne 入口 / 标题 / 社团·声优 / 文件信息 */}
          <section className="min-h-0 flex flex-col gap-3 overflow-y-auto [scrollbar-width:thin] pr-1">
            {/* 封面固定 300×300 */}
            <div className="relative w-[300px] h-[300px] flex-shrink-0 rounded-2xl overflow-hidden bg-surface-container shadow-lg shadow-black/10">
              {coverUrl ? (
                <img
                  src={coverUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-on-surface-variant/30">
                  <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2">
                    <circle cx="12" cy="12" r="10" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </div>
              )}
            </div>

            {/* AsmrOne 详情页入口：应用内跳转「发现 → 作品详情」 */}
            <button
              onClick={() => { void openAsmrOneDetail(); }}
              disabled={(!currentTrack.sourceWorkId && !rjCode) || detailBusy}
              className="w-[300px] h-9 flex-shrink-0 rounded-lg bg-surface-container text-xs font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1 transition-colors"
              title={
                !currentTrack.sourceWorkId && !rjCode
                  ? '该曲目没有 RJ 号，无法定位 asmr.one 作品'
                  : `在应用内打开${rjCode ? ` ${rjCode} ` : ''}的 asmr.one 作品详情`
              }
            >
              {detailBusy ? '打开中…' : 'AsmrOne 详情页'}
            </button>
            {detailError && (
              <p className="w-[300px] text-[11px] text-error leading-relaxed">{detailError}</p>
            )}

            <div className="w-[300px] space-y-2">
              {/* 标题 */}
              <h1
                className="text-base font-bold text-on-surface leading-snug line-clamp-2"
                title={currentTrack.title || currentTrack.fileName}
              >
                {currentTrack.title || currentTrack.fileName}
              </h1>

              {/* 社团 · 声优 */}
              <p className="text-xs text-on-surface-variant line-clamp-1" title={`${circleName || '未知社团'} · ${currentTrack.artist || '未知声优'}`}>
                {circleName || '未知社团'} · {currentTrack.artist || '未知声优'}
              </p>

              {/* 当前文件 / 格式 */}
              <dl className="space-y-1">
                <MetaRow label="当前文件">
                  <span className="break-all line-clamp-2" title={currentTrack.fileName}>
                    {currentTrack.fileName || '—'}
                  </span>
                </MetaRow>
                <MetaRow label="格式">
                  <span className="uppercase">
                    {currentTrack.format || '在线流'}
                    {currentTrack.bitrate ? ` · ${currentTrack.bitrate} kbps` : ''}
                    {currentTrack.sampleRate ? ` · ${(currentTrack.sampleRate / 1000).toFixed(1)} kHz` : ''}
                  </span>
                </MetaRow>
              </dl>
            </div>
          </section>

          {/* 右：歌词 / DLsite 详情 */}
          <section className="relative min-h-0 flex flex-col gap-2">
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={() => setDetailTab('lyrics')}
                className={`px-4 h-8 rounded-lg text-sm font-medium transition-colors ${
                  detailTab === 'lyrics'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                }`}
              >
                歌词
              </button>
              <button
                onClick={() => setDetailTab('dlsite')}
                className={`px-4 h-8 rounded-lg text-sm font-medium transition-colors ${
                  detailTab === 'dlsite'
                    ? 'bg-primary text-on-primary'
                    : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                }`}
              >
                DLsite 详情
              </button>
              <span className="ml-auto text-[11px] text-on-surface-variant">
                {detailTab === 'dlsite' ? rjCode ?? '' : ''}
              </span>
            </div>

            {detailTab === 'lyrics' ? (
              <LyricsView track={currentTrack} />
            ) : (
              <div className="flex-1 min-h-0 flex flex-col rounded-xl overflow-hidden bg-surface-container/60">
                <DlsitePanel code={rjCode} />
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/**
 * 歌词 / 字幕面板。
 * 单独订阅 currentTime：播放进度每秒变化只重渲染这里，不再带动封面 / DLsite 面板等整页内容。
 */
function LyricsView({ track }: { track: Track | null }) {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const seek = usePlayerStore((s) => s.seek);



  /** 点「重试」时 +1，触发重新读取字幕 */
  const [reloadKey, setReloadKey] = useState(0);
  /** 字幕与音频的对轴偏移（正数 = 字幕延后显示） */
  const [lyricOffset, setLyricOffset] = useState(0);
  /** 用户手动滚动歌词后暂停自动跟随，3 秒无操作或点「回到当前」恢复 */
  const [followPaused, setFollowPaused] = useState(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 歌词字号（与当前行高亮字号联动） */
  const [fontSize, setFontSize] = useState(LYRIC_FONT_DEFAULT);
  /** 悬浮歌词窗是否可见 */
  const [overlayOn, setOverlayOn] = useState(false);
  /** AI 译文（与 lyrics.lines 等长）；null = 未翻译 */
  const [translated, setTranslated] = useState<string[] | null>(null);
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  /** 是否显示双语对照（译文存在时生效） */
  const [showTranslation, setShowTranslation] = useState(true);

  const lyrics = useLyrics(track, reloadKey);
  const trackKey = trackKeyOf(track);

  // 字号偏好 + 悬浮窗可见状态（挂载时各读一次）
  useEffect(() => {
    let alive = true;
    const p = window.electronAPI?.store.get<number>(LYRIC_FONT_KEY);
    if (p) {
      void p.then((v) => {
        const n = Number(v);
        if (alive && Number.isFinite(n)) {
          setFontSize(Math.min(LYRIC_FONT_MAX, Math.max(LYRIC_FONT_MIN, n)));
        }
      }).catch(() => { /* 用默认字号 */ });
    }
    const off = window.electronAPI?.onOverlayVisibility?.((visible) => setOverlayOn(visible));
    return () => { alive = false; off?.(); };
  }, []);

  const changeFontSize = (delta: number) => {
    setFontSize((prev) => {
      const next = Math.min(LYRIC_FONT_MAX, Math.max(LYRIC_FONT_MIN, prev + delta));
      if (next !== prev) {
        const p = window.electronAPI?.store.set(LYRIC_FONT_KEY, next);
        if (p) void p.catch(() => { /* 写盘失败不影响本次 */ });
      }
      return next;
    });
  };

  const toggleOverlay = async () => {
    const api = window.electronAPI;
    if (!api?.overlayOpen) return;
    if (overlayOn) {
      await api.overlayClose();
      setOverlayOn(false);
      return;
    }
    // 推送由全局的 OverlayLyricsSync 负责：打开后它会立即补一帧
    await api.overlayOpen();
    setOverlayOn(true);
  };

  // 换曲 / 重新加载字幕时丢弃旧译文（避免不同作品的行错位显示）
  useEffect(() => {
    setTranslated(null);
    setTranslateError(null);
    setTranslating(false);
  }, [trackKey, reloadKey]);

  const handleTranslate = async () => {
    if (lyrics.status !== 'synced') return;
    if (translated) {
      setShowTranslation((v) => !v);
      return;
    }
    const api = window.electronAPI?.ai;
    if (!api) { setTranslateError('预加载脚本未就绪'); return; }
    setTranslating(true);
    setTranslateError(null);
    try {
      const res = await api.translate({ lines: lyrics.lines.map((l) => l.text), target: 'zh' });
      if (res.ok) {
        setTranslated(res.lines);
        setShowTranslation(true);
      } else {
        setTranslateError(res.error);
      }
    } catch (err: any) {
      setTranslateError(err?.message ?? '翻译失败');
    } finally {
      setTranslating(false);
    }
  };

  // 切歌时恢复该曲目上次用过的偏移（首次会先加载持久化的偏移表），并结束「暂停跟随」
  useEffect(() => {
    let alive = true;
    void loadLyricOffsetsOnce().then(() => {
      if (alive) setLyricOffset(trackKey ? (lyricOffsetByTrack.get(trackKey) ?? 0) : 0);
    });
    if (resumeTimerRef.current) { clearTimeout(resumeTimerRef.current); resumeTimerRef.current = null; }
    setFollowPaused(false);
    return () => { alive = false; };
  }, [trackKey]);

  useEffect(() => () => {
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
  }, []);

  const adjustLyricOffset = (delta: number) => {
    const next = Math.max(-5, Math.min(5, Math.round((lyricOffset + delta) * 10) / 10));
    if (trackKey) lyricOffsetByTrack.set(trackKey, next);
    setLyricOffset(next);
    persistLyricOffsets();
  };

  /** 用户滚动歌词：暂停跟随，3 秒无操作后自动恢复 */
  const pauseFollow = () => {
    setFollowPaused(true);
    if (resumeTimerRef.current) clearTimeout(resumeTimerRef.current);
    resumeTimerRef.current = setTimeout(() => {
      resumeTimerRef.current = null;
      setFollowPaused(false);
    }, 3000);
  };

  const resumeFollow = () => {
    if (resumeTimerRef.current) { clearTimeout(resumeTimerRef.current); resumeTimerRef.current = null; }
    setFollowPaused(false);
  };

  // 当前歌词行（叠加对轴偏移）
  const activeIndex = useMemo(() => {
    if (lyrics.status !== 'synced') return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (lyrics.lines[i].time + lyricOffset <= currentTime + 0.15) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, currentTime, lyricOffset]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLParagraphElement | null)[]>([]);
  /** 是否已定位过：首次挂载直接跳到当前行，之后播放推进才平滑滚动 */
  const hasPositionedRef = useRef(false);

  useLayoutEffect(() => {
    if (activeIndex < 0 || followPaused) return;
    const container = scrollRef.current;
    const el = lineRefs.current[activeIndex];
    if (!container || !el) return;
    const target = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, target),
      behavior: hasPositionedRef.current ? 'smooth' : 'auto',
    });
    hasPositionedRef.current = true;
  }, [activeIndex, lyrics, followPaused]);

  const statusText = lyrics.status === 'synced'
    ? `${lyrics.format} · 同步`
    : lyrics.status === 'text'
      ? `${lyrics.format} · 纯文本`
      : lyrics.status === 'error'
        ? '字幕加载失败'
        : lyrics.status === 'loading'
          ? '加载中…'
          : '';

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-2">
      {/* 工具条：同步字幕时提供对轴偏移，右侧显示格式状态 */}
      <div className="flex items-center justify-between gap-2 flex-shrink-0 min-h-6">
        {lyrics.status === 'synced' ? (
          <div className="flex items-center gap-1">
            <span className="text-[11px] text-on-surface-variant mr-1">字幕偏移</span>
            {[-0.5, -0.1].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => adjustLyricOffset(d)}
                className="px-2 h-6 rounded-md bg-surface-container text-[11px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors tabular-nums"
              >
                −{Math.abs(d).toFixed(1)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => adjustLyricOffset(-lyricOffset)}
              title="点击归零"
              className="px-2 h-6 min-w-[54px] rounded-md bg-surface-container-high text-[11px] font-medium text-on-surface hover:bg-surface-bright transition-colors tabular-nums"
            >
              {formatOffset(lyricOffset)}
            </button>
            {[0.1, 0.5].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => adjustLyricOffset(d)}
                className="px-2 h-6 rounded-md bg-surface-container text-[11px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors tabular-nums"
              >
                +{d.toFixed(1)}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-on-surface-variant">{statusText}</span>
          <button
            type="button"
            onClick={() => changeFontSize(-1)}
            disabled={fontSize <= LYRIC_FONT_MIN}
            title="字号减小"
            className="w-6 h-6 rounded-md bg-surface-container text-[10px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            A−
          </button>
          <span className="w-5 text-center text-[10px] tabular-nums text-on-surface-variant">{fontSize}</span>
          <button
            type="button"
            onClick={() => changeFontSize(1)}
            disabled={fontSize >= LYRIC_FONT_MAX}
            title="字号增大"
            className="w-6 h-6 rounded-md bg-surface-container text-[10px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            A+
          </button>
          {lyrics.status === 'synced' && (
            <button
              type="button"
              onClick={() => void handleTranslate()}
              disabled={translating}
              title={translated
                ? '显示 / 隐藏中文译文'
                : '用 DeepSeek 把整段字幕翻译成中文（设置页填 API Key）'}
              className={`h-6 px-2 rounded-md text-[10px] transition-colors disabled:opacity-50 ${
                translated && showTranslation
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
              }`}
            >
              {translating ? '翻译中…' : '译'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void toggleOverlay()}
            title="悬浮歌词窗：置顶显示当前歌词，可拖拽移动"
            className={`h-6 px-2 rounded-md text-[10px] transition-colors ${
              overlayOn
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
            }`}
          >
            {overlayOn ? '关闭悬浮' : '悬浮窗'}
          </button>
        </div>
      </div>

      {/* 歌词 / 字幕滚动区 */}
      <div
        ref={scrollRef}
        className="relative flex-1 min-h-0 overflow-y-auto rounded-xl bg-surface-container/60 px-4 py-6"
        onWheel={pauseFollow}
        onTouchMove={pauseFollow}
        onPointerDown={pauseFollow}
        style={{
          // 上下边缘淡出，长字幕滚动时不会硬切
          maskImage: 'linear-gradient(to bottom, transparent 0, #000 7%, #000 93%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, #000 7%, #000 93%, transparent 100%)',
        }}
      >
        {lyrics.status === 'loading' && (
          <p className="text-sm text-on-surface-variant">加载歌词…</p>
        )}

        {lyrics.status === 'none' && (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2">
            <div className="text-4xl">🎼</div>
            <p className="text-sm text-on-surface-variant">
              {track?.sourceWorkId ? '当前作品没有字幕文件' : '暂无歌词'}
            </p>
            <p className="text-xs text-on-surface-variant/70 max-w-xs leading-relaxed">
              {track?.sourceWorkId
                ? '作品内附带 .vtt / .lrc / .srt / .ass 字幕时，这里会随播放进度同步滚动'
                : '把与音频同名的 .lrc（同步滚动）/ .vtt / .srt / .ass / .txt 放在一起即可显示'}
            </p>
          </div>
        )}

        {lyrics.status === 'error' && (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2">
            <div className="text-3xl">⚠️</div>
            <p className="text-sm text-on-surface-variant">字幕加载失败</p>
            <p className="text-xs text-on-surface-variant/70 max-w-xs leading-relaxed break-words">
              {lyrics.message}
            </p>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="mt-1 px-4 py-1.5 rounded-full bg-primary text-on-primary text-xs font-medium hover:brightness-105 transition-colors"
            >
              重试
            </button>
          </div>
        )}

        {lyrics.status === 'text' && (
          <pre className="text-sm text-on-surface whitespace-pre-wrap break-words leading-relaxed font-sans m-0">
            {lyrics.text}
          </pre>
        )}

        {lyrics.status === 'synced' && lyrics.lines.map((line, i) => {
          const isActive = i === activeIndex;
          const distance = activeIndex < 0 ? 0 : Math.abs(i - activeIndex);
          // 离当前行越远越淡，让视线自然聚焦在当前句（虚化只用于悬浮窗，主面板保持清晰）
          const dim = isActive ? 1 : distance <= 1 ? 0.78 : distance <= 3 ? 0.55 : 0.38;
          return (
            <p
              key={`${line.time}-${i}`}
              ref={(el) => { lineRefs.current[i] = el; }}
              onClick={() => seek(line.time + lyricOffset)}
              title="点击跳转到这句"
              style={{
                fontSize: isActive ? fontSize + 4 : fontSize,
                lineHeight: 1.65,
                opacity: dim,
                ...(isActive ? {
                  // 主题色是 CSS 变量（hex），这里用 color-mix 才能得到半透明渐变 / 光晕
                  backgroundImage: 'linear-gradient(90deg, color-mix(in srgb, var(--primary-container) 60%, transparent), transparent 88%)',
                  textShadow: '0 0 18px color-mix(in srgb, var(--primary) 45%, transparent)',
                } : null),
              }}
              className={`relative py-2 cursor-pointer rounded-lg px-3 -mx-3 break-words whitespace-pre-line transition-[color,opacity,font-size] duration-300 ${
                isActive
                  ? 'text-primary font-bold'
                  : 'text-on-surface-variant'
              }`}
            >
              {isActive && (
                <span aria-hidden className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-primary" />
              )}
              {line.text}
              {translated && showTranslation && translated[i]?.trim() && (
                // 译文比原文小一号、去掉粗体，保持「原文为主、译文为辅」
                <span
                  className={`block mt-1 font-normal ${isActive ? 'text-primary/85' : 'text-on-surface-variant/80'}`}
                  style={{ fontSize: Math.max(LYRIC_FONT_MIN, fontSize - 2), lineHeight: 1.5 }}
                >
                  {translated[i]}
                </span>
              )}
            </p>
          );
        })}
      </div>

      {translateError && (
        <p className="text-[11px] text-error flex-shrink-0">{translateError}</p>
      )}

      {/* 手动滚动后暂停跟随：点这里立即回到当前行（3 秒无操作也会自动恢复） */}
      {followPaused && lyrics.status === 'synced' && (
        <button
          type="button"
          onClick={resumeFollow}
          className="absolute bottom-4 right-6 z-10 px-3 h-7 rounded-full bg-primary text-on-primary text-xs font-medium shadow-lg shadow-black/30 hover:brightness-105 transition-colors"
        >
          ↓ 回到当前
        </button>
      )}
    </div>
  );
}

/**
 * 社团名：在线作品用 circle；本地曲目没有 circle 字段，专辑名就是社团名。
 * 规则统一在 lib/circleName.ts，统计页的社团排行复用同一份判断。
 */

/** 文件信息卡的一行：标签列固定宽度，值列由调用方自行决定截断行数 */
function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[60px_1fr] gap-x-3 items-baseline text-[11px] leading-relaxed">
      <dt className="text-on-surface-variant">{label}</dt>
      <dd className="min-w-0 text-on-surface">{children}</dd>
    </div>
  );
}

/** DLsite 详情面板：按 RJ 号定位作品页，再用 <webview> 在应用内渲染（不跳浏览器） */
function DlsitePanel({ code }: { code: string | null }) {
  const [loading, setLoading] = useState(false);
  const [meta, setMeta] = useState<DlsiteWorkMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 改 key 会重建 webview → 重新加载页面（避免碰 webview 的内部方法）
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setMeta(null);
    setError(null);
    if (!code || !window.electronAPI) { setLoading(false); return; }

    setLoading(true);
    window.electronAPI.dlsite.getWork(code)
      .then((res) => {
        if (!alive) return;
        if (res.ok) setMeta(res.data ?? null);
        else setError(res.error);
      })
      .catch((err: any) => { if (alive) setError(err?.message ?? '查询失败'); })
      .finally(() => { if (alive) setLoading(false); });

    return () => { alive = false; };
  }, [code]);

  if (!code) {
    return (
      <PanelEmpty
        icon="🏷️"
        title="该曲目没有 RJ 号"
        desc="DLsite 详情按 RJ 号定位；本地文件名或所在目录包含 RJ 号后即可显示"
      />
    );
  }
  if (loading) {
    return <PanelEmpty icon="⏳" title="正在定位 DLsite 作品页" desc={`查询 ${code} …`} />;
  }
  if (error) {
    return <PanelEmpty icon="⚠️" title="查询失败" desc={error} />;
  }
  if (!meta?.url) {
    return (
      <PanelEmpty
        icon="🔍"
        title={`DLsite 上未找到 ${code}`}
        desc="可能已下架、转为隐藏作品，或当前网络无法访问 DLsite"
      />
    );
  }

  const pageUrl = meta.url;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* 工具栏：页面内已可正常浏览，这里只留刷新与外部打开兜底 */}
      <div className="flex items-center gap-2 h-9 px-3 flex-shrink-0 border-b border-outline-variant/30">
        <span className="text-[11px] font-mono text-on-surface-variant">{meta.code}</span>
        <span className="text-[11px] text-on-surface-variant truncate">{meta.title}</span>
        <div className="ml-auto flex items-center gap-1 flex-shrink-0">
          <button
            onClick={() => setReloadKey((k) => k + 1)}
            className="px-2 py-1 rounded text-[11px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
          >
            刷新
          </button>
          <button
            onClick={() => window.electronAPI?.shell.openExternal(pageUrl)}
            className="px-2 py-1 rounded text-[11px] text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors"
          >
            在浏览器打开 ↗
          </button>
        </div>
      </div>

      <DlsiteEmbed url={pageUrl} reloadToken={reloadKey} />
    </div>
  );
}

/** 面板空状态（居中提示） */
function PanelEmpty({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center gap-2 p-6">
      <div className="text-4xl">{icon}</div>
      <p className="text-sm text-on-surface-variant">{title}</p>
      <p className="text-xs text-on-surface-variant/70 max-w-sm leading-relaxed">{desc}</p>
    </div>
  );
}
