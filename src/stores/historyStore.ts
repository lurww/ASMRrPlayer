// 播放历史 store —— 本地曲目 + 在线作品共用
// 持久化走主进程 electron-store（key: playHistory），不新增 IPC 通道
import { create } from 'zustand';
import type { Track } from '@shared/types';
import { forEachListenedDay } from '../lib/listenStats';
import { markEntriesListened, markEntriesUnlistened } from '../lib/historyListened';

export type HistoryKind = 'local' | 'online';

export interface HistoryEntry {
  key: string;          // 'local:<trackId>' | 'online:<workId>'
  kind: HistoryKind;
  title: string;
  fileName?: string;    // 文件名（展开列表里展示，本地/在线一致）
  artist?: string;
  album?: string;
  coverUrl?: string;    // 在线封面（本地曲目留空，用专辑封面兜底）
  /** 所属社团（在线作品 / 已下载作品才有），用于统计排行 */
  circle?: string;
  /** 作品标签（在线作品才有），用于统计排行 */
  tags?: string[];
  trackId?: number;     // 本地曲目 id
  trackPath?: string;   // 本地曲目路径 / 在线 http URL
  workId?: number;      // asmr.one 作品 id
  sourceId?: string;    // RJ 编号
  duration: number;
  position: number;     // 上次播放位置（秒）
  /** 累计实际收听时长（秒，墙钟时间；用于统计页） */
  listenedSeconds?: number;
  /** 按日期拆分的收听时长（YYYY-MM-DD → 秒），用于热力图 / 每日统计 */
  dailyListened?: Record<string, number>;
  playedAt: number;     // 最后播放时间戳
  playCount: number;
}

const STORAGE_KEY = 'playHistory';
/**
 * 明细上限：超出后最旧的记录会被裁掉，
 * 但它的收听时长会进入「归档」（archivedDaily），统计不会丢。
 */
const MAX_ENTRIES = 1000;
/** 归档：被裁掉条目的按天收听时长（只增不减，供统计页合并） */
const ARCHIVE_KEY = 'historyArchive';

/** 本地日期键 YYYY-MM-DD（用于按天累计收听时长） */
function localDateKey(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// 播放位置每 10s 更新一次，3s 的 debounce 实际等于「每次更新都写盘」，没有合并效果
const PERSIST_DELAY = 3000;

/** 由 Track 计算历史去重 key（本地按曲目 id，在线按作品 id） */
export function historyKeyForTrack(t: Pick<Track, 'id' | 'path' | 'sourceWorkId'>): string {
  // 在线作品即使播放的是已下载的本地文件，也归到作品维度（sourceWorkId 优先）
  if (t.sourceWorkId) return `online:${t.sourceWorkId}`;
  const isOnline = /^https?:\/\//i.test(t.path);
  return isOnline ? `online:${t.path}` : `local:${t.id}`;
}

interface HistoryStore {
  entries: HistoryEntry[];
  /** 已被裁掉条目的按天时长归档（YYYY-MM-DD → 秒），统计页合并展示用 */
  archivedDaily: Record<string, number>;
  loaded: boolean;
  load: () => Promise<void>;
  record: (track: Track) => void;
  updatePosition: (key: string, position: number, duration?: number, addListenedSeconds?: number) => void;
  remove: (key: string) => void;
  /** 手动把指定记录标记为已听完（进度置为 100%），用于修正「我的收听」里的状态 */
  markListened: (keys: string[]) => void;
  /** 取消已听：把指定记录的进度重置为 0 */
  markUnlistened: (keys: string[]) => void;
  /** 撤销：直接恢复一份历史快照（配合操作后的「撤销」提示） */
  restore: (entries: HistoryEntry[]) => void;
  clear: () => void;
  /** 清掉磁盘上已删除的本地文件对应的历史记录，返回删除条数 */
  pruneMissingFiles: () => Promise<number>;
  /**
   * 补齐旧记录的社团 / 标签 / 声优。
   * 在线条目按 workId 查；本地下载的曲目只有 RJ 号，先搜索换出作品再查。
   */
  backfillWorkMeta: () => Promise<void>;
}

let _persistTimer: ReturnType<typeof setTimeout> | null = null;
let _persistEnabled = false;
/** 元数据补齐只跑一次（统计页重复挂载不再重复请求） */
let _backfillRunning = false;
/** 本次运行里已经尝试过的条目，避免网络失败后反复重试 */
const _backfillAttempted = new Set<string>();
/** 归档内存镜像（与 electron-store 里的 historyArchive 同步） */
let _archive: Record<string, number> = {};

function persist(entries: HistoryEntry[]) {
  if (!_persistEnabled) return; // 加载完成前不写入，避免覆盖已持久化的历史
  if (_persistTimer) clearTimeout(_persistTimer);
  _persistTimer = setTimeout(() => {
    void window.electronAPI?.store.set(STORAGE_KEY, entries);
  }, PERSIST_DELAY);
}

function persistArchive(): void {
  void window.electronAPI?.store.set(ARCHIVE_KEY, { daily: _archive });
}

/** 把被裁掉条目的收听时长累加进归档（按天） */
function archiveEntries(dropped: HistoryEntry[]): void {
  if (dropped.length === 0) return;
  for (const e of dropped) {
    forEachListenedDay(e, (dayStart, seconds) => {
      if (seconds <= 0) return;
      const key = localDateKey(dayStart);
      _archive[key] = Math.round(((_archive[key] ?? 0) + seconds) * 10) / 10;
    });
  }
  persistArchive();
}

/** 裁剪到上限：超出的最旧记录先归档再丢弃 */
function trimWithArchive(list: HistoryEntry[]): HistoryEntry[] {
  if (list.length <= MAX_ENTRIES) return list;
  archiveEntries(list.slice(MAX_ENTRIES));
  return list.slice(0, MAX_ENTRIES);
}

export const useHistoryStore = create<HistoryStore>((set, get) => ({
  entries: [],
  archivedDaily: {},
  loaded: false,

  async load() {
    if (get().loaded) return;
    if (!window.electronAPI) {
      _persistEnabled = true;
      set({ loaded: true });
      return;
    }
    const [saved, savedArchive] = await Promise.all([
      window.electronAPI.store.get<HistoryEntry[]>(STORAGE_KEY),
      window.electronAPI.store.get<{ daily?: Record<string, number> }>(ARCHIVE_KEY),
    ]);
    _archive = savedArchive?.daily && typeof savedArchive.daily === 'object'
      ? { ...savedArchive.daily }
      : {};
    const stored = Array.isArray(saved) ? saved : [];
    // 合并加载期间已记录的新条目（不会丢失）
    const pending = get().entries;
    const merged = trimWithArchive([
      ...pending,
      ...stored.filter(s => !pending.some(p => p.key === s.key)),
    ]);
    _persistEnabled = true;
    set({ entries: merged, archivedDaily: { ..._archive }, loaded: true });
  },

  record(track) {
    const key = historyKeyForTrack(track);
    const isOnline = key.startsWith('online:');
    const now = Date.now();
    const prev = get().entries.find(e => e.key === key);

    const entry: HistoryEntry = {
      key,
      kind: isOnline ? 'online' : 'local',
      title: isOnline
        ? (track.album || track.title || track.fileName)
        : (track.title || track.fileName),
      fileName: track.fileName,
      artist: track.artist,
      album: track.album,
      coverUrl: track.coverUrl,
      circle: track.circle ?? prev?.circle,
      tags: track.tags ?? prev?.tags,
      trackId: isOnline ? undefined : track.id,
      trackPath: track.path,
      workId: track.sourceWorkId,
      sourceId: track.sourceId,
      duration: track.duration || prev?.duration || 0,
      // 不清零：保留上次记录的收听位置与累计时长
      position: prev?.position ?? 0,
      listenedSeconds: prev?.listenedSeconds,
      dailyListened: prev?.dailyListened,
      playedAt: now,
      playCount: (prev?.playCount ?? 0) + 1,
    };

    // 去重后置顶
    const rest = get().entries.filter(e => e.key !== key);
    const next = trimWithArchive([entry, ...rest]);
    set({ entries: next, archivedDaily: { ..._archive } });
    persist(next);
  },

  updatePosition(key, position, duration, addListenedSeconds = 0) {
    const entries = get().entries;
    const idx = entries.findIndex(e => e.key === key);
    if (idx < 0) return;
    const prev = entries[idx];
    const listened = addListenedSeconds > 0
      ? Math.round(((prev.listenedSeconds ?? 0) + addListenedSeconds) * 10) / 10
      : prev.listenedSeconds;

    let dailyListened = prev.dailyListened;
    if (addListenedSeconds > 0) {
      const dayKey = localDateKey();
      const before = prev.dailyListened?.[dayKey] ?? 0;
      dailyListened = {
        ...(prev.dailyListened ?? {}),
        [dayKey]: Math.round((before + addListenedSeconds) * 10) / 10,
      };
    }

    const updated: HistoryEntry = {
      ...prev,
      position: Math.max(0, Math.round(position)),
      duration: duration && duration > 0 ? duration : prev.duration,
      listenedSeconds: listened,
      dailyListened,
    };
    const next = [...entries];
    next[idx] = updated;
    set({ entries: next });
    persist(next);
  },

  remove(key) {
    const next = get().entries.filter(e => e.key !== key);
    set({ entries: next });
    persist(next);
  },

  markListened(keys) {
    const { entries, changed } = markEntriesListened(get().entries, keys);
    if (!changed) return;
    set({ entries });
    persist(entries);
  },

  markUnlistened(keys) {
    const { entries, changed } = markEntriesUnlistened(get().entries, keys);
    if (!changed) return;
    set({ entries });
    persist(entries);
  },

  restore(entries) {
    set({ entries });
    persist(entries);
  },

  clear() {
    _archive = {};
    set({ entries: [], archivedDaily: {} });
    persist([]);
    persistArchive();
  },

  async pruneMissingFiles() {
    const api = window.electronAPI;
    if (!api?.library.filterExistingPaths) return 0;

    // 只检查本地条目；在线条目没有本地文件（已下载后播放仍归到 online 维度）
    const localPaths = Array.from(new Set(
      get().entries
        .filter((e) => e.kind === 'local' && e.trackPath)
        .map((e) => e.trackPath as string),
    ));
    if (localPaths.length === 0) return 0;

    let existing: string[];
    try {
      existing = await api.library.filterExistingPaths(localPaths);
    } catch {
      return 0; // 检查失败时不要误删
    }

    const existingSet = new Set(existing);
    const missing = new Set(localPaths.filter((p) => !existingSet.has(p)));
    if (missing.size === 0) return 0;

    const before = get().entries;
    const kept = before.filter(
      (e) => !(e.kind === 'local' && e.trackPath && missing.has(e.trackPath)),
    );
    if (kept.length === before.length) return 0;

    set({ entries: kept });
    // 清理不频繁，直接写盘，避免 3 秒防抖期间退出应用导致清理结果丢失
    void api.store.set(STORAGE_KEY, kept).catch(() => { /* 写盘失败下次进入再清 */ });
    return before.length - kept.length;
  },

  async backfillWorkMeta() {
    const api = window.electronAPI;
    if (!api?.asmrOne?.getWork) return;
    if (_backfillRunning) return;

    // 在线条目有 workId；本地下载的曲目只有 RJ 号，两种都要能补
    const targets = get().entries
      .filter((e) => (!!e.workId || !!e.sourceId)
        && (!e.circle?.trim() || !e.tags?.length)
        && !_backfillAttempted.has(e.key))
      .slice(0, 15);
    if (targets.length === 0) return;

    _backfillRunning = true;
    try {
      let changed = false;
      for (const entry of targets) {
        _backfillAttempted.add(entry.key);
        try {
          let workId = entry.workId;
          // 本地条目：先用 RJ 号搜一次，换出 asmr.one 的作品 id
          if (!workId && entry.sourceId) {
            const rj = entry.sourceId.trim().toUpperCase();
            const found = await api.asmrOne.search({ keyword: rj, page: 1 });
            if (found.ok) {
              const hit = found.data.works.find(
                (w) => String(w.source_id ?? '').toUpperCase() === rj,
              );
              if (hit) workId = hit.id;
            }
          }
          if (!workId) continue;

          const res = await api.asmrOne.getWork({ workId: String(workId) });
          if (!res.ok || !res.data) continue;
          const w = res.data;
          const circle = w.circle?.name?.trim() || '';
          const tags = (w.tags ?? []).map((t) => t.name?.trim()).filter((n): n is string => !!n);
          const vas = (w.vas ?? []).map((v) => v.name?.trim()).filter(Boolean).join(', ');
          if (!circle && tags.length === 0 && !vas) continue;

          const next = get().entries.map((e) => {
            if (e.key !== entry.key) return e;
            const currentArtist = (e.artist ?? '').trim();
            // 旧记录的 artist 可能是社团名占位，有真实声优时纠正
            const artist = vas && (!currentArtist || currentArtist === circle || currentArtist === e.album)
              ? vas
              : e.artist;
            return {
              ...e,
              circle: e.circle?.trim() ? e.circle : (circle || undefined),
              tags: e.tags?.length ? e.tags : (tags.length ? tags : undefined),
              artist,
            };
          });
          set({ entries: next });
          changed = true;
        } catch {
          // 单条失败（离线 / 站点 5xx）不影响其它条目
        }
      }
      if (changed) persist(get().entries);
    } finally {
      _backfillRunning = false;
    }
  },
}));
