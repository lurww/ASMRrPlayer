// 作品详情页 — 仿照 asmr.one 网页端布局
// 左: 封面 + 全部播放 + 我的评价（星级 / 收听状态 / 评论）
// 右: 标题 / 声优 / 社团 / 标签 / 元信息
// 下方: tabs [曲目 | 描述 | 详细信息]
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDiscoverStore } from '../stores/discoverStore';
import { usePlayerStore } from '../stores/playerStore';
import {
  loadMyReview,
  saveMyReview,
  syncReviewsFromServer,
  ensureReviewsSynced,
  progressLabel,
  progressValueForLabel,
  PROGRESS_OPTIONS,
  type MyReview,
} from '../lib/reviewCache';
import type { AsmrOneWorkDetails, AsmrOneTrackNode } from '../env.d';
import { AUDIO_EXTENSIONS, type Track } from '@shared/types';
import { useLibraryStore } from '../stores/libraryStore';
import AddToPlaylistButton from '../components/AddToPlaylistButton';
import { formatRjCode, averageRating } from '../lib/format';
import { activateOnKeyDown } from '../lib/a11y';

type DetailTab = 'tracks' | 'description' | 'info';

function fmtDur(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '--';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}
function fmtDurFull(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '--:--';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// 取 track 的可播放在线 URL
function getStreamUrl(t: AsmrOneTrackNode): string | null {
  return t.mediaStreamUrl
    || t.streamUrl
    || t.mediaUrl
    || t.url
    || null;
}

/**
 * 取可预览 URL：先在线流地址，再退到下载直链。
 * 视频 / 图片等附赠品经常只有 mediaDownloadUrl（没有 streamUrl），
 * 只看 streamUrl 会让这些文件在目录树里变成不可点击的灰条。
 */
function getPreviewUrl(t: AsmrOneTrackNode): string | null {
  const url = (getStreamUrl(t) || t.mediaDownloadUrl || '').trim();
  return url || null;
}

/** Chromium 能直接解码的视频容器（其它容器即使给了 URL 也放不出来） */
const PLAYABLE_VIDEO_EXT = /\.(mp4|m4v|webm)$/i;

/**
 * 预览类型判定：ASMR 作品的附赠品节点有时没有 type，只能靠文件名后缀兜底。
 * 返回 null 表示不支持在应用内预览（pdf / zip 等）。
 */
function previewKindOf(n: AsmrOneTrackNode): 'image' | 'video' | 'text' | null {
  const type = (n.type ?? '').toLowerCase().trim();
  const name = (n.fileName ?? n.title ?? n.name ?? '').trim();
  if (type === 'image' || type === 'img') return 'image';
  if (type === 'video') return 'video';
  if (type === 'text' || type === 'txt' || type === 'subtitle' || type === 'srt' || type === 'lrc') return 'text';
  // 类型缺失 / 未知：按后缀判断
  if (PLAYABLE_VIDEO_EXT.test(name)) return 'video';
  if (/\.(jpe?g|png|gif|webp|bmp)$/i.test(name)) return 'image';
  if (/\.(txt|vtt|srt|lrc|ass)$/i.test(name)) return 'text';
  return null;
}

let _onlineIdCounter = -1;

// === 作品自带字幕（VTT / LRC / SRT / ASS…）===
/**
 * 字幕节点可读取的 URL 候选。
 * asmr.one 的字幕节点 type 是 `text`，同时带 mediaStreamUrl（api 域名，应用内播放用的那条）
 * 和 mediaDownloadUrl（raw CDN）。mediaStreamUrl 更稳定，放在最前面，逐个尝试。
 */
function subtitleUrlsOf(n: AsmrOneTrackNode): string[] {
  return [n.mediaStreamUrl, n.mediaDownloadUrl, n.streamUrl, n.mediaUrl, n.url]
    .map((u) => (u ?? '').trim())
    .filter((u, i, arr) => !!u && arr.indexOf(u) === i);
}

function subtitleNameOf(n: AsmrOneTrackNode): string {
  return (n.fileName ?? n.title ?? n.name ?? '').trim();
}

const SUBTITLE_EXTS = new Set(['vtt', 'lrc', 'srt', 'ass', 'ssa', 'sub']);

/**
 * 字幕名 → 对应音频的 stem。
 * asmr.one 的字幕常保留音频扩展名（`Tr1.xxx.mp3.vtt` → `tr1.xxx`），
 * 所以要去两次扩展名；`01.vtt` 这种只去一次，结果同样正确。
 */
function subtitleStemOf(name: string): string {
  return stemOf(stemOf(name));
}

function subtitleRefOf(n: AsmrOneTrackNode): { name: string; urls: string[] } | null {
  const name = subtitleNameOf(n);
  const ext = name.includes('.') ? (name.split('.').pop() ?? '').toLowerCase() : '';
  if (!SUBTITLE_EXTS.has(ext)) return null;
  const urls = subtitleUrlsOf(n);
  return urls.length > 0 ? { name, urls } : null;
}

/**
 * 给每个音频叶子挑一条字幕：
 *   1. 同一目录内文件名（去掉字幕/音频扩展名）相同的字幕
 *   2. 同一目录内唯一的字幕（多数作品只有一个字幕文件）
 *   3. 子目录没有字幕时继承父目录的字幕
 */
export function buildSubtitleMap(
  nodes: AsmrOneTrackNode[],
): Map<AsmrOneTrackNode, { name: string; urls: string[] }> {
  const out = new Map<AsmrOneTrackNode, { name: string; urls: string[] }>();
  const walk = (list: AsmrOneTrackNode[], inherited: { name: string; urls: string[] }[]) => {
    const own = list
      .map(subtitleRefOf)
      .filter((s): s is { name: string; urls: string[] } => !!s);
    const scope = own.length > 0 ? own : inherited;

    for (const n of list) {
      const children = n.children ?? [];
      if (children.length > 0) {
        walk(children, scope);
        continue;
      }
      if (!isAudioLeaf(n)) continue;
      const stem = stemOf(subtitleNameOf(n));
      const sameName = stem ? scope.find((s) => subtitleStemOf(s.name) === stem) : undefined;
      const hit = sameName ?? (scope.length === 1 ? scope[0] : undefined);
      if (hit) out.set(n, hit);
    }
  };
  walk(nodes, []);
  return out;
}

/** 明确不是音轨的类型：这些节点即使带 streamUrl 也不能进播放列表（否则「下一首」会播到字幕/文本） */
const NON_AUDIO_TYPES = new Set([
  'folder', 'image', 'img', 'video', 'text', 'txt', 'subtitle', 'srt', 'lrc', 'vtt', 'pdf', 'archive',
]);

/**
 * 音频叶子判定。
 * 之前用「audio 类型 或 有 streamUrl 就算音轨」，字幕 / 文本 / 图片自带 URL 时会被塞进播放列表，
 * 播到它时下一首直接失败。这里改为：audio 类型优先；类型缺失或未知时按扩展名兜底。
 */
export function isAudioLeaf(n: AsmrOneTrackNode): boolean {
  const type = (n.type ?? '').toLowerCase().trim();
  if (type.startsWith('audio')) return true;
  if (NON_AUDIO_TYPES.has(type)) return false;

  const name = (n.fileName ?? n.title ?? n.name ?? '').toLowerCase().trim();
  const ext = name.includes('.') ? name.split('.').pop() ?? '' : '';
  return (AUDIO_EXTENSIONS as readonly string[]).includes(ext);
}

// 只提取 audio 叶子节点（真正可播放的）
export function flattenAudio(nodes: AsmrOneTrackNode[]): { node: AsmrOneTrackNode; flatIdx: number }[] {
  const out: { node: AsmrOneTrackNode; flatIdx: number }[] = [];
  let counter = 0;
  const walk = (ns: AsmrOneTrackNode[]) => {
    for (const n of ns) {
      if (n.children && n.children.length > 0) { walk(n.children); continue; }
      if (isAudioLeaf(n) && getStreamUrl(n)) {
        out.push({ node: n, flatIdx: counter++ });
      }
    }
  };
  walk(nodes);
  return out;
}

/** 可下载的音频叶子（有 mediaDownloadUrl，可能没有 streamUrl，所以单独一份） */
export function flattenDownloadable(nodes: AsmrOneTrackNode[]): AsmrOneTrackNode[] {
  const out: AsmrOneTrackNode[] = [];
  const walk = (ns: AsmrOneTrackNode[]) => {
    for (const n of ns) {
      if (n.children && n.children.length > 0) { walk(n.children); continue; }
      if (isAudioLeaf(n) && n.mediaDownloadUrl) out.push(n);
    }
  };
  walk(nodes);
  return out;
}

/**
 * 所有可下载叶子（音频 + 图片 / 字幕 / 文本等非音频文件）。
 * 下载时同样镜像在线目录结构：非音频文件用原始文件名，不受「作品名 - 序号」命名规则影响。
 */
export function flattenDownloadableFiles(nodes: AsmrOneTrackNode[]): AsmrOneTrackNode[] {
  const out: AsmrOneTrackNode[] = [];
  const walk = (ns: AsmrOneTrackNode[]) => {
    for (const n of ns) {
      if (n.children && n.children.length > 0) { walk(n.children); continue; }
      if (n.mediaDownloadUrl) out.push(n);
    }
  };
  walk(nodes);
  return out;
}

/**
 * 收集每个叶子节点的目录链（在线文件树里的文件夹名，根在上）。
 * 下载时按这个链逐级建目录：<下载根>/<RJ>/<folder>/<sub>/<file>，保持和在线一致的目录结构。
 */
export function buildFolderPathMap(nodes: AsmrOneTrackNode[]): Map<AsmrOneTrackNode, string[]> {
  const map = new Map<AsmrOneTrackNode, string[]>();
  const walk = (ns: AsmrOneTrackNode[], parents: string[]) => {
    for (const n of ns) {
      if (n.children && n.children.length > 0) {
        const name = (n.title ?? n.name ?? '').trim() || '未命名';
        walk(n.children, [...parents, name]);
      } else {
        map.set(n, parents);
      }
    }
  };
  walk(nodes, []);
  return map;
}

// 只提取"可预览"的叶子节点（有 URL 的图片/视频/文本，audio 与 pdf/zip 等不算）
// 用于图片/视频浏览器的上一张/下一张导航
export function flattenPreviewable(nodes: AsmrOneTrackNode[]): AsmrOneTrackNode[] {
  const out: AsmrOneTrackNode[] = [];
  const walk = (ns: AsmrOneTrackNode[]) => {
    for (const n of ns) {
      const type = (n.type ?? '').toLowerCase();
      const hasChildren = !!n.children && n.children.length > 0;
      if (hasChildren) {
        walk(n.children!);
      } else if (type !== 'folder' && !isAudioLeaf(n) && previewKindOf(n) && getPreviewUrl(n)) {
        out.push(n);
      }
    }
  };
  walk(nodes);
  return out;
}

/** 作品曲目树 → 可播放的在线 Track[]（「我的收听」续播也复用这份构建逻辑） */
export function buildOnlineTracks(
  nodes: AsmrOneTrackNode[],
  work: AsmrOneWorkDetails,
  localByStem?: Map<string, Track>,
) {
  const audioLeaves = flattenAudio(nodes);
  const vas = (work.vas ?? []).map(v => v.name).filter(Boolean).join(', ');
  // 每个音频对应的字幕（作品内字幕文件），播放时在「正在播放」页同步显示
  const subtitleMap = buildSubtitleMap(nodes);

  return audioLeaves.map(({ node: t, flatIdx }) => {
    // 第三行「当前播放文件名」：优先真实文件名，其次节点标题
    const trackFileName = (t.fileName ?? t.title ?? t.name ?? 'Unknown').trim();
    const stem = stemOf(trackFileName);
    // 已下载到本地 → 优先用本地文件（AudioEngine 检测到非 http 路径会走 local-media://）
    const local = stem ? localByStem?.get(stem) : undefined;

    // 在线展示字段统一以作品为准，保证播放条 / 历史的标题、声优、封面一致
    const meta: Omit<Track, 'id' | 'path'> = {
      fileName: local?.fileName ?? trackFileName,
      title: work.title,
      artist: vas || (work.circle?.name ?? ''),
      album: work.title,
      circle: work.circle?.name,
      duration: local?.duration || t.duration || 0,
      size: local?.size ?? t.size ?? 0,
      format: local?.format ?? '',
      bitrate: local?.bitrate,
      sampleRate: local?.sampleRate,
      channels: local?.channels,
      coverPath: local?.coverPath,
      trackNumber: flatIdx + 1,
      playCount: local?.playCount ?? 0,
      lastPlayedAt: local?.lastPlayedAt,
      addedAt: local?.addedAt ?? Date.now(),
      playbackPosition: local?.playbackPosition ?? 0,
      // 在线来源元数据 — 播放历史去重 / 进度回写都靠这两个字段
      sourceWorkId: work.id,
      sourceId: work.source_id,
      coverUrl: work.mainCoverUrl,
      // 标签随曲目带进播放历史，统计页按标签排行用
      tags: (work.tags ?? []).map((t) => t.name?.trim()).filter((n): n is string => !!n),
      subtitle: subtitleMap.get(t),
    };

    if (local) {
      // 保留本地 id：位置记忆会写回本地曲目，且 AudioEngine 能同步本地库
      return { ...local, ...meta, id: local.id };
    }

    return {
      ...meta,
      id: _onlineIdCounter--,
      // 关键: path 存 http URL, AudioEngine 检测到 http 开头就直接当 src
      path: getStreamUrl(t) ?? '',
    };
  });
}

/** 文件名去扩展名、小写化 — 用于在线节点与本地文件匹配 */
function stemOf(name: string): string {
  return name.trim().replace(/\.[a-z0-9]{1,6}$/i, '').toLowerCase();
}

/**
 * 把「当前作品对应的本地曲目」按文件名 stem 索引。
 * 归属判定：路径位于 <下载目录>/<RJ 号>/ 下，或曲目带相同 sourceId。
 */
function buildLocalByStem(tracks: Track[], rjCode: string | null): Map<string, Track> {
  const map = new Map<string, Track>();
  const key = (rjCode ?? '').toLowerCase();
  if (!key) return map;
  for (const t of tracks) {
    const pathKey = t.path.replace(/\\/g, '/').toLowerCase();
    const sameSource = (t.sourceId ?? '').toLowerCase() === key;
    if (!pathKey.includes(`/${key}/`) && !sameSource) continue;
    const name = (t.fileName || pathKey.split('/').pop() || '').trim();
    const stem = stemOf(name);
    if (stem && !map.has(stem)) map.set(stem, t);
  }
  return map;
}

export default function WorkDetailPage() {
  const {
    activeWork, activeTracks, activeTracksLoading, activeTrackError,
    closeWorkDetails,
  } = useDiscoverStore();
  const { setPlaylist } = usePlayerStore();
  const source = useDiscoverStore((s) => s.source);
  const libraryTracks = useLibraryStore(s => s.tracks);
  const [tab, setTab] = useState<DetailTab>('tracks');
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);

  // 我的评价（本地缓存回显 + 写回 asmr.one）
  const [myReview, setMyReview] = useState<MyReview | null>(null);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [syncingReview, setSyncingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [tagsExpanded, setTagsExpanded] = useState(false);

  // 切页时重置 tab
  useEffect(() => {
    setTab('tracks');
    setPlayingIdx(null);
    setTagsExpanded(false);
  }, [activeWork?.id]);

  // 切换作品时载入本地缓存的评价；没有缓存时按需同步一次
  useEffect(() => {
    let alive = true;
    setMyReview(null);
    setReviewError(null);
    setCommentOpen(false);
    setCommentDraft('');
    const workId = activeWork?.id;
    if (workId === undefined) return;

    void (async () => {
      const cached = await loadMyReview(workId);
      if (!alive) return;
      if (cached) { setMyReview(cached); return; }

      // 本地没有这条记录：可能是在网页端打过分的作品 —— 最多每 5 分钟拉一次 /review
      try {
        await ensureReviewsSynced(useDiscoverStore.getState().preferredEndpoint || undefined);
        if (!alive) return;
        setMyReview(await loadMyReview(workId));
      } catch (err: any) {
        // 已登录时把失败原因显示出来（未登录就保持安静，面板里点「同步」时会提示）
        if (alive && useDiscoverStore.getState().auth?.token) {
          setReviewError(`自动同步失败：${err?.message ?? '网络错误'}`);
        }
      }
    })();

    return () => { alive = false; };
  }, [activeWork?.id]);

  if (!activeWork) {
    return (
      <div className="flex items-center justify-center h-64 text-on-surface-variant">
        <button onClick={closeWorkDetails} className="text-primary hover:underline">
          ← 返回列表
        </button>
      </div>
    );
  }

  const w = activeWork;
  const circles = w.circle ? [w.circle] : [];
  const vas = w.vas ?? [];
  const tags = w.tags ?? [];
  const rjCode = formatRjCode(w.source_id);
  // 已下载到本地的曲目（按 RJ 目录归属），播放时优先用本地文件
  const localByStem = useMemo(() => buildLocalByStem(libraryTracks, rjCode), [libraryTracks, rjCode]);
  const localStems = useMemo(() => new Set(localByStem.keys()), [localByStem]);
  const avgRating = averageRating(w);

  /** 写回 asmr.one（评分 / 进度 / 评论），成功后同步本地缓存；失败保留错误提示 */
  const submitReview = async (patch: {
    rating?: number;
    progress?: string | null;
    reviewText?: string | null;
  }) => {
    if (!window.electronAPI || !activeWork) return;
    // asmr.one 的 review 端点只认它自己的作品 id；jp-asmr 的 id 不对应，不能写进去
    if (source === 'jpasmr') {
      setReviewError('jp-asmr 来源暂不支持评价');
      return;
    }
    setReviewSaving(true);
    setReviewError(null);
    try {
      const res = await window.electronAPI.asmrOne.markProgress({
        workId: activeWork.id,
        ...patch,
        preferredEndpoint: useDiscoverStore.getState().preferredEndpoint || undefined,
      });
      if (!res.ok) {
        setReviewError(res.error ?? '保存失败');
        return;
      }

      // 合并到本地缓存（null 表示清除该字段）
      const next: MyReview = { ...(myReview ?? { updatedAt: 0 }) };
      if ('rating' in patch) {
        if (patch.rating) next.rating = patch.rating; else delete next.rating;
      }
      if ('progress' in patch) {
        if (patch.progress) next.progress = patch.progress; else delete next.progress;
      }
      if ('reviewText' in patch) {
        if (patch.reviewText) next.reviewText = patch.reviewText; else delete next.reviewText;
      }
      next.updatedAt = Date.now();

      const empty = !next.rating && !next.progress && !next.reviewText;
      setMyReview(empty ? null : next);
      await saveMyReview(activeWork.id, empty ? null : next);
    } catch (err: any) {
      setReviewError(err?.message ?? '保存失败');
    } finally {
      setReviewSaving(false);
    }
  };

  /** 从 asmr.one 拉取「我的评价」，再回填当前作品（覆盖网页端打过的分/进度/评论） */
  const syncReview = async () => {
    if (!activeWork) return;
    setSyncingReview(true);
    setReviewError(null);
    try {
      await syncReviewsFromServer(useDiscoverStore.getState().preferredEndpoint || undefined, true);
      setMyReview(await loadMyReview(activeWork.id));
    } catch (err: any) {
      setReviewError(err?.message ?? '同步失败');
    } finally {
      setSyncingReview(false);
    }
  };

  /** 点声优 / 社团 / 标签 → 关闭详情并回到「在线发现」按该词搜索 */
  const searchByKeyword = (kw: string) => {
    const name = kw.trim();
    if (!name) return;
    const store = useDiscoverStore.getState();
    store.closeWorkDetails();
    store.setKeyword(name);
  };

  // 在线播放列表 + 字幕匹配只算一次：每次点播放都重建整棵树并重跑匹配会有明显延迟
  const onlineTracks = useMemo(
    () => buildOnlineTracks(activeTracks, w, localByStem),
    [activeTracks, w, localByStem],
  );

  const handlePlayAll = () => {
    if (onlineTracks.length === 0) return;
    setPlaylist(onlineTracks, 0);
    setPlayingIdx(0);
  };

  const handlePlayTrack = (idx: number) => {
    setPlaylist(onlineTracks, idx);
    setPlayingIdx(idx);
  };

  return (
    <div className="space-y-8 animate-fade-in">
      {/* 返回栏已上移到 App 布局（WorkDetailTopBar），不随内容滚动 */}
      {/* === Hero 区: 左封面 + 右信息 === */}
      <section className="flex gap-8">
        {/* 左: 封面 */}
        <div className="flex-shrink-0">
          <div className="w-72 aspect-square rounded-lg overflow-hidden bg-surface-container shadow-lg shadow-black/20 relative group">
            {w.mainCoverUrl ? (
              <img
                src={w.mainCoverUrl}
                alt={w.title}
                className="w-full h-full object-cover"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-primary-container to-secondary-container flex items-center justify-center">
                <svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-on-primary-container/40">
                  <circle cx="12" cy="12" r="10" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </div>
            )}
            {/* NSFW 遮罩 */}
            {w.nsfw && (
              <div className="absolute top-3 left-3 px-2 py-1 rounded text-[10px] bg-error text-on-error font-bold">
                NSFW
              </div>
            )}
            {/* 时长角标 */}
            {w.duration > 0 && (
              <div className="absolute bottom-3 right-3 px-2 py-0.5 rounded bg-black/70 text-[11px] text-white">
                {fmtDur(w.duration)}
              </div>
            )}
          </div>

          {/* 下方按钮组 */}
          <div className="mt-4 space-y-2">
            <button
              onClick={handlePlayAll}
              disabled={activeTracksLoading || activeTracks.length === 0}
              className="w-full h-11 rounded-full bg-primary text-on-primary font-medium hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
              全部播放
            </button>
            <AddToPlaylistButton
              tracks={onlineTracks}
              className="w-full h-9 rounded-full bg-surface-container text-xs font-medium text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface flex items-center justify-center gap-1 transition-colors"
            />
          </div>
        </div>

        {/* 右: 信息 */}
        <div className="flex-1 min-w-0 space-y-3">
          {/* 标题 */}
          <div>
            <h1 className="text-2xl font-bold text-on-surface leading-tight">
              {w.title}
            </h1>
            {rjCode && (
              <span className="inline-block mt-2 text-xs px-2 py-0.5 rounded bg-surface-container-high text-on-surface-variant font-mono">
                {rjCode}
              </span>
            )}
          </div>

          {/* 声优 */}
          {vas.length > 0 && (
            <div className="flex items-start gap-2">
              <span className="text-xs text-on-surface-variant w-10 flex-shrink-0 mt-0.5">声优</span>
              <div className="flex-1 flex flex-wrap gap-1.5">
                {vas.map(v => (
                  <button
                    key={v.id ?? v.name}
                    type="button"
                    onClick={() => searchByKeyword(v.name)}
                    title={`搜索声优「${v.name}」`}
                    className="text-sm text-primary hover:underline text-left"
                  >
                    {v.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 社团 */}
          {circles.length > 0 && (
            <div className="flex items-start gap-2">
              <span className="text-xs text-on-surface-variant w-10 flex-shrink-0 mt-0.5">社团</span>
              <div className="flex-1">
                {circles.map(c => (
                  <button
                    key={c.id ?? c.name}
                    type="button"
                    onClick={() => searchByKeyword(c.name)}
                    title={`搜索社团「${c.name}」`}
                    className="text-sm text-on-surface hover:text-primary hover:underline text-left"
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 标签 */}
          {tags.length > 0 && (
            <div className="flex items-start gap-2">
              <span className="text-xs text-on-surface-variant w-10 flex-shrink-0 mt-0.5">标签</span>
              <div className="flex-1 flex flex-wrap gap-1.5">
                {(tagsExpanded ? tags : tags.slice(0, 12)).map(t => (
                  <button
                    key={t.id ?? t.name}
                    type="button"
                    onClick={() => searchByKeyword(t.name)}
                    title={`搜索标签「#${t.name}」`}
                    className="text-[11px] px-1.5 py-0.5 rounded-full bg-surface-container text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container transition-colors"
                  >
                    #{t.name}
                  </button>
                ))}
                {tags.length > 12 && !tagsExpanded && (
                  <button
                    type="button"
                    onClick={() => setTagsExpanded(true)}
                    title={`展开剩余 ${tags.length - 12} 个标签`}
                    className="text-[11px] px-1.5 py-0.5 rounded-full bg-surface-container-high text-primary hover:bg-primary-container hover:text-on-primary-container transition-colors"
                  >
                    +{tags.length - 12}
                  </button>
                )}
                {tagsExpanded && tags.length > 12 && (
                  <button
                    type="button"
                    onClick={() => setTagsExpanded(false)}
                    className="text-[11px] px-1.5 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors"
                  >
                    收起
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 元信息网格 */}
          <div className="grid grid-cols-4 gap-x-4 gap-y-2.5 pt-3 border-t border-outline-variant">
            <MetaItem label="价格" value={w.price ? `¥${w.price}` : '免费'} />
            <MetaItem label="评分" value={avgRating ? `${avgRating.toFixed(1)} ★` : '—'} />
            <MetaItem label="下载" value={w.dl_count?.toLocaleString() ?? '—'} />
            <MetaItem label="时长" value={fmtDur(w.duration)} />
            <MetaItem label="发布" value={w.release ?? '—'} />
            <MetaItem label="试听" value={w.sample_count?.toString() ?? '—'} />
            <MetaItem label="形式" value={w.dlf_count ? `${w.dlf_count} 文件` : '—'} />
            <MetaItem label="ASMR" value={w.is_bgm ? '含 BGM' : '纯语音'} />
          </div>

          {/* 我的评价：横排紧凑布局（写回 asmr.one 的 /review），放在元信息之后 */}
          <div className="pt-3 border-t border-outline-variant space-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-xs text-on-surface-variant">我的评价</span>

              {/* 星级 + 平均分 */}
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((n) => {
                  const active = (myReview?.rating ?? 0) >= n;
                  return (
                    <button
                      key={n}
                      type="button"
                      disabled={reviewSaving}
                      onClick={() => submitReview({ rating: n })}
                      className={`text-base leading-none transition-colors disabled:opacity-50 ${
                        active ? 'text-warning' : 'text-on-surface-variant/40 hover:text-warning/70'
                      }`}
                      title={`${n} 星`}
                    >
                      ★
                    </button>
                  );
                })}
              </div>

              {/* 收听状态 */}
              <div className="flex items-center gap-1">
                {PROGRESS_OPTIONS.map((opt) => {
                  const active = !!myReview?.progress && progressLabel(myReview.progress) === opt.label;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={reviewSaving}
                      onClick={() => submitReview({ progress: active ? null : progressValueForLabel(opt.label) })}
                      className={`px-2 h-6 rounded-md text-[11px] transition-colors disabled:opacity-50 ${
                        active
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                      }`}
                      title={active ? '再点一次清除当前状态' : `标记为${opt.label}`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* 评论入口 */}
              <button
                type="button"
                onClick={() => {
                  setCommentOpen((v) => !v);
                  setCommentDraft(myReview?.reviewText ?? '');
                }}
                className="flex items-center gap-1 text-xs text-on-surface-variant hover:text-primary transition-colors"
              >
                <span className="leading-none">✎</span>
                {myReview?.reviewText ? '编辑评论' : '写评论'}
              </button>

              {/* 同步 */}
              <button
                type="button"
                onClick={syncReview}
                disabled={syncingReview || reviewSaving}
                className="p-1 rounded-sm text-on-surface-variant/60 hover:text-primary hover:bg-surface-container transition-colors disabled:opacity-50"
                title={syncingReview ? '正在从 asmr.one 同步…' : '从 asmr.one 同步我的评分 / 进度 / 评论'}
              >
                <span className={`inline-block leading-none ${syncingReview ? 'animate-spin' : ''}`}>⟳</span>
              </button>

              {reviewSaving && <span className="text-[11px] text-on-surface-variant/70">保存中</span>}
            </div>

            {myReview?.progress && !PROGRESS_OPTIONS.some((o) => o.label === progressLabel(myReview.progress)) && (
              <p className="text-[11px] text-on-surface-variant">当前状态：{progressLabel(myReview.progress)}</p>
            )}

            {commentOpen && (
              <div className="space-y-2">
                <textarea
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder="写点听后感…"
                  className="w-full bg-surface-container-high rounded-lg px-3 py-2 text-xs text-on-surface border border-outline-variant focus:border-primary focus:outline-none resize-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCommentOpen(false)}
                    className="px-3 py-1 rounded-full text-xs text-on-surface-variant hover:bg-surface-container-high"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={reviewSaving}
                    onClick={async () => {
                      await submitReview({ reviewText: commentDraft.trim() || null });
                      setCommentOpen(false);
                    }}
                    className="px-3 py-1 rounded-full text-xs bg-primary text-on-primary disabled:opacity-50"
                  >
                    保存
                  </button>
                </div>
              </div>
            )}

            {myReview?.reviewText && !commentOpen && (
              <p className="text-[11px] text-on-surface-variant/80 line-clamp-1" title={myReview.reviewText}>
                {myReview.reviewText}
              </p>
            )}

            {reviewError && <p className="text-[11px] text-error">{reviewError}</p>}
          </div>

          {/* 外部链接 */}
          {w.source_id && (
            <div className="flex gap-4 text-xs text-on-surface-variant pt-1">
              <a
                href={source === 'jpasmr'
                  ? `https://japaneseasmr.com/${w.id}/`
                  : `https://www.asmr.one/work/${w.source_id}`}
                target="_blank"
                rel="noopener"
                className="hover:text-primary hover:underline"
              >
                {source === 'jpasmr' ? '↗ japaneseasmr.com 原页' : '↗ asmr.one 原页'}
              </a>
            </div>
          )}
        </div>
      </section>

      {/* === Tabs === */}
      <div className="border-b border-outline-variant">
        <div className="flex gap-6">
          {[
            { id: 'tracks', label: `曲目${activeTracks.length > 0 ? ` (${activeTracks.length})` : ''}` },
            { id: 'description', label: '描述' },
            { id: 'info', label: '详细信息' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as DetailTab)}
              className={`pb-3 text-sm font-medium transition-colors relative ${
                tab === t.id
                  ? 'text-primary border-b-2 border-primary'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* === Tab Content === */}
      {tab === 'tracks' && <TracksPanel
        tracks={activeTracks}
        loading={activeTracksLoading}
        error={activeTrackError}
        workTitle={w.title}
        workArtist={vas.map(v => v.name).filter(Boolean).join(', ') || w.circle?.name || ''}
        workCircle={w.circle?.name || ''}
        workCoverUrl={w.mainCoverUrl}
        rjCode={rjCode}
        localStems={localStems}
        playingIdx={playingIdx}
        onPlayAll={handlePlayAll}
        onPlayTrack={handlePlayTrack}
      />}

      {tab === 'description' && <DescriptionPanel work={w} />}
      {tab === 'info' && <InfoPanel work={w} />}

      {/* 相似作品：用当前作品的前两个标签查公开标签端点，取同标签作品 */}
      <SimilarWorks work={w} />
    </div>
  );
}

/**
 * 相似作品（基于标签）。
 * asmr.one 没有公开的「相关作品」端点，这里用作品自身标签走 `/works?tag=`，
 * 取前两个标签的结果合并去重（排除当前作品），最多展示 8 部。
 */
function SimilarWorks({ work }: { work: AsmrOneWorkDetails }) {
  const [items, setItems] = useState<AsmrOneWorkDetails[]>([]);
  const [loading, setLoading] = useState(false);
  const loadWorkDetails = useDiscoverStore((s) => s.loadWorkDetails);
  // 相似作品走 asmr.one 的标签端点，对 jp-asmr 作品没有意义（会混入无关结果）
  const source = useDiscoverStore((s) => s.source);

  const tagNames = useMemo(
    () => (work.tags ?? []).map((t) => (t.name ?? '').trim()).filter(Boolean).slice(0, 2),
    [work.tags],
  );
  const tagKey = tagNames.join('|');

  useEffect(() => {
    if (source === 'jpasmr' || tagNames.length === 0 || !window.electronAPI) { setItems([]); return; }
    let alive = true;
    setLoading(true);
    const endpoint = useDiscoverStore.getState().preferredEndpoint || undefined;
    void (async () => {
      try {
        const results = await Promise.all(
          tagNames.map((tag) => window.electronAPI.asmrOne.getByTag({ tag, page: 1, preferredEndpoint: endpoint })),
        );
        if (!alive) return;
        const seen = new Set<number>([work.id]);
        const merged: AsmrOneWorkDetails[] = [];
        for (const res of results) {
          if (!res.ok) continue;
          for (const item of res.data.works) {
            if (seen.has(item.id)) continue;
            seen.add(item.id);
            merged.push(item);
            if (merged.length >= 8) break;
          }
          if (merged.length >= 8) break;
        }
        setItems(merged);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
    // tagNames 由 tagKey 决定，避免数组引用变化导致重复请求
  }, [tagKey, work.id, source]);

  if (source === 'jpasmr' || tagNames.length === 0) return null;
  if (loading && items.length === 0) {
    return (
      <section className="mt-8">
        <h3 className="text-sm font-semibold text-on-surface mb-3">相似作品</h3>
        <p className="text-xs text-on-surface-variant">加载中…</p>
      </section>
    );
  }
  if (items.length === 0) return null;

  return (
    <section className="mt-8">
      <div className="flex items-baseline gap-2 mb-3">
        <h3 className="text-sm font-semibold text-on-surface">相似作品</h3>
        <span className="text-[11px] text-on-surface-variant">
          来自标签 {tagNames.map((t) => `#${t}`).join(' · ')}
        </span>
      </div>
      <div className="grid grid-cols-4 lg:grid-cols-8 gap-3">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => void loadWorkDetails(item)}
            className="group text-left"
            title={item.title}
          >
            <div className="aspect-square rounded-lg overflow-hidden bg-surface-container mb-1.5 group-hover:scale-[1.03] transition-transform">
              {item.mainCoverUrl ? (
                <img
                  src={item.mainCoverUrl}
                  alt={item.title}
                  loading="lazy"
                  className="w-full h-full object-cover"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              ) : null}
            </div>
            <p className="text-[11px] text-on-surface truncate">{item.title}</p>
            <p className="text-[11px] text-on-surface-variant truncate">{item.circle?.name ?? ''}</p>
          </button>
        ))}
      </div>
    </section>
  );
}

// === 子组件 ===

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] text-on-surface-variant uppercase tracking-wide">{label}</div>
      <div className="text-sm text-on-surface font-medium mt-0.5">{value}</div>
    </div>
  );
}

export function TracksPanel({
  tracks, loading, error, workTitle, workArtist, workCircle, workCoverUrl,
  rjCode, localStems = new Set<string>(), playingIdx, onPlayAll, onPlayTrack,
}: {
  tracks: AsmrOneTrackNode[];
  loading: boolean;
  error: string | null;
  workTitle: string;
  workArtist?: string;
  workCircle?: string;
  workCoverUrl?: string;
  rjCode: string | null;
  localStems?: Set<string>;
  playingIdx: number | null;
  onPlayAll: () => void;
  onPlayTrack: (idx: number) => void;
}) {
  const [previewNode, setPreviewNode] = useState<AsmrOneTrackNode | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [downloadMsg, setDownloadMsg] = useState<string | null>(null);
  const [downloadedFiles, setDownloadedFiles] = useState<string[]>([]);

  // 正在下载的文件：node → 进度（用于行内的环形进度 + 禁止二次点击）
  const [activeDownloads, setActiveDownloads] = useState<
    Map<AsmrOneTrackNode, { received: number; total: number }>
  >(new Map());
  // 下载任务 id → node（进度事件只带 id）
  const taskNodeRef = useRef<Map<string, AsmrOneTrackNode>>(new Map());

  /** 记录「这个文件正在下载」：行内显示环形进度，并阻止重复点击 */
  const markDownloadStarted = (node: AsmrOneTrackNode, taskId: string) => {
    taskNodeRef.current.set(taskId, node);
    setActiveDownloads((prev) => new Map(prev).set(node, { received: 0, total: 0 }));
  };

  const markDownloadFinished = (taskId: string) => {
    const node = taskNodeRef.current.get(taskId);
    if (!node) return;
    taskNodeRef.current.delete(taskId);
    setActiveDownloads((prev) => {
      const next = new Map(prev);
      next.delete(node);
      return next;
    });
  };

  // ⚠️ 必须在所有条件 return 之前调用 hooks — React Hooks 规则: 每次渲染调用数量必须一致
  // 只统计真正可播放的音轨（字幕 / 文本 / 图片不算）
  const audioCount = useMemo(() => flattenAudio(tracks).length, [tracks]);
  // 视频附赠品数量（仅用于概览提示，不参与播放队列）
  const videoCount = useMemo(() => countVideo(tracks), [tracks]);

  // 所有可预览文件的扁平列表 — 用于上一张/下一张导航
  const previewableList = useMemo(() => flattenPreviewable(tracks), [tracks]);

  // 可下载的音频叶子（无 mediaDownloadUrl 的试听节点跳过）— 用于「本地 x/y」统计
  const audioDownloadable = useMemo(() => flattenDownloadable(tracks), [tracks]);

  // 所有可下载文件：音频 + 图片 / 字幕 / 文本等（非音频用原始文件名，同样镜像在线目录结构）
  const downloadableAll = useMemo(() => flattenDownloadableFiles(tracks), [tracks]);

  // 每个文件在在线目录树里的位置（下载时镜像同样的目录层级）
  const folderPathMap = useMemo(() => buildFolderPathMap(tracks), [tracks]);

  // 已下载文件以磁盘实际文件为准（RJ 号目录），不只依赖本应用的任务记录
  const loadDownloaded = useCallback(async () => {
    if (!rjCode || !window.electronAPI) { setDownloadedFiles([]); return; }
    const res = await window.electronAPI.download.listWorkFiles({ rjCode });
    setDownloadedFiles(res.ok && res.data ? res.data : []);
  }, [rjCode]);

  useEffect(() => { void loadDownloaded(); }, [loadDownloaded]);

  // 下载历史被清除 / 窗口重新获得焦点（用户可能在资源管理器里删了文件）时重新读盘，
  // 避免「已下载」标记停留在旧状态
  useEffect(() => {
    const refresh = () => { void loadDownloaded(); };
    window.addEventListener('downloads:refresh', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('downloads:refresh', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [loadDownloaded]);

  // 下载完成事件到达后稍等片刻再读目录（主进程已 rename 落盘）
  useEffect(() => {
    if (!window.electronAPI) return;
    const unsub = window.electronAPI.onDownloadComplete(() => {
      setTimeout(() => { void loadDownloaded(); }, 800);
    });
    return unsub;
  }, [loadDownloaded]);

  // 订阅下载进度：已点击的文件在行内显示环形进度，结束（完成 / 失败）后恢复按钮
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    const unsubProgress = api.onDownloadProgress((e) => {
      const node = taskNodeRef.current.get(e.id);
      if (!node) return;
      // 取消 / 失败：立刻把进度环换回下载按钮（可重试）
      if (e.state === 'cancelled' || e.state === 'error') { markDownloadFinished(e.id); return; }
      setActiveDownloads((prev) => {
        const cur = prev.get(node);
        if (!cur) return prev;
        const next = new Map(prev);
        next.set(node, { received: e.received ?? cur.received, total: e.total ?? cur.total });
        return next;
      });
    });
    const unsubComplete = api.onDownloadComplete((e) => { markDownloadFinished(e.id); });
    const unsubError = api.onDownloadError((e) => { markDownloadFinished(e.id); });

    return () => { unsubProgress(); unsubComplete(); unsubError(); };
  }, []);

  const downloadedStems = useMemo(
    () => downloadedFiles.map(f => f.replace(/\.[a-z0-9]{1,6}$/i, '').toLowerCase()),
    [downloadedFiles],
  );

  const isDownloaded = (node: AsmrOneTrackNode) => {
    const raw = (node.fileName ?? node.title ?? '').trim();
    if (!raw) return false;
    const stem = raw.replace(/\.[a-z0-9]{1,6}$/i, '').toLowerCase();
    return !!stem && downloadedStems.some(d => d.includes(stem));
  };

  // 下载全部时跳过磁盘上已存在的文件（音频与非音频都参与）
  const missingDownloads = downloadableAll.filter((node) => !isDownloaded(node));
  // 仅音频的待下载列表：批量下载时可只下音频，避免把台本 / 封面一并拉下来
  const missingAudioDownloads = audioDownloadable.filter((node) => !isDownloaded(node));

  // 已入库的本地曲目（播放时会优先使用本地文件）
  const hasLocal = (node: AsmrOneTrackNode) => {
    const name = (node.fileName ?? node.title ?? '').trim();
    return !!name && localStems.has(stemOf(name));
  };
  const localPlayableCount = audioDownloadable.filter((node) => hasLocal(node)).length;

  /** 下载保存一律用在线端的原始文件名（作品名已体现在上级文件夹 / 目录结构里，不再加前缀） */
  const downloadTitleFor = (node: AsmrOneTrackNode): string => {
    return (node.fileName ?? node.title ?? node.name ?? '').trim() || 'file';
  };

  const toastDownload = (msg: string) => {
    setDownloadMsg(msg);
    setTimeout(() => setDownloadMsg(null), 4000);
  };

  // 重新进入页面时恢复「下载中」状态：按标题匹配队列中 / 正在下载的任务，
  // 否则切走再回来会看不到进度、还能再点一次导致重复下载
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    let alive = true;
    void api.download.list().then((list) => {
      if (!alive) return;
      const byTitle = new Map<string, AsmrOneTrackNode>();
      for (const n of downloadableAll) byTitle.set(downloadTitleFor(n), n);
      for (const t of list) {
        if (t.state !== 'queued' && t.state !== 'downloading') continue;
        const node = byTitle.get(t.title);
        if (!node) continue;
        taskNodeRef.current.set(t.id, node);
        setActiveDownloads((prev) => new Map(prev).set(node, { received: t.received, total: t.total }));
      }
    });
    return () => { alive = false; };
  }, [downloadableAll]);

  const handleDownloadNode = async (node: AsmrOneTrackNode) => {
    if (!node.mediaDownloadUrl || !window.electronAPI) return;
    // 已在下载中：忽略点击，避免同一文件重复入队
    if (activeDownloads.has(node)) return;
    if (isDownloaded(node)) {
      toastDownload('该文件已存在于下载目录');
      return;
    }
    const res = await window.electronAPI.download.start({
      url: node.mediaDownloadUrl,
      title: downloadTitleFor(node),
      subDir: rjCode ?? undefined,
      // 保持在线文件的目录结构（RJ 目录下的各层文件夹）
      folderPath: folderPathMap.get(node) ?? [],
      // 下载的音频没有内嵌标签：把作品信息随任务带到主进程，入库时回填本地库
      workMeta: {
        title: workTitle,
        artist: workArtist || undefined,
        circle: workCircle || undefined,
        sourceId: rjCode ?? undefined,
        coverUrl: workCoverUrl || undefined,
      },
    });
    if (res.ok && res.data) {
      if (res.data.skipped) {
        // 主进程发现下载目录已有同名文件：跳过，不再显示进度环
        void loadDownloaded();
      } else {
        markDownloadStarted(node, res.data.id);
      }
    }
    toastDownload(res.ok
      ? (res.data?.skipped ? '文件已存在，已跳过' : `已加入下载队列：${node.fileName ?? node.title ?? ''}`)
      : `下载失败：${res.error}`);
  };

  const handleDownloadAll = async (nodes: AsmrOneTrackNode[]) => {
    if (!window.electronAPI) return;
    setDownloadingAll(true);
    let ok = 0;
    let fail = 0;
    let skippedAny = false;
    try {
      for (const node of nodes) {
        // 已经在下载的条目跳过，避免重复入队
        if (activeDownloads.has(node)) continue;
        const res = await window.electronAPI.download.start({
          url: node.mediaDownloadUrl!,
          title: downloadTitleFor(node),
          subDir: rjCode ?? undefined,
          // 保持在线文件的目录结构（RJ 目录下的各层文件夹）
          folderPath: folderPathMap.get(node) ?? [],
          // 下载的音频没有内嵌标签：把作品信息随任务带到主进程，入库时回填本地库
          workMeta: {
            title: workTitle,
            artist: workArtist || undefined,
            circle: workCircle || undefined,
            sourceId: rjCode ?? undefined,
            coverUrl: workCoverUrl || undefined,
          },
        });
        if (res.ok && res.data) {
          ok++;
          if (res.data.skipped) skippedAny = true;
          else markDownloadStarted(node, res.data.id);
        } else fail++;
      }
      if (skippedAny) void loadDownloaded();
    } finally {
      setDownloadingAll(false);
    }
    toastDownload(
      nodes.length === 0
        ? '所有文件均已下载'
        : `已加入下载队列 ${ok} 个任务${fail ? `，${fail} 个失败` : ''}`,
    );
  };

  if (loading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-3 rounded-lg">
            <div className="w-6 h-6 bg-surface-container animate-pulse" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-2/3 bg-surface-container rounded-sm animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="m3-surface p-6 text-center text-error">
        ⚠️ {error}
      </div>
    );
  }

  if (tracks.length === 0) {
    return (
      <div className="m3-surface p-8 text-center text-on-surface-variant">
        <div className="text-4xl mb-2">🎵</div>
        <p>暂无试听曲目</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center gap-3">
        <p className="text-sm text-on-surface-variant">
          📁 {tracks.length} 个目录 · 🎵 {audioCount} 首音频
          {videoCount > 0 && ` · 🎬 ${videoCount} 个视频`}
          {audioDownloadable.length > 0 &&
            ` · 💾 本地 ${localPlayableCount}/${audioDownloadable.length}`}
          {downloadableAll.length > 0 &&
            missingDownloads.length > 0 &&
            ` · ⬇ 待下载 ${missingDownloads.length}`}
        </p>
        <div className="flex items-center gap-4 flex-shrink-0">
          {audioCount > 0 && (
            <button
              onClick={onPlayAll}
              className="text-sm text-primary hover:underline flex items-center gap-1"
            >
              ▶ 全部播放
            </button>
          )}
          {downloadableAll.length > 0 && (
            missingDownloads.length === 0 ? (
              <span className="text-sm text-tertiary">✓ 已全部下载</span>
            ) : missingAudioDownloads.length === missingDownloads.length ? (
              <button
                onClick={() => handleDownloadAll(missingDownloads)}
                disabled={downloadingAll}
                className="text-sm text-primary hover:underline flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {downloadingAll
                  ? '⏳ 加入中…'
                  : `⬇ 下载${missingDownloads.length === downloadableAll.length ? '全部' : '缺失'} (${missingDownloads.length})`}
              </button>
            ) : (
              <div className="flex items-center gap-3 text-sm">
                <button
                  onClick={() => handleDownloadAll(missingAudioDownloads)}
                  disabled={downloadingAll || missingAudioDownloads.length === 0}
                  className="text-primary hover:underline flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  title="只下载音频文件（不含字幕 / 图片 / 台本）"
                >
                  {downloadingAll ? '⏳' : `⬇ 仅音频 (${missingAudioDownloads.length})`}
                </button>
                <button
                  onClick={() => handleDownloadAll(missingDownloads)}
                  disabled={downloadingAll}
                  className="text-on-surface-variant hover:text-primary hover:underline flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                  title="音频 + 字幕 / 图片 / 台本等全部文件"
                >
                  ⬇ 全部 ({missingDownloads.length})
                </button>
              </div>
            )
          )}
        </div>
      </div>

      {downloadMsg && (
        <p className="text-xs text-primary bg-primary-container/30 rounded-lg px-3 py-2">
          {downloadMsg}
        </p>
      )}

      <div className="rounded-xl border border-outline-variant/40 overflow-hidden">
        {(() => {
          // 先算所有 audio 叶子的扁平索引
          const allAudio = flattenAudio(tracks);
          const audioIdxMap = new Map<AsmrOneTrackNode, number>();
          allAudio.forEach(({ node, flatIdx }) => audioIdxMap.set(node, flatIdx));

          const renderRows = (ns: AsmrOneTrackNode[], depth: number, openSet: Set<AsmrOneTrackNode>): JSX.Element[] =>
            ns.map((node, i) => (
              <TrackNodeRow
                key={`${depth}-${i}`}
                node={node}
                depth={depth}
                defaultExpanded={openSet.has(node)}
                audioFlatIdx={audioIdxMap.get(node)}
                playingIdx={playingIdx}
                onPlayTrack={onPlayTrack}
                onPreview={setPreviewNode}
                onDownload={handleDownloadNode}
                downloaded={isDownloaded(node)}
                localPlayable={hasLocal(node)}
                downloadProgress={activeDownloads.get(node)}
                renderChildren={(children, d) => renderRows(children, d, openSet)}
              />
            ));

          // 只展开主内容目录（附赠品保持折叠），避免一进来铺满整个目录树
          return renderRows(tracks, 0, pickDefaultExpandedFolders(tracks));
        })()}
      </div>

      {/* 文件预览 Modal — 传入全部可预览节点支持上一张/下一张导航 */}
      {previewNode && (
        <FilePreviewModal
          node={previewNode}
          allPreviewable={previewableList}
          onSelect={setPreviewNode}
          onClose={() => setPreviewNode(null)}
        />
      )}
    </div>
  );
}

// === 递归行: folder 可折叠, audio 可播放, 其他类型点击预览 ===
function TrackNodeRow({
  node, depth, audioFlatIdx, playingIdx, onPlayTrack, onPreview, onDownload, downloaded, localPlayable, downloadProgress, renderChildren, defaultExpanded,
}: {
  node: AsmrOneTrackNode;
  depth: number;
  audioFlatIdx: number | undefined;
  playingIdx: number | null;
  onPlayTrack: (idx: number) => void;
  onPreview: (node: AsmrOneTrackNode) => void;
  onDownload: (node: AsmrOneTrackNode) => void;
  downloaded: boolean;
  localPlayable: boolean;
  /** 下载中：显示环形进度并禁用下载按钮 */
  downloadProgress?: { received: number; total: number };
  renderChildren: (ns: AsmrOneTrackNode[], depth: number) => JSX.Element[];
  /** 初始是否展开：只对主内容目录链为 true，附赠品目录默认折叠 */
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded ?? false);
  const hasChildren = node.children && node.children.length > 0;
  const isFolder = (node.type ?? '').toLowerCase() === 'folder' || hasChildren;
  const isAudio = isAudioLeaf(node);
  const title = (node.title ?? node.name ?? node.fileName ?? '').trim();
  const isPlaying = audioFlatIdx !== undefined && playingIdx === audioFlatIdx;
  const isPreviewable = !isFolder && !isAudio && !!getPreviewUrl(node);
  // 只有真正有动作的行才进入 Tab 顺序，纯展示行保持不可聚焦
  const interactive = isFolder || (isAudio && audioFlatIdx !== undefined) || isPreviewable;

  const handleClick = () => {
    if (isFolder) {
      setExpanded(!expanded);
    } else if (isAudio && audioFlatIdx !== undefined) {
      onPlayTrack(audioFlatIdx);
    } else if (isPreviewable) {
      onPreview(node);
    }
  };

  return (
    <>
      {/* 行内含下载按钮，不能用 role="button" 覆盖子树语义 */}
      <div
        tabIndex={interactive ? 0 : undefined}
        className={`flex items-center gap-2 px-3 py-2 text-sm transition-colors ${
          isPlaying ? 'bg-primary-container/40' :
          isFolder ? 'cursor-pointer hover:bg-surface-container' :
          isAudio ? 'cursor-pointer hover:bg-surface-container' :
          isPreviewable ? 'cursor-pointer hover:bg-surface-container text-on-surface' :
          'opacity-60'
        } ${interactive ? 'clickable-row' : ''} ${depth === 0 ? 'border-b border-outline-variant/30 last:border-b-0' : ''}`}
        style={{ paddingLeft: `${12 + depth * 20}px` }}
        onClick={handleClick}
        onKeyDown={interactive ? activateOnKeyDown(handleClick) : undefined}
      >
        {/* 折叠箭头 */}
        {isFolder ? (
          <svg
            width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            className={`text-on-surface-variant flex-shrink-0 transition-transform ${expanded ? 'rotate-90' : ''}`}
          >
            <path d="M9 18l6-6-6-6" />
          </svg>
        ) : (
          <span className="w-3.5 flex-shrink-0" />
        )}

        {/* 图标 */}
        <span className="flex-shrink-0 text-base leading-none">
          {isFolder ? '📁' : isPlaying ? '▶️' : isAudio ? '🎵' :
           (node.type ?? '').toLowerCase() === 'image' ? '🖼️' :
           (node.type ?? '').toLowerCase() === 'video' ? '🎬' :
           (node.type ?? '').toLowerCase() === 'text' || (node.type ?? '').toLowerCase() === 'txt' || (node.type ?? '').toLowerCase() === 'subtitle' ? '📄' : '📦'}
        </span>

        {/* 标题 */}
        <span className={`flex-1 min-w-0 truncate ${
          isFolder ? 'font-medium text-on-surface' :
          isAudio || isPreviewable ? 'text-on-surface' :
          'text-on-surface-variant'
        }`} title={title}>
          {title || '(未命名)'}
        </span>

        {/* 时长 */}
        {node.duration ? (
          <span className="text-xs text-on-surface-variant tabular-nums flex-shrink-0">
            {fmtDurFull(node.duration)}
          </span>
        ) : null}

        {/* 数量角标 (folder 显示子 audio 数) */}
        {isFolder && hasChildren ? (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant flex-shrink-0">
            {countAudio(node.children!)}
          </span>
        ) : null}

        {/* 播放按钮 (仅 audio 叶子) */}
        {isAudio ? (
          <button
            onClick={(e) => { e.stopPropagation(); if (audioFlatIdx !== undefined) onPlayTrack(audioFlatIdx); }}
            className="w-7 h-7 rounded-full bg-surface-container-high hover:bg-primary hover:text-on-primary flex items-center justify-center flex-shrink-0 transition-colors"
            title="试听"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          </button>
        ) : null}

        {/* 预览按钮 (可预览的非 audio)：放在下载之前，保证「下载」统一在最右侧 */}
        {isPreviewable ? (
          <button
            onClick={(e) => { e.stopPropagation(); onPreview(node); }}
            className="w-7 h-7 rounded-full bg-surface-container-high hover:bg-primary hover:text-on-primary flex items-center justify-center flex-shrink-0 transition-colors"
            title="预览"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
        ) : null}

        {/* 下载按钮 / 本地标记：音频与非音频文件都可下载（非音频按原始文件名保存） */}
        {node.mediaDownloadUrl ? (
          downloadProgress ? (
            // 已点击下载：显示环形进度，不再提供按钮（点击无效，避免重复入队）
            <DownloadProgressRing received={downloadProgress.received} total={downloadProgress.total} />
          ) : isAudio && localPlayable ? (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded bg-tertiary-container text-on-tertiary-container flex-shrink-0"
              title="播放将使用已下载的本地文件"
            >
              ✓ 本地
            </span>
          ) : downloaded ? (
            <span
              className="text-[10px] px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant flex-shrink-0"
              title="已下载到磁盘"
            >
              ✓ 已下载
            </span>
          ) : (
            <button
              onClick={(e) => { e.stopPropagation(); onDownload(node); }}
              className="w-7 h-7 rounded-full bg-surface-container-high hover:bg-secondary hover:text-on-secondary flex items-center justify-center flex-shrink-0 transition-colors"
              title={isAudio ? '下载音频' : '下载文件'}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3v12" />
                <path d="m7 10 5 5 5-5" />
                <path d="M5 21h14" />
              </svg>
            </button>
          )
        ) : null}
      </div>

      {/* 子节点 */}
      {isFolder && expanded && hasChildren && (
        <div>{renderChildren(node.children!, depth + 1)}</div>
      )}
    </>
  );
}

function countAudio(nodes: AsmrOneTrackNode[]): number {
  let c = 0;
  for (const n of nodes) {
    if (n.children?.length) c += countAudio(n.children);
    else if (isAudioLeaf(n)) c++;
  }
  return c;
}

/** 附赠品目录：特典、图片、视频、台本等，默认不展开 */
const BONUS_DIR_PATTERN = /(特典|おまけ|オマケ|omake|bonus|extra|gift|画像|イラスト|壁紙|wallpaper|image|img|picture|photo|ジャケット|jacket|package|パッケージ|チラシ|台本|脚本|script|text|txt|pdf|readme|説明|紹介|sample|サンプル|logo|ロゴ|動画|映像|movie|video|mp4|webm|m4v)/i;

function nodeLabel(n: AsmrOneTrackNode): string {
  return (n.title ?? n.name ?? n.fileName ?? '').trim();
}

function isFolderNode(n: AsmrOneTrackNode): boolean {
  return (n.type ?? '').toLowerCase() === 'folder' || !!n.children?.length;
}

function countMp3(nodes: AsmrOneTrackNode[]): number {
  let c = 0;
  for (const n of nodes) {
    if (n.children?.length) c += countMp3(n.children);
    else if (isAudioLeaf(n) && /\.mp3$/i.test(nodeLabel(n))) c++;
  }
  return c;
}

/** 视频叶子数量（用于目录概览 / 纯视频作品的默认展开） */
function countVideo(nodes: AsmrOneTrackNode[]): number {
  let c = 0;
  for (const n of nodes) {
    if (n.children?.length) c += countVideo(n.children);
    else if (previewKindOf(n) === 'video' && getPreviewUrl(n)) c++;
  }
  return c;
}

/** 可预览的非音频叶子数量（图片 / 视频 / 文本） */
function countPreviewable(nodes: AsmrOneTrackNode[]): number {
  let c = 0;
  for (const n of nodes) {
    if (n.children?.length) c += countPreviewable(n.children);
    else if (!isAudioLeaf(n) && previewKindOf(n) && getPreviewUrl(n)) c++;
  }
  return c;
}

/**
 * 在线作品默认展开哪些目录：
 * 1. 先排除名称像附赠品的目录（特典 / 画像 / 動画 / 台本 / 说明书…）
 * 2. 在剩余有音频的顶层目录里打分：名称含 mp3 最高 → 子树 mp3 文件多 → 音频总数多
 * 3. 没有音频的作品（纯视频 / 纯图片）退化为按可预览文件数量选主目录
 * 4. 只展开得分最高的一个目录及其内部（仍跳过附赠品子目录），其余保持折叠
 */
export function pickDefaultExpandedFolders(nodes: AsmrOneTrackNode[]): Set<AsmrOneTrackNode> {
  const out = new Set<AsmrOneTrackNode>();
  const rootFolders = nodes.filter(isFolderNode);
  if (rootFolders.length === 0) return out;

  const withAudio = rootFolders.filter((f) => countAudio(f.children ?? []) > 0);
  const hasAudio = withAudio.length > 0;
  // 没有任何音频时，用「可预览文件」兜底，否则纯视频作品一进来全是折叠目录
  const candidates = hasAudio
    ? withAudio
    : rootFolders.filter((f) => countPreviewable(f.children ?? []) > 0);
  const primary = candidates.filter((f) => !BONUS_DIR_PATTERN.test(nodeLabel(f)));
  const pool = primary.length > 0 ? primary : candidates;
  if (pool.length === 0) return out;

  const score = (f: AsmrOneTrackNode): number => {
    const children = f.children ?? [];
    const namedMp3 = /mp3/i.test(nodeLabel(f)) ? 1_000_000 : 0;
    const audioScore = countMp3(children) * 100 + countAudio(children);
    return namedMp3 + (hasAudio ? audioScore : countPreviewable(children) * 10);
  };

  const chosen = pool.slice().sort((a, b) => score(b) - score(a))[0];

  const walk = (n: AsmrOneTrackNode) => {
    if (!isFolderNode(n)) return;
    out.add(n);
    for (const child of n.children ?? []) {
      // 主内容目录内部的附赠品子目录同样保持折叠
      if (isFolderNode(child) && BONUS_DIR_PATTERN.test(nodeLabel(child))) continue;
      walk(child);
    }
  };
  walk(chosen);

  return out;
}

/** 行内下载进度环：已知总大小画进度弧，未知时显示不定态旋转 */
function DownloadProgressRing({ received, total }: { received: number; total: number }) {
  const R = 9;
  const C = 2 * Math.PI * R;
  const pct = total > 0 ? Math.max(0, Math.min(100, (received / total) * 100)) : 0;
  const indeterminate = total <= 0;

  return (
    <span
      className="w-7 h-7 flex items-center justify-center flex-shrink-0"
      title={indeterminate ? '下载中…' : `下载中 ${Math.round(pct)}%`}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" className={indeterminate ? 'animate-spin' : ''}>
        <circle cx="12" cy="12" r={R} fill="none" stroke="currentColor" strokeWidth="2.5" className="text-surface-container-high" />
        <circle
          cx="12" cy="12" r={R}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          className="text-primary"
          transform="rotate(-90 12 12)"
          strokeDasharray={indeterminate ? `${C * 0.3} ${C * 0.7}` : C}
          strokeDashoffset={indeterminate ? 0 : C - (C * pct) / 100}
        />
      </svg>
    </span>
  );
}

// === 文件预览 Modal ===
function FilePreviewModal({
  node, allPreviewable, onSelect, onClose,
}: {
  node: AsmrOneTrackNode;
  allPreviewable: AsmrOneTrackNode[];
  onSelect: (n: AsmrOneTrackNode) => void;
  onClose: () => void;
}) {
  const url = getPreviewUrl(node);
  const kind = previewKindOf(node);
  const title = (node.title ?? node.name ?? '').trim() || '(未命名)';
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = 'file-preview-title';

  // 打开时把焦点移进弹层，关闭后还给触发元素
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    return () => { prev?.focus?.(); };
  }, []);

  // 当前在可预览列表中的位置
  const currentIdx = allPreviewable.indexOf(node);
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < allPreviewable.length - 1;
  const isNavigable = kind === 'image' || kind === 'video'; // 图片/视频用覆盖两侧的箭头
  const showNavButtons = !!kind && allPreviewable.length > 1;

  const handlePrev = () => { if (hasPrev) onSelect(allPreviewable[currentIdx - 1]); };
  const handleNext = () => { if (hasNext) onSelect(allPreviewable[currentIdx + 1]); };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key === 'Tab') {
        // 焦点陷阱：Tab 只在弹层内部循环，避免跑到背景内容
        const root = panelRef.current;
        if (!root) return;
        const focusables = Array.from(root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])',
        )).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) { e.preventDefault(); return; }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const outside = !active || !root.contains(active);
        if (!e.shiftKey && (outside || active === last)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && (outside || active === first)) { e.preventDefault(); last.focus(); }
        return;
      }
      if (!showNavButtons) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); handlePrev(); }
      if (e.key === 'ArrowRight') { e.preventDefault(); handleNext(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, showNavButtons, hasPrev, hasNext]);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative bg-surface-container-low rounded-lg shadow-2xl max-w-4xl max-h-[85vh] w-[90vw] flex flex-col focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 标题栏 */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-outline-variant flex-shrink-0">
          <h3 id={titleId} className="font-medium text-on-surface truncate flex-1">
            {title}
            {showNavButtons && (
              <span className="ml-2 text-xs text-on-surface-variant font-normal">
                {currentIdx + 1} / {allPreviewable.length}
              </span>
            )}
          </h3>
          <div className="flex items-center gap-2 ml-4">
            {node.mediaDownloadUrl && (
              <a href={node.mediaDownloadUrl} target="_blank" rel="noreferrer"
                className="text-xs text-primary hover:underline">下载</a>
            )}
            <button type="button" onClick={onClose} aria-label="关闭预览"
              className="w-8 h-8 rounded-full hover:bg-surface-container text-on-surface-variant hover:text-on-surface transition-colors flex items-center justify-center">
              ✕
            </button>
          </div>
        </div>

        {/* 内容区 — 对 text 类型禁用外层 scroll (由 TextPreview 自己滚) */}
        <div className={`flex-1 p-4 flex items-center justify-center min-h-0 relative ${
          kind === 'text' ? '' : 'overflow-auto'
        }`}>
          {/* 图片 */}
          {kind === 'image' && url && (
            <img src={url} alt={title} className="max-w-full max-h-[70vh] object-contain rounded-lg" />
          )}
          {/* 视频：附赠品里的 mp4 / webm 直接交给 Chromium 解码 */}
          {kind === 'video' && url && (
            <video
              key={url}
              src={url}
              controls
              autoPlay
              playsInline
              preload="metadata"
              className="max-w-full max-h-[70vh] rounded-lg bg-black"
            />
          )}
          {/* 文本 */}
          {kind === 'text' && url && (
            <TextPreview url={url} />
          )}
          {(!url || !kind) && (
            <div className="text-center text-on-surface-variant">
              <div className="text-4xl mb-2">📦</div>
              <p>此文件暂不支持在线预览</p>
            </div>
          )}

          {/* 上一张/下一张箭头按钮 — 仅图片/视频覆盖在图片两侧 */}
          {showNavButtons && isNavigable && (
            <>
              <button
                onClick={handlePrev}
                disabled={!hasPrev}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center transition-all disabled:opacity-20 disabled:cursor-not-allowed"
                title="上一张 (←)"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <button
                onClick={handleNext}
                disabled={!hasNext}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center transition-all disabled:opacity-20 disabled:cursor-not-allowed"
                title="下一张 (→)"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </button>
            </>
          )}
        </div>

        {/* 文本类型: 底部显示上一张/下一张按钮 (覆盖在内容上效果不好) */}
        {showNavButtons && !isNavigable && allPreviewable.length > 1 && (
          <div className="flex items-center justify-between px-4 py-2 border-t border-outline-variant flex-shrink-0">
            <button
              onClick={handlePrev}
              disabled={!hasPrev}
              className="px-3 py-1.5 rounded-full text-sm text-on-surface-variant hover:bg-surface-container disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center gap-1"
            >
              ← 上一个
            </button>
            <button
              onClick={handleNext}
              disabled={!hasNext}
              className="px-3 py-1.5 rounded-full text-sm text-on-surface-variant hover:bg-surface-container disabled:opacity-30 disabled:cursor-not-allowed transition-colors flex items-center gap-1"
            >
              下一个 →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function TextPreview({ url }: { url: string }) {
  const [content, setContent] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    // 通过主进程 net.fetch 代理 — 绕开渲染进程 CORS (api.asmr.one 只放 www.asmr.one)
    window.electronAPI.fetchUrl(url).then(res => {
      if (!alive) return;
      if (!res.ok || !res.base64) {
        setContent(`加载失败: ${res.error ?? '未知错误'}`);
        return;
      }
      // base64 → 二进制
      const binary = atob(res.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

      // 解码策略: 先 UTF-8, 检测大量替换字符则 fallback Shift-JIS (asmr.one 日文 txt 常用)
      try {
        const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        // U+FFFD 是替换字符, 如果超过 5% 说明 UTF-8 解码失败
        const replacementCount = (utf8.match(/\uFFFD/g) ?? []).length;
        const replacementRatio = replacementCount / Math.max(utf8.length, 1);

        if (replacementRatio > 0.05) {
          // Shift-JIS fallback (需要先移除 UTF-8 BOM 如果存在)
          const sjis = new TextDecoder('shift-jis', { fatal: false }).decode(bytes);
          const sjisReplacement = (sjis.match(/\uFFFD/g) ?? []).length;
          const sjisRatio = sjisReplacement / Math.max(sjis.length, 1);
          // 选替换字符更少的那个
          setContent(sjisRatio < replacementRatio ? sjis : utf8);
        } else {
          setContent(utf8);
        }
      } catch (e: any) {
        setContent(`解码失败: ${e.message}`);
      }
    }).catch(e => {
      if (alive) setContent(`加载失败: ${e.message}`);
    }).finally(() => {
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, [url]);

  if (loading) return <div className="text-on-surface-variant text-sm">加载中...</div>;

  return (
    // 外层做背景容器 — 内层 pre 做滚动容器, 让滚动条轨道不盖在背景上
    <div className="w-full max-w-full max-h-[70vh] bg-surface-container rounded-lg font-mono overflow-hidden">
      <pre className="text-xs text-on-surface whitespace-pre-wrap break-words h-full max-h-[70vh] overflow-auto pl-4 pr-4 py-4 leading-relaxed m-0">
        {content}
      </pre>
    </div>
  );
}

function DescriptionPanel({ work }: { work: AsmrOneWorkDetails }) {
  const desc = work.description ?? work.intro ?? work.comment ?? '';

  return (
    <div className="m3-surface p-6 space-y-4">
      {desc ? (
        <p className="text-sm text-on-surface whitespace-pre-wrap leading-relaxed">
          {desc}
        </p>
      ) : (
        <p className="text-on-surface-variant text-sm italic">
          暂无作品描述
        </p>
      )}

      {work.vas_description && (
        <div className="pt-4 border-t border-outline-variant">
          <h4 className="text-sm font-medium text-on-surface mb-2">声优寄语</h4>
          <p className="text-sm text-on-surface-variant whitespace-pre-wrap leading-relaxed">
            {work.vas_description}
          </p>
        </div>
      )}
    </div>
  );
}

function InfoPanel({ work }: { work: AsmrOneWorkDetails }) {
  const avg = averageRating(work);
  const rows: [string, string | number][] = [
    ['作品 ID', work.id],
    ['来源 ID', formatRjCode(work.source_id) ?? '—'],
    ['标题', work.title],
    ['发布日期', work.release ?? '—'],
    ['时长 (秒)', work.duration ?? '—'],
    ['下载数', work.dl_count?.toLocaleString() ?? '—'],
    ['评分', avg ?? '—'],
    ['价格', work.price ? `¥${work.price}` : '免费'],
    ['试听文件数', work.sample_count ?? '—'],
    ['完整文件数', work.dlf_count ?? '—'],
    ['含 BGM', work.is_bgm ? '是' : '否'],
    ['NSFW', work.nsfw ? '是' : '否'],
  ];

  return (
    <div className="m3-surface p-6">
      <table className="w-full text-sm">
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={k} className={i % 2 === 0 ? '' : 'bg-surface-container-low'}>
              <td className="py-2 pr-4 text-on-surface-variant w-36">{k}</td>
              <td className="py-2 text-on-surface">{String(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
