// 我的收听 —— 本地曲目 + 在线作品的真实播放历史
// 列表按「专辑 / 作品」聚合，展开后显示该专辑下的历史收听记录（与本地库列表一致）
import { useEffect, useMemo, useRef, useState } from 'react';
import { useHistoryStore } from '../stores/historyStore';
import type { HistoryEntry } from '../stores/historyStore';
import { useLibraryStore } from '../stores/libraryStore';
import { usePlayerStore } from '../stores/playerStore';
import { useDiscoverStore } from '../stores/discoverStore';
import type { Track } from '@shared/types';
import { formatFileName } from '../lib/format';
import { buildOnlineTracks } from './WorkDetailPage';
import { findResumeIndex, resumeTrackFromEntry } from '../lib/historyResume';
import {
  isHistoryEntryListened,
  isHistoryGroupListened,
  matchesListenFilter,
  type ListenFilter,
} from '../lib/historyListened';
import { activateOnKeyDown } from '../lib/a11y';

type Filter = 'all' | 'local' | 'online';

const FILTERS: { id: Filter; label: string; icon: string }[] = [
  { id: 'all',    label: '全部', icon: '🗂️' },
  { id: 'local',  label: '本地', icon: '💾' },
  { id: 'online', label: '在线', icon: '🌐' },
];

const LISTEN_FILTERS: { id: Exclude<ListenFilter, 'all'>; label: string; icon: string }[] = [
  { id: 'listened',   label: '已收听', icon: '✓' },
  { id: 'unlistened', label: '未收听', icon: '◐' },
];

type SortBy = 'recent' | 'plays' | 'progress' | 'title';

const SORT_OPTIONS: { id: SortBy; label: string }[] = [
  { id: 'recent',   label: '最近播放' },
  { id: 'plays',    label: '播放次数' },
  { id: 'progress', label: '完成度（低到高）' },
  { id: 'title',    label: '标题' },
];

/** 聚合后的历史分组：本地按专辑，在线按作品 */
interface HistoryGroup {
  key: string;
  kind: 'local' | 'online';
  title: string;
  artist?: string;
  coverUrl?: string;
  entries: HistoryEntry[];
  lastPlayedAt: number;
  totalPlayCount: number;
  totalDuration: number;
}

export default function HistoryPage() {
  const entries = useHistoryStore(s => s.entries);
  const loaded = useHistoryStore(s => s.loaded);
  const load = useHistoryStore(s => s.load);
  const removeEntry = useHistoryStore(s => s.remove);
  const markListened = useHistoryStore(s => s.markListened);
  const markUnlistened = useHistoryStore(s => s.markUnlistened);
  const restoreEntries = useHistoryStore(s => s.restore);
  const clearHistory = useHistoryStore(s => s.clear);
  const albums = useLibraryStore(s => s.albums);
  const tracks = useLibraryStore(s => s.tracks);
  const markTracksListened = useLibraryStore(s => s.markTracksListened);
  const unmarkTracksListened = useLibraryStore(s => s.unmarkTracksListened);
  const playTrack = usePlayerStore(s => s.playTrack);
  const setPlaylist = usePlayerStore(s => s.setPlaylist);
  const addToQueue = usePlayerStore(s => s.addToQueue);

  const [filter, setFilter] = useState<Filter>('all');
  const [listenFilter, setListenFilter] = useState<ListenFilter>('all');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('recent');
  /** 操作后 6 秒内可撤销（保存历史与本地曲目的快照） */
  const [undoToast, setUndoToast] = useState<{ message: string; restore: () => void } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
  }, []);

  const showUndo = (message: string, restore: () => void) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoToast({ message, restore });
    undoTimer.current = setTimeout(() => {
      undoTimer.current = null;
      setUndoToast(null);
    }, 6000);
  };

  type TrackSnapshot = { id: number; playCount: number; playbackPosition: number; lastPlayedAt?: number };
  const snapshotTracks = (ids: number[]): TrackSnapshot[] => {
    const byId = new Map(useLibraryStore.getState().tracks.map(t => [t.id, t] as const));
    return ids
      .map(id => byId.get(id))
      .filter((t): t is NonNullable<typeof t> => !!t)
      .map(t => ({
        id: t.id,
        playCount: t.playCount,
        playbackPosition: t.playbackPosition,
        lastPlayedAt: t.lastPlayedAt,
      }));
  };
  const restoreTracks = (snap: TrackSnapshot[]) => {
    const lib = useLibraryStore.getState();
    for (const t of snap) {
      const patch = {
        playCount: t.playCount,
        playbackPosition: t.playbackPosition,
        lastPlayedAt: t.lastPlayedAt,
      };
      void window.electronAPI?.library.updateTrack(t.id, patch);
      lib.updateTrackLocal(t.id, patch);
    }
  };
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  /** 本次进入页面自动清理掉的失效记录条数（0 表示没有清理） */
  const [prunedCount, setPrunedCount] = useState(0);
  const pruneMissingFiles = useHistoryStore(s => s.pruneMissingFiles);

  useEffect(() => { void load(); }, [load]);

  // 进入「我的收听」时自动清掉磁盘上已删除的本地文件记录
  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    void pruneMissingFiles().then((count) => {
      if (alive && count > 0) setPrunedCount(count);
    });
    return () => { alive = false; };
  }, [loaded, pruneMissingFiles]);

  // === 按专辑 / 作品聚合 ===
  const allGroups = useMemo(() => buildGroups(entries, tracks), [entries, tracks]);

  // 搜索：匹配分组标题 / 艺术家 / 组内任一条目的作品名与文件名
  const searchedGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allGroups;
    return allGroups.filter(g => groupMatchesQuery(g, q));
  }, [allGroups, query]);

  // 先按来源（全部 / 本地 / 在线）筛选，再按收听状态筛选，最后排序
  const kindGroups = useMemo(
    () => (filter === 'all' ? searchedGroups : searchedGroups.filter(g => g.kind === filter)),
    [searchedGroups, filter]
  );

  const groups = useMemo(
    () => sortHistoryGroups(kindGroups.filter(g => matchesListenFilter(g, listenFilter)), sortBy),
    [kindGroups, listenFilter, sortBy]
  );

  const counts = useMemo(() => ({
    all: searchedGroups.length,
    local: searchedGroups.filter(g => g.kind === 'local').length,
    online: searchedGroups.filter(g => g.kind === 'online').length,
  }), [searchedGroups]);

  // 收听状态计数跟随来源筛选：选「本地」时显示本地专辑里的已听 / 未听数量
  const listenCounts = useMemo(() => {
    const listened = kindGroups.filter(isHistoryGroupListened).length;
    return { listened, unlistened: kindGroups.length - listened };
  }, [kindGroups]);

  // 本地专辑封面：优先库内专辑封面，其次历史记录里的封面
  const resolveCover = (g: HistoryGroup): string | undefined => {
    if (g.kind === 'online') return g.coverUrl ?? g.entries[0]?.coverUrl;
    const fromLibrary = albums.find(a =>
      a.title === (g.title || '未知专辑') && a.artist === (g.artist || '')
    )?.coverUrl;
    return fromLibrary ?? g.entries.find(e => e.coverUrl)?.coverUrl;
  };

  // 本地专辑在库内全部曲目（用于「播放整张专辑」与专辑内连播）
  const getAlbumTracks = (g: HistoryGroup): Track[] => albumTracksOf(tracks, g);

  const handlePlayGroup = async (g: HistoryGroup) => {
    if (g.kind === 'local') {
      const albumTracks = getAlbumTracks(g);
      if (albumTracks.length > 0) { await setPlaylist(albumTracks, 0); return; }
    }
    // 在线作品 → 打开详情并从上次位置续播
    const target = g.entries[0];
    if (target) await handlePlayOnline(target);
  };

  /** 手动把整张专辑 / 作品的收听记录标记为已听完（进度置为 100%） */
  const handleMarkGroupListened = (g: HistoryGroup) => {
    const pending = g.entries.filter(e => !isHistoryEntryListened(e));
    if (pending.length === 0) return;
    const prevEntries = useHistoryStore.getState().entries;
    const localIds = pending
      .filter(e => e.kind === 'local' && typeof e.trackId === 'number')
      .map(e => e.trackId as number);
    const trackSnapshot = snapshotTracks(localIds);

    markListened(pending.map(e => e.key));
    // 本地曲目同步写回库（大分类筛选 / 本地库的「已听」立即一致）
    if (localIds.length > 0) markTracksListened(localIds);

    showUndo(`已把「${displayTitleOf(g, tracks)}」标记为已听`, () => {
      restoreEntries(prevEntries);
      restoreTracks(trackSnapshot);
    });
  };

  /** 取消已收听：把整组记录恢复为未听（进度重置为 0） */
  const handleUnmarkGroupListened = (g: HistoryGroup) => {
    const keys = g.entries.map(e => e.key);
    if (keys.length === 0) return;
    const prevEntries = useHistoryStore.getState().entries;
    const localIds = g.entries
      .filter(e => e.kind === 'local' && typeof e.trackId === 'number')
      .map(e => e.trackId as number);
    const trackSnapshot = snapshotTracks(localIds);

    markUnlistened(keys);
    // 本地曲目同步把库内的播放次数 / 播放位置归零
    if (localIds.length > 0) unmarkTracksListened(localIds);

    showUndo(`已取消「${displayTitleOf(g, tracks)}」的已听状态`, () => {
      restoreEntries(prevEntries);
      restoreTracks(trackSnapshot);
    });
  };

  const handlePlayEntry = async (e: HistoryEntry) => {
    if (e.kind === 'local') {
      const track = tracks.find(t => t.id === e.trackId);
      if (!track) { removeEntry(e.key); return; }
      const g = allGroups.find(x =>
        x.kind === 'local' && x.title === (e.album || '未知专辑') && (x.artist || '') === (e.artist || '')
      );
      const albumTracks = g ? getAlbumTracks(g) : [];
      const idx = albumTracks.findIndex(t => t.id === track.id);
      if (idx >= 0) { await setPlaylist(albumTracks, idx); return; }
      await playTrack(track);
      return;
    }
    await handlePlayOnline(e);
  };

  /**
   * 点击在线记录：打开作品详情，并用最新曲目树重建播放列表，定位到上次播放的那首，
   * 从记录里的位置继续播放（历史里只存了作品维度，所以必须回到作品里找文件）。
   */
  const handlePlayOnline = async (e: HistoryEntry) => {
    if (!e.workId || !window.electronAPI) return;
    setOpeningKey(e.key);
    try {
      const preferredEndpoint = useDiscoverStore.getState().preferredEndpoint || undefined;
      const res = await window.electronAPI.asmrOne.getWork({
        workId: String(e.workId),
        preferredEndpoint,
      });
      if (!res.ok || !res.data) {
        // jp-asmr 记录 / 网络失败：拿不到作品详情时仍可用记录里的流地址续播
        const fallback = resumeTrackFromEntry(e);
        if (fallback) await playTrack(fallback);
        return;
      }

      // 先切到「发现」再加载详情；App 在离开「发现」时才清详情，不会把这次打开冲掉
      window.dispatchEvent(new CustomEvent('navigate:discover'));
      await useDiscoverStore.getState().loadWorkDetails(res.data);

      const { activeTracks } = useDiscoverStore.getState();
      const list = buildOnlineTracks(activeTracks, res.data);
      const idx = findResumeIndex(list, e);
      if (idx >= 0) {
        // 历史位置写进曲目：playAt → AudioEngine 会按 playbackPosition 续播
        const position = e.position > 0 ? e.position : list[idx].playbackPosition;
        list[idx] = { ...list[idx], playbackPosition: position };
        await setPlaylist(list, idx);
        return;
      }

      // 曲目树里找不到对应文件（作品被修改 / 文件名变化）：只续播记录里的那一首
      const fallback = resumeTrackFromEntry(e);
      if (fallback) await playTrack(fallback);
    } finally {
      setOpeningKey(null);
    }
  };

  if (!loaded) {
    return (
      <div className="m3-surface overflow-hidden animate-pulse">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 p-3">
            <div className="w-20 h-20 rounded-lg bg-surface-container" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-1/2 bg-surface-container rounded-sm" />
              <div className="h-3 w-1/3 bg-surface-container rounded-sm" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 自动清理提示：本地文件已删除的历史记录不再占位 */}
      {prunedCount > 0 && (
        <div className="flex items-center gap-2 text-xs text-on-surface-variant bg-surface-container rounded-lg px-3 py-2">
          <span>🧹</span>
          <span>已自动清理 {prunedCount} 条本地文件已不存在的收听记录</span>
          <button
            type="button"
            onClick={() => setPrunedCount(0)}
            className="ml-auto text-on-surface-variant/80 hover:text-on-surface transition-colors"
          >
            知道了
          </button>
        </div>
      )}

      {/* 操作栏：搜索 + 排序 + 来源筛选 + 收听状态筛选 */}
      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <svg
              width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant/70 pointer-events-none"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索专辑 / 作品 / 文件名"
              className="w-full pl-8 pr-8 py-2 rounded-full bg-surface-container text-sm text-on-surface placeholder:text-on-surface-variant/70 outline-none focus:ring-1 focus:ring-primary/40"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-on-surface-variant hover:text-on-surface transition-colors"
                title="清除搜索"
              >
                ✕
              </button>
            )}
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-on-surface-variant">
              排序
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortBy)}
                className="bg-surface-container text-on-surface text-sm rounded-lg px-3 py-1.5 border border-outline-variant focus:border-primary focus:outline-none"
              >
                {SORT_OPTIONS.map(o => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </select>
            </label>
            {entries.length > 0 && (
              <button
                onClick={clearHistory}
                className="text-xs text-on-surface-variant hover:text-error transition-colors"
              >
                清空历史
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map(f => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`px-4 py-2 rounded-full text-sm flex items-center gap-2 transition-colors ${
                filter === f.id
                  ? 'bg-primary text-on-primary font-medium'
                  : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              <span>{f.icon}</span>
              <span>{f.label}</span>
              <span className={`text-xs ${filter === f.id ? 'opacity-80' : 'opacity-60'}`}>
                {counts[f.id]}
              </span>
            </button>
          ))}

          <span className="mx-1 h-4 w-px bg-outline-variant/60" aria-hidden="true" />

          {LISTEN_FILTERS.map(f => {
            const active = listenFilter === f.id;
            return (
              <button
                key={f.id}
                onClick={() => setListenFilter(prev => (prev === f.id ? 'all' : f.id))}
                title={active ? '再次点击取消筛选' : `只看${f.label}的专辑 / 作品`}
                className={`px-4 py-2 rounded-full text-sm flex items-center gap-2 transition-colors ${
                  active
                    ? 'bg-tertiary-container text-on-tertiary-container font-medium'
                    : 'bg-surface-container text-on-surface-variant hover:bg-surface-container-high'
                }`}
              >
                <span>{f.icon}</span>
                <span>{f.label}</span>
                <span className={`text-xs ${active ? 'opacity-80' : 'opacity-60'}`}>
                  {listenCounts[f.id]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 空状态 */}
      {groups.length === 0 && (
        <div className="m3-surface p-16 text-center animate-fade-in">
          {entries.length === 0 ? (
            <>
              <div className="text-4xl mb-3">🎧</div>
              <p className="text-on-surface-variant">还没有播放记录</p>
              <p className="text-sm text-on-surface-variant mt-1">
                播放本地曲目或在「在线发现」试听作品后会自动记录
              </p>
            </>
          ) : (
            <>
              <div className="text-4xl mb-3">🔍</div>
              <p className="text-on-surface-variant">没有符合当前搜索 / 筛选的记录</p>
              <button
                type="button"
                onClick={() => { setFilter('all'); setListenFilter('all'); setQuery(''); }}
                className="mt-3 text-sm px-4 py-1.5 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors"
              >
                清除筛选
              </button>
            </>
          )}
        </div>
      )}

      {/* 专辑 / 作品列表（折叠展开式，与本地库一致） */}
      {groups.length > 0 && (
        <div className="m3-surface overflow-hidden animate-fade-in">
          <div className="divide-y divide-outline-variant/40">
            {groups.map(g => (
              <HistoryGroupRow
                key={g.key}
                group={g}
                displayTitle={displayTitleOf(g, tracks)}
                coverUrl={resolveCover(g)}
                expanded={expandedKey === g.key}
                onToggle={() => setExpandedKey(prev => prev === g.key ? null : g.key)}
                onPlay={() => void handlePlayGroup(g)}
                onMarkListened={() => handleMarkGroupListened(g)}
                onUnmarkListened={() => handleUnmarkGroupListened(g)}
                onEntryClick={(e) => void handlePlayEntry(e)}
                onEntryRemove={(e) => removeEntry(e.key)}
                onEntryQueue={(e) => {
                  const track = resumeTrackFromEntry(e);
                  if (track) addToQueue([track]);
                }}
                openingKey={openingKey}
                libraryTrackIds={tracks}
              />
            ))}
          </div>
        </div>
      )}

      {/* 操作撤销提示：标记 / 取消已听会改写进度，误点可在这里恢复 */}
      {undoToast && (
        <div role="status" aria-live="polite" className="fixed bottom-28 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 rounded-full bg-surface-container-highest text-on-surface shadow-xl border border-outline-variant animate-fade-in">
          <span className="text-xs">{undoToast.message}</span>
          <button
            type="button"
            onClick={() => {
              undoToast.restore();
              if (undoTimer.current) { clearTimeout(undoTimer.current); undoTimer.current = null; }
              setUndoToast(null);
            }}
            className="text-xs font-medium text-primary hover:text-on-primary-container transition-colors"
          >
            撤销
          </button>
          <button
            type="button"
            onClick={() => {
              if (undoTimer.current) { clearTimeout(undoTimer.current); undoTimer.current = null; }
              setUndoToast(null);
            }}
            className="text-on-surface-variant/70 hover:text-on-surface transition-colors"
            title="关闭"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}

// === 分组行：主行 + 展开的历史记录 ===
function HistoryGroupRow({
  group, displayTitle, coverUrl, expanded, onToggle, onPlay, onMarkListened, onUnmarkListened,
  onEntryClick, onEntryRemove, onEntryQueue, openingKey, libraryTrackIds,
}: {
  group: HistoryGroup;
  displayTitle: string;
  coverUrl?: string;
  expanded: boolean;
  onToggle: () => void;
  onPlay: () => void;
  /** 手动把整组记录标记为已听完 */
  onMarkListened: () => void;
  /** 取消已收听：把整组记录恢复为未听 */
  onUnmarkListened: () => void;
  onEntryClick: (e: HistoryEntry) => void;
  onEntryRemove: (e: HistoryEntry) => void;
  /** 在线记录：把上次那首加入当前播放队列（不打断正在播放的内容） */
  onEntryQueue: (e: HistoryEntry) => void;
  openingKey: string | null;
  libraryTrackIds: Track[];
}) {
  const isOnline = group.kind === 'online';
  const opening = group.entries.some(e => e.key === openingKey);
  // 专辑整体进度：已听完的曲目数占比，折叠状态也能直观看到完成度
  const doneCount = group.entries.filter(isHistoryEntryListened).length;
  const allDone = isHistoryGroupListened(group);
  // 还有可计算的未听完条目时才显示「标记已听」（duration 未知的条目无法标记）
  const markable = group.entries.some(e => !isHistoryEntryListened(e) && e.duration > 0);

  return (
    <div>
      {/* 主行 */}
      {/* 行内含操作按钮，不能用 role="button" 覆盖子树语义；用 tabIndex + 键盘激活 */}
      <div
        tabIndex={0}
        className="flex items-center gap-4 p-3 hover:bg-surface-container-high cursor-pointer transition-colors clickable-row"
        onClick={onToggle}
        onKeyDown={activateOnKeyDown(onToggle)}
      >
        {/* 封面 */}
        <div className="w-20 h-20 flex-shrink-0 rounded-lg bg-gradient-to-br from-primary-container to-secondary-container text-on-surface-variant overflow-hidden flex items-center justify-center">
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={group.title}
              className="w-full h-full object-cover"
              onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
            />
          ) : (
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <circle cx="12" cy="12" r="10" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </div>

        {/* 中间信息 */}
        <div className="flex-1 min-w-0">
          <h3 className="text-base font-semibold text-on-surface truncate" title={displayTitle}>
            {displayTitle}
          </h3>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <span className="text-xs text-on-surface-variant bg-surface-container px-2 py-0.5 rounded">
              {isOnline ? '🌐 在线作品' : '💾 本地专辑'}
            </span>
            <span className="text-xs text-on-surface-variant bg-surface-container px-2 py-0.5 rounded">
              🎤 {group.artist || '未知艺术家'}
            </span>
            {/* 本地：主标题是作品标题，这里补充专辑名以便识别 */}
            {!isOnline && group.title !== displayTitle && (
              <span className="text-xs text-on-surface-variant bg-surface-container px-2 py-0.5 rounded truncate max-w-[240px]" title={group.title}>
                💿 {group.title}
              </span>
            )}
            {group.entries.length > 1 && (
              <span className="text-xs text-on-surface-variant bg-surface-container px-2 py-0.5 rounded">
                🎵 已听 {group.entries.length} 首
              </span>
            )}
            <span
              className={`text-xs px-2 py-0.5 rounded font-medium ${
                allDone
                  ? 'bg-tertiary-container text-on-tertiary-container'
                  : 'bg-surface-container text-on-surface-variant'
              }`}
            >
              {allDone ? '✓ 全部听完' : `已听完 ${doneCount}/${group.entries.length}`}
            </span>
          </div>
        </div>

        {/* 右侧统计 + 播放 + 展开箭头 */}
        <div className="flex items-center gap-4 flex-shrink-0 text-xs text-on-surface-variant">
          <span className="hidden md:inline">🕒 {relativeTime(group.lastPlayedAt)}</span>
          {markable && (
            <button
              onClick={(e) => { e.stopPropagation(); onMarkListened(); }}
              className="text-xs px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-tertiary-container hover:text-on-tertiary-container transition-colors whitespace-nowrap"
              title="把整张专辑 / 作品的收听记录标记为已听完（进度设为 100%）"
            >
              ✓ 标记已听
            </button>
          )}
          {allDone && (
            <button
              onClick={(e) => { e.stopPropagation(); onUnmarkListened(); }}
              className="text-xs px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-error-container hover:text-on-error-container transition-colors whitespace-nowrap"
              title="把整张专辑 / 作品恢复为未收听（播放进度重置为 0）"
            >
              ✕ 取消已听
            </button>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); onPlay(); }}
            className="w-9 h-9 rounded-full bg-primary flex items-center justify-center hover:brightness-110 transition-all"
            title={isOnline ? '打开作品' : '播放专辑'}
          >
            {opening ? (
              <span className="text-on-primary text-xs">…</span>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" className="text-on-primary">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>
          <svg
            width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            className={`transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>
      </div>

      {/* 展开的历史收听记录 */}
      {expanded && (
        <div className="bg-surface-container/50 border-t border-outline-variant/30">
          <table className="w-full text-sm">
            <thead className="text-on-surface-variant text-xs uppercase tracking-wide border-b border-outline-variant/30">
              <tr>
                <th className="text-left p-2 pl-6 w-10">#</th>
                <th className="text-left p-2">曲目</th>
                <th className="text-left p-2 hidden sm:table-cell">收听进度</th>
                <th className="text-right p-2 w-20 hidden md:table-cell">播放次数</th>
                <th className="text-right p-2 w-24 hidden lg:table-cell">最后播放</th>
                <th className="p-2 w-10" />
              </tr>
            </thead>
            <tbody>
              {group.entries.map((e, idx) => {
                const pct = e.duration > 0 ? Math.min(100, Math.round((e.position / e.duration) * 100)) : 0;
                const done = isHistoryEntryListened(e);
                const started = pct > 0;
                // 本地条目优先展示库内最新文件名（历史快照里可能是旧的下载命名）
                const libTrack = e.kind === 'local' && e.trackId !== undefined
                  ? libraryTrackIds.find(t => t.id === e.trackId)
                  : undefined;
                const shownName = libTrack?.fileName || e.fileName || e.title;
                return (
                  <tr
                    key={e.key}
                    tabIndex={0}
                    className="hover:bg-surface-container-high cursor-pointer transition-colors group clickable-row"
                    onClick={() => onEntryClick(e)}
                    onKeyDown={activateOnKeyDown(() => onEntryClick(e))}
                  >
                    <td className="p-2 pl-6 text-on-surface-variant tabular-nums">{idx + 1}</td>
                    <td className="p-2 min-w-0">
                      <div className="text-on-surface truncate" title={formatFileName(shownName)}>
                        {formatFileName(shownName)}
                      </div>
                      <div className="text-[11px] text-on-surface-variant truncate sm:hidden">
                        {done ? '✓ 已听完' : started ? `${fmtTime(e.position)} / ${fmtTime(e.duration)}` : fmtTime(e.duration)}
                      </div>
                    </td>
                    <td className="p-2 hidden sm:table-cell">
                      {e.duration > 0 ? (
                        <div className="min-w-[140px] space-y-1">
                          <div className="flex items-center gap-2">
                            {/* 加粗进度条：满格一眼可见 */}
                            <div className="flex-1 h-2 rounded-full bg-surface-container-highest overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  done ? 'bg-tertiary' : 'bg-primary'
                                }`}
                                style={{ width: `${done ? 100 : Math.max(pct, started ? 2 : 0)}%` }}
                              />
                            </div>
                            {done ? (
                              <span className="text-[11px] font-medium text-tertiary whitespace-nowrap">
                                ✓ 100%
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-primary tabular-nums whitespace-nowrap">
                                {pct}%
                              </span>
                            )}
                          </div>
                          <div className={`text-[11px] tabular-nums ${done ? 'text-tertiary font-medium' : 'text-on-surface-variant'}`}>
                            {done
                              ? '已听完'
                              : started
                                ? `${fmtTime(e.position)} / ${fmtTime(e.duration)}`
                                : `未开始 · ${fmtTime(e.duration)}`}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[11px] text-on-surface-variant">—</span>
                      )}
                    </td>
                    <td className="p-2 text-right text-on-surface-variant tabular-nums hidden md:table-cell">
                      {e.playCount} 次
                    </td>
                    <td className="p-2 text-right text-on-surface-variant text-[11px] hidden lg:table-cell">
                      {relativeTime(e.playedAt)}
                    </td>
                    <td className="p-2 text-right">
                      {group.kind === 'online' && e.trackPath && (
                        <button
                          onClick={(ev) => { ev.stopPropagation(); onEntryQueue(e); }}
                          className="w-6 h-6 mr-1 rounded-full text-on-surface-variant hover:bg-primary-container hover:text-on-primary-container opacity-0 group-hover:opacity-100 transition-all"
                          title="把这首加入播放队列"
                        >
                          +
                        </button>
                      )}
                      <button
                        onClick={(ev) => { ev.stopPropagation(); onEntryRemove(e); }}
                        className="w-6 h-6 rounded-full text-on-surface-variant hover:bg-error-container hover:text-on-error-container opacity-0 group-hover:opacity-100 transition-all"
                        title="从历史移除"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {group.kind === 'local' && (
            <div className="px-6 py-2 text-[11px] text-on-surface-variant border-t border-outline-variant/20">
              该专辑在库内共 {libraryTrackIds.filter(t =>
                (t.album || '未知专辑') === group.title && (t.artist || '') === (group.artist || '')
              ).length} 首，历史记录了已听过的 {group.entries.length} 首
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// === 聚合 ===

/** 本地专辑在库内的全部曲目（按 trackNumber 排序，与 LibraryPage 一致） */
function albumTracksOf(tracks: Track[], g: HistoryGroup): Track[] {
  if (g.kind !== 'local') return [];
  return tracks
    .filter(t =>
      (t.album || '未知专辑') === g.title &&
      (t.artist || '') === (g.artist || '')
    )
    .sort((a, b) => {
      const an = a.trackNumber ?? 0;
      const bn = b.trackNumber ?? 0;
      if (an !== bn) return an - bn;
      return a.title.localeCompare(b.title);
    });
}

/**
 * 主行标题
 * - 本地：沿用本地库专辑行的规则 —— 取库内第一首的 title（真正的作品标题）
 * - 在线：作品标题（asmr.one 的 work.title）
 */
function displayTitleOf(g: HistoryGroup, tracks: Track[]): string {
  if (g.kind === 'online') return g.title;
  const albumTracks = albumTracksOf(tracks, g);
  return albumTracks[0]?.title || g.entries[0]?.title || g.title;
}

function buildGroups(entries: HistoryEntry[], tracks: Track[]): HistoryGroup[] {
  const map = new Map<string, HistoryGroup>();
  const libById = new Map(tracks.map(t => [t.id, t] as const));

  for (const e of entries) {
    // 本地条目优先用「库内最新」的专辑 / 艺术家；
    // 历史条目是播放时的快照，旧数据里 album 可能是 undefined（显示成「未知专辑」）
    const lib = e.kind === 'local' && e.trackId !== undefined ? libById.get(e.trackId) : undefined;
    const album = lib?.album || e.album || '未知专辑';
    const artist = lib?.artist ?? e.artist ?? '';

    const key = e.kind === 'local'
      ? `local:${album}|${artist}`
      : `online:${e.workId ?? e.key}`;

    let g = map.get(key);
    if (!g) {
      g = {
        key,
        kind: e.kind,
        title: e.kind === 'local' ? album : e.title,
        artist,
        coverUrl: e.coverUrl,
        entries: [],
        lastPlayedAt: 0,
        totalPlayCount: 0,
        totalDuration: 0,
      };
      map.set(key, g);
    }
    g.entries.push(e);
    g.lastPlayedAt = Math.max(g.lastPlayedAt, e.playedAt);
    g.totalPlayCount += e.playCount;
    g.totalDuration += e.duration;
    if (!g.coverUrl && e.coverUrl) g.coverUrl = e.coverUrl;
  }

  const out = Array.from(map.values());
  for (const g of out) g.entries.sort((a, b) => b.playedAt - a.playedAt);
  out.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  return out;
}

// === 工具函数 ===

/** 搜索：匹配分组标题 / 艺术家，或组内任意条目的作品名与文件名 */
function groupMatchesQuery(group: HistoryGroup, query: string): boolean {
  const hay = [group.title, group.artist];
  for (const e of group.entries) hay.push(e.title, e.fileName, e.album, e.artist);
  return hay.some(v => (v ?? '').toLowerCase().includes(query));
}

/** 排序：最近播放 / 播放次数 / 完成度（低到高）/ 标题 */
function sortHistoryGroups(list: HistoryGroup[], sortBy: SortBy): HistoryGroup[] {
  const arr = [...list];
  switch (sortBy) {
    case 'plays':
      arr.sort((a, b) => b.totalPlayCount - a.totalPlayCount || b.lastPlayedAt - a.lastPlayedAt);
      break;
    case 'progress': {
      const ratio = (g: HistoryGroup) =>
        g.entries.length > 0 ? g.entries.filter(isHistoryEntryListened).length / g.entries.length : 0;
      arr.sort((a, b) => ratio(a) - ratio(b) || b.lastPlayedAt - a.lastPlayedAt);
      break;
    }
    case 'title':
      arr.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
      break;
    default:
      arr.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt);
  }
  return arr;
}

function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function relativeTime(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  const hhmm = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  if (diffDays === 0) return `今天 ${hhmm}`;
  if (diffDays === 1) return `昨天 ${hhmm}`;
  if (diffDays < 7) return `${diffDays} 天前`;
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}
