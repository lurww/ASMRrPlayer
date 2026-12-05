// 共享类型定义 - 主进程和渲染进程共用

// === 音频格式 ===
export const AUDIO_EXTENSIONS = [
  'mp3', 'flac', 'ogg', 'wav', 'aac', 'opus', 'm4a', 'wma', 'aiff', 'ape', 'tak'
] as const;

export const VIDEO_EXTENSIONS = [
  'mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'm3u8'
] as const;

export const ALL_MEDIA_EXTENSIONS = [...AUDIO_EXTENSIONS, ...VIDEO_EXTENSIONS] as const;

// === 数据模型 ===

export interface Track {
  id: number;
  path: string;
  fileName: string;
  title: string;
  artist?: string;
  album?: string;
  /** 在线作品所属社团（本地曲目为空） */
  circle?: string;
  albumId?: number;
  duration: number; // 秒
  size: number; // 字节
  format: string;
  bitrate?: number;
  sampleRate?: number;
  channels?: number;
  coverPath?: string;
  lyricsPath?: string;
  trackNumber?: number;
  playCount: number;
  lastPlayedAt?: number;
  addedAt: number;
  playbackPosition: number; // 上次播放位置（秒）
  /** 单曲收藏（本地库星标） */
  favorite?: boolean;

  // === 在线来源元数据（仅在线播放的临时 Track 使用，本地曲目为空）===
  sourceWorkId?: number;  // asmr.one 作品 id，用于播放历史去重
  sourceId?: string;      // RJ 编号
  coverUrl?: string;      // 在线封面
  /** 作品标签（在线来源才有），用于收听统计的多维排行 */
  tags?: string[];
  /** 作品自带的字幕文件（与音频同名优先），播放时在歌词区同步显示 */
  subtitle?: { name: string; urls: string[] };
}

export interface Album {
  id: number;
  title: string;
  artist?: string;
  coverPath?: string;
  coverUrl?: string;
  source?: 'local' | 'dlsite' | 'asmrone' | 'jpasmr';
  remoteId?: string;
  tags: string[];
  trackCount: number;
  totalDuration: number;
  addedAt: number;
  lastPlayedAt?: number;
  favorite: boolean;
}

export interface Playlist {
  id: number;
  name: string;
  description?: string;
  icon?: string;
  trackCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface PlaylistItem {
  id: number;
  playlistId: number;
  trackId: number;
  position: number;
  addedAt: number;
}

// === 下载 ===
// 唯一定义：主进程下载器 / preload 类型声明 / 渲染进程共用这一份
export type DownloadState = 'queued' | 'downloading' | 'paused' | 'completed' | 'error' | 'cancelled';

/** 下载时携带的作品元数据，入库后写回本地曲目（下载的音频本身没有内嵌标签） */
export interface DownloadWorkMeta {
  title?: string;     // 作品名 → title
  artist?: string;    // 声优
  circle?: string;    // 社团 → album
  sourceId?: string;  // RJ 号
  coverUrl?: string;  // 作品封面（入库时下载到本地封面缓存）
}

export interface DownloadTask {
  id: string;
  url: string;
  title: string;
  destPath: string;      // 含文件名的完整路径
  received: number;
  total: number;
  state: DownloadState;
  error?: string;
  createdAt: number;
  completedAt?: number;
  workMeta?: DownloadWorkMeta;
  /** 目标目录已有同名文件，本次直接跳过（未联网、未写盘） */
  skipped?: boolean;
}

export interface LyricsData {
  format: 'lrc' | 'vtt' | 'srt';
  lines: LyricsLine[];
}

export interface LyricsLine {
  time: number; // 秒
  text: string;
}

export interface ListeningSession {
  id: number;
  trackId: number;
  startedAt: number;
  endedAt?: number;
  duration: number; // 实际收听时长（秒）
}

export interface DailyStat {
  date: string; // YYYY-MM-DD
  totalListeningSeconds: number;
  sessionCount: number;
  trackCount: number;
}

// === 设置 ===
export interface Settings {
  theme: 'dark' | 'light' | 'auto';
  accentColor?: string;
  useCoverColorTheme: boolean;
  downloadPath: string;
  autoScanOnStart: boolean;
  scanPaths: string[];
  playback: {
    defaultVolume: number;
    defaultRate: number;
    skipForwardSeconds: number;
    skipBackwardSeconds: number;
    autoResume: boolean;
    rememberPosition: boolean;
  };
  sleepTimer: {
    enabled: boolean;
    defaultMinutes: number;
  };
  lyrics: {
    fontSize: number;
    showFloating: boolean;
    autoScroll: boolean;
  };
  audioEffects: {
    equalizerEnabled: boolean;
    equalizerPreset: string;
    reverbEnabled: boolean;
    reverbLevel: number;
    gainEnabled: boolean;
    gainDb: number;
    virtualSurroundEnabled: boolean;
    balance: number; // -100 到 100
  };
  subtitle: {
    modelPath: string;
    autoGenerate: boolean;
    autoTranslate: boolean;
    translateApiKey?: string;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  useCoverColorTheme: true,
  downloadPath: '',
  autoScanOnStart: true,
  scanPaths: [],
  playback: {
    defaultVolume: 0.8,
    defaultRate: 1.0,
    skipForwardSeconds: 15,
    skipBackwardSeconds: 10,
    autoResume: true,
    rememberPosition: true
  },
  sleepTimer: {
    enabled: false,
    defaultMinutes: 30
  },
  lyrics: {
    fontSize: 16,
    showFloating: false,
    autoScroll: true
  },
  audioEffects: {
    equalizerEnabled: false,
    equalizerPreset: 'flat',
    reverbEnabled: false,
    reverbLevel: 0.3,
    gainEnabled: false,
    gainDb: 0,
    virtualSurroundEnabled: false,
    balance: 0
  },
  subtitle: {
    modelPath: '',
    autoGenerate: false,
    autoTranslate: false
  }
};

// === 播放状态 ===
export interface PlayerState {
  currentTrack: Track | null;
  currentPlaylist: Track[];
  currentIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  rate: number;
  shuffle: boolean;
  repeat: 'off' | 'one' | 'all';
}

// === 自动更新（electron-updater）===
export type UpdateState =
  | 'idle'        // 还没检查过
  | 'checking'    // 正在检查
  | 'available'   // 有新版本，正在后台下载
  | 'downloading' // 下载中（带 percent）
  | 'downloaded'  // 已下载完成，可重启安装
  | 'latest'      // 已是最新版本
  | 'error'       // 检查 / 下载失败
  | 'unsupported'; // 开发模式或未配置发布源

export interface UpdateStatus {
  state: UpdateState;
  /** 新版本号（available / downloading / downloaded 时有值） */
  version?: string;
  /** 新版本标题（通常与版本号相同，有值时优先展示） */
  releaseName?: string;
  /** 新版本更新内容（Release 说明，Markdown 原文） */
  releaseNotes?: string;
  /** 下载进度 0-100 */
  percent?: number;
  /** error / unsupported 时的可读说明 */
  message?: string;
  /** 是否是用户手动点「检查更新」触发 */
  manual?: boolean;
}

// === 侧边栏导航 ===
export type NavSection = 'library' | 'discover' | 'myworks' | 'playlists' | 'slices' | 'downloads' | 'stats' | 'settings';
export interface NavItem {
  id: NavSection;
  label: string;
  icon: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'library', label: '本地库', icon: 'library' },
  { id: 'discover', label: '发现', icon: 'search' },
  { id: 'myworks', label: '我的收听', icon: 'history' },
  { id: 'playlists', label: '播放列表', icon: 'playlist' },
  { id: 'slices', label: '切片记录', icon: 'slice' },
  { id: 'downloads', label: '下载管理', icon: 'download' },
  { id: 'stats', label: '收听统计', icon: 'stats' },
  { id: 'settings', label: '设置', icon: 'settings' }
];
