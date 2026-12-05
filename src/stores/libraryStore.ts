// 本地库状态 - zustand
import { create } from 'zustand';
import type { Track, Album } from '@shared/types';
import { ALBUM_FAVORITES_KEY, albumFavoriteKey, toggleFavoriteKey } from '../lib/favorites';
import { historyKeyForTrack, useHistoryStore } from './historyStore';

/** 判断两个文件夹路径是否相同（忽略大小写、分隔符方向与末尾分隔符） */
export function isSameFolder(a: string, b: string): boolean {
  const normalize = (p: string) => p.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return normalize(a) === normalize(b);
}

interface LibraryStore {
  tracks: Track[];
  albums: Album[];
  scanPaths: string[];
  /** 专辑收藏键集合（`专辑名|艺术家`） */
  favoriteAlbums: string[];
  isScanning: boolean;
  scanProgress: { current: number; total: number; file: string };
  searchQuery: string;

  loadFromStorage: () => Promise<void>;
  /**
   * 添加音乐文件夹。首次加入才扫描一次；已在扫描路径里则只同步路径、不触发扫描，
   * 后续由用户通过刷新按钮或设置页的「重新扫描」主动更新。
   */
  addLibraryFolder: (folderPath: string) => Promise<Track[]>;
  /** 扫描指定文件夹并合并（仅用于用户主动触发的重新扫描） */
  scanFolder: (folderPath: string) => Promise<Track[]>;
  /** 刷新全部已加入的文件夹 + 清理磁盘上已删除的曲目（本地库刷新按钮 / 设置页重新扫描） */
  refreshLibrary: () => Promise<void>;
  /** 取消正在进行的扫描（已完成的曲目会保留） */
  cancelScan: () => Promise<void>;
  addScanPath: (folderPath: string) => Promise<void>;
  /** 仅更新渲染进程内存中的曲目（主进程持久化由 IPC 负责），保证下次播放能读到最新位置 */
  updateTrackLocal: (id: number, patch: Partial<Track>) => void;
  /** 切换单曲收藏（星标） */
  toggleTrackFavorite: (id: number) => void;
  /** 手动把曲目标记为已听：播放次数至少为 1，播放位置记为末尾（100%） */
  markTrackListened: (id: number) => void;
  /** 批量标记为已听（整张专辑 / 作品），只处理尚未标记的条目 */
  markTracksListened: (ids: number[]) => void;
  /** 取消已听：播放次数与播放位置归零（用于「我的收听」里撤销） */
  unmarkTrackListened: (id: number) => void;
  /** 批量取消已听 */
  unmarkTracksListened: (ids: number[]) => void;
  /** 切换专辑收藏 */
  toggleAlbumFavorite: (album: Album) => void;
  /** 删除扫描路径：主进程会同时移除该目录下的曲目，这里重新拉一次库 */
  removeScanPath: (folderPath: string) => Promise<{ removedTracks: number }>;
  setSearchQuery: (q: string) => void;
}

export const useLibraryStore = create<LibraryStore>((set, get) => ({
  tracks: [],
  albums: [],
  scanPaths: [],
  favoriteAlbums: [],
  isScanning: false,
  scanProgress: { current: 0, total: 0, file: '' },
  searchQuery: '',

  setSearchQuery: (q) => set({ searchQuery: q }),

  toggleTrackFavorite: (id) => {
    const track = get().tracks.find((t) => t.id === id);
    if (!track) return;
    const favorite = !track.favorite;
    void window.electronAPI?.library.updateTrack(id, { favorite });
    get().updateTrackLocal(id, { favorite });
  },

  markTrackListened: (id) => {
    const track = get().tracks.find((t) => t.id === id);
    if (!track) return;
    const patch: Partial<Track> = {
      playCount: Math.max(1, track.playCount ?? 0),
      playbackPosition: track.duration > 0 ? track.duration : 0,
      lastPlayedAt: Date.now(),
    };
    // 持久化到主进程 + 立即同步内存（列表 / 筛选条件马上生效）
    void window.electronAPI?.library.updateTrack(id, patch);
    get().updateTrackLocal(id, patch);

    // 同步「我的收听」里的进度条：已听 = 100%
    if (track.duration > 0) {
      useHistoryStore
        .getState()
        .updatePosition(historyKeyForTrack(track), track.duration, track.duration);
    }
  },

  markTracksListened: (ids) => {
    const unlistened = ids.filter((id) => {
      const track = get().tracks.find((t) => t.id === id);
      return !!track && (track.playCount ?? 0) < 1;
    });
    for (const id of unlistened) get().markTrackListened(id);
  },

  unmarkTrackListened: (id) => {
    const track = get().tracks.find((t) => t.id === id);
    if (!track) return;
    const patch: Partial<Track> = {
      playCount: 0,
      playbackPosition: 0,
    };
    void window.electronAPI?.library.updateTrack(id, patch);
    get().updateTrackLocal(id, patch);

    // 同步「我的收听」里的进度：回到未收听
    useHistoryStore.getState().updatePosition(historyKeyForTrack(track), 0, track.duration);
  },

  unmarkTracksListened: (ids) => {
    for (const id of ids) get().unmarkTrackListened(id);
  },

  toggleAlbumFavorite: (album) => {
    const key = albumFavoriteKey(album);
    const next = toggleFavoriteKey(get().favoriteAlbums, key);
    set({ favoriteAlbums: next });
    void window.electronAPI?.store.set(ALBUM_FAVORITES_KEY, next);
  },

  updateTrackLocal: (id, patch) => {
    const tracks = get().tracks;
    const idx = tracks.findIndex(t => t.id === id);
    if (idx < 0) return;
    const next = tracks.slice();
    next[idx] = { ...tracks[idx], ...patch };
    // 不重建 albums：播放中每 3 秒调用一次，重建会导致库列表无谓重渲染
    set({ tracks: next });
  },

  loadFromStorage: async () => {
    if (!window.electronAPI) return;
    const [tracks, albums, scanPaths, favoriteAlbums] = await Promise.all([
      window.electronAPI.library.getAllTracks(),
      window.electronAPI.library.getAllAlbums(),
      window.electronAPI.library.getScanPaths(),
      window.electronAPI.store.get<string[]>(ALBUM_FAVORITES_KEY),
    ]);
    set({
      tracks,
      albums,
      scanPaths,
      favoriteAlbums: Array.isArray(favoriteAlbums)
        ? favoriteAlbums.filter((k): k is string => typeof k === 'string')
        : [],
    });
  },

  addLibraryFolder: async (folderPath) => {
    if (!window.electronAPI) return [];
    // 以主进程持久化的路径为准：store 尚未加载完成时也不会误判成「首次加入」而触发扫描
    const paths = await window.electronAPI.library.getScanPaths();
    if (paths.some((p) => isSameFolder(p, folderPath))) {
      set({ scanPaths: paths });
      return get().tracks;
    }
    return get().scanFolder(folderPath);
  },

  scanFolder: async (folderPath: string) => {
    if (!window.electronAPI) return [];

    set({ isScanning: true, scanProgress: { current: 0, total: 0, file: '' } });

    const unsubProgress = window.electronAPI.onScanProgress(({ current, total, file }) => {
      set({ scanProgress: { current, total, file } });
    });
    const unsubComplete = window.electronAPI.onScanComplete(async ({ tracks }) => {
      set({ tracks, isScanning: false });
      // 扫描完成后从主进程获取带 coverUrl 的完整专辑数据
      const albums = await window.electronAPI!.library.getAllAlbums();
      set({ albums });
    });

    try {
      const tracks = await window.electronAPI.library.scanFolder(folderPath);
      const scanPaths = await window.electronAPI.library.addScanPath(folderPath);
      // 扫描完成，从主进程获取带 coverUrl 的专辑
      const albums = await window.electronAPI.library.getAllAlbums();
      set({ tracks, albums, scanPaths, isScanning: false });
      return tracks;
    } finally {
      unsubProgress();
      unsubComplete();
      // 兜底：IPC reject 时也要退出扫描态，否则刷新按钮永远显示「扫描中」
      set({ isScanning: false });
    }
  },

  refreshLibrary: async () => {
    if (!window.electronAPI) return;
    // 正在扫描时不重复触发（进入页面与手动按钮可能同时命中）
    if (get().isScanning) return;

    set({ isScanning: true, scanProgress: { current: 0, total: 0, file: '' } });
    const unsubProgress = window.electronAPI.onScanProgress(({ current, total, file }) => {
      set({ scanProgress: { current, total, file } });
    });

    try {
      const tracks = await window.electronAPI.library.refresh();
      const [albums, scanPaths] = await Promise.all([
        window.electronAPI.library.getAllAlbums(),
        window.electronAPI.library.getScanPaths(),
      ]);
      set({ tracks, albums, scanPaths, isScanning: false });
    } catch (err: any) {
      console.error('[libraryStore] refreshLibrary 失败:', err?.message ?? err);
      set({ isScanning: false });
    } finally {
      unsubProgress();
    }
  },

  cancelScan: async () => {
    // 立即让 UI 退出扫描态；主进程会在下一个批次边界停止并保留已完成的结果
    set({ isScanning: false });
    try {
      await window.electronAPI?.library.cancelScan();
    } catch { /* 取消失败不影响后续手动刷新 */ }
  },

  addScanPath: async (folderPath) => {
    if (!window.electronAPI) return;
    const paths = await window.electronAPI.library.addScanPath(folderPath);
    set({ scanPaths: paths });
  },

  removeScanPath: async (folderPath) => {
    if (!window.electronAPI) return { removedTracks: 0 };
    const res = await window.electronAPI.library.removeScanPath(folderPath);
    await get().loadFromStorage();
    return { removedTracks: res.removedTracks };
  },

}));
