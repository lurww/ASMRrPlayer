// 应用设置（持久化到 electron-store 的 `settings` 键）
// 主进程 resolveDownloadDir 也直接读同一个键，所以下载路径必须写在这里

import { create } from 'zustand';
import { DEFAULT_EQUALIZER_GAINS, normalizeEqualizerGains } from '../lib/equalizer';

export const SETTINGS_KEY = 'settings';
export const DEFAULT_VOLUME = 0.8;
export const DEFAULT_RATE = 1;
export const MIN_VOLUME = 0;
export const MAX_VOLUME = 1;
export const MIN_RATE = 0.25;
export const MAX_RATE = 4;
export const DEFAULT_SKIP_FORWARD = 15;
export const DEFAULT_SKIP_BACKWARD = 10;
export const MIN_SKIP_SECONDS = 1;
export const MAX_SKIP_SECONDS = 60;
export const DEFAULT_REVERB_LEVEL = 0.3;
export const DEFAULT_REVERB_ROOM = 0.5;
export const DEFAULT_SURROUND_WIDTH = 0.5;
export const MIN_GAIN_DB = -12;
export const MAX_GAIN_DB = 12;
export const MIN_BALANCE = -100;
export const MAX_BALANCE = 100;

export interface AppSettings {
  /** 下载目录；空字符串 = 使用默认（音乐目录/ASMRrPlayer） */
  downloadPath: string;
  /** 启动时的默认音量 0-1 */
  defaultVolume: number;
  /** 启动时的默认倍速 0.25-4 */
  defaultRate: number;
  /** 启动时是否恢复上次播放的曲目（关闭则播放条留空） */
  autoResume: boolean;
  /** 是否按曲目记住播放位置（关闭则每次都从头播放） */
  rememberPosition: boolean;
  /** 方向键快进秒数 */
  skipForwardSeconds: number;
  /** 方向键快退秒数 */
  skipBackwardSeconds: number;
  /** 均衡器开关 */
  equalizerEnabled: boolean;
  /** 5 段均衡器增益（dB，-12 ~ +12） */
  equalizerGains: number[];
  /** 混响开关 / 干湿混合 / 房间大小（0-1） */
  reverbEnabled: boolean;
  reverbLevel: number;
  reverbRoomSize: number;
  /** 虚拟环绕开关 / 强度（0-1） */
  surroundEnabled: boolean;
  surroundWidth: number;
  /** 输出增益开关 / dB（-12 ~ +12） */
  gainEnabled: boolean;
  gainDb: number;
  /** 左右平衡（-100 ~ +100） */
  balance: number;
  /** 是否在播放栏上方显示频谱 / 波形可视化 */
  visualizerEnabled: boolean;
  /** 主题强调色是否跟随当前作品封面（关闭则用主题默认的 primary） */
  coverThemeEnabled: boolean;
  /** 睡眠定时结束后是否关机（默认关闭） */
  sleepTimerShutdown: boolean;
  /** 监听扫描路径的文件变化并自动增量刷新（默认开启） */
  watchLibrary: boolean;
}

function finiteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function clampVolume(value: unknown): number {
  const n = finiteNumber(value);
  if (n === null) return DEFAULT_VOLUME;
  return Math.min(MAX_VOLUME, Math.max(MIN_VOLUME, n));
}

export function clampRate(value: unknown): number {
  const n = finiteNumber(value);
  if (n === null) return DEFAULT_RATE;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, n));
}

/** 跳转秒数：取整并夹在 1–60 秒，非法值回退到给定默认值 */
export function clampSkipSeconds(value: unknown, fallback: number): number {
  const n = finiteNumber(value);
  if (n === null) return fallback;
  return Math.round(Math.min(MAX_SKIP_SECONDS, Math.max(MIN_SKIP_SECONDS, n)));
}

/** 0-1 的归一化参数（混响 / 环绕） */
export function clampUnit(value: unknown, fallback: number): number {
  const n = finiteNumber(value);
  if (n === null) return fallback;
  return Math.min(1, Math.max(0, n));
}

/** 输出增益：-12 ~ +12 dB，保留一位小数 */
export function clampGainDb(value: unknown): number {
  const n = finiteNumber(value);
  if (n === null) return 0;
  return Math.round(Math.min(MAX_GAIN_DB, Math.max(MIN_GAIN_DB, n)) * 10) / 10;
}

/** 左右平衡：-100 ~ +100，取整 */
export function clampBalanceValue(value: unknown): number {
  const n = finiteNumber(value);
  if (n === null) return 0;
  return Math.round(Math.min(MAX_BALANCE, Math.max(MIN_BALANCE, n)));
}

/** 把磁盘上的未知结构规整成合法设置（缺失 / 越界都回退默认值） */
export function normalizeSettings(raw: unknown): AppSettings {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    downloadPath: typeof obj.downloadPath === 'string' ? obj.downloadPath : '',
    defaultVolume: clampVolume(obj.defaultVolume),
    defaultRate: clampRate(obj.defaultRate),
    // 默认开启：老配置里没有这两个键时保持原有行为
    autoResume: obj.autoResume !== false,
    rememberPosition: obj.rememberPosition !== false,
    skipForwardSeconds: clampSkipSeconds(obj.skipForwardSeconds, DEFAULT_SKIP_FORWARD),
    skipBackwardSeconds: clampSkipSeconds(obj.skipBackwardSeconds, DEFAULT_SKIP_BACKWARD),
    equalizerEnabled: obj.equalizerEnabled === true,
    equalizerGains: normalizeEqualizerGains(obj.equalizerGains, DEFAULT_EQUALIZER_GAINS),
    reverbEnabled: obj.reverbEnabled === true,
    reverbLevel: clampUnit(obj.reverbLevel, DEFAULT_REVERB_LEVEL),
    reverbRoomSize: clampUnit(obj.reverbRoomSize, DEFAULT_REVERB_ROOM),
    surroundEnabled: obj.surroundEnabled === true,
    surroundWidth: clampUnit(obj.surroundWidth, DEFAULT_SURROUND_WIDTH),
    gainEnabled: obj.gainEnabled === true,
    gainDb: clampGainDb(obj.gainDb),
    balance: clampBalanceValue(obj.balance),
    visualizerEnabled: obj.visualizerEnabled === true,
    // 默认开启：开箱就有「封面联动主题」，不喜欢可以在设置里关掉
    coverThemeEnabled: obj.coverThemeEnabled !== false,
    sleepTimerShutdown: obj.sleepTimerShutdown === true,
    // 默认开启：下载完成 / 手动拷入文件后本地库自动出现
    watchLibrary: obj.watchLibrary !== false,
  };
}

interface SettingsStore extends AppSettings {
  /** 是否已经从磁盘加载过（避免重复读盘） */
  loaded: boolean;
  load: () => Promise<void>;
  /** 合并更新并落盘；返回 false 表示配置目录不可写 */
  update: (patch: Partial<AppSettings>) => Promise<boolean>;
  /**
   * 滑杆类连续操作：先更新内存（UI / 音频立即生效），400ms 后再统一落盘。
   * 避免拖动时每个事件都触发一次 electron-store 全量写盘。
   */
  updateDebounced: (patch: Partial<AppSettings>) => void;
}

/** 连续设置的合并落盘延迟 */
const DEBOUNCE_PERSIST_MS = 400;
let _debounceTimer: ReturnType<typeof setTimeout> | null = null;
let _pendingPatch: Partial<AppSettings> = {};

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  ...normalizeSettings(null),
  loaded: false,

  load: async () => {
    if (get().loaded) return;
    set({ loaded: true });
    const api = window.electronAPI;
    if (!api) return;
    try {
      set(normalizeSettings(await api.store.get<unknown>(SETTINGS_KEY)));
    } catch {
      // 读盘失败按默认设置继续运行
    }
  },

  update: async (patch) => {
    const normalized = normalizeSettings({ ...get(), ...patch });
    const api = window.electronAPI;
    if (!api) {
      set(normalized);
      return true;
    }
    try {
      // settings 里可能还有其它字段（例如未来的扫描选项），合并写回而不是整体覆盖
      const prev = (await api.store.get<Record<string, unknown>>(SETTINGS_KEY)) ?? {};
      const ok = await api.store.set(SETTINGS_KEY, { ...prev, ...normalized });
      if (!ok) return false;
      set(normalized);
      return true;
    } catch {
      return false;
    }
  },

  updateDebounced: (patch) => {
    set(normalizeSettings({ ...get(), ...patch }));
    _pendingPatch = { ..._pendingPatch, ...patch };
    if (_debounceTimer) clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => {
      _debounceTimer = null;
      const pending = _pendingPatch;
      _pendingPatch = {};
      if (Object.keys(pending).length > 0) void get().update(pending);
    }, DEBOUNCE_PERSIST_MS);
  },
}));
