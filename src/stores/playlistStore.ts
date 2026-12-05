// 自定义播放列表（歌单）：创建 / 重命名 / 删除 / 增删曲目 / 排序 / 播放整张
// 持久化走 electron-store（key: playlists），与播放历史一样不新增 IPC 通道。
import { create } from 'zustand';
import type { Track } from '@shared/types';
import { usePlayerStore } from './playerStore';

export interface Playlist {
  id: string;
  name: string;
  /** 曲目快照：本地曲目存 path/id，在线曲目存 http 地址与元信息 */
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
}

const STORAGE_KEY = 'playlists';

/** 曲目稳定标识：本地按库内 id，在线按作品 id + 文件名（在线临时 id 每次重建都会变） */
export function trackKeyOf(t: Track): string {
  return t.sourceWorkId
    ? `online:${t.sourceWorkId}:${t.fileName || t.path}`
    : `local:${t.id}`;
}

let _persistTimer: ReturnType<typeof setTimeout> | null = null;

function persist(playlists: Playlist[]) {
  if (_persistTimer) clearTimeout(_persistTimer);
  _persistTimer = setTimeout(() => {
    void window.electronAPI?.store.set(STORAGE_KEY, playlists).catch(() => { /* 下次改动会再写 */ });
  }, 800);
}

function makeId(): string {
  return `pl_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

interface PlaylistStore {
  playlists: Playlist[];
  loaded: boolean;
  load: () => Promise<void>;
  /** 新建列表，返回新 id；默认名按现有数量编号 */
  create: (name?: string) => string;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** 追加曲目（按 trackKeyOf 去重），返回实际新增数量 */
  addTracks: (id: string, tracks: Track[]) => number;
  removeTrack: (id: string, key: string) => void;
  moveTrack: (id: string, from: number, to: number) => void;
  /** 播放整张列表，返回是否成功入队 */
  playAll: (id: string) => Promise<boolean>;
}

export const usePlaylistStore = create<PlaylistStore>((set, get) => ({
  playlists: [],
  loaded: false,

  async load() {
    if (get().loaded) return;
    if (!window.electronAPI) {
      set({ loaded: true });
      return;
    }
    try {
      const saved = await window.electronAPI.store.get<Playlist[]>(STORAGE_KEY);
      const stored = Array.isArray(saved) ? saved : [];
      // 兼容旧数据：缺字段的条目补默认值
      const normalized = stored
        .filter((p) => p && typeof p.id === 'string')
        .map((p) => ({
          id: p.id,
          name: typeof p.name === 'string' && p.name.trim() ? p.name : '未命名列表',
          tracks: Array.isArray(p.tracks) ? p.tracks : [],
          createdAt: Number(p.createdAt) || Date.now(),
          updatedAt: Number(p.updatedAt) || Date.now(),
        }));
      set({ playlists: normalized, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },

  create(name) {
    const count = get().playlists.length;
    const now = Date.now();
    const playlist: Playlist = {
      id: makeId(),
      name: (name ?? '').trim() || `新建列表 ${count + 1}`,
      tracks: [],
      createdAt: now,
      updatedAt: now,
    };
    const next = [...get().playlists, playlist];
    set({ playlists: next });
    persist(next);
    return playlist.id;
  },

  rename(id, name) {
    const trimmed = name.trim();
    if (!trimmed) return;
    const next = get().playlists.map((p) =>
      p.id === id ? { ...p, name: trimmed, updatedAt: Date.now() } : p,
    );
    set({ playlists: next });
    persist(next);
  },

  remove(id) {
    const next = get().playlists.filter((p) => p.id !== id);
    set({ playlists: next });
    persist(next);
  },

  addTracks(id, tracks) {
    const target = get().playlists.find((p) => p.id === id);
    if (!target) return 0;
    const existing = new Set(target.tracks.map(trackKeyOf));
    const fresh: Track[] = [];
    for (const t of tracks) {
      const key = trackKeyOf(t);
      if (existing.has(key)) continue;
      existing.add(key);
      fresh.push(t);
    }
    if (fresh.length === 0) return 0;

    const next = get().playlists.map((p) =>
      p.id === id ? { ...p, tracks: [...p.tracks, ...fresh], updatedAt: Date.now() } : p,
    );
    set({ playlists: next });
    persist(next);
    return fresh.length;
  },

  removeTrack(id, key) {
    const next = get().playlists.map((p) => {
      if (p.id !== id) return p;
      const idx = p.tracks.findIndex((t) => trackKeyOf(t) === key);
      if (idx < 0) return p;
      return {
        ...p,
        tracks: p.tracks.filter((_, i) => i !== idx),
        updatedAt: Date.now(),
      };
    });
    set({ playlists: next });
    persist(next);
  },

  moveTrack(id, from, to) {
    const target = get().playlists.find((p) => p.id === id);
    if (!target) return;
    if (from < 0 || from >= target.tracks.length) return;
    const clampedTo = Math.max(0, Math.min(target.tracks.length - 1, to));
    if (clampedTo === from) return;

    const tracks = [...target.tracks];
    const [moved] = tracks.splice(from, 1);
    tracks.splice(clampedTo, 0, moved);
    const next = get().playlists.map((p) =>
      p.id === id ? { ...p, tracks, updatedAt: Date.now() } : p,
    );
    set({ playlists: next });
    persist(next);
  },

  async playAll(id) {
    const target = get().playlists.find((p) => p.id === id);
    if (!target || target.tracks.length === 0) return false;
    await usePlayerStore.getState().setPlaylist(target.tracks, 0);
    return true;
  },
}));

/** 可选加入的曲目来源：当前播放队列（供「存为播放列表」用） */
export function currentQueueAsTracks(): Track[] {
  return usePlayerStore.getState().playlist;
}
