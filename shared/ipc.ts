// IPC 通道契约 - 三层共用（main.ts / preload.ts / 渲染进程）
// 新增通道时必须三层同步更新，避免 contract drift

export const IPC = {
  // === 对话框 ===
  DIALOG_SELECT_FOLDER: 'dialog:selectFolder',
  DIALOG_SELECT_FILES: 'dialog:selectFiles',

  // === Shell ===
  SHELL_OPEN_EXTERNAL: 'shell:openExternal',

  // === App ===
  APP_GET_USER_DATA_PATH: 'app:getUserDataPath',
  APP_GET_VERSION: 'app:getVersion',
  APP_GET_STORAGE_STATUS: 'app:getStorageStatus',   // 配置目录是否可写（受限终端 / 只读目录时给出提示）
  APP_SHUTDOWN: 'app:shutdownSystem',               // 睡眠定时结束后关机（Windows，60 秒延迟）
  APP_CHECK_UPDATE: 'app:checkUpdate',              // 检查更新（manual=true 表示用户手动触发）
  APP_INSTALL_UPDATE: 'app:installUpdate',          // 退出并安装已下载的更新
  APP_SET_UPDATE_TOKEN: 'app:setUpdateToken',       // 保存 / 清除私有仓库的 GitHub Token（safeStorage 加密）
  APP_UPDATE_TOKEN_STATUS: 'app:updateTokenStatus', // 是否已配置（只回尾号与来源）
  APP_EXPORT_BACKUP: 'app:exportBackup',            // 导出数据备份（data 目录打包）
  APP_IMPORT_BACKUP: 'app:importBackup',            // 导入数据备份（覆盖前先留 .bak）

  // === Phase 1: 本地库 ===
  LIBRARY_SCAN_FOLDER: 'library:scanFolder',        // 递归扫描文件夹，返回 Track[]
  LIBRARY_CANCEL_SCAN: 'library:cancelScan',        // 取消正在进行的扫描（保留已完成的结果）
  LIBRARY_REFRESH: 'library:refresh',               // 重新扫描全部路径 + 清理磁盘上已删除的曲目
  LIBRARY_ADD_SCAN_PATH: 'library:addScanPath',    // 持久化扫描路径
  LIBRARY_REMOVE_SCAN_PATH: 'library:removeScanPath', // 删除扫描路径（同时移除该目录下的曲目）
  LIBRARY_GET_SCAN_PATHS: 'library:getScanPaths',   // 获取已保存扫描路径
  LIBRARY_GET_ALL_TRACKS: 'library:getAllTracks',  // 获取所有已扫描音轨
  LIBRARY_GET_ALL_ALBUMS: 'library:getAllAlbums',   // 获取所有专辑（从 tracks 聚合）
  LIBRARY_GET_TRACK: 'library:getTrack',            // 按 id 获取单个 track
  LIBRARY_UPDATE_TRACK: 'library:updateTrack',      // 更新 track 元数据（如播放位置、播放次数）
  LIBRARY_GET_AUDIO_URL: 'library:getAudioUrl',     // 本地文件 → local-media:// URL
  LIBRARY_GET_LYRICS: 'library:getLyrics',          // 读取音频同名歌词/字幕（.lrc/.vtt/.srt/.txt）
  LIBRARY_SEARCH: 'library:search',                 // 搜索（标题/艺术家/专辑）
  LIBRARY_FILTER_EXISTING_PATHS: 'library:filterExistingPaths', // 批量检查文件是否仍存在（清理失效的播放历史）

  // === 睡眠定时器 ===
  PLAYER_SLEEP_TIMER_SET: 'player:sleepTimerSet',  // 主进程定时（不受渲染进程后台节流影响）

  // === 悬浮歌词窗 ===
  OVERLAY_OPEN: 'overlay:open',      // 打开/显示悬浮窗
  OVERLAY_CLOSE: 'overlay:close',    // 关闭悬浮窗
  OVERLAY_UPDATE: 'overlay:update',  // 推送当前歌词行到悬浮窗
  OVERLAY_REQUEST: 'overlay:request', // 悬浮窗主动拉取最后一帧（避免打开瞬间的时序丢失）

  // === Phase 1: 持久化 ===
  STORE_GET: 'store:get',           // electron-store get
  STORE_SET: 'store:set',           // electron-store set
  STORE_DELETE: 'store:delete',     // electron-store delete

  // === Phase 3: asmr.one API ===
  API_ASMRONE_SEARCH: 'api:asmrOneSearch',         // 搜索 { keyword, page, order }
  API_ASMRONE_GET_WORK: 'api:asmrOneGetWork',       // 作品详情 { workId }
  API_ASMRONE_GET_TRACKS: 'api:asmrOneGetTracks',   // 作品曲目树 { workId }
  API_ASMRONE_LOGIN: 'api:asmrOneLogin',           // 登录 { username, password, preferredEndpoint }
  API_ASMRONE_LOGOUT: 'api:asmrOneLogout',         // 登出
  API_ASMRONE_AUTH_STATUS: 'api:asmrOneAuthStatus', // 获取当前登录状态
  API_ASMRONE_ENDPOINTS: 'api:asmrOneEndpoints',   // 端点列表
  API_ASMRONE_POPULAR: 'api:asmrOnePopular',       // 热门推荐 { page, preferredEndpoint }
  API_ASMRONE_NEW: 'api:asmrOneNew',               // 最新收录 { page, preferredEndpoint }
  API_ASMRONE_BY_TAG: 'api:asmrOneByTag',          // 公开标签浏览 { tag, page, preferredEndpoint }

  // === Phase 3: 下载 ===
  DOWNLOAD_START: 'download:start',                 // 开始下载 { url, title, destDir?（空则用默认目录）, suggestedExt }
  DOWNLOAD_LIST: 'download:list',                   // 获取下载列表
  DOWNLOAD_CANCEL: 'download:cancel',               // 取消下载并丢弃已下载部分 { id }
  DOWNLOAD_PAUSE: 'download:pause',                 // 暂停下载（保留 .part，可继续） { id }
  DOWNLOAD_RESUME: 'download:resume',               // 继续已暂停的下载 { id }
  DOWNLOAD_RETRY: 'download:retry',                 // 重试失败/取消的任务 { id }
  DOWNLOAD_SHOW_IN_FOLDER: 'download:showInFolder', // 在资源管理器中定位文件 { id }
  DOWNLOAD_LIST_WORK_FILES: 'download:listWorkFiles', // 读取某 RJ 作品目录下已下载的文件名 { rjCode, destDir? }
  DOWNLOAD_CLEAR: 'download:clear',                // 清除已完成
  DOWNLOAD_REMOVE: 'download:remove',              // 删除单条下载记录 { id }（不删除磁盘文件）

  // === Phase 3.6: 跨域文件预览代理 ===
  API_FETCH_URL: 'api:fetchUrl',                    // 主进程 net.fetch 代理 → 绕开渲染进程 CORS

  // === 在线音频效果链 ===
  MEDIA_PROBE_CORS: 'media:probeCors',              // 探测媒体 CDN 的 CORS 头（决定在线音频能否接入 Web Audio）

  // === Phase 4: 用户收听历史 ===
  API_ASMRONE_MY_WORKS: 'api:asmrOneMyWorks',       // 获取用户收听历史 / review
  API_ASMRONE_MARK_PROGRESS: 'api:asmrOneMarkProgress', // PUT /review 更新收听状态

  // === Phase 8.2: AI 字幕翻译（DeepSeek）===
  AI_TRANSLATE: 'ai:translate',                     // 批量翻译字幕文本 { lines, target }
  AI_SET_KEY: 'ai:setApiKey',                       // 保存 API Key（safeStorage 加密）
  AI_KEY_STATUS: 'ai:keyStatus',                    // 是否已配置（只回尾号）
  AI_TEST_KEY: 'ai:testApiKey',                     // 连通性测试 { key? }

  // === DLsite 作品信息 ===
  API_DLSITE_SEARCH: 'api:dlsiteSearch',            // 关键字搜索（ボイス・ASMR）{ keyword, page, order }
  API_DLSITE_GET_WORK: 'api:dlsiteGetWork',         // 按 RJ 号抓 DLsite 作品页（标题/社团/声优/封面）
  DLSITE_EMBED_OPEN: 'dlsite:embedOpen',            // 在窗口内嵌原生 WebContentsView 渲染 DLsite 页面
  DLSITE_EMBED_BOUNDS: 'dlsite:embedBounds',        // 同步内嵌页面的位置/大小（CSS 像素 = DIP）
  DLSITE_EMBED_CLOSE: 'dlsite:embedClose',          // 关闭内嵌页面

  // === jp-asmr（japaneseasmr.com，数据经 earaasmr.com 后端）===
  API_JPASMR_SEARCH: 'api:jpasmrSearch',            // 关键字搜索 { keyword, limit, offset, sort }
  API_JPASMR_TRACKS: 'api:jpasmrTracks',            // 曲目树 { rj }
} as const;

// 扫描进度事件（main → renderer via webContents.send）
export const EVENTS = {
  SCAN_PROGRESS: 'scan:progress',   // { current: number, total: number, file: string }
  SCAN_COMPLETE: 'scan:complete',   // { tracks: Track[] }
  SCAN_ERROR: 'scan:error',        // { error: string }

  // === Phase 3: 下载进度事件 ===
  DOWNLOAD_PROGRESS: 'download:progress',  // { id, received, total, state }
  DOWNLOAD_COMPLETE: 'download:complete',  // { id, filePath, title }
  DOWNLOAD_ERROR: 'download:error',         // { id, error }

  // === 睡眠定时器 ===
  SLEEP_TIMER_FADE: 'sleepTimer:fade',     // 进入渐弱阶段
  SLEEP_TIMER_END: 'sleepTimer:end',       // 到点：暂停

  // === 系统托盘 ===
  TRAY_COMMAND: 'tray:command',            // 主 → 渲染：toggle / prev / next

  // === 自动更新 ===
  UPDATE_STATUS: 'update:status',          // 主 → 渲染：UpdateStatus（检查中 / 有新版 / 下载进度 / 可安装 / 出错）

  // === 悬浮歌词窗 ===
  OVERLAY_DATA: 'overlay:data',            // 主 → 悬浮窗：当前曲目与歌词行
  OVERLAY_VISIBILITY: 'overlay:visibility', // 主 → 主窗口：悬浮窗是否可见
} as const;

// 类型导入（在 shared/types.ts）
import type { Track, Album } from './types';
export type { Track, Album };
