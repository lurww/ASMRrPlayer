import { useState } from 'react';
import { useLibraryStore } from '../stores/libraryStore';
import { usePlayerStore } from '../stores/playerStore';
import AddToPlaylistButton from '../components/AddToPlaylistButton';
import FavoriteButton from '../components/FavoriteButton';
import type { Track, Album } from '@shared/types';
import { formatFileName } from '../lib/format';
import { resolveTrackCover } from '../lib/trackCover';
import { isTrackListened, collectListenedAlbums } from '../lib/listenState';
import { albumFavoriteKey } from '../lib/favorites';
import { activateOnKeyDown } from '../lib/a11y';

type ViewMode = 'album' | 'track';
type SortOption = 'title' | 'artist' | 'recent';
type ListenFilter = 'all' | 'unheard' | 'heard';

function formatDuration(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '--:--';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function LibraryPage() {
  const [viewMode, setViewMode] = useState<ViewMode>('album');
  const [sortOption, setSortOption] = useState<SortOption>('recent');
  // 进入本地库默认先看「未听」
  const [listenFilter, setListenFilter] = useState<ListenFilter>('unheard');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [expandedAlbumId, setExpandedAlbumId] = useState<number | null>(null);

  const {
    tracks, albums, scanPaths, isScanning, scanProgress, addLibraryFolder, refreshLibrary, searchQuery,
    favoriteAlbums, toggleTrackFavorite, toggleAlbumFavorite, markTrackListened, markTracksListened,
    unmarkTrackListened, unmarkTracksListened,
  } = useLibraryStore();
  const { setPlaylist } = usePlayerStore();

  // 进入本地库不再自动扫描：启动时只读已入库数据，扫描只在首次添加文件夹
  // 或用户主动点「刷新 / 重新扫描」时发生
  const isElectron = !!window.electronAPI;

  // 搜索过滤（主进程已做了同样逻辑，前端再做一次实时过滤）
  const q = searchQuery.trim().toLowerCase();
  const filteredTracks = q
    ? tracks.filter(t =>
        (t.title && t.title.toLowerCase().includes(q)) ||
        (t.artist && t.artist.toLowerCase().includes(q)) ||
        (t.album && t.album.toLowerCase().includes(q)) ||
        (t.fileName && t.fileName.toLowerCase().includes(q))
      )
    : tracks;

  const filteredAlbums = q
    ? albums.filter(a =>
        a.title.toLowerCase().includes(q) ||
        (a.artist && a.artist.toLowerCase().includes(q)) ||
        (a.trackCount > 0 && filteredTracks.some(t =>
          (t.album || '未知专辑') === a.title && (t.artist || '') === (a.artist || '')
        ))
      )
    : albums;

  // 专辑状态 = 该专辑全部曲目都已听完才算已听；部分听完仍算未听
  const listenedAlbums = collectListenedAlbums(tracks);
  const isAlbumListened = (a: Album) => listenedAlbums.has(`${a.title}|${a.artist || ''}`);

  const matchesListenFilter = (listened: boolean) =>
    listenFilter === 'all' || (listenFilter === 'heard' ? listened : !listened);

  const favoriteAlbumSet = new Set(favoriteAlbums);
  const isAlbumFavorite = (a: Album) => favoriteAlbumSet.has(albumFavoriteKey(a));

  // 专辑视图按专辑状态筛选；音轨视图按单个文件的状态筛选
  const visibleAlbums = filteredAlbums.filter(
    (a) => matchesListenFilter(isAlbumListened(a)) && (!favoriteOnly || isAlbumFavorite(a)),
  );
  const visibleTracks = filteredTracks.filter(
    (t) => matchesListenFilter(isTrackListened(t)) && (!favoriteOnly || !!t.favorite),
  );

  const handleAddFolder = async () => {
    if (!isElectron) {
      alert('⚠️ 当前在浏览器中运行\n\n请在普通 Windows 终端（非 Trae 沙箱）中运行 npm run dev，Electron 窗口才能访问本地文件系统。\n\n原因：资源管理器对话框和本地文件扫描需要 Electron 主进程支持。');
      return;
    }
    const folder = await window.electronAPI!.dialog.selectFolder();
    if (folder) {
      // 首次加入时才扫描；已在库中的文件夹不会重复扫描
      await addLibraryFolder(folder);
    }
  };

  const sortAlbums = (list: Album[]) => {
    const sorted = [...list];
    switch (sortOption) {
      case 'title': sorted.sort((a, b) => a.title.localeCompare(b.title)); break;
      case 'artist': sorted.sort((a, b) => (a.artist || '').localeCompare(b.artist || '')); break;
      case 'recent': sorted.sort((a, b) => (b.lastPlayedAt || b.addedAt) - (a.lastPlayedAt || a.addedAt)); break;
    }
    return sorted;
  };

  const sortTracks = (list: Track[]) => {
    const sorted = [...list];
    switch (sortOption) {
      case 'title': sorted.sort((a, b) => a.title.localeCompare(b.title)); break;
      case 'artist': sorted.sort((a, b) => (a.artist || '').localeCompare(b.artist || '')); break;
      case 'recent': sorted.sort((a, b) => (b.lastPlayedAt || b.addedAt) - (a.lastPlayedAt || a.addedAt)); break;
    }
    return sorted;
  };

  const sortedAlbums = sortAlbums(visibleAlbums);
  const sortedTracks = sortTracks(visibleTracks);
  const noVisibleWorks = viewMode === 'album' ? sortedAlbums.length === 0 : sortedTracks.length === 0;
  // 音轨视图的封面（本地曲目回落到所属专辑封面），渲染前算一次避免每行重复查找
  const trackCovers = new Map<number, string | undefined>(
    sortedTracks.map((t) => [t.id, resolveTrackCover(t, albums)] as const),
  );

  // 获取某个专辑的所有曲目（按 trackNumber 排序）
  const getAlbumTracks = (album: Album) => {
    return tracks
      .filter(t =>
        (t.album || '未知专辑') === album.title &&
        (t.artist || '') === (album.artist || '')
      )
      .sort((a, b) => {
        const an = a.trackNumber ?? 0;
        const bn = b.trackNumber ?? 0;
        if (an !== bn) return an - bn;
        return a.title.localeCompare(b.title);
      });
  };

  const onAlbumPlay = async (album: Album) => {
    const albumTracks = getAlbumTracks(album);
    if (albumTracks.length > 0) {
      await setPlaylist(albumTracks, 0);
    }
  };

  const onTrackClick = async (track: Track) => {
    // 常见播放器逻辑：点专辑里的某首时，播放队列取该专辑全部曲目（从点击那首开始）
    const ownerAlbum = albums.find(a =>
      a.title === (track.album || '未知专辑') && (a.artist || '') === (track.artist || '')
    );
    const albumTracks = ownerAlbum ? getAlbumTracks(ownerAlbum) : [];
    if (albumTracks.length > 0) {
      const idx = albumTracks.findIndex(t => t.id === track.id);
      await setPlaylist(albumTracks, idx >= 0 ? idx : 0);
      return;
    }
    // 找不到专辑归属（例如孤立文件）→ 退回当前筛选结果
    const idx = sortedTracks.findIndex(t => t.id === track.id);
    await setPlaylist(sortedTracks, idx >= 0 ? idx : 0);
  };

  const toggleAlbum = (albumId: number) => {
    setExpandedAlbumId(prev => prev === albumId ? null : albumId);
  };

  return (
    <div className="space-y-4">
      {/* 扫描进行中提示 */}
      {isScanning && (
        <div className="m3-surface p-4 flex items-center gap-4 animate-fade-in">
          <div className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center spin">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
          </div>
          <div className="flex-1">
            <p role="status" aria-live="polite" className="text-sm font-medium text-on-surface">
              正在扫描 {scanProgress.current}/{scanProgress.total} 个文件...
            </p>
            <div className="mt-2 h-1.5 bg-surface-bright rounded-full overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all"
                style={{ width: `${scanProgress.total > 0 ? (scanProgress.current / scanProgress.total) * 100 : 0}%` }}
              />
            </div>
            <p className="text-xs text-on-surface-variant mt-1 truncate">{scanProgress.file}</p>
          </div>
        </div>
      )}

      {/* 操作栏 */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <div className="flex bg-surface-container rounded-lg p-1">
            <button onClick={() => setViewMode('album')}
              className={`px-3 py-1.5 text-sm rounded-md transition-all ${viewMode === 'album' ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:text-on-surface'}`}>
              专辑
            </button>
            <button onClick={() => setViewMode('track')}
              className={`px-3 py-1.5 text-sm rounded-md transition-all ${viewMode === 'track' ? 'bg-primary-container text-on-primary-container' : 'text-on-surface-variant hover:text-on-surface'}`}>
              音轨
            </button>
          </div>
          {/* 收听状态筛选 */}
          <div className="flex bg-surface-container rounded-lg p-1">
            {([
              { id: 'all', label: '全部' },
              { id: 'unheard', label: '未听' },
              { id: 'heard', label: '已听' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setListenFilter(opt.id)}
                className={`px-3 py-1.5 text-sm rounded-md transition-all ${
                  listenFilter === opt.id
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {/* 收藏筛选 */}
          <button
            type="button"
            onClick={() => setFavoriteOnly((v) => !v)}
            title="只显示已收藏的作品（专辑视图按专辑收藏，音轨视图按单曲收藏）"
            className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
              favoriteOnly
                ? 'bg-primary text-on-primary'
                : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
            }`}
          >
            ★ 收藏
          </button>
          <select value={sortOption} onChange={(e) => setSortOption(e.target.value as SortOption)}
            className="bg-surface-container text-on-surface text-sm rounded-lg px-3 py-1.5 border border-outline-variant focus:border-primary focus:outline-none cursor-pointer">
            <option value="title">按标题</option>
            <option value="artist">按艺术家</option>
            <option value="recent">最近</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void refreshLibrary()}
            disabled={isScanning}
            title="重新扫描所有扫描路径，并清理已删除的文件"
            className="px-3 py-1.5 rounded-lg bg-surface-container text-sm text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
              className={isScanning ? 'animate-spin' : ''}>
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            {isScanning ? '刷新中…' : '刷新'}
          </button>
          <button onClick={handleAddFolder} className="m3-button m3-button-filled flex items-center gap-2">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
              <line x1="12" y1="11" x2="12" y2="17" />
              <line x1="9" y1="14" x2="15" y2="14" />
            </svg>
            添加音乐文件夹
          </button>
        </div>
      </div>

      {/* 统计 */}
      <div className="flex items-center gap-6 text-sm text-on-surface-variant">
        <span>📁 {scanPaths.length} 个扫描路径</span>
        <span>🎵 {tracks.length} 首音轨</span>
        <span>💿 {albums.length} 个专辑</span>
      </div>

      {/* 筛选后为空 */}
      {tracks.length > 0 && noVisibleWorks && (
        <div className="m3-surface p-12 text-center text-on-surface-variant animate-fade-in">
          {q
            ? `没有找到匹配 "${searchQuery}" 的作品`
            : favoriteOnly
              ? '还没有收藏的作品'
              : listenFilter === 'heard'
                ? '还没有已听的作品'
                : listenFilter === 'unheard'
                  ? '所有本地作品都已听过'
                  : '暂无作品'}
          {(listenFilter !== 'all' || favoriteOnly) && (
            <button
              onClick={() => { setListenFilter('all'); setFavoriteOnly(false); }}
              className="block mx-auto mt-3 text-sm text-primary hover:underline"
            >
              显示全部作品
            </button>
          )}
        </div>
      )}

      {/* 空状态 */}
      {tracks.length === 0 && !isScanning && (
        <div className="m3-surface p-16 text-center animate-fade-in">
          <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-surface-bright text-on-surface-variant flex items-center justify-center">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
              <path d="M9 17V9l8-2v8" />
              <circle cx="6" cy="19" r="2" />
              <circle cx="14" cy="17" r="2" />
            </svg>
          </div>
          <h3 className="text-xl font-semibold text-on-surface mb-2">您的音乐库是空的</h3>
          <p className="text-on-surface-variant mb-8 max-w-md mx-auto">
            添加包含音频文件的文件夹，ASMRrPlayer 将自动扫描并导入专辑和音轨。
          </p>
          <button onClick={handleAddFolder} className="m3-button m3-button-filled text-base px-8 py-3">
            添加第一个文件夹
          </button>
          <p className="mt-8 text-xs text-on-surface-variant">
            支持: MP3, FLAC, OGG, WAV, AAC, OPUS, M4A
          </p>
        </div>
      )}

      {/* 专辑列表 */}
      {tracks.length > 0 && viewMode === 'album' && sortedAlbums.length > 0 && (
        <div className="m3-surface overflow-hidden animate-fade-in">
          <div className="divide-y divide-outline-variant/40">
            {sortedAlbums.map((album) => (
              <AlbumRow
                key={album.id}
                album={album}
                listened={isAlbumListened(album)}
                favorite={isAlbumFavorite(album)}
                expanded={expandedAlbumId === album.id}
                tracks={getAlbumTracks(album)}
                onToggle={() => toggleAlbum(album.id)}
                onPlay={() => onAlbumPlay(album)}
                onTrackClick={onTrackClick}
                onToggleFavorite={() => toggleAlbumFavorite(album)}
                onToggleTrackFavorite={toggleTrackFavorite}
                onMarkTrackListened={markTrackListened}
                onUnmarkTrackListened={unmarkTrackListened}
                onMarkAllListened={() => markTracksListened(getAlbumTracks(album).map(t => t.id))}
                onUnmarkAllListened={() => unmarkTracksListened(getAlbumTracks(album).map(t => t.id))}
              />
            ))}
          </div>
        </div>
      )}

      {/* 音轨列表 */}
      {tracks.length > 0 && viewMode === 'track' && sortedTracks.length > 0 && (
        <div className="m3-surface overflow-hidden animate-fade-in">
          <table className="w-full text-sm table-fixed">
            <thead className="text-on-surface-variant text-xs uppercase tracking-wide border-b border-outline-variant">
              <tr>
                <th className="text-left p-3 w-10">#</th>
                <th className="text-left p-3">标题 / 文件名</th>
                <th className="text-left p-3 w-32">艺术家</th>
                <th className="text-left p-3 hidden sm:table-cell w-40">专辑</th>
                <th className="text-right p-3 w-20">时长</th>
                <th className="p-3 w-12" />
              </tr>
            </thead>
            <tbody>
              {sortedTracks.map((track, idx) => (
                <tr key={track.id}
                  tabIndex={0}
                  className="hover:bg-surface-container-high cursor-pointer transition-colors clickable-row"
                  onClick={() => onTrackClick(track)}
                  onKeyDown={activateOnKeyDown(() => onTrackClick(track))}>
                  <td className="p-3 text-on-surface-variant">{idx + 1}</td>
                  <td className="p-2 text-on-surface font-medium">
                    <div className="flex items-center gap-3 min-w-0">
                      {/* 作品封面：便于在音轨列表里区分同名文件 */}
                      <div className="w-10 h-10 rounded-md overflow-hidden bg-surface-container flex items-center justify-center flex-shrink-0">
                        {trackCovers.get(track.id) ? (
                          <img
                            src={trackCovers.get(track.id)}
                            alt=""
                            className="w-full h-full object-cover"
                            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                          />
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
                            className="text-on-surface-variant/40">
                            <path d="M9 18V5l12-2v13" />
                            <circle cx="6" cy="18" r="3" />
                            <circle cx="18" cy="16" r="3" />
                          </svg>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm" title={track.title}>{track.title}</p>
                        <p className="truncate text-[11px] text-on-surface-variant" title={track.fileName}>
                          {formatFileName(track.fileName)}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded flex-shrink-0 ${
                          isTrackListened(track)
                            ? 'bg-secondary-container text-on-secondary-container'
                            : 'bg-surface-container text-on-surface-variant'
                        }`}
                      >
                        {isTrackListened(track) ? '已听' : '未听'}
                      </span>
                    </div>
                  </td>
                  <td className="p-3 text-on-surface-variant truncate">{track.artist || '未知'}</td>
                  <td className="p-3 text-on-surface-variant hidden sm:table-cell truncate">{track.album || '未知专辑'}</td>
                  <td className="p-3 text-right text-on-surface-variant tabular-nums">
                    {formatDuration(track.duration)}
                  </td>
                  <td className="p-1 pr-2 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      <MarkListenedButton
                        listened={isTrackListened(track)}
                        onToggle={() => (isTrackListened(track)
                          ? unmarkTrackListened(track.id)
                          : markTrackListened(track.id))}
                        className="w-7 h-7"
                      />
                      <FavoriteButton
                        active={!!track.favorite}
                        onToggle={() => toggleTrackFavorite(track.id)}
                        className="w-7 h-7 rounded-full bg-surface-container-high hover:bg-surface-bright"
                      />
                      <AddToPlaylistButton
                        tracks={[track]}
                        iconOnly
                        className="w-7 h-7 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors"
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** 已听状态切换：已听时点击取消，未听时点击标记（进度记为 100%） */
function MarkListenedButton({ listened, onToggle, className = '' }: {
  listened: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={listened ? '取消已听（进度重置为 0）' : '标记为已听（进度记为 100%）'}
      aria-label={listened ? '取消已听' : '标记为已听'}
      className={`flex items-center justify-center rounded-full transition-colors ${className} ${
        listened
          ? 'bg-secondary-container text-on-secondary-container hover:bg-error-container hover:text-on-error-container'
          : 'bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary'
      }`}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="4 12.5 9.5 18 20 6.5" />
      </svg>
    </button>
  );
}

/** 单行专辑列表项（参考附件图片格式） */
function AlbumRow({
  album, listened, favorite, expanded, tracks, onToggle, onPlay, onTrackClick, onToggleFavorite,
  onToggleTrackFavorite, onMarkTrackListened, onUnmarkTrackListened, onMarkAllListened, onUnmarkAllListened,
}: {
  album: Album;
  listened: boolean;
  favorite: boolean;
  expanded: boolean;
  tracks: Track[];
  onToggle: () => void;
  onPlay: () => void;
  onTrackClick: (track: Track) => void;
  onToggleFavorite: () => void;
  onToggleTrackFavorite: (id: number) => void;
  onMarkTrackListened: (id: number) => void;
  onUnmarkTrackListened: (id: number) => void;
  /** 整张专辑一键标记已听 */
  onMarkAllListened: () => void;
  /** 整张专辑一键取消已听 */
  onUnmarkAllListened: () => void;
}) {
  const gradients = [
    'from-primary-container to-secondary-container',
    'from-tertiary-container to-primary-container',
    'from-secondary-container to-tertiary-container',
    'from-primary-container to-tertiary-container'
  ];
  const gradient = gradients[album.id % gradients.length];
  const totalDuration = tracks.reduce((s, t) => s + t.duration, 0);
  // 大标题优先用第一首音轨的 title（真正的作品标题），fallback 到 album.title
  const displayTitle = tracks.length > 0
    ? (tracks[0].title || tracks[0].fileName || album.title)
    : album.title;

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
        <div className={`w-20 h-20 flex-shrink-0 rounded-lg bg-gradient-to-br ${gradient} text-on-surface-variant overflow-hidden flex items-center justify-center`}>
          {album.coverUrl ? (
            <img
              src={album.coverUrl}
              alt={album.title}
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
          {/* Title（粗体，单行溢出省略） */}
          <h3 className="text-base font-semibold text-on-surface truncate">{displayTitle}</h3>
          {/* album + artist 并排标签 */}
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <span className="text-xs text-on-surface-variant bg-surface-container px-2 py-0.5 rounded">
              💿 {album.title}
            </span>
            <span className="text-xs text-on-surface-variant bg-surface-container px-2 py-0.5 rounded">
              🎤 {album.artist || '未知艺术家'}
            </span>
            <span
              className={`text-xs px-2 py-0.5 rounded ${
                listened
                  ? 'bg-secondary-container text-on-secondary-container'
                  : 'bg-surface-container text-on-surface-variant'
              }`}
            >
              {listened ? '已听' : '未听'}
            </span>
          </div>
        </div>

        {/* 右侧统计 + 展开箭头 */}
        <div className="flex items-center gap-4 flex-shrink-0 text-xs text-on-surface-variant">
          <span className="hidden md:inline">{album.trackCount} 首 · {formatDuration(totalDuration)}</span>
          <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1">
            {!listened && tracks.length > 0 && (
              <button
                type="button"
                onClick={onMarkAllListened}
                className="text-[11px] px-2 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors"
                title="把这张专辑的所有曲目标记为已听"
              >
                全部已听
              </button>
            )}
            {listened && tracks.length > 0 && (
              <button
                type="button"
                onClick={onUnmarkAllListened}
                className="text-[11px] px-2 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-error-container hover:text-on-error-container transition-colors"
                title="把这张专辑的所有曲目取消已听（进度重置为 0）"
              >
                取消已听
              </button>
            )}
            <FavoriteButton
              active={favorite}
              onToggle={onToggleFavorite}
              className="w-8 h-8 rounded-full bg-surface-container-high hover:bg-surface-bright"
            />
            <AddToPlaylistButton
              tracks={tracks}
              iconOnly
              className="w-8 h-8 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors"
            />
          </div>
          <button
            onClick={(e) => { e.stopPropagation(); onPlay(); }}
            className="w-9 h-9 rounded-full bg-primary text-on-primary flex items-center justify-center hover:brightness-110 transition-all"
            title="播放"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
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

      {/* 展开的曲目列表 */}
      {expanded && tracks.length > 0 && (
        <div className="bg-surface-container/50 border-t border-outline-variant/30">
          <table className="w-full text-sm table-fixed">
            <tbody>
              {tracks.map((track, idx) => (
                <tr
                  key={track.id}
                  tabIndex={0}
                  className="hover:bg-surface-container-high cursor-pointer transition-colors group clickable-row"
                  onClick={() => onTrackClick(track)}
                  onKeyDown={activateOnKeyDown(() => onTrackClick(track))}
                >
                  <td className="p-2 text-on-surface-variant w-28 text-right pr-4">{track.trackNumber ?? idx + 1}</td>
                  <td className="p-2 text-on-surface">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="truncate min-w-0">{formatFileName(track.fileName)}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded flex-shrink-0 ${
                          isTrackListened(track)
                            ? 'bg-secondary-container text-on-secondary-container'
                            : 'bg-surface-container text-on-surface-variant'
                        }`}
                      >
                        {isTrackListened(track) ? '已听' : '未听'}
                      </span>
                    </span>
                  </td>
                  <td className="p-2 text-right text-on-surface-variant tabular-nums w-20 pr-6">
                    {formatDuration(track.duration)}
                  </td>
                  <td className="p-1 pr-3 text-right w-10" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      <MarkListenedButton
                        listened={isTrackListened(track)}
                        onToggle={() => (isTrackListened(track)
                          ? onUnmarkTrackListened(track.id)
                          : onMarkTrackListened(track.id))}
                        className="w-6 h-6"
                      />
                      <FavoriteButton
                        active={!!track.favorite}
                        size={14}
                        onToggle={() => onToggleTrackFavorite(track.id)}
                        className="w-6 h-6 rounded-full bg-surface-container-high hover:bg-surface-bright"
                      />
                      <AddToPlaylistButton
                        tracks={[track]}
                        iconOnly
                        className="w-6 h-6 rounded-full bg-surface-container-high text-[11px] text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors"
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
