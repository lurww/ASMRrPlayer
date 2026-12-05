// Preload 脚本 - 原生 CommonJS 格式（.js 扩展名）
// 内联所有常量，避免 ESM/CJS 互操作问题
const { contextBridge, ipcRenderer } = require('electron');

// === IPC 通道常量 ===
const IPC = {
  DIALOG_SELECT_FOLDER: 'dialog:selectFolder',
  DIALOG_SELECT_FILES: 'dialog:selectFiles',
  SHELL_OPEN_EXTERNAL: 'shell:openExternal',
  APP_GET_USER_DATA_PATH: 'app:getUserDataPath',
  APP_GET_VERSION: 'app:getVersion',
  APP_GET_STORAGE_STATUS: 'app:getStorageStatus',
  APP_SHUTDOWN: 'app:shutdownSystem',
  APP_CHECK_UPDATE: 'app:checkUpdate',
  APP_INSTALL_UPDATE: 'app:installUpdate',
  APP_SET_UPDATE_TOKEN: 'app:setUpdateToken',
  APP_UPDATE_TOKEN_STATUS: 'app:updateTokenStatus',
  APP_EXPORT_BACKUP: 'app:exportBackup',
  APP_IMPORT_BACKUP: 'app:importBackup',
  LIBRARY_SCAN_FOLDER: 'library:scanFolder',
  LIBRARY_CANCEL_SCAN: 'library:cancelScan',
  LIBRARY_REFRESH: 'library:refresh',
  LIBRARY_ADD_SCAN_PATH: 'library:addScanPath',
  LIBRARY_REMOVE_SCAN_PATH: 'library:removeScanPath',
  LIBRARY_GET_SCAN_PATHS: 'library:getScanPaths',
  LIBRARY_GET_ALL_TRACKS: 'library:getAllTracks',
  LIBRARY_GET_ALL_ALBUMS: 'library:getAllAlbums',
  LIBRARY_GET_TRACK: 'library:getTrack',
  LIBRARY_UPDATE_TRACK: 'library:updateTrack',
  LIBRARY_GET_AUDIO_URL: 'library:getAudioUrl',
  LIBRARY_GET_LYRICS: 'library:getLyrics',
  LIBRARY_SEARCH: 'library:search',
  LIBRARY_FILTER_EXISTING_PATHS: 'library:filterExistingPaths',
  PLAYER_SLEEP_TIMER_SET: 'player:sleepTimerSet',
  OVERLAY_OPEN: 'overlay:open',
  OVERLAY_CLOSE: 'overlay:close',
  OVERLAY_UPDATE: 'overlay:update',
  OVERLAY_REQUEST: 'overlay:request',
  STORE_GET: 'store:get',
  STORE_SET: 'store:set',
  STORE_DELETE: 'store:delete',
  API_ASMRONE_SEARCH: 'api:asmrOneSearch',
  API_ASMRONE_GET_WORK: 'api:asmrOneGetWork',
  API_ASMRONE_GET_TRACKS: 'api:asmrOneGetTracks',
  API_ASMRONE_LOGIN: 'api:asmrOneLogin',
  API_ASMRONE_LOGOUT: 'api:asmrOneLogout',
  API_ASMRONE_AUTH_STATUS: 'api:asmrOneAuthStatus',
  API_ASMRONE_ENDPOINTS: 'api:asmrOneEndpoints',
  API_ASMRONE_POPULAR: 'api:asmrOnePopular',
  API_ASMRONE_NEW: 'api:asmrOneNew',
  API_ASMRONE_BY_TAG: 'api:asmrOneByTag',
  API_ASMRONE_MY_WORKS: 'api:asmrOneMyWorks',
  API_ASMRONE_MARK_PROGRESS: 'api:asmrOneMarkProgress',
  DOWNLOAD_START: 'download:start',
  DOWNLOAD_LIST: 'download:list',
  DOWNLOAD_CANCEL: 'download:cancel',
  DOWNLOAD_PAUSE: 'download:pause',
  DOWNLOAD_RESUME: 'download:resume',
  DOWNLOAD_RETRY: 'download:retry',
  DOWNLOAD_SHOW_IN_FOLDER: 'download:showInFolder',
  DOWNLOAD_LIST_WORK_FILES: 'download:listWorkFiles',
  DOWNLOAD_CLEAR: 'download:clear',
  DOWNLOAD_REMOVE: 'download:remove',
  API_FETCH_URL: 'api:fetchUrl',
  MEDIA_PROBE_CORS: 'media:probeCors',
  AI_TRANSLATE: 'ai:translate',
  AI_SET_KEY: 'ai:setApiKey',
  AI_KEY_STATUS: 'ai:keyStatus',
  AI_TEST_KEY: 'ai:testApiKey',
  API_DLSITE_SEARCH: 'api:dlsiteSearch',
  API_DLSITE_GET_WORK: 'api:dlsiteGetWork',
  DLSITE_EMBED_OPEN: 'dlsite:embedOpen',
  DLSITE_EMBED_BOUNDS: 'dlsite:embedBounds',
  DLSITE_EMBED_CLOSE: 'dlsite:embedClose',
  API_JPASMR_SEARCH: 'api:jpasmrSearch',
  API_JPASMR_TRACKS: 'api:jpasmrTracks'
};

const EVENTS = {
  SCAN_PROGRESS: 'scan:progress',
  SCAN_COMPLETE: 'scan:complete',
  SCAN_ERROR: 'scan:error',
  DOWNLOAD_PROGRESS: 'download:progress',
  DOWNLOAD_COMPLETE: 'download:complete',
  DOWNLOAD_ERROR: 'download:error',
  SLEEP_TIMER_FADE: 'sleepTimer:fade',
  SLEEP_TIMER_END: 'sleepTimer:end',
  TRAY_COMMAND: 'tray:command',
  OVERLAY_DATA: 'overlay:data',
  OVERLAY_VISIBILITY: 'overlay:visibility',
  UPDATE_STATUS: 'update:status'
};

// 事件订阅辅助
const makeEvent = (channel) => (callback) => {
  const handler = (_event, data) => callback(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

const api = {
  dialog: {
    selectFolder: () => ipcRenderer.invoke(IPC.DIALOG_SELECT_FOLDER),
    selectFiles: (filters) => ipcRenderer.invoke(IPC.DIALOG_SELECT_FILES, filters)
  },
  shell: {
    openExternal: (url) => ipcRenderer.invoke(IPC.SHELL_OPEN_EXTERNAL, url)
  },
  app: {
    getUserDataPath: () => ipcRenderer.invoke(IPC.APP_GET_USER_DATA_PATH),
    getVersion: () => ipcRenderer.invoke(IPC.APP_GET_VERSION),
    onTrayCommand: makeEvent(EVENTS.TRAY_COMMAND),
    getStorageStatus: () => ipcRenderer.invoke(IPC.APP_GET_STORAGE_STATUS),
    shutdownSystem: () => ipcRenderer.invoke(IPC.APP_SHUTDOWN),
    checkUpdate: (manual) => ipcRenderer.invoke(IPC.APP_CHECK_UPDATE, Boolean(manual)),
    installUpdate: () => ipcRenderer.invoke(IPC.APP_INSTALL_UPDATE),
    setUpdateToken: (token) => ipcRenderer.invoke(IPC.APP_SET_UPDATE_TOKEN, token),
    updateTokenStatus: () => ipcRenderer.invoke(IPC.APP_UPDATE_TOKEN_STATUS),
    exportBackup: () => ipcRenderer.invoke(IPC.APP_EXPORT_BACKUP),
    importBackup: () => ipcRenderer.invoke(IPC.APP_IMPORT_BACKUP),
    onUpdateStatus: makeEvent(EVENTS.UPDATE_STATUS)
  },
  library: {
    scanFolder: (folderPath) => ipcRenderer.invoke(IPC.LIBRARY_SCAN_FOLDER, folderPath),
    cancelScan: () => ipcRenderer.invoke(IPC.LIBRARY_CANCEL_SCAN),
    refresh: () => ipcRenderer.invoke(IPC.LIBRARY_REFRESH),
    addScanPath: (folderPath) => ipcRenderer.invoke(IPC.LIBRARY_ADD_SCAN_PATH, folderPath),
    removeScanPath: (folderPath) => ipcRenderer.invoke(IPC.LIBRARY_REMOVE_SCAN_PATH, folderPath),
    getScanPaths: () => ipcRenderer.invoke(IPC.LIBRARY_GET_SCAN_PATHS),
    getAllTracks: () => ipcRenderer.invoke(IPC.LIBRARY_GET_ALL_TRACKS),
    getAllAlbums: () => ipcRenderer.invoke(IPC.LIBRARY_GET_ALL_ALBUMS),
    getTrack: (id) => ipcRenderer.invoke(IPC.LIBRARY_GET_TRACK, id),
    updateTrack: (id, patch) => ipcRenderer.invoke(IPC.LIBRARY_UPDATE_TRACK, id, patch),
    getAudioUrl: (filePath) => ipcRenderer.invoke(IPC.LIBRARY_GET_AUDIO_URL, filePath),
    getLyrics: (filePath) => ipcRenderer.invoke(IPC.LIBRARY_GET_LYRICS, filePath),
    search: (query) => ipcRenderer.invoke(IPC.LIBRARY_SEARCH, query),
    filterExistingPaths: (paths) => ipcRenderer.invoke(IPC.LIBRARY_FILTER_EXISTING_PATHS, paths)
  },
  store: {
    get: (key) => ipcRenderer.invoke(IPC.STORE_GET, key),
    set: (key, value) => ipcRenderer.invoke(IPC.STORE_SET, key, value),
    delete: (key) => ipcRenderer.invoke(IPC.STORE_DELETE, key)
  },
  asmrOne: {
    search: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_SEARCH, params),
    getWork: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_GET_WORK, params),
    getTracks: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_GET_TRACKS, params),
    getEndpoints: () => ipcRenderer.invoke(IPC.API_ASMRONE_ENDPOINTS),
    login: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_LOGIN, params),
    logout: () => ipcRenderer.invoke(IPC.API_ASMRONE_LOGOUT),
    getAuthStatus: () => ipcRenderer.invoke(IPC.API_ASMRONE_AUTH_STATUS),
    getPopular: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_POPULAR, params),
    getNew: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_NEW, params),
    getByTag: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_BY_TAG, params),
    getMyWorks: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_MY_WORKS, params),
    markProgress: (params) => ipcRenderer.invoke(IPC.API_ASMRONE_MARK_PROGRESS, params),
  },
  download: {
    start: (params) => ipcRenderer.invoke(IPC.DOWNLOAD_START, params),
    list: () => ipcRenderer.invoke(IPC.DOWNLOAD_LIST),
    cancel: (id) => ipcRenderer.invoke(IPC.DOWNLOAD_CANCEL, id),
    pause: (id) => ipcRenderer.invoke(IPC.DOWNLOAD_PAUSE, id),
    resume: (id) => ipcRenderer.invoke(IPC.DOWNLOAD_RESUME, id),
    retry: (id) => ipcRenderer.invoke(IPC.DOWNLOAD_RETRY, id),
    showInFolder: (id) => ipcRenderer.invoke(IPC.DOWNLOAD_SHOW_IN_FOLDER, id),
    listWorkFiles: (params) => ipcRenderer.invoke(IPC.DOWNLOAD_LIST_WORK_FILES, params),
    clearCompleted: () => ipcRenderer.invoke(IPC.DOWNLOAD_CLEAR),
    remove: (id) => ipcRenderer.invoke(IPC.DOWNLOAD_REMOVE, id)
  },
  // 主进程 net.fetch 代理 — 绕开渲染进程 CORS (api.asmr.one 只放 www.asmr.one)
  fetchUrl: (url) => ipcRenderer.invoke(IPC.API_FETCH_URL, url),
  // 在线音频能否接入 Web Audio：探测 CDN 是否返回 Access-Control-Allow-Origin
  media: {
    probeCors: (url) => ipcRenderer.invoke(IPC.MEDIA_PROBE_CORS, url)
  },
  // AI 字幕翻译（DeepSeek）：Key 只在主进程使用，渲染进程只能拿到「是否已配置」
  ai: {
    translate: (params) => ipcRenderer.invoke(IPC.AI_TRANSLATE, params),
    setApiKey: (key) => ipcRenderer.invoke(IPC.AI_SET_KEY, key),
    keyStatus: () => ipcRenderer.invoke(IPC.AI_KEY_STATUS),
    testApiKey: (key) => ipcRenderer.invoke(IPC.AI_TEST_KEY, key)
  },
  // DLsite 作品页信息 + 应用内内嵌页面（原生 WebContentsView，不走 frame）
  dlsite: {
    search: (params) => ipcRenderer.invoke(IPC.API_DLSITE_SEARCH, params),
    getWork: (code) => ipcRenderer.invoke(IPC.API_DLSITE_GET_WORK, code),
    embedOpen: (params) => ipcRenderer.invoke(IPC.DLSITE_EMBED_OPEN, params),
    embedBounds: (rect) => ipcRenderer.invoke(IPC.DLSITE_EMBED_BOUNDS, rect),
    embedClose: () => ipcRenderer.invoke(IPC.DLSITE_EMBED_CLOSE)
  },
  // jp-asmr（japaneseasmr.com）：搜索列表 + 曲目树，音源是带章节片段的共享 m3u8
  jpasmr: {
    search: (params) => ipcRenderer.invoke(IPC.API_JPASMR_SEARCH, params),
    getTracks: (params) => ipcRenderer.invoke(IPC.API_JPASMR_TRACKS, params)
  },
  onScanProgress: makeEvent(EVENTS.SCAN_PROGRESS),
  onScanComplete: makeEvent(EVENTS.SCAN_COMPLETE),
  onScanError: makeEvent(EVENTS.SCAN_ERROR),
  onDownloadProgress: makeEvent(EVENTS.DOWNLOAD_PROGRESS),
  onDownloadComplete: makeEvent(EVENTS.DOWNLOAD_COMPLETE),
  onDownloadError: makeEvent(EVENTS.DOWNLOAD_ERROR),
  setSleepTimer: (ms) => ipcRenderer.invoke(IPC.PLAYER_SLEEP_TIMER_SET, ms),
  onSleepTimerFade: makeEvent(EVENTS.SLEEP_TIMER_FADE),
  onSleepTimerEnd: makeEvent(EVENTS.SLEEP_TIMER_END),
  overlayOpen: () => ipcRenderer.invoke(IPC.OVERLAY_OPEN),
  overlayClose: () => ipcRenderer.invoke(IPC.OVERLAY_CLOSE),
  overlayUpdate: (payload) => ipcRenderer.invoke(IPC.OVERLAY_UPDATE, payload),
  overlayRequest: () => ipcRenderer.invoke(IPC.OVERLAY_REQUEST),
  onOverlayData: makeEvent(EVENTS.OVERLAY_DATA),
  onOverlayVisibility: makeEvent(EVENTS.OVERLAY_VISIBILITY),
  platform: process.platform
};

contextBridge.exposeInMainWorld('electronAPI', api);
