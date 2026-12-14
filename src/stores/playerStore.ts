// 播放器状态 - zustand
import { create } from 'zustand';
import type { Track } from '@shared/types';
import { parseJpAsmrChapterUrl } from '@shared/jpasmr';
import type { AsmrOneTrackNode } from '../env.d';
import { audioEngine } from '../audio/AudioEngine';
import { useHistoryStore } from './historyStore';
import { useLibraryStore } from './libraryStore';
import { useSettingsStore } from './settingsStore';
import { withPointA, withPointB, shouldLoopBack, isValidAbLoop, type AbLoop } from '../lib/abLoop';
import {
  addSegment as addSegmentToList,
  removeSegment as removeSegmentFromList,
  renameSegment as renameSegmentInList,
  sanitizeSegments,
  type PlaySegment,
} from '../lib/playSegments';

interface PlayerStore {
  // 数据
  currentTrack: Track | null;
  playlist: Track[];
  currentIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  rate: number;
  shuffle: boolean;
  repeat: 'off' | 'one' | 'all';
  /** 最近一次播放失败的可读原因（null = 无错误） */
  error: string | null;
  /** 当前在线音源无法接入效果链时的提示（host；null = 无提示） */
  effectsNotice: string | null;
  /** 启动时从上一次会话恢复的曲目与位置（尚未真正加载进播放器，首次 play 时使用） */
  pendingRestore: { track: Track; position: number } | null;
  /** 恢复上次播放的作品与位置：只回填播放条，不自动出声 */
  restoreLastPlayback: () => Promise<void>;

  // 睡眠定时器：'time' = 按剩余时间到点停止；'track' = 播完当前曲目停止
  sleepMode: 'time' | 'track' | null;
  /** 定时模式的剩余秒数（track 模式为 null） */
  sleepRemaining: number | null;
  /** 是否已进入渐弱阶段（UI 可据此提示「正在渐弱」） */
  sleepFading: boolean;
  startSleepTimer: (minutes: number) => void;
  startSleepAtTrackEnd: () => void;
  cancelSleepTimer: () => void;
  /** 内部：主进程触发「开始渐弱」 */
  _sleepFade: () => void;
  /** 内部：主进程触发「到点停止」 */
  _sleepEnd: () => void;

  /** A-B 循环区间；b 为 null 表示只设了 A 点 */
  abLoop: AbLoop | null;
  /** 用当前播放位置设置 A / B 点 */
  setAbPoint: (which: 'a' | 'b') => void;
  /** 用指定时间设置 A / B 点（拖拽切片边界时传 persist=false 避免每帧写盘） */
  setAbPointAt: (which: 'a' | 'b', time: number, persist?: boolean) => void;
  /** 清除 A-B 循环 */
  clearAbLoop: () => void;

  /** 当前曲目保存的切片（常听片段） */
  segments: PlaySegment[];
  /** 所有曲目的已存切片（键与播放列表的 trackKeyOf 一致），供切片记录页展示 */
  segmentsByKey: Record<string, PlaySegment[]>;
  /** 切片所属曲目的快照（切片记录页展示 / 播放用；旧记录可能缺失） */
  segmentTracks: Record<string, Track>;
  /** 从磁盘读取所有曲目的切片记录与曲目快照 */
  loadSegments: () => Promise<void>;
  /** 删除任意曲目的切片（切片记录页使用） */
  removeSegmentByKey: (key: string, segmentId: string) => void;
  /** 重命名任意曲目的切片 */
  renameSegmentByKey: (key: string, segmentId: string, name: string) => void;
  /** 把当前 A-B 区间存为切片；没有 A-B 时返回 false */
  addSegmentFromAbLoop: () => boolean;
  removeSegment: (id: string) => void;
  /** 播放某个切片：跳转到起点，并把 A-B 设为该区间 */
  playSegment: (id: string) => void;
  /** 播放指定曲目的某个切片（不在当前曲目时先切歌） */
  playSegmentOf: (track: Track, segmentId: string) => Promise<void>;

  // 动作
  setPlaylist: (tracks: Track[], startIndex?: number) => Promise<void>;
  playTrack: (track: Track) => Promise<void>;
  playAt: (index: number) => Promise<void>;
  play: () => Promise<void>;
  pause: () => void;
  toggle: () => Promise<void>;
  seek: (seconds: number) => void;
  seekForward: (seconds?: number) => void;
  seekBackward: (seconds?: number) => void;
  next: () => Promise<void>;
  prev: () => Promise<void>;
  setVolume: (v: number) => void;
  setRate: (r: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  dismissError: () => void;
  dismissEffectsNotice: () => void;
  /** 清空当前播放队列（同时停止播放） */
  clearQueue: () => void;
  /** 追加曲目到临时队列（自动去重），返回新增数量；队列为空时会直接开始播放 */
  addToQueue: (tracks: Track[]) => number;
  /** 调整队列顺序（当前曲目的索引跟随移动） */
  moveQueueItem: (from: number, to: number) => void;
  /** 移除队列中的某一项；移除当前曲目时自动播放下一条 */
  removeQueueItem: (index: number) => void;

  // 内部：绑定 AudioEngine
  _init: () => void;
  _inited: boolean;
}

/** 睡眠定时器：最后 20 秒线性渐弱，避免突然静音 */
const SLEEP_FADE_SECONDS = 20;

/** 系统通知（不可用时静默忽略，不影响播放） */
function showNotification(title: string, body: string): void {
  try {
    if (typeof Notification === 'undefined') return;
    new Notification(title, { body });
  } catch {
    /* 系统通知被禁用时忽略 */
  }
}
let _sleepInterval: ReturnType<typeof setInterval> | null = null;
/** 开始定时时的音量，渐弱结束后恢复 */
let _sleepBaseVolume = 0.8;
/** 播放错误通知的节流时间戳 */
let _lastErrorNoticeAt = 0;
/** 已经提示过「效果链不可用」的 host（同一次会话内只提醒一次） */
const effectsNoticeShown = new Set<string>();

function clearSleepInterval() {
  if (_sleepInterval) { clearInterval(_sleepInterval); _sleepInterval = null; }
}

/** 队列去重键：本地按库内 id，在线按作品 + 文件名（在线临时 id 每次构建都会变） */
function queueKeyOf(t: Track): string {
  return t.sourceWorkId
    ? `online:${t.sourceWorkId}:${t.fileName || t.path}`
    : `local:${t.id}`;
}

/** A-B 循环按曲目持久化（与队列去重键一致，避免在线临时 id 变化导致丢失） */
const AB_LOOPS_KEY = 'player.abLoops';
type AbLoopMap = Record<string, { a: number; b: number }>;

/** 切片按曲目持久化：一次读盘同时取回 A-B 循环与切片列表 */
const SEGMENTS_KEY = 'player.playSegments';
type SegmentMap = Record<string, PlaySegment[]>;

/** 切片所属曲目的快照：切片记录页在重启后也能展示作品名并从切片开始播放 */
const SEGMENT_TRACKS_KEY = 'player.segmentTracks';
type SegmentTrackMap = Record<string, Track>;

async function loadTrackExtras(track: Track): Promise<{
  abLoop: { a: number; b: number } | null;
  segments: PlaySegment[];
}> {
  const api = window.electronAPI;
  if (!api) return { abLoop: null, segments: [] };
  try {
    const [abMap, segMap] = await Promise.all([
      api.store.get<AbLoopMap>(AB_LOOPS_KEY),
      api.store.get<SegmentMap>(SEGMENTS_KEY),
    ]);
    const key = queueKeyOf(track);
    const savedAb = abMap?.[key];
    return {
      abLoop: isValidAbLoop(savedAb) ? savedAb : null,
      segments: sanitizeSegments(segMap?.[key]),
    };
  } catch {
    return { abLoop: null, segments: [] };
  }
}

async function persistSegmentsByKey(key: string, list: PlaySegment[]): Promise<void> {
  const api = window.electronAPI;
  if (!api) return;
  try {
    const map = (await api.store.get<SegmentMap>(SEGMENTS_KEY)) ?? {};
    if (list.length > 0) map[key] = list;
    else delete map[key];
    await api.store.set(SEGMENTS_KEY, map);
  } catch {
    /* 持久化失败不影响当前会话 */
  }
}

async function persistSegments(track: Track | null, list: PlaySegment[]): Promise<void> {
  if (!track) return;
  await persistSegmentsByKey(queueKeyOf(track), list);
}

async function persistSegmentTracks(map: SegmentTrackMap): Promise<void> {
  try {
    await window.electronAPI?.store.set(SEGMENT_TRACKS_KEY, map);
  } catch {
    /* 快照丢失只影响切片页展示，不影响播放 */
  }
}

async function persistAbLoop(track: Track | null, loop: AbLoop | null): Promise<void> {
  const api = window.electronAPI;
  if (!api || !track) return;
  try {
    const map = (await api.store.get<AbLoopMap>(AB_LOOPS_KEY)) ?? {};
    const key = queueKeyOf(track);
    if (loop?.b != null) map[key] = { a: loop.a, b: loop.b };
    else delete map[key];
    await api.store.set(AB_LOOPS_KEY, map);
  } catch {
    /* 持久化失败不影响播放 */
  }
}

/** 更新「按曲目切片表」的单条记录：空数组时删除键，避免留下空记录 */
function withSegmentsFor(
  map: Record<string, PlaySegment[]>,
  key: string,
  list: PlaySegment[],
): Record<string, PlaySegment[]> {
  const next = { ...map };
  if (list.length > 0) next[key] = list;
  else delete next[key];
  return next;
}

/** 删除对象中的某个键（返回新对象，不修改原对象） */
function omitKey<T>(obj: Record<string, T>, key: string): Record<string, T> {
  const next = { ...obj };
  delete next[key];
  return next;
}

/** 把 MediaError 转成用户能看懂的一句话（返回 null 表示不需要提示） */
function describeMediaError(err: MediaError | null): string | null {
  if (!err) return '播放失败：无法加载音频（文件可能已被移动/删除，或格式不支持）';
  switch (err.code) {
    case 1: // MEDIA_ERR_ABORTED
      return null;
    case 2: // MEDIA_ERR_NETWORK
      return '播放失败：网络中断（检查代理，或链接是否已过期）';
    case 3: // MEDIA_ERR_DECODE
      return '播放失败：音频解码出错（文件可能损坏）';
    case 4: // MEDIA_ERR_SRC_NOT_SUPPORTED
      return '播放失败：格式不支持，或文件已被移动/删除';
    default:
      return `播放失败：${err.message || '未知错误'}`;
  }
}

// === 上次播放快照（记住作品与位置）===
const LAST_PLAYBACK_KEY = 'lastPlayback';
/** 快照里的曲目可能来自在线来源，字段见 Track 的可选元数据 */
interface LastPlaybackSnapshot {
  track: Track;
  position: number;
  updatedAt: number;
}

let _lastPlaybackTimer: ReturnType<typeof setTimeout> | null = null;
/** 上次写盘时间：timeupdate 很密，按间隔节流 */
let _lastPlaybackSavedAt = 0;
const LAST_PLAYBACK_INTERVAL = 15_000;

/** 立即写一份快照（退出 / 暂停时用，不再防抖） */
function writeLastPlayback(track: Track | null, position: number): void {
  if (!track) return;
  _lastPlaybackSavedAt = Date.now();
  void window.electronAPI?.store.set(LAST_PLAYBACK_KEY, {
    track,
    position: Math.max(0, Math.round(position)),
    updatedAt: Date.now(),
  } satisfies LastPlaybackSnapshot);
}

/** 防抖写快照：切歌 / 进度变化时调用，避免高频 IPC */
function scheduleLastPlayback(track: Track | null, position: number): void {
  if (!track) return;
  if (_lastPlaybackTimer) clearTimeout(_lastPlaybackTimer);
  _lastPlaybackTimer = setTimeout(() => {
    _lastPlaybackTimer = null;
    writeLastPlayback(track, position);
  }, 1500);
}

function clearLastPlayback(): void {
  if (_lastPlaybackTimer) { clearTimeout(_lastPlaybackTimer); _lastPlaybackTimer = null; }
  void window.electronAPI?.store.delete(LAST_PLAYBACK_KEY);
}

/** 在线上曲目树里找同一首曲目（先按文件名、再按标题），返回可用直链 */
function pickFreshStreamUrl(nodes: AsmrOneTrackNode[], track: Track): string | null {
  const wantFile = (track.fileName ?? '').trim().toLowerCase();
  const wantTitle = (track.title ?? '').trim();

  const leaves: AsmrOneTrackNode[] = [];
  const walk = (list: AsmrOneTrackNode[]) => {
    for (const n of list) {
      if (n.children?.length) walk(n.children);
      else leaves.push(n);
    }
  };
  walk(nodes);

  const urlOf = (n: AsmrOneTrackNode) =>
    (n.mediaStreamUrl || n.streamUrl || n.mediaUrl || n.url || '').trim();

  if (wantFile) {
    // jp-asmr 的节点只有 title（形如 01_xxx.m4a），asmr.one 才带 fileName，
    // 所以两者都要比一次
    const hit = leaves.find((n) => {
      const file = (n.fileName ?? '').trim().toLowerCase();
      const title = (n.title ?? n.name ?? '').trim().toLowerCase();
      return file === wantFile || title === wantFile;
    });
    const url = hit ? urlOf(hit) : '';
    if (url) return url;
  }
  if (wantTitle) {
    const hit = leaves.find((n) => (n.title ?? n.name ?? '').trim() === wantTitle);
    const url = hit ? urlOf(hit) : '';
    if (url) return url;
  }
  return null;
}

/**
 * 刷新在线条目的播放地址。
 * 快照里存的是播放当时的 CDN / m3u8 直链，隔一段时间可能失效；
 * 这里按 RJ 号（jp-asmr）或作品 id（asmr.one）重新拉一次曲目树，
 * 找到同一首曲目的最新地址。失败返回 null，由调用方保留旧地址。
 */
async function refreshOnlineTrackUrl(track: Track): Promise<Track | null> {
  const api = window.electronAPI;
  if (!api) return null;
  if (!/^https?:\/\//i.test(track.path ?? '')) return null;

  try {
    const chapter = parseJpAsmrChapterUrl(track.path);
    if (chapter && track.sourceId) {
      const res = await api.jpasmr.getTracks({ rj: track.sourceId });
      if (!res.ok) return null;
      const fresh = pickFreshStreamUrl(res.data.tree, track);
      return fresh ? { ...track, path: fresh } : null;
    }
    if (track.sourceWorkId) {
      const res = await api.asmrOne.getTracks({ workId: String(track.sourceWorkId) });
      if (!res.ok) return null;
      const fresh = pickFreshStreamUrl(res.data.tree, track);
      return fresh ? { ...track, path: fresh } : null;
    }
  } catch {
    // 离线 / 站点异常：保留快照里的旧地址即可
  }
  return null;
}

export const usePlayerStore = create<PlayerStore>((set, get) => ({
  currentTrack: null,
  playlist: [],
  currentIndex: -1,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 0.8,
  rate: 1.0,
  shuffle: false,
  repeat: 'off',
  error: null,
  effectsNotice: null,
  pendingRestore: null,
  sleepMode: null,
  sleepRemaining: null,
  sleepFading: false,
  abLoop: null,
  segments: [],
  segmentsByKey: {},
  segmentTracks: {},
  _inited: false,

  _init: () => {
    if (get()._inited) return;
    // 睡眠定时器由主进程计时驱动：渲染进程在后台被节流时也能准时停止
    window.electronAPI?.onSleepTimerFade?.(() => get()._sleepFade());
    window.electronAPI?.onSleepTimerEnd?.(() => get()._sleepEnd());
    audioEngine.setCallbacks({
      onTimeUpdate: (t) => {
        // A-B 循环：越过 B 点立即回到 A 点
        const loop = get().abLoop;
        if (shouldLoopBack(t, loop)) {
          audioEngine.seek(loop!.a);
          set({ currentTime: loop!.a });
          return;
        }
        set({ currentTime: t });
        // 节流落盘：退出时即使没暂停也能恢复到最近位置
        if (Date.now() - _lastPlaybackSavedAt > LAST_PLAYBACK_INTERVAL) {
          scheduleLastPlayback(get().currentTrack, t);
        }
      },
      onDurationChange: (d) => set({ duration: d }),
      onPlay: () => set({ isPlaying: true, error: null }),
      onPause: () => {
        set({ isPlaying: false });
        writeLastPlayback(get().currentTrack, get().currentTime);
      },
      onEnded: async () => {
        audioEngine.savePlayComplete();
        // 「播完当前曲目」：不再自动播下一首，同时复位播放状态
        if (get().sleepMode === 'track') {
          set({ sleepMode: null, sleepRemaining: null, sleepFading: false, isPlaying: false });
          return;
        }
        await get().next();
      },
      onRateChange: (r) => set({ rate: r }),
      onVolumeChange: (v) => set({ volume: v }),
      onEffectsUnavailable: (url) => {
        // 同一 host 只提示一次，避免每首歌都弹
        let host = '';
        try { host = new URL(url).host; } catch { host = '该音源'; }
        if (!host || effectsNoticeShown.has(host)) return;
        effectsNoticeShown.add(host);
        set({ effectsNotice: host });
      },
      onError: (mediaError) => {
        const message = describeMediaError(mediaError);
        if (message) {
          set({ error: message, isPlaying: false });
          // 播放错误限频通知，避免反复重试时刷屏
          const now = Date.now();
          if (now - _lastErrorNoticeAt > 10_000) {
            _lastErrorNoticeAt = now;
            showNotification('播放出错', message);
          }
        }
      }
    });
    set({ _inited: true });
    // 播放列表页需要展示所有曲目的切片记录，启动时先读一次
    void get().loadSegments();

    // 关窗 / 刷新时兜底写一次「上次播放」，否则最后 15 秒的进度会丢
    window.addEventListener('beforeunload', () => {
      writeLastPlayback(get().currentTrack, get().currentTime);
    });
  },

  async restoreLastPlayback() {
    const api = window.electronAPI;
    if (!api || get().currentTrack) return;
    const { autoResume, rememberPosition } = useSettingsStore.getState();
    // 设置里关掉「自动恢复上次播放」：播放条留空，交给用户自己选
    if (!autoResume) return;
    let saved: LastPlaybackSnapshot | undefined;
    try {
      saved = await api.store.get<LastPlaybackSnapshot>(LAST_PLAYBACK_KEY);
    } catch {
      return;
    }
    if (!saved?.track) return;
    // 恢复期间用户已经点播了别的曲目：不要覆盖
    if (get().currentTrack) return;

    const track = saved.track;
    // 本地曲目必须还在库里（文件删除 / 移出扫描目录就不恢复）
    if (track.id > 0 && !useLibraryStore.getState().tracks.some(t => t.id === track.id)) return;

    const total = track.duration || 0;
    // 「记住播放位置」关闭时从头恢复，只保留作品
    let position = rememberPosition ? Math.max(0, Math.round(saved.position) || 0) : 0;
    // 已经听到结尾：下次从头开始，而不是一播放就结束
    if (total > 0 && position >= total - 2) position = 0;

    set({
      playlist: [track],
      currentIndex: 0,
      currentTrack: track,
      currentTime: position,
      duration: total,
      isPlaying: false,
      pendingRestore: { track, position },
      error: null,
    });

    // 恢复该曲目保存的 A-B 循环与切片：只回填播放条的话，重启后区间标记和切片列表会消失
    const key = queueKeyOf(track);
    const extras = await loadTrackExtras(track);
    const cur = get().currentTrack;
    if (cur && queueKeyOf(cur) === key) {
      set({
        abLoop: extras.abLoop ? { a: extras.abLoop.a, b: extras.abLoop.b } : null,
        segments: extras.segments,
        segmentsByKey: withSegmentsFor(get().segmentsByKey, key, extras.segments),
      });
    }

    // 在线条目：后台刷新直链（旧地址可能已过期），成功后替换待恢复曲目
    if (track.id < 0 || /^https?:\/\//i.test(track.path)) {
      void refreshOnlineTrackUrl(track).then((fresh) => {
        const state = get();
        if (!fresh) return;
        // 期间用户已开始播放 / 切了曲目：不要覆盖
        if (!state.pendingRestore || state.pendingRestore.track.id !== track.id) return;
        set({
          currentTrack: fresh,
          playlist: [fresh],
          pendingRestore: { track: fresh, position: state.pendingRestore.position },
        });
      });
    }
  },

  dismissError: () => set({ error: null }),

  dismissEffectsNotice: () => set({ effectsNotice: null }),

  clearQueue: () => {
    audioEngine.pause();
    clearLastPlayback();
    set({
      playlist: [],
      currentIndex: -1,
      currentTrack: null,
      pendingRestore: null,
      currentTime: 0,
      duration: 0,
      isPlaying: false,
      abLoop: null,
    });
  },

  setAbPoint: (which) => {
    get().setAbPointAt(which, get().currentTime);
  },

  setAbPointAt: (which, time, persist = true) => {
    const { duration, abLoop } = get();
    const t = duration > 0
      ? Math.min(Math.max(0, time), duration)
      : Math.max(0, time);

    if (which === 'a') {
      const next = withPointA(t, abLoop);
      set({ abLoop: next });
      if (persist) void persistAbLoop(get().currentTrack, next);
      return;
    }

    // 没有 A 点时「设 B」不生效；B 至多少于 A 0.3 秒
    const next = withPointB(t, abLoop);
    if (!next) return;
    set({ abLoop: next });
    if (persist) void persistAbLoop(get().currentTrack, next);
  },

  clearAbLoop: () => {
    set({ abLoop: null });
    void persistAbLoop(get().currentTrack, null);
  },

  loadSegments: async () => {
    const api = window.electronAPI;
    if (!api) return;
    try {
      const [map, trackMap] = await Promise.all([
        api.store.get<SegmentMap>(SEGMENTS_KEY),
        api.store.get<SegmentTrackMap>(SEGMENT_TRACKS_KEY),
      ]);
      const out: Record<string, PlaySegment[]> = {};
      if (map && typeof map === 'object') {
        for (const [key, value] of Object.entries(map)) {
          const list = sanitizeSegments(value);
          if (list.length > 0) out[key] = list;
        }
      }
      const tracks: SegmentTrackMap = {};
      if (trackMap && typeof trackMap === 'object') {
        for (const [key, value] of Object.entries(trackMap)) {
          if (value && typeof value === 'object') tracks[key] = value;
        }
      }
      set({ segmentsByKey: out, segmentTracks: tracks });
    } catch {
      // 读盘失败时保留当前内存中的记录
    }
  },

  addSegmentFromAbLoop: () => {
    const { abLoop, segments, currentTrack, segmentTracks } = get();
    if (!abLoop || abLoop.b == null) return false;

    const next = addSegmentToList(segments, abLoop.a, abLoop.b);
    if (next !== segments) {
      const key = currentTrack ? queueKeyOf(currentTrack) : null;
      const nextTracks = key && currentTrack ? { ...segmentTracks, [key]: currentTrack } : segmentTracks;
      set({
        segments: next,
        segmentsByKey: key ? withSegmentsFor(get().segmentsByKey, key, next) : get().segmentsByKey,
        segmentTracks: nextTracks,
      });
      void persistSegments(currentTrack, next);
      if (key) void persistSegmentTracks(nextTracks);
    }
    return true;
  },

  removeSegment: (id) => {
    const { segments, currentTrack, segmentTracks } = get();
    const next = removeSegmentFromList(segments, id);
    if (next.length === segments.length) return;
    const key = currentTrack ? queueKeyOf(currentTrack) : null;
    const nextTracks = key && next.length === 0
      ? omitKey(segmentTracks, key)
      : segmentTracks;
    set({
      segments: next,
      segmentsByKey: key ? withSegmentsFor(get().segmentsByKey, key, next) : get().segmentsByKey,
      segmentTracks: nextTracks,
    });
    void persistSegments(currentTrack, next);
    if (key && next.length === 0) void persistSegmentTracks(nextTracks);
  },

  removeSegmentByKey: (key, segmentId) => {
    const { segmentsByKey, segmentTracks, currentTrack } = get();
    const list = segmentsByKey[key];
    if (!list) return;
    const next = removeSegmentFromList(list, segmentId);
    if (next.length === list.length) return;

    const sameTrack = !!currentTrack && queueKeyOf(currentTrack) === key;
    const nextTracks = next.length === 0 ? omitKey(segmentTracks, key) : segmentTracks;
    set({
      segmentsByKey: withSegmentsFor(segmentsByKey, key, next),
      segmentTracks: nextTracks,
      ...(sameTrack ? { segments: next } : {}),
    });
    void persistSegmentsByKey(key, next);
    if (next.length === 0) void persistSegmentTracks(nextTracks);
  },

  renameSegmentByKey: (key, segmentId, name) => {
    const { segmentsByKey, currentTrack } = get();
    const list = segmentsByKey[key];
    if (!list) return;
    const next = renameSegmentInList(list, segmentId, name);
    if (next === list) return;

    const sameTrack = !!currentTrack && queueKeyOf(currentTrack) === key;
    set({
      segmentsByKey: withSegmentsFor(segmentsByKey, key, next),
      ...(sameTrack ? { segments: next } : {}),
    });
    void persistSegmentsByKey(key, next);
  },

  playSegment: (id) => {
    const seg = get().segments.find((s) => s.id === id);
    if (!seg) return;
    set({ abLoop: { a: seg.start, b: seg.end } });
    get().seek(seg.start);
    if (!get().isPlaying && get().currentTrack) void get().play();
  },

  playSegmentOf: async (track, segmentId) => {
    const key = queueKeyOf(track);
    const seg = (get().segmentsByKey[key] ?? []).find((s) => s.id === segmentId);
    if (!seg) return;

    // 已经是当前曲目：直接套用切片区间
    const current = get().currentTrack;
    if (current && queueKeyOf(current) === key) {
      set({ abLoop: { a: seg.start, b: seg.end } });
      get().seek(seg.start);
      if (!get().isPlaying) void get().play();
      return;
    }

    // 切到目标曲目（在队列里就跳播，不在队列里则单独播放）
    const idx = get().playlist.findIndex((t) => queueKeyOf(t) === key);
    if (idx >= 0) await get().playAt(idx);
    else await get().playTrack(track);

    const now = get().currentTrack;
    if (!now || queueKeyOf(now) !== key) return;
    set({ abLoop: { a: seg.start, b: seg.end } });
    get().seek(seg.start);
    if (!get().isPlaying) void get().play();
  },

  addToQueue: (tracks) => {
    if (tracks.length === 0) return 0;
    const { playlist, currentIndex, currentTrack } = get();

    // 空队列：直接开始播放第一首
    if (playlist.length === 0 || !currentTrack || currentIndex < 0) {
      void get().setPlaylist(tracks, 0);
      return tracks.length;
    }

    const existing = new Set(playlist.map(queueKeyOf));
    const fresh: Track[] = [];
    for (const t of tracks) {
      const key = queueKeyOf(t);
      if (existing.has(key)) continue;
      existing.add(key);
      fresh.push(t);
    }
    if (fresh.length === 0) return 0;

    set({ playlist: [...playlist, ...fresh] });
    return fresh.length;
  },

  moveQueueItem: (from, to) => {
    const { playlist, currentIndex } = get();
    if (from < 0 || from >= playlist.length) return;
    const target = Math.max(0, Math.min(playlist.length - 1, to));
    if (target === from) return;

    const next = [...playlist];
    const [moved] = next.splice(from, 1);
    next.splice(target, 0, moved);

    // 当前曲目的索引跟随它自己的位置变化
    let idx = currentIndex;
    if (currentIndex === from) idx = target;
    else if (from < currentIndex && target >= currentIndex) idx = currentIndex - 1;
    else if (from > currentIndex && target <= currentIndex) idx = currentIndex + 1;

    set({ playlist: next, currentIndex: idx });
  },

  removeQueueItem: (index) => {
    const { playlist, currentIndex } = get();
    if (index < 0 || index >= playlist.length) return;

    const next = playlist.filter((_, i) => i !== index);
    if (next.length === 0) { get().clearQueue(); return; }

    if (index === currentIndex) {
      // 移除正在播放的：从该位置起播下一条（原位置已是末尾则播新的末尾）
      const nextIdx = Math.min(index, next.length - 1);
      set({ playlist: next });
      void get().playAt(nextIdx);
      return;
    }

    set({
      playlist: next,
      currentIndex: index < currentIndex ? currentIndex - 1 : currentIndex,
    });
  },

  setPlaylist: async (tracks, startIndex = 0) => {
    set({ playlist: tracks, currentIndex: startIndex });
    if (tracks.length > 0) {
      await get().playAt(startIndex);
    }
  },

  playTrack: async (track) => {
    // 如果 track 不在当前 playlist，单独播放
    const { playlist } = get();
    const idx = playlist.findIndex(t => t.id === track.id);
    if (idx >= 0) {
      set({ currentIndex: idx, currentTrack: track, error: null, pendingRestore: null });
    } else {
      set({ playlist: [track], currentIndex: 0, currentTrack: track, error: null, pendingRestore: null });
    }
    scheduleLastPlayback(track, 0);
    useHistoryStore.getState().record(track);
    await audioEngine.playTrack(track);
  },

  playAt: async (index) => {
    const { playlist } = get();
    if (index < 0 || index >= playlist.length) return;
    const track = playlist[index];
    set({ currentIndex: index, currentTrack: track, error: null, abLoop: null, segments: [], pendingRestore: null });
    scheduleLastPlayback(track, 0);
    useHistoryStore.getState().record(track);
    await audioEngine.playTrack(track);

    // 恢复该曲目上次保存的 A-B 循环与切片（已切到别的曲目则忽略结果）
    const key = queueKeyOf(track);
    const extras = await loadTrackExtras(track);
    const current = get().currentTrack;
    if (current && queueKeyOf(current) === key) {
      set({
        abLoop: extras.abLoop ? { a: extras.abLoop.a, b: extras.abLoop.b } : null,
        segments: extras.segments,
        segmentsByKey: withSegmentsFor(get().segmentsByKey, key, extras.segments),
      });
      // 旧数据可能只有切片、没有曲目快照：切歌时顺手补上，切片记录页才能展示并播放
      if (extras.segments.length > 0 && !get().segmentTracks[key]) {
        const nextTracks = { ...get().segmentTracks, [key]: track };
        set({ segmentTracks: nextTracks });
        void persistSegmentTracks(nextTracks);
      }
    }
  },

  play: async () => {
    // 启动恢复的曲目还没加载进播放器：首次播放时带位置加载
    const pending = get().pendingRestore;
    if (pending) {
      set({ pendingRestore: null });
      await audioEngine.playTrack(pending.track, pending.position);
      return;
    }
    // 播放条上有曲目，但音频元素里并没有它（上次加载失败 / 元素被清空）：
    // 直接 audioEngine.play() 只会对空元素播放，表现为「点了没反应」，这里重新加载一次
    const cur = get().currentTrack;
    if (cur && audioEngine.currentTrackId_ !== cur.id) {
      const at = get().currentTime;
      await audioEngine.playTrack(cur, at > 0 ? at : undefined);
      return;
    }
    await audioEngine.play();
  },
  pause: () => { audioEngine.pause(); },
  toggle: async () => {
    // 必须走 play()：启动恢复的曲目还没加载进音频元素，直接调 audioEngine.play()
    // 等于对空元素播放（点了没反应）
    if (get().isPlaying) audioEngine.pause();
    else await get().play();
  },

  seek: (s) => {
    // 恢复态还没加载音频：只更新待恢复位置
    const pending = get().pendingRestore;
    if (pending) {
      const total = pending.track.duration || 0;
      const position = Math.max(0, total > 0 ? Math.min(s, total) : s);
      set({ pendingRestore: { ...pending, position }, currentTime: position });
      return;
    }
    audioEngine.seek(s);
  },
  seekForward: (s = 15) => get().seek(get().currentTime + s),
  seekBackward: (s = 10) => get().seek(Math.max(0, get().currentTime - s)),

  next: async () => {
    const { playlist, currentIndex, repeat, shuffle } = get();
    if (playlist.length === 0) return;

    let nextIdx: number;
    if (repeat === 'one') {
      nextIdx = currentIndex;
    } else if (shuffle) {
      do {
        nextIdx = Math.floor(Math.random() * playlist.length);
      } while (nextIdx === currentIndex && playlist.length > 1);
    } else {
      nextIdx = currentIndex + 1;
      if (nextIdx >= playlist.length) {
        if (repeat === 'all') nextIdx = 0;
        else { audioEngine.pause(); return; }
      }
    }
    await get().playAt(nextIdx);
  },

  prev: async () => {
    const { playlist, currentIndex, repeat } = get();
    if (playlist.length === 0) return;
    const prevIdx = currentIndex - 1;
    if (prevIdx < 0) {
      // 与 next() 对称：列表循环时从末尾绕回，否则停在第一首
      if (repeat === 'all' && playlist.length > 1) await get().playAt(playlist.length - 1);
      return;
    }
    await get().playAt(prevIdx);
  },

  setVolume: (v) => {
    audioEngine.setVolume(v);
    set({ volume: v });
  },

  setRate: (r) => {
    audioEngine.setRate(r);
    set({ rate: r });
  },

  toggleShuffle: () => set({ shuffle: !get().shuffle }),
  cycleRepeat: () => {
    const cur = get().repeat;
    const next = cur === 'off' ? 'all' : cur === 'all' ? 'one' : 'off';
    set({ repeat: next });
  },

  startSleepTimer: (minutes) => {
    clearSleepInterval();
    // 上一次可能正处在渐弱中，先恢复音量再重新计时
    if (get().sleepFading) get().setVolume(_sleepBaseVolume);

    // 允许小数分钟（0.1 = 6 秒，便于验证），限制 0.1 ~ 600 分钟
    const safeMinutes = Math.min(600, Math.max(0.1, Number(minutes) || 0));
    const durationMs = Math.round(safeMinutes * 60 * 1000);
    const endAt = Date.now() + durationMs;

    _sleepBaseVolume = Math.max(0.2, get().volume || 0.8);
    set({ sleepMode: 'time', sleepRemaining: Math.round(durationMs / 1000), sleepFading: false });

    // 到点停止由主进程定时驱动（不受渲染进程后台节流影响）；
    // 本地 interval 只负责刷新剩余时间与渐弱音量
    const timerReq = window.electronAPI?.setSleepTimer(durationMs);
    if (timerReq) void timerReq.catch(() => { /* 主进程不可用时靠本地兜底 */ });

    _sleepInterval = setInterval(() => {
      const st = get();
      if (st.sleepMode !== 'time') { clearSleepInterval(); return; }

      const remain = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      if (remain <= 0) { get()._sleepEnd(); return; }

      // 只在正在播放时渐弱；用户手动暂停则保持原音量
      const playing = get().isPlaying;
      if (remain <= SLEEP_FADE_SECONDS && playing) get()._sleepFade();
      if (get().sleepFading) {
        get().setVolume(playing
          ? Math.max(0, _sleepBaseVolume * (remain / SLEEP_FADE_SECONDS))
          : _sleepBaseVolume);
      }
      set({ sleepRemaining: remain });
    }, 1000);
  },

  startSleepAtTrackEnd: () => {
    clearSleepInterval();
    const timerReq = window.electronAPI?.setSleepTimer(null);
    if (timerReq) void timerReq.catch(() => { /* 忽略 */ });
    set({ sleepMode: 'track', sleepRemaining: null, sleepFading: false });
  },

  cancelSleepTimer: () => {
    clearSleepInterval();
    const timerReq = window.electronAPI?.setSleepTimer(null);
    if (timerReq) void timerReq.catch(() => { /* 忽略 */ });
    // 已进入渐弱时把音量恢复到定时前的值
    if (get().sleepFading) get().setVolume(_sleepBaseVolume);
    set({ sleepMode: null, sleepRemaining: null, sleepFading: false });
  },

  _sleepFade: () => {
    if (get().sleepMode !== 'time' || get().sleepFading) return;
    set({ sleepFading: true });
  },

  _sleepEnd: () => {
    if (get().sleepMode !== 'time') return;
    clearSleepInterval();
    const st = get();
    if (st.isPlaying) st.pause();
    if (st.sleepFading) get().setVolume(_sleepBaseVolume);
    set({ sleepMode: null, sleepRemaining: null, sleepFading: false });

    if (useSettingsStore.getState().sleepTimerShutdown) {
      void window.electronAPI?.app.shutdownSystem().then((ok) => {
        showNotification(
          '睡眠定时器',
          ok ? '播放已停止，将在 60 秒后关机（可用 shutdown /a 取消）' : '播放已停止（关机命令未能执行）',
        );
      });
      return;
    }
    showNotification('睡眠定时器', '已暂停播放，晚安');
  }
}));

// 暴露到 window 便于 AudioEngine 访问（避免循环依赖 import）
// 注意：这需要在应用启动后调用 playerStoreReady() 才生效
declare global {
  interface Window {
    playerStore?: { volume: number; rate: number };
  }
}
