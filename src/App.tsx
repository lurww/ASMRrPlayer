import { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import WorkDetailTopBar from './components/WorkDetailTopBar';
import BottomPlayer from './components/BottomPlayer';
import ErrorBoundary from './components/ErrorBoundary';
import OverlayLyricsSync from './components/OverlayLyricsSync';
import LibraryPage from './pages/LibraryPage';
import DiscoverPage from './pages/DiscoverPage';
import HistoryPage from './pages/HistoryPage';
import PlaylistsPage from './pages/PlaylistsPage';
import SlicesPage from './pages/SlicesPage';
import DownloadsPage from './pages/DownloadsPage';
import StatsPage from './pages/StatsPage';
import SettingsPage from './pages/SettingsPage';
import NowPlayingPage from './pages/NowPlayingPage';
import { usePlayerStore } from './stores/playerStore';
import { useLibraryStore } from './stores/libraryStore';
import { useDiscoverStore } from './stores/discoverStore';
import { useHistoryStore } from './stores/historyStore';
import { useThemeStore } from './stores/themeStore';
import { useReviewStore } from './stores/reviewStore';
import { useNowPlayingStore } from './stores/nowPlayingStore';
import { usePlaylistStore } from './stores/playlistStore';
import { useSettingsStore } from './stores/settingsStore';
import { updateSummary, useUpdateStore } from './stores/updateStore';
import { usePlaybackHotkeys } from './hooks/usePlaybackHotkeys';
import { useMediaSession } from './hooks/useMediaSession';
import { useCoverTheme } from './hooks/useCoverTheme';
import { syncReviewsFromServer } from './lib/reviewCache';
import { audioEngine } from './audio/AudioEngine';
import type { NavSection } from '@shared/types';

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('library');
  // 全局播放快捷键（空格 / 方向键 / Alt+方向键）
  usePlaybackHotkeys();
  // 系统媒体键 / 媒体面板
  useMediaSession();
  // 主题强调色跟随当前作品封面
  useCoverTheme();
  // 配置目录不可写时在顶部显示醒目提示（否则用户会以为「记录丢了」）
  const [storageBlocked, setStorageBlocked] = useState<string | null>(null);
  const initTheme = useThemeStore((s) => s.initTheme);
  const librarySearchQuery = useLibraryStore((s) => s.searchQuery);
  const librarySetSearchQuery = useLibraryStore((s) => s.setSearchQuery);
  const discoverKeyword = useDiscoverStore((s) => s.keyword);
  const discoverSetKeyword = useDiscoverStore((s) => s.setKeyword);
  const closeWorkDetails = useDiscoverStore((s) => s.closeWorkDetails);
  const closeDlsiteWork = useDiscoverStore((s) => s.closeDlsiteWork);
  const nowPlayingOpen = useNowPlayingStore((s) => s.open);
  // 自动更新：订阅主进程推送的状态，有新版 / 下载完成时在顶部提示
  const updateStatus = useUpdateStore((s) => s.status);
  const updateDismissed = useUpdateStore((s) => s.dismissed);
  const initUpdate = useUpdateStore((s) => s.init);
  const dismissUpdate = useUpdateStore((s) => s.dismiss);
  const installUpdate = useUpdateStore((s) => s.install);

  useEffect(() => { initUpdate(); }, [initUpdate]);

  // 导航变化时关闭 DiscoverPage 的详情页 / 正在播放页
  useEffect(() => {
    closeDlsiteWork();
    useNowPlayingStore.getState().closePage();
    // 切到「发现」时保留详情：从正在播放页 / 收听历史跳作品详情靠的就是这一步扛过 section 切换。
    // 离开「发现」时才清空，下次进来仍是列表。
    if (activeSection !== 'discover') closeWorkDetails();
  }, [activeSection]);

  // 音频效果设置：首次挂载应用一次，之后随 settingsStore 变化实时同步到 AudioEngine
  useEffect(() => {
    const applyEffects = () => {
      const s = useSettingsStore.getState();
      audioEngine.setEqualizerEnabled(s.equalizerEnabled);
      audioEngine.setEqualizerGains(s.equalizerGains);
      audioEngine.setReverbEnabled(s.reverbEnabled);
      audioEngine.setReverbLevel(s.reverbLevel);
      audioEngine.setReverbRoomSize(s.reverbRoomSize);
      audioEngine.setSurroundEnabled(s.surroundEnabled);
      audioEngine.setSurroundWidth(s.surroundWidth);
      audioEngine.setGainEnabled(s.gainEnabled);
      audioEngine.setGainDb(s.gainDb);
      audioEngine.setBalance(s.balance);
    };
    applyEffects();
    return useSettingsStore.subscribe(applyEffects);
  }, []);

  // 监听页面内部发起的跳转（设置 / 在线发现）
  useEffect(() => {
    const toSettings = () => setActiveSection('settings');
    const toDiscover = () => setActiveSection('discover');
    window.addEventListener('navigate:settings', toSettings);
    window.addEventListener('navigate:discover', toDiscover);
    return () => {
      window.removeEventListener('navigate:settings', toSettings);
      window.removeEventListener('navigate:discover', toDiscover);
    };
  }, []);

  // 系统托盘菜单命令（播放 / 暂停 / 上一首 / 下一首）
  useEffect(() => {
    const unsub = window.electronAPI?.app.onTrayCommand?.((command) => {
      const player = usePlayerStore.getState();
      if (command === 'toggle') void player.toggle();
      else if (command === 'next') void player.next();
      else if (command === 'prev') void player.prev();
    });
    return () => unsub?.();
  }, []);

  // === TopBar 搜索栏根据当前 section 路由到对应 store ===
  // Discover: 显示 discoverStore.keyword, 路由到 discoverStore.setKeyword (500ms debounced auto-search)
  // Library:  显示 libraryStore.searchQuery, 路由到 libraryStore.setSearchQuery
  const topBarSearchQuery = activeSection === 'discover' ? discoverKeyword :
                            activeSection === 'library' ? librarySearchQuery : undefined;
  const topBarOnSearchChange = activeSection === 'discover' ? discoverSetKeyword :
                               activeSection === 'library' ? librarySetSearchQuery : undefined;

  // 页面标题映射
  const pageTitles: Record<NavSection, string> = {
    library: '本地库',
    discover: '在线发现',
    myworks: '我的收听',
    playlists: '播放列表',
    slices: '切片记录',
    downloads: '下载管理',
    stats: '收听统计',
    settings: '设置'
  };

  useEffect(() => {
    initTheme();
    usePlayerStore.getState()._init();
    // 配置目录写权限自检：不可写时在顶部常驻提示，避免用户以为「播放记录莫名消失」
    void window.electronAPI?.app.getStorageStatus().then((s) => {
      if (s && !s.writable) setStorageBlocked(s.userDataPath);
    }).catch(() => {});
    // 启动就把登录态拉进 store：否则在没进「在线发现」之前，TopBar 会一直显示「登录」
    const syncReviews = async (attempt = 0) => {
      const { auth, preferredEndpoint } = useDiscoverStore.getState();
      if (!auth?.token) return;
      try {
        await syncReviewsFromServer(preferredEndpoint || undefined);
      } catch (err: any) {
        console.warn(`[ASMRrPlayer] 自动同步评价失败（第 ${attempt + 1} 次）:`, err?.message ?? err);
        // 启动时 VPN / 代理可能还没就绪：10s、30s 各重试一次
        if (attempt < 2) {
          setTimeout(() => { void syncReviews(attempt + 1); }, attempt === 0 ? 10_000 : 30_000);
        }
      }
    };
    void useDiscoverStore.getState().refreshAuth().then(() => { void syncReviews(); });
    // 先把本地缓存的评价加载进 store，列表页可以立刻显示「已评价」标记
    void useReviewStore.getState().load();
    // 播放历史必须在任何播放发生前加载，否则 record() 会用空数组覆盖已持久化的历史
    void useHistoryStore.getState().load();
    void usePlaylistStore.getState().load();
    // 设置必须在首次播放前加载：默认音量 / 倍速要同时写进 AudioEngine，否则自动恢复播放时仍是旧值
    void useSettingsStore.getState().load().then(() => {
      const { defaultVolume, defaultRate } = useSettingsStore.getState();
      usePlayerStore.getState().setVolume(defaultVolume);
      usePlayerStore.getState().setRate(defaultRate);
    });
    useLibraryStore.getState().loadFromStorage().then(() => {
      console.log(`已加载 ${useLibraryStore.getState().tracks.length} 首音轨`);
      // 恢复上次播放的作品与位置：本地曲目要在库里校验，所以等库加载完
      void usePlayerStore.getState().restoreLastPlayback();
    });

    // 主进程增量扫描 / 元数据补齐后都会广播 SCAN_COMPLETE：统一刷新曲目与专辑（含封面），
    // 否则补齐完成后界面还停留在旧数据（专辑名 / 封面不更新）
    const unsubScan = window.electronAPI?.onScanComplete(async ({ tracks }) => {
      const albums = await window.electronAPI!.library.getAllAlbums();
      useLibraryStore.setState({ tracks, albums });
    });
    return () => { unsubScan?.(); };
  }, []);

  const handleSectionChange = (section: NavSection) => {
    setActiveSection(section);
  };

  const renderPage = () => {
    switch (activeSection) {
      case 'library': return <LibraryPage />;
      case 'discover': return <DiscoverPage />;
      case 'myworks': return <HistoryPage />;
      case 'playlists': return <PlaylistsPage />;
      case 'slices': return <SlicesPage />;
      case 'downloads': return <DownloadsPage />;
      case 'stats': return <StatsPage />;
      case 'settings': return <SettingsPage />;
      default: return <LibraryPage />;
    }
  };

  // 只有「有新版 / 正在下载 / 已下载」值得打断用户；已是最新 / 出错只在设置页展示
  const showUpdateBar = !updateDismissed && (
    updateStatus.state === 'available' ||
    updateStatus.state === 'downloading' ||
    updateStatus.state === 'downloaded'
  );

  return (
    <div className="h-full flex flex-col bg-surface">
      <div className="flex flex-1 overflow-hidden">
        <Sidebar activeSection={activeSection} onSectionChange={handleSectionChange} />
        <div className="flex-1 flex flex-col overflow-hidden">
          <TopBar
            title={pageTitles[activeSection]}
            searchQuery={topBarSearchQuery}
            onSearchChange={topBarOnSearchChange}
            placeholder={activeSection === 'discover'
              ? '搜索标题、标签或 RJ 号，空格/逗号分隔多个关键词'
              : undefined}
          />
          {/* 配置目录不可写：常驻警告，说明为什么记录不会保存 */}
          {storageBlocked && (
            <div className="flex-shrink-0 flex items-center gap-2 px-6 py-2 text-xs bg-error-container text-on-error-container border-b border-error/30">
              <span>⚠</span>
              <span
                className="flex-1 min-w-0 truncate"
                title={`无法写入：${storageBlocked}`}
              >
                无法写入配置目录，本次会话的收听历史 / 设置 / 评价都不会保存。请在普通 Windows 终端运行，或设置 ASMRRPLAYER_USER_DATA_DIR 指向可写目录。
              </span>
            </div>
          )}
          {/* 有新版：静默下载完成后提示重启安装 */}
          {showUpdateBar && (
            <div className="flex-shrink-0 flex items-center gap-2 px-6 py-2 text-xs bg-primary-container/60 text-on-primary-container border-b border-primary/30">
              <span>⬆</span>
              <span className="flex-1 min-w-0 truncate">{updateSummary(updateStatus)}</span>
              {updateStatus.state === 'downloaded' && (
                <button
                  onClick={() => { void installUpdate(); }}
                  className="px-2.5 py-1 rounded-full bg-primary text-on-primary text-xs font-medium hover:opacity-90 transition-opacity"
                >
                  重启并安装
                </button>
              )}
              <button
                onClick={dismissUpdate}
                className="px-1.5 text-on-primary-container/70 hover:text-on-primary-container transition-colors"
                title="稍后再说"
              >
                ✕
              </button>
            </div>
          )}
          {/* 作品详情页的第二行工具栏：放在滚动区之外，滚到多深都能直接返回 */}
          {!nowPlayingOpen && activeSection === 'discover' && <WorkDetailTopBar />}
          <main className="flex-1 overflow-y-auto p-6 animate-fade-in">
            {/* key 随页面变化重置边界：一处崩溃不会让后续所有页面都停在错误面板 */}
            <ErrorBoundary key={nowPlayingOpen ? 'now-playing' : activeSection}>
              {nowPlayingOpen ? <NowPlayingPage /> : renderPage()}
            </ErrorBoundary>
          </main>
        </div>
      </div>
      <BottomPlayer />
      {/* 悬浮歌词跟随全局播放状态，不依赖播放页是否挂载 */}
      <OverlayLyricsSync />
    </div>
  );
}
