// 为 window.electronAPI 提供 TypeScript 类型声明
import type { Track, Album, DownloadState, DownloadTask, UpdateStatus } from '@shared/types';
import type { DlsiteOrder, DlsiteSearchItem } from '@shared/dlsiteParse';
import type { JpAsmrWork } from '@shared/jpasmr';

// 下载相关类型唯一定义在 shared/types.ts，这里只做转出，供渲染进程 import
export type { DownloadState, DownloadTask, UpdateState, UpdateStatus } from '@shared/types';

interface ScanProgressEvent { current: number; total: number; file: string; }
interface ScanCompleteEvent { tracks: Track[]; }

// === asmr.one 类型 ===
export interface AsmrOneCircle { id?: number | string; name: string; }
export interface AsmrOneArtist { id?: number | string; name: string; }
export interface AsmrOneTag {
  id?: number | string;
  name: string;
  /** 搜索接口附带的多语言标签名（ja-jp / zh-cn / en-us …） */
  i18n?: Record<string, { name?: string }>;
}

export interface AsmrOneWorkDetails {
  id: number;
  source_id: string;
  title: string;
  circle?: AsmrOneCircle;
  vas?: AsmrOneArtist[];
  tags?: AsmrOneTag[];
  duration: number;
  mainCoverUrl: string;
  dl_count: number;
  price: number;
  // 推荐 API 额外字段
  nsfw?: boolean;
  rating?: number;
  release?: string;
  sample_count?: number;
  dlf_count?: number;
  is_bgm?: boolean;
  description?: string;
  intro?: string;
  comment?: string;
  vas_description?: string;
}

// asmr.one 的 review 端点返回额外的用户评价字段
export interface AsmrOneReviewWork extends AsmrOneWorkDetails {
  review_count?: number;
  rate_count?: number;
  rate_average_2dp?: number;
  userRating?: number;       // 用户星评 1-5
  review_text?: string | null;
  progress?: string | null;
  updated_at?: string;
  user_name?: string;
}

export interface AsmrOnePagination {
  totalCount: number; pageSize: number; page: number;
}

export interface AsmrOneSearchResponse {
  works: AsmrOneWorkDetails[];
  pagination: AsmrOnePagination;
}

export interface AsmrOneTrackNode {
  type?: string;           // 'folder' | 'audio' | 'video' | 'image' | 'text' | 'subtitle'
  title?: string; name?: string; fileName?: string;
  hash?: string;
  work?: { id: number; source_id: string; source_type: string };
  workTitle?: string;
  duration?: number;
  size?: number;
  format?: string;
  // 实际 API 返回的 URL 字段:
  mediaStreamUrl?: string;        // 在线播放 CDN URL (https://raw.kiko-play-niptan.one/...)
  mediaDownloadUrl?: string;      // 下载 URL
  streamLowQualityUrl?: string;    // 低质量流 URL (可选)
  // 下面是之前猜测的, 保留兼容:
  streamUrl?: string; mediaUrl?: string; downloadUrl?: string; url?: string;
  bitrate?: number;
  channels?: number;
  children?: AsmrOneTrackNode[]; child?: AsmrOneTrackNode[];
  items?: AsmrOneTrackNode[]; tracks?: AsmrOneTrackNode[];
}

export interface AsmrOneEndpoint { id: string; label: string; url: string; }

export interface AsmrOneAuth {
  token: string;
  recommenderUuid: string;
  username: string;
  loggedInAt: number;
}

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

/** DLsite 作品页信息（按 RJ 号抓取，见 electron/api-clients/dlsite.ts） */
export interface DlsiteWorkMeta {
  code: string;
  title?: string;
  circle?: string;
  vas?: string[];
  coverUrl?: string;
  url?: string;
}

/** 内嵌 DLsite 页面在窗口里的位置/大小（CSS 像素 = DIP） */
export interface EmbedRect { x: number; y: number; width: number; height: number; }

// === 下载事件 ===
interface DownloadProgressEvent {
  id: string; received?: number; total?: number; state?: DownloadState;
}
interface DownloadCompleteEvent { id: string; filePath: string; title: string; }
interface DownloadErrorEvent { id: string; error: string; }

/** 悬浮歌词窗显示的一行歌词 */
export interface OverlayLyricsLine {
  text: string;
  active: boolean;
}

/** 主窗口推送给悬浮窗的快照（只在当前行 / 播放状态变化时发送） */
export interface OverlayLyricsPayload {
  title: string;
  subtitle: string;
  lines: OverlayLyricsLine[];
  playing: boolean;
  /** 跟随主窗口主题，悬浮窗据此切换深浅配色 */
  theme: 'dark' | 'light';
}

export interface ElectronAPI {
  dialog: {
    selectFolder: () => Promise<string | null>;
    selectFiles: (filters?: { name: string; extensions: string[] }[]) => Promise<string[]>;
  };
  shell: { openExternal: (url: string) => Promise<boolean> };
  app: {
    getUserDataPath: () => Promise<string>;
    getVersion: () => Promise<string>;
    /** 配置目录是否可写（受限终端 / 只读目录时用于顶部提示） */
    getStorageStatus: () => Promise<{ writable: boolean; userDataPath: string }>;
    /** 系统托盘菜单命令：toggle / prev / next */
    onTrayCommand: (cb: (command: string) => void) => () => void;
    /** 睡眠定时结束后关机（Windows，60 秒延迟；返回是否成功发起） */
    shutdownSystem: () => Promise<boolean>;
    /** 检查更新（manual=true 表示用户手动触发）；返回当前状态快照 */
    checkUpdate: (manual?: boolean) => Promise<UpdateStatus>;
    /** 退出并安装已下载的更新；未下载完成时返回 false */
    installUpdate: () => Promise<boolean>;
    /** 订阅主进程推送的更新状态 */
    onUpdateStatus: (cb: (status: UpdateStatus) => void) => () => void;
    /** 保存 / 清除私有仓库的 GitHub Token（加密存储，仅主进程使用） */
    setUpdateToken: (token: string) => Promise<boolean>;
    /** GitHub Token 是否已配置（只返回尾号与来源） */
    updateTokenStatus: () => Promise<{ configured: boolean; hint: string; source: 'env' | 'store' | 'none' }>;
    /** 导出数据备份到用户选择的位置 */
    exportBackup: () => Promise<{ ok: boolean; path?: string; error?: string }>;
    /** 导入数据备份（当前数据先另存为 .bak，重启后生效） */
    importBackup: () => Promise<{ ok: boolean; path?: string; error?: string }>;
  };
  /** 在线音频效果链：判断 CDN 是否允许跨域（决定能否接入 Web Audio） */
  media: {
    probeCors: (url: string) => Promise<boolean>;
  };
  library: {
    scanFolder: (folderPath: string) => Promise<Track[]>;
    /** 取消正在进行的扫描（保留已完成的曲目） */
    cancelScan: () => Promise<boolean>;
    /** 重新扫描全部扫描路径，并清理磁盘上已不存在的曲目 */
    refresh: () => Promise<Track[]>;
    addScanPath: (folderPath: string) => Promise<string[]>;
    /** 删除扫描路径（同时移除该目录下已入库的曲目，音频文件不动） */
    removeScanPath: (folderPath: string) => Promise<{ scanPaths: string[]; removedTracks: number }>;
    getScanPaths: () => Promise<string[]>;
    getAllTracks: () => Promise<Track[]>;
    getAllAlbums: () => Promise<Album[]>;
    getTrack: (id: number) => Promise<Track | null>;
    updateTrack: (id: number, patch: Partial<Track>) => Promise<Track | null>;
    getAudioUrl: (filePath: string) => Promise<string | null>;
    /** 读取音频同名歌词/字幕；没有则返回 null */
    getLyrics: (filePath: string) => Promise<{ format: string; content: string } | null>;
    search: (query: string) => Promise<Track[]>;
    /** 批量过滤出磁盘上仍存在的路径（「我的收听」清理已删除文件的记录） */
    filterExistingPaths: (paths: string[]) => Promise<string[]>;
  };
  store: {
    get: <T = unknown>(key: string) => Promise<T | undefined>;
    set: (key: string, value: unknown) => Promise<boolean>;
    delete: (key: string) => Promise<boolean>;
  };
  asmrOne: {
    search: (params: {
      keyword: string; page?: number; order?: string; preferredEndpoint?: string;
    }) => Promise<IpcResult<AsmrOneSearchResponse>>;
    getWork: (params: {
      workId: string; preferredEndpoint?: string;
    }) => Promise<IpcResult<AsmrOneWorkDetails | null>>;
    getTracks: (params: {
      workId: string; preferredEndpoint?: string;
    }) => Promise<IpcResult<{ tree: AsmrOneTrackNode[]; flattened: AsmrOneTrackNode[] }>>;
    getEndpoints: () => Promise<AsmrOneEndpoint[]>;
    login: (params: {
      username: string; password: string; preferredEndpoint?: string;
    }) => Promise<{ success: boolean; auth?: AsmrOneAuth; error?: string }>;
    logout: () => Promise<boolean>;
    getAuthStatus: () => Promise<AsmrOneAuth | null>;
    getPopular: (params?: { page?: number; preferredEndpoint?: string }) => Promise<IpcResult<{
      works: AsmrOneWorkDetails[];
      pagination: { currentPage: number; pageSize: number; totalCount: number };
    }>>;
    getNew: (params?: { page?: number; preferredEndpoint?: string }) => Promise<IpcResult<{
      works: AsmrOneWorkDetails[];
      pagination: { currentPage: number; pageSize: number; totalCount: number };
    }>>;
    /** 公开标签浏览（无需登录） */
    getByTag: (params: { tag: string; page?: number; preferredEndpoint?: string }) => Promise<IpcResult<{
      works: AsmrOneWorkDetails[];
      pagination: { currentPage: number; pageSize: number; totalCount: number };
    }>>;
    // 用户收听历史 / 我的页面
    getMyWorks: (params?: {
      filter?: 'listening' | 'listened' | 'marked' | 'replay' | 'postponed' | 'all';
      page?: number;
      /** updated_at / rating / created_at / comment_count / buy_count / release_date */
      order?: string;
      sort?: 'asc' | 'desc';
      ageRestriction?: 0 | 1;
      preferredEndpoint?: string;
    }) => Promise<IpcResult<{
      works: AsmrOneReviewWork[];
      pagination: { currentPage: number; pageSize: number; totalCount: number };
    }>>;
    // 更新评价/进度/评论 (全部可选, workId 必填)
    markProgress: (params: {
      workId: number;
      progress?: string | null;
      rating?: number;
      reviewText?: string | null;
      preferredEndpoint?: string;
    }) => Promise<IpcResult<{ message: string }>>;
  };
  download: {
    start: (params: {
      url: string; title: string; destDir?: string; subDir?: string; suggestedExt?: string;
      /** 在线文件树的目录链（根在上），下载时按同结构建目录 */
      folderPath?: string[];
      workMeta?: { title?: string; artist?: string; circle?: string; sourceId?: string; coverUrl?: string };
    }) => Promise<IpcResult<DownloadTask>>;
    list: () => Promise<DownloadTask[]>;
    cancel: (id: string) => Promise<boolean>;
    pause: (id: string) => Promise<boolean>;
    resume: (id: string) => Promise<IpcResult<DownloadTask>>;
    retry: (id: string) => Promise<IpcResult<DownloadTask>>;
    showInFolder: (id: string) => Promise<boolean>;
    listWorkFiles: (params: { rjCode: string; destDir?: string }) => Promise<IpcResult<string[]>>;
    clearCompleted: () => Promise<number>;
    remove: (id: string) => Promise<boolean>;
  };
  // 主进程 net.fetch 代理 — 绕开渲染进程 CORS
  fetchUrl: (url: string) => Promise<{
    ok: boolean;
    base64?: string;
    contentType?: string;
    size?: number;
    error?: string;
    status?: number;
  }>;
  // AI 字幕翻译（DeepSeek）：API Key 只在主进程保存与使用
  ai: {
    translate: (params: {
      lines: string[]; target?: 'zh' | 'en';
    }) => Promise<{ ok: true; lines: string[] } | { ok: false; error: string }>;
    setApiKey: (key: string) => Promise<boolean>;
    keyStatus: () => Promise<{ configured: boolean; hint: string }>;
    testApiKey: (key?: string) => Promise<{ ok: boolean; error?: string }>;
  };
  // DLsite 作品页信息 + 应用内内嵌页面（原生 WebContentsView）
  dlsite: {
    /** 关键字搜索（仅「ボイス・ASMR」分类） */
    search: (params: {
      keyword: string; page?: number; order?: DlsiteOrder;
    }) => Promise<IpcResult<{ works: DlsiteSearchItem[]; page: number; hasMore: boolean }>>;
    getWork: (code: string) => Promise<IpcResult<DlsiteWorkMeta | null>>;
    embedOpen: (params: { url: string; rect?: EmbedRect; reload?: boolean }) => Promise<IpcResult<true>>;
    embedBounds: (rect: EmbedRect) => Promise<boolean>;
    embedClose: () => Promise<boolean>;
  };
  // jp-asmr（japaneseasmr.com）：搜索列表 + 曲目树（音源为带章节片段的共享 m3u8）
  jpasmr: {
    search: (params: {
      keyword?: string; limit?: number; offset?: number; sort?: string;
    }) => Promise<IpcResult<{
      works: JpAsmrWork[]; total: number; limit: number; offset: number;
    }>>;
    getTracks: (params: { rj: string }) => Promise<IpcResult<{
      tree: AsmrOneTrackNode[]; rj: string; pageUrl?: string; lastError?: string;
    }>>;
  };
  onScanProgress: (cb: (e: ScanProgressEvent) => void) => () => void;
  onScanComplete: (cb: (e: ScanCompleteEvent) => void) => () => void;
  onScanError: (cb: (e: { error: string }) => void) => () => void;
  onDownloadProgress: (cb: (e: DownloadProgressEvent) => void) => () => void;
  onDownloadComplete: (cb: (e: DownloadCompleteEvent) => void) => () => void;
  onDownloadError: (cb: (e: DownloadErrorEvent) => void) => () => void;

  /** 睡眠定时器：由主进程计时（ms，传 null 取消），避免渲染进程后台节流 */
  setSleepTimer: (ms: number | null) => Promise<boolean>;
  onSleepTimerFade: (cb: () => void) => () => void;
  onSleepTimerEnd: (cb: () => void) => () => void;

  /** 悬浮歌词窗 */
  overlayOpen: () => Promise<boolean>;
  overlayClose: () => Promise<boolean>;
  overlayUpdate: (payload: OverlayLyricsPayload) => Promise<boolean>;
  overlayRequest: () => Promise<OverlayLyricsPayload | null>;
  onOverlayData: (cb: (p: OverlayLyricsPayload) => void) => () => void;
  onOverlayVisibility: (cb: (visible: boolean) => void) => () => void;
  platform: NodeJS.Platform;
}

declare global {
  interface Window { electronAPI: ElectronAPI; }
}

export {};
