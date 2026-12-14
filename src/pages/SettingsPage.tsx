import { useEffect, useState } from 'react';
import { useDiscoverStore } from '../stores/discoverStore';
import { isSameFolder, useLibraryStore } from '../stores/libraryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useThemeStore } from '../stores/themeStore';
import { updateSummary, useUpdateStore } from '../stores/updateStore';
import ReleaseNotes from '../components/ReleaseNotes';
import { getSyncMeta, syncReviewsFromServer, type SyncMeta } from '../lib/reviewCache';
import { EQ_BANDS, EQ_MIN_GAIN, EQ_MAX_GAIN, EQ_PRESETS } from '../lib/equalizer';

type SettingsTab = 'online' | 'appearance' | 'library' | 'playback' | 'audio' | 'subtitle' | 'about';

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<SettingsTab>('online');

  const tabs: { id: SettingsTab; label: string; icon: string }[] = [
    { id: 'online', label: '在线账号', icon: '🌐' },
    { id: 'appearance', label: '外观', icon: '🎨' },
    { id: 'library', label: '音乐库', icon: '📁' },
    { id: 'playback', label: '播放', icon: '▶️' },
    { id: 'audio', label: '音频效果', icon: '🎛️' },
    { id: 'subtitle', label: '字幕翻译', icon: '💬' },
    { id: 'about', label: '关于', icon: 'ℹ️' }
  ];

  return (
    <div className="flex gap-6 h-full">
      <nav className="w-48 flex-shrink-0 space-y-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-left text-sm transition-all ${
              activeTab === tab.id
                ? 'bg-primary-container text-on-primary-container font-medium'
                : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
            }`}
          >
            <span>{tab.icon}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      <div className="flex-1 overflow-y-auto">
        {activeTab === 'online' && <OnlineAccountSettings />}
        {activeTab === 'appearance' && <AppearanceSettings />}
        {activeTab === 'library' && <LibrarySettings />}
        {activeTab === 'playback' && <PlaybackSettings />}
        {activeTab === 'audio' && <AudioEffectsSettings />}
        {activeTab === 'subtitle' && <SubtitleSettings />}
        {activeTab === 'about' && <AboutPage />}
      </div>
    </div>
  );
}

// === 服务器选择 (asmr.one 镜像) ===
function EndpointSelector() {
  const endpoints = useDiscoverStore((s) => s.endpoints);
  const preferredEndpoint = useDiscoverStore((s) => s.preferredEndpoint);
  const setPreferredEndpoint = useDiscoverStore((s) => s.setPreferredEndpoint);
  const initEndpoints = useDiscoverStore((s) => s.initEndpoints);

  useEffect(() => {
    initEndpoints();
  }, []);

  const labels = ['asmr.one (主站)', 'asmr-100', 'asmr-200', 'asmr-300'];
  const descs = ['日本主站', '高可用镜像', '高可用镜像', '高可用镜像'];

  return (
    <div className="m3-surface p-6 space-y-4">
      <div>
        <h3 className="font-medium text-on-surface">API 服务器</h3>
        <p className="text-xs text-on-surface-variant mt-1">
          选择一个稳定的 API 端点 (登录态跟随主站，镜像只做转发)
        </p>
      </div>

      {endpoints.length === 0 ? (
        <div className="text-xs text-on-surface-variant">加载中...</div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {endpoints.map((ep, i) => {
            const active = preferredEndpoint === ep.id || (!preferredEndpoint && i === 0);
            return (
              <button
                key={ep.id}
                onClick={() => setPreferredEndpoint(ep.id)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all ${
                  active
                    ? 'bg-primary-container text-on-primary-container ring-1 ring-primary/30'
                    : 'bg-surface-container-high text-on-surface-variant hover:bg-surface-container'
                }`}
              >
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
                  active ? 'bg-primary' : 'bg-outline-variant/50'
                }`} />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-medium truncate ${active ? 'font-semibold' : ''}`}>
                    {labels[i] ?? ep.id}
                    {i === 0 && <span className="text-[10px] opacity-60 ml-1">主</span>}
                  </p>
                  <p className="text-[11px] opacity-60 truncate">{descs[i]}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// === 在线账号 (asmr.one 登录) ===
function OnlineAccountSettings() {
  // 登录态统一放 discoverStore：登录成功后 TopBar / 发现页立即同步，不需要重启
  const auth = useDiscoverStore((s) => s.auth);
  const refreshAuth = useDiscoverStore((s) => s.refreshAuth);
  const login = useDiscoverStore((s) => s.login);
  const logout = useDiscoverStore((s) => s.logout);
  const preferredEndpoint = useDiscoverStore((s) => s.preferredEndpoint);
  const [loading, setLoading] = useState(true);

  // 评价同步状态
  const [syncingReviews, setSyncingReviews] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncMeta, setSyncMeta] = useState<SyncMeta | null>(null);

  // 登录表单
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    refreshAuth().finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [refreshAuth]);

  // 已登录时读取上次同步结果（时间 / 条数 / 错误）
  useEffect(() => {
    if (!auth?.token) { setSyncMeta(null); return; }
    let alive = true;
    void getSyncMeta().then((m) => { if (alive) setSyncMeta(m); });
    return () => { alive = false; };
  }, [auth?.token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) return;

    setLoginLoading(true);
    setLoginError(null);

    const result = await login(username.trim(), password);

    setLoginLoading(false);

    if (result.success && result.auth) {
      setUsername('');
      setPassword('');
    } else {
      setLoginError(result.error ?? '登录失败');
    }
  };

  const handleLogout = async () => {
    await logout();
  };

  const handleSyncReviews = async () => {
    setSyncingReviews(true);
    setSyncMessage(null);
    try {
      const { count } = await syncReviewsFromServer(preferredEndpoint || undefined, true);
      setSyncMessage(`已同步 ${count} 条评价`);
    } catch (err: any) {
      setSyncMessage(err?.message ?? '同步失败');
    } finally {
      setSyncingReviews(false);
      setSyncMeta(await getSyncMeta());
    }
  };

  if (loading) {
    return <div className="text-on-surface-variant text-sm">加载中...</div>;
  }

  return (
    <div className="space-y-8 max-w-xl">
      <h2 className="text-lg font-bold text-on-surface">在线账号</h2>

      {/* === 服务器选择 === */}
      <EndpointSelector />

      {/* asmr.one 登录卡片 */}
      <div className="m3-surface p-6 space-y-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-primary-container flex items-center justify-center">
            <span className="text-2xl">🎧</span>
          </div>
          <div>
            <h3 className="font-medium text-on-surface">asmr.one</h3>
            <p className="text-xs text-on-surface-variant">
              登录后可访问推荐、收藏等会员功能
            </p>
          </div>
        </div>

        {auth ? (
          // === 已登录状态 ===
          <div className="space-y-4">
            <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-surface-container">
              <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-on-primary font-semibold">
                {auth.username.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-medium text-on-surface truncate">{auth.username}</p>
                <p className="text-xs text-on-surface-variant">
                  登录于 {new Date(auth.loggedInAt).toLocaleString('zh-CN')}
                </p>
              </div>
              <span className="px-2 py-1 rounded-full text-xs bg-success/10 text-success">
                已登录
              </span>
            </div>

            <button
              onClick={handleSyncReviews}
              disabled={syncingReviews}
              className="w-full py-2.5 rounded-lg bg-surface-container text-on-surface text-sm font-medium hover:bg-surface-container-high disabled:opacity-50 transition-colors"
              title="从 asmr.one 拉取我的评分 / 进度 / 评论，用于作品详情页回显"
            >
              {syncingReviews ? '同步中…' : '同步我的评价（评分 / 进度 / 评论）'}
            </button>
            {syncMessage && (
              <p className={`text-xs ${syncMessage.startsWith('已同步') ? 'text-on-surface-variant' : 'text-error'}`}>
                {syncMessage}
              </p>
            )}
            {syncMeta && (
              <p className="text-[11px] text-on-surface-variant/80">
                {syncMeta.error
                  ? `上次同步失败：${syncMeta.error}`
                  : `上次同步：${new Date(syncMeta.at).toLocaleString('zh-CN')} · ${syncMeta.count} 条`}
              </p>
            )}

            <button
              onClick={handleLogout}
              className="w-full py-2.5 rounded-lg border border-outline text-on-surface-variant hover:bg-surface-container-low text-sm font-medium transition-colors"
            >
              登出
            </button>

            <div className="text-xs text-on-surface-variant space-y-1">
              <p>✓ token 已用系统凭据加密（Windows DPAPI）保存在本地</p>
              <p>✓ 应用重启后自动恢复登录状态</p>
              <p>✓ 启动时会自动同步一次评价，详情页也可手动「同步」</p>
              <p className="text-error/70">⚠ 登出将清除本地保存的凭据</p>
            </div>
          </div>
        ) : (
          // === 未登录 → 表单 ===
          <form onSubmit={handleLogin} className="space-y-4">
            {loginError && (
              <div className="px-4 py-2.5 rounded-lg bg-error/10 text-error text-sm border border-error/30">
                {loginError}
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-sm text-on-surface-variant">
                用户名 / 邮箱
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="请输入 asmr.one 用户名或邮箱"
                disabled={loginLoading}
                autoComplete="username"
                className="w-full bg-surface-container rounded-lg px-4 py-2.5 text-sm border border-outline-variant focus:border-primary focus:outline-none disabled:opacity-50"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-sm text-on-surface-variant">
                密码
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入密码"
                disabled={loginLoading}
                autoComplete="current-password"
                className="w-full bg-surface-container rounded-lg px-4 py-2.5 text-sm border border-outline-variant focus:border-primary focus:outline-none disabled:opacity-50"
              />
            </div>

            <button
              type="submit"
              disabled={loginLoading || !username || !password}
              className="w-full py-2.5 rounded-lg bg-primary text-on-primary text-sm font-medium hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {loginLoading ? '登录中...' : '登录'}
            </button>

            <p className="text-xs text-on-surface-variant text-center">
              没有账号？<a href="https://www.asmr.one/register" target="_blank" className="text-primary hover:underline">去注册</a>
            </p>
          </form>
        )}
      </div>

      {/* 说明 */}
      <div className="m3-surface p-4 text-xs text-on-surface-variant space-y-2">
        <p>🔐 <strong>安全说明</strong>: 密码仅在登录请求时使用一次，不会被持久化。只有 API 返回的 token 会被保存在本地配置中。</p>
        <p>🌐 <strong>网络说明</strong>: 登录请求会经过系统代理（Clash/V2Ray），和浏览器行为一致。</p>
      </div>
    </div>
  );
}

// === 以下为原 SettingsPage 已有的子组件 ===

function AppearanceSettings() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const coverThemeEnabled = useSettingsStore((s) => s.coverThemeEnabled);
  const updateSettings = useSettingsStore((s) => s.update);

  return (
    <div className="space-y-8">
      <h2 className="text-lg font-bold text-on-surface">外观</h2>

      <SettingSection title="主题模式">
        <div className="flex gap-3">
          {[
            { id: 'dark', label: '深色', icon: '🌙' },
            { id: 'light', label: '浅色', icon: '☀️' }
          ].map((option) => (
            <button
              key={option.id}
              onClick={() => setTheme(option.id as 'dark' | 'light')}
              className={`flex items-center gap-2 px-4 py-3 rounded-lg border transition-all ${
                theme === option.id
                  ? 'bg-primary-container border-primary text-on-primary-container'
                  : 'border-outline-variant text-on-surface-variant hover:border-outline'
              }`}
            >
              <span>{option.icon}</span>
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      </SettingSection>

      <SettingSection title="封面联动主题">
        <ToggleSetting
          label="根据封面自动提取配色"
          description="用当前作品封面的主色驱动强调色（按钮 / 进度条 / 高亮）；提取失败时自动沿用主题默认色"
          checked={coverThemeEnabled}
          onChange={(v) => { void updateSettings({ coverThemeEnabled: v }); }}
        />
      </SettingSection>
    </div>
  );
}

function LibrarySettings() {
  const scanPaths = useLibraryStore(s => s.scanPaths);
  const libraryTracks = useLibraryStore(s => s.tracks);
  const scanFolder = useLibraryStore(s => s.scanFolder);
  const addLibraryFolder = useLibraryStore(s => s.addLibraryFolder);
  const refreshLibrary = useLibraryStore(s => s.refreshLibrary);
  const cancelScan = useLibraryStore(s => s.cancelScan);
  const removeScanPath = useLibraryStore(s => s.removeScanPath);
  const isScanning = useLibraryStore(s => s.isScanning);
  const scanProgress = useLibraryStore(s => s.scanProgress);

  const downloadPath = useSettingsStore((s) => s.downloadPath);
  const watchLibrary = useSettingsStore((s) => s.watchLibrary);
  const updateSettings = useSettingsStore((s) => s.update);

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  const flashMsg = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(null), 3000);
  };

  const flashScanMsg = (text: string) => {
    setScanMsg(text);
    setTimeout(() => setScanMsg(null), 3000);
  };

  const countTracksUnder = (dir: string) => {
    const base = dir.replace(/\\/g, '/').toLowerCase();
    return libraryTracks.filter(t => {
      const p = t.path.replace(/\\/g, '/').toLowerCase();
      return p.startsWith(base + '/');
    }).length;
  };

  const handleAddScanPath = async () => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.dialog.selectFolder();
    if (!dir) return;
    if (scanPaths.some(p => isSameFolder(p, dir))) {
      flashScanMsg('该文件夹已在扫描路径中');
      return;
    }
    setBusyPath(dir);
    try {
      // 只有首次加入才扫描；已加入过的不会重复扫描
      await addLibraryFolder(dir);
      flashScanMsg('已添加并完成扫描');
    } catch (err: any) {
      flashScanMsg(err?.message ?? '扫描失败');
    } finally {
      setBusyPath(null);
    }
  };

  const handleRescan = async (dir: string) => {
    setBusyPath(dir);
    try {
      await scanFolder(dir);
      flashScanMsg('重新扫描完成');
    } catch (err: any) {
      flashScanMsg(err?.message ?? '扫描失败');
    } finally {
      setBusyPath(null);
    }
  };

  /** 主动触发全量重扫：重新扫描所有已加入的文件夹，并清理磁盘上已删除的文件 */
  const handleRescanAll = async () => {
    if (scanPaths.length === 0) {
      flashScanMsg('请先添加音乐文件夹');
      return;
    }
    setBusyPath('__all__');
    try {
      await refreshLibrary();
      flashScanMsg('已重新扫描全部文件夹');
    } finally {
      setBusyPath(null);
    }
  };

  const handleRemoveScanPath = async (dir: string) => {
    const ok = window.confirm(
      `移除扫描路径？\n\n${dir}\n\n该文件夹下的曲目会从本地库移除，但磁盘上的音频文件不会被删除。`
    );
    if (!ok) return;
    setBusyPath(dir);
    try {
      const { removedTracks } = await removeScanPath(dir);
      flashScanMsg(removedTracks > 0 ? `已移除路径，同时移除 ${removedTracks} 首曲目` : '已移除扫描路径');
    } catch (err: any) {
      flashScanMsg(err?.message ?? '移除失败');
    } finally {
      setBusyPath(null);
    }
  };

  const handleExportBackup = async () => {
    const api = window.electronAPI?.app;
    if (!api?.exportBackup) return;
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const res = await api.exportBackup();
      if (res.ok && res.path) setBackupMsg(`已导出到 ${res.path}`);
      else if (res.error) setBackupMsg(`导出失败：${res.error}`);
    } catch (err: any) {
      setBackupMsg(`导出失败：${err?.message ?? '未知错误'}`);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleImportBackup = async () => {
    const api = window.electronAPI?.app;
    if (!api?.importBackup) return;
    const ok = window.confirm(
      '导入备份会覆盖当前的曲库、收听历史、设置与下载记录。\n\n当前数据会先整份另存为 data.bak-*，导入后需要重启应用才生效。继续？'
    );
    if (!ok) return;
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const res = await api.importBackup();
      if (res.ok) setBackupMsg('导入完成，请重启 ASMRrPlayer 以加载新数据');
      else if (res.error) setBackupMsg(`导入失败：${res.error}`);
    } catch (err: any) {
      setBackupMsg(`导入失败：${err?.message ?? '未知错误'}`);
    } finally {
      setBackupBusy(false);
    }
  };

  const persistDownloadPath = async (next: string) => {
    const ok = await updateSettings({ downloadPath: next });
    if (!ok) throw new Error('配置目录不可写，无法保存（请看顶部警告）');
  };

  const handleBrowseDownloadDir = async () => {
    if (!window.electronAPI) return;
    const dir = await window.electronAPI.dialog.selectFolder();
    if (!dir) return;
    setSaving(true);
    try {
      await persistDownloadPath(dir);
      flashMsg('下载目录已保存');
    } catch (err: any) {
      flashMsg(err?.message ?? '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDownloadDir = async () => {
    try {
      await persistDownloadPath('');
      flashMsg('已恢复默认目录');
    } catch (err: any) {
      flashMsg(err?.message ?? '保存失败');
    }
  };

  return (
    <div className="space-y-8">
      <h2 className="text-lg font-bold text-on-surface">音乐库</h2>

      <SettingSection title="扫描路径">
        <div className="space-y-2">
          {/* 扫描时机由用户决定：新增文件夹自动扫一次，之后只能手动重扫 */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-on-surface-variant">
              新增文件夹时会自动扫描一次；之后可随时手动重新扫描
            </p>
            <button
              onClick={handleRescanAll}
              disabled={isScanning || busyPath !== null || scanPaths.length === 0}
              className="text-xs px-3 py-1.5 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isScanning && busyPath === '__all__' ? '扫描中…' : '重新扫描全部'}
            </button>
          </div>

          {scanPaths.length === 0 && (
            <div className="m3-surface p-4 text-center text-on-surface-variant text-sm">
              暂无扫描路径，点击下方按钮添加文件夹
            </div>
          )}

          {scanPaths.map(dir => {
            const busy = busyPath === dir;
            const count = countTracksUnder(dir);
            return (
              <div
                key={dir}
                className="flex items-center gap-3 bg-surface-container rounded-lg px-4 py-2.5 border border-outline-variant"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-on-surface truncate" title={dir}>{dir}</div>
                  <div className="text-[11px] text-on-surface-variant">
                    {busy ? '扫描中…' : `已入库 ${count} 首`}
                  </div>
                </div>
                <button
                  onClick={() => handleRescan(dir)}
                  disabled={isScanning || busy}
                  className="text-xs px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
                >
                  重新扫描
                </button>
                <button
                  onClick={() => handleRemoveScanPath(dir)}
                  disabled={isScanning || busy}
                  className="text-xs px-3 py-1 rounded-full bg-surface-container-high text-error hover:bg-error-container hover:text-on-error-container transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
                >
                  移除
                </button>
              </div>
            );
          })}

          <div className="flex items-center gap-3">
            <button
              onClick={handleAddScanPath}
              disabled={isScanning}
              className="m3-button text-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              + 添加文件夹
            </button>
            {isScanning && (
              <span className="flex items-center gap-2 text-xs text-primary">
                扫描中 {scanProgress.current}/{scanProgress.total || '?'}
                <button
                  onClick={() => { void cancelScan(); flashScanMsg('已请求取消扫描，已扫描的曲目会保留'); }}
                  className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-error-container hover:text-on-error-container transition-colors"
                >
                  取消
                </button>
              </span>
            )}
          </div>

          {scanMsg && <p className="text-xs text-primary">{scanMsg}</p>}
        </div>
      </SettingSection>

      <SettingSection title="目录监听">
        <ToggleSetting
          label="自动监听扫描路径"
          description="文件夹里新增 / 删除 / 重命名音频后自动更新本地库，无需手动刷新；网络盘或超大目录可关闭以节省资源"
          checked={watchLibrary}
          onChange={(v) => { void updateSettings({ watchLibrary: v }); }}
        />
      </SettingSection>

      <SettingSection title="下载目录">
        <div className="space-y-2">
          <div className="flex gap-3">
            <div
              className="flex-1 min-w-0 bg-surface-container rounded-lg px-4 py-2.5 text-sm border border-outline-variant truncate"
              title={downloadPath || '默认：音乐目录/ASMRrPlayer'}
            >
              {downloadPath ? (
                <span className="text-on-surface">{downloadPath}</span>
              ) : (
                <span className="text-on-surface-variant">未设置（默认：音乐目录/ASMRrPlayer）</span>
              )}
            </div>
            <button
              onClick={handleBrowseDownloadDir}
              disabled={saving}
              className="m3-button text-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? '保存中…' : '浏览...'}
            </button>
            {downloadPath && (
              <button onClick={handleResetDownloadDir} className="m3-button text-sm">
                恢复默认
              </button>
            )}
          </div>
          {msg && <p className="text-xs text-primary">{msg}</p>}
        </div>
      </SettingSection>

      <SettingSection title="数据备份">
        <div className="space-y-3">
          <p className="text-xs text-on-surface-variant">
            曲库（SQLite）与配置（设置 / 历史 / 缓存 / 凭据）分别存放，备份会把它们打包成一个 JSON。
            建议定期导出；导入前会自动把当前数据整份另存为 <code className="text-[11px]">data.bak-*</code>。
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={handleExportBackup}
              disabled={backupBusy}
              className="m3-button text-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              导出备份
            </button>
            <button
              onClick={handleImportBackup}
              disabled={backupBusy}
              className="text-sm px-3 py-1.5 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-error-container hover:text-on-error-container transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              导入备份
            </button>
            {backupBusy && <span className="text-xs text-primary">处理中…</span>}
          </div>
          {backupMsg && <p className="text-xs text-primary break-all">{backupMsg}</p>}
        </div>
      </SettingSection>
    </div>
  );
}

function PlaybackSettings() {
  const autoResume = useSettingsStore((s) => s.autoResume);
  const rememberPosition = useSettingsStore((s) => s.rememberPosition);
  const defaultVolume = useSettingsStore((s) => s.defaultVolume);
  const defaultRate = useSettingsStore((s) => s.defaultRate);
  const skipForwardSeconds = useSettingsStore((s) => s.skipForwardSeconds);
  const skipBackwardSeconds = useSettingsStore((s) => s.skipBackwardSeconds);
  const sleepTimerShutdown = useSettingsStore((s) => s.sleepTimerShutdown);
  const updateSettings = useSettingsStore((s) => s.update);
  const [saveError, setSaveError] = useState(false);

  const apply = (patch: {
    defaultVolume?: number;
    defaultRate?: number;
    skipForwardSeconds?: number;
    skipBackwardSeconds?: number;
    sleepTimerShutdown?: boolean;
    autoResume?: boolean;
    rememberPosition?: boolean;
  }) => {
    void updateSettings(patch).then((ok) => setSaveError(!ok));
  };

  return (
    <div className="space-y-8">
      <h2 className="text-lg font-bold text-on-surface">播放</h2>

      <SettingSection title="默认音量">
        <div className="flex items-center gap-4">
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(defaultVolume * 100)}
            onChange={(e) => apply({ defaultVolume: Number(e.target.value) / 100 })}
            className="w-48 accent-primary"
          />
          <span className="text-sm text-on-surface-variant w-10">{Math.round(defaultVolume * 100)}%</span>
        </div>
        <p className="text-xs text-on-surface-variant mt-2">启动应用时的初始音量，之后在播放栏调整不会改变这里的默认值。</p>
      </SettingSection>

      <SettingSection title="默认倍速">
        <div className="flex flex-wrap gap-2">
          {[0.75, 1, 1.25, 1.5, 2].map((r) => (
            <button
              key={r}
              onClick={() => apply({ defaultRate: r })}
              className={`px-4 py-2 rounded-full text-sm transition-colors ${
                Math.abs(defaultRate - r) < 0.001
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container text-on-surface-variant hover:bg-surface-bright hover:text-on-surface'
              }`}
            >
              {r}×
            </button>
          ))}
        </div>
        <p className="text-xs text-on-surface-variant mt-2">首次播放时使用的倍速，播放中仍可在播放栏调整。</p>
      </SettingSection>

      {saveError && (
        <p className="text-xs text-error">设置保存失败：配置目录不可写（请看顶部警告）。</p>
      )}

      <SettingSection title="跳转秒数">
        <div className="flex gap-4">
          <label className="flex items-center gap-2 text-sm">
            前进
            <SkipSecondsInput
              value={skipForwardSeconds}
              onCommit={(v) => apply({ skipForwardSeconds: v })}
            />
            秒
          </label>
          <label className="flex items-center gap-2 text-sm">
            后退
            <SkipSecondsInput
              value={skipBackwardSeconds}
              onCommit={(v) => apply({ skipBackwardSeconds: v })}
            />
            秒
          </label>
        </div>
        <p className="text-xs text-on-surface-variant mt-2">
          方向键 ← / → 按这里的秒数快退 / 快进；Alt + ← / → 切换上一首 / 下一首。
        </p>
      </SettingSection>

      <SettingSection title="睡眠定时器">
        <ToggleSetting
          label="定时结束后关机"
          description="定时到点并暂停播放后，延迟 60 秒关闭 Windows；可用 shutdown /a 取消。默认关闭"
          checked={sleepTimerShutdown}
          onChange={(v) => {
            if (v && !window.confirm('开启后，睡眠定时结束时将在 60 秒后关闭电脑。确定开启吗？')) return;
            apply({ sleepTimerShutdown: v });
          }}
        />
      </SettingSection>

      <SettingSection title="播放行为">
        <ToggleSetting
          label="自动恢复上次播放"
          description="启动时自动恢复上次播放的曲目和位置"
          checked={autoResume}
          onChange={(v) => apply({ autoResume: v })}
        />
        <div className="h-3" />
        <ToggleSetting
          label="记住播放位置"
          description="每首曲目单独记住上次播放位置"
          checked={rememberPosition}
          onChange={(v) => apply({ rememberPosition: v })}
        />
      </SettingSection>
    </div>
  );
}

/** 跳转秒数输入：本地草稿，失焦 / 回车才提交（允许直接清空重填） */
function SkipSecondsInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);

  const commit = () => {
    const n = Number(draft);
    onCommit(Number.isFinite(n) && draft.trim() !== '' ? n : value);
  };

  return (
    <input
      type="number"
      min={1}
      max={60}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
      className="w-16 bg-surface-container rounded-md px-2 py-1 border border-outline-variant text-on-surface"
    />
  );
}

function AudioEffectsSettings() {
  const enabled = useSettingsStore((s) => s.equalizerEnabled);
  const gains = useSettingsStore((s) => s.equalizerGains);
  const reverbEnabled = useSettingsStore((s) => s.reverbEnabled);
  const reverbLevel = useSettingsStore((s) => s.reverbLevel);
  const reverbRoomSize = useSettingsStore((s) => s.reverbRoomSize);
  const surroundEnabled = useSettingsStore((s) => s.surroundEnabled);
  const surroundWidth = useSettingsStore((s) => s.surroundWidth);
  const gainEnabled = useSettingsStore((s) => s.gainEnabled);
  const gainDb = useSettingsStore((s) => s.gainDb);
  const balance = useSettingsStore((s) => s.balance);
  const visualizerEnabled = useSettingsStore((s) => s.visualizerEnabled);
  const updateSettings = useSettingsStore((s) => s.update);
  const updateDebounced = useSettingsStore((s) => s.updateDebounced);
  const [saveError, setSaveError] = useState(false);

  const apply = (patch: {
    equalizerEnabled?: boolean;
    equalizerGains?: number[];
    reverbEnabled?: boolean;
    reverbLevel?: number;
    reverbRoomSize?: number;
    surroundEnabled?: boolean;
    surroundWidth?: number;
    gainEnabled?: boolean;
    gainDb?: number;
    balance?: number;
    visualizerEnabled?: boolean;
  }) => {
    void updateSettings(patch).then((ok) => setSaveError(!ok));
  };

  const setGain = (index: number, value: number) => {
    const next = gains.slice();
    next[index] = value;
    // 拖动时只更新内存 + 音频，落盘由 updateDebounced 合并
    updateDebounced({ equalizerGains: next });
  };

  const activePreset = EQ_PRESETS.find(
    (p) => p.gains.every((g, i) => Math.abs(g - (gains[i] ?? 0)) < 0.05),
  );

  return (
    <div className="space-y-8">
      <h2 className="text-lg font-bold text-on-surface">音频效果</h2>

      <SettingSection title="均衡器">
        <ToggleSetting
          label="启用均衡器"
          description="5 段参数均衡（60Hz / 230Hz / 910Hz / 3.6kHz / 14kHz），本地与在线音频均生效"
          checked={enabled}
          onChange={(v) => apply({ equalizerEnabled: v })}
        />

        <div className={`m3-surface p-6 transition-opacity ${enabled ? '' : 'opacity-50'}`}>
          <div className="grid grid-cols-5 gap-4">
            {EQ_BANDS.map((band, i) => {
              const value = gains[i] ?? 0;
              return (
                <div key={band.freq} className="flex flex-col items-center gap-2">
                  <span className="text-xs tabular-nums text-on-surface">
                    {value > 0 ? `+${value}` : value} dB
                  </span>
                  <input
                    type="range"
                    min={EQ_MIN_GAIN}
                    max={EQ_MAX_GAIN}
                    step={0.5}
                    value={value}
                    onChange={(e) => setGain(i, Number(e.target.value))}
                    aria-label={`${band.label} 增益`}
                    className="h-32 w-6 accent-primary"
                    style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                  />
                  <span className="text-[11px] text-on-surface-variant">{band.label}</span>
                </div>
              );
            })}
          </div>
          <div className="flex justify-between text-[11px] text-on-surface-variant mt-3">
            <span>-12 dB</span>
            <span>0 dB</span>
            <span>+12 dB</span>
          </div>
        </div>
      </SettingSection>

      <SettingSection title="音效预设">
        <div className="flex flex-wrap gap-2">
          {EQ_PRESETS.map((preset) => (
            <button
              key={preset.id}
              onClick={() => updateDebounced({ equalizerGains: preset.gains })}
              className={`px-4 py-2 rounded-full text-sm transition-all ${
                activePreset?.id === preset.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-container text-on-surface-variant hover:bg-surface-bright hover:text-on-surface'
              }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            onClick={() => updateDebounced({ equalizerGains: [0, 0, 0, 0, 0] })}
            className="px-4 py-2 rounded-full text-sm bg-surface-container text-on-surface-variant hover:bg-surface-bright hover:text-on-surface transition-all"
          >
            重置
          </button>
        </div>
      </SettingSection>

      <SettingSection title="混响">
        <ToggleSetting
          label="启用混响"
          description="卷积混响（程序化脉冲响应），本地与在线音频均生效"
          checked={reverbEnabled}
          onChange={(v) => apply({ reverbEnabled: v })}
        />
        <div className={`m3-surface p-6 space-y-6 transition-opacity ${reverbEnabled ? '' : 'opacity-50'}`}>
          <label className="block text-sm">
            <div className="flex items-center justify-between">
              <span>干湿混合</span>
              <span className="text-on-surface-variant tabular-nums">{Math.round(reverbLevel * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={reverbLevel}
              onChange={(e) => updateDebounced({ reverbLevel: Number(e.target.value) })}
              className="w-full mt-2 accent-primary"
            />
          </label>
          <label className="block text-sm">
            <div className="flex items-center justify-between">
              <span>房间大小</span>
              <span className="text-on-surface-variant tabular-nums">{Math.round(reverbRoomSize * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={reverbRoomSize}
              onChange={(e) => updateDebounced({ reverbRoomSize: Number(e.target.value) })}
              className="w-full mt-2 accent-primary"
            />
          </label>
          <p className="text-xs text-on-surface-variant">房间越大，混响尾音越长；干湿混合决定直达声与混响的比例。</p>
        </div>
      </SettingSection>

      <SettingSection title="虚拟环绕">
        <ToggleSetting
          label="启用虚拟环绕"
          description="左右声道交叉延迟扩宽声场，本地与在线音频均生效"
          checked={surroundEnabled}
          onChange={(v) => apply({ surroundEnabled: v })}
        />
        <div className={`m3-surface p-6 transition-opacity ${surroundEnabled ? '' : 'opacity-50'}`}>
          <label className="block text-sm">
            <div className="flex items-center justify-between">
              <span>环绕强度</span>
              <span className="text-on-surface-variant tabular-nums">{Math.round(surroundWidth * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={surroundWidth}
              onChange={(e) => updateDebounced({ surroundWidth: Number(e.target.value) })}
              className="w-full mt-2 accent-primary"
            />
          </label>
          <p className="text-xs text-on-surface-variant mt-3">
            强度越高，左右声道互串越多、声场越宽；过高可能让双耳录音的空间感变得不自然。
          </p>
        </div>
      </SettingSection>

      <SettingSection title="输出增益与平衡">
        <ToggleSetting
          label="启用增益"
          description="对输出整体做 ±12dB 加减益，本地与在线音频均生效"
          checked={gainEnabled}
          onChange={(v) => apply({ gainEnabled: v })}
        />
        <div className="m3-surface p-6 space-y-6">
          <label className={`block text-sm transition-opacity ${gainEnabled ? '' : 'opacity-50'}`}>
            <div className="flex items-center justify-between">
              <span>增益</span>
              <span className="text-on-surface-variant tabular-nums">
                {gainDb > 0 ? `+${gainDb}` : gainDb} dB
              </span>
            </div>
            <input
              type="range"
              min={-12}
              max={12}
              step={0.5}
              value={gainDb}
              onChange={(e) => updateDebounced({ gainDb: Number(e.target.value) })}
              className="w-full mt-2 accent-primary"
            />
          </label>
          <label className="block text-sm">
            <div className="flex items-center justify-between">
              <span>左右平衡</span>
              <span className="text-on-surface-variant tabular-nums">
                {balance === 0 ? '居中' : balance < 0 ? `左 ${-balance}%` : `右 ${balance}%`}
              </span>
            </div>
            <input
              type="range"
              min={-100}
              max={100}
              step={1}
              value={balance}
              onChange={(e) => updateDebounced({ balance: Number(e.target.value) })}
              className="w-full mt-2 accent-primary"
            />
          </label>
        </div>
      </SettingSection>

      <SettingSection title="频谱可视化">
        <ToggleSetting
          label="显示可视化面板"
          description="播放栏上方显示频谱 / 波形（本地与在线音频均支持）"
          checked={visualizerEnabled}
          onChange={(v) => apply({ visualizerEnabled: v })}
        />
      </SettingSection>

      {saveError && (
        <p className="text-xs text-error">设置保存失败：配置目录不可写（请看顶部警告）。</p>
      )}
    </div>
  );
}

function SubtitleSettings() {
  return (
    <div className="space-y-8">
      <h2 className="text-lg font-bold text-on-surface">字幕与翻译</h2>

      <SettingSection title="AI 字幕生成">
        <div className="m3-surface p-4 space-y-4">
          <p className="text-sm text-on-surface-variant">
            使用 Sherpa Onnx + SenseVoice 模型在本地生成日文字幕
          </p>
          <div className="flex items-center gap-3">
            <span className="text-sm">模型状态:</span>
            <span className="px-2 py-1 rounded text-xs bg-surface-container-highest text-on-surface-variant">
              未下载
            </span>
            <button className="m3-button text-sm ml-auto">下载模型</button>
          </div>
        </div>
      </SettingSection>

      <AiTranslationSettings />
    </div>
  );
}

/** AI 翻译：DeepSeek API Key 的配置 / 测试 / 清除（Key 只存主进程，这里只显示尾号） */
function AiTranslationSettings() {
  const [status, setStatus] = useState<{ configured: boolean; hint: string } | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = () => {
    void window.electronAPI?.ai.keyStatus().then(setStatus).catch(() => setStatus(null));
  };

  useEffect(refresh, []);

  const save = async () => {
    const trimmed = key.trim();
    if (!trimmed) { setMessage({ ok: false, text: '请先填写 API Key' }); return; }
    setBusy(true);
    setMessage(null);
    const ok = await window.electronAPI?.ai.setApiKey(trimmed);
    setBusy(false);
    if (ok) {
      setKey('');
      refresh();
      setMessage({ ok: true, text: '已保存（加密存储，仅本机可用）' });
    } else {
      setMessage({ ok: false, text: '保存失败' });
    }
  };

  const clear = async () => {
    if (!window.confirm('确定要清除已保存的 API Key 吗？已缓存的译文会保留。')) return;
    await window.electronAPI?.ai.setApiKey('');
    refresh();
    setMessage({ ok: true, text: '已清除' });
  };

  const test = async () => {
    setBusy(true);
    setMessage(null);
    const res = await window.electronAPI?.ai.testApiKey(key.trim() || undefined);
    setBusy(false);
    setMessage(res?.ok
      ? { ok: true, text: '连接正常，可以开始翻译字幕' }
      : { ok: false, text: res?.error ?? '测试失败' });
  };

  return (
    <SettingSection title="AI 翻译（DeepSeek）">
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="text-sm text-on-surface-variant">状态</span>
          <span className={`px-2 py-1 rounded text-xs ${
            status?.configured
              ? 'bg-primary-container text-on-primary-container'
              : 'bg-surface-container-highest text-on-surface-variant'
          }`}>
            {status?.configured ? `已配置 ${status.hint}` : '未配置'}
          </span>
          {status?.configured && (
            <button onClick={clear} className="ml-auto text-xs text-on-surface-variant hover:text-error transition-colors">
              清除
            </button>
          )}
        </div>

        <label className="block">
          <span className="text-sm text-on-surface-variant">API Key</span>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={status?.configured ? '已配置，输入新 Key 可覆盖' : 'sk-...'}
            className="mt-1 w-full bg-surface-container rounded-lg px-4 py-2.5 text-sm border border-outline-variant focus:border-primary focus:outline-none"
          />
        </label>

        <div className="flex items-center gap-2">
          <button onClick={save} disabled={busy} className="m3-button text-sm disabled:opacity-50">保存</button>
          <button onClick={test} disabled={busy} className="m3-button text-sm disabled:opacity-50">
            {busy ? '测试中…' : '测试连接'}
          </button>
        </div>

        {message && (
          <p className={`text-xs ${message.ok ? 'text-on-surface-variant' : 'text-error'}`}>{message.text}</p>
        )}

        <p className="text-[11px] text-on-surface-variant/80 leading-relaxed">
          在播放页歌词工具条点「译」即可把当前字幕翻译成中文，原文与译文对照显示；相同字幕会命中本地缓存，不重复计费。
          Key 使用系统凭据加密（Windows DPAPI）保存在本机，不会发送到除 DeepSeek 以外的任何地方。
        </p>
      </div>
    </SettingSection>
  );
}

function AboutPage() {
  const [version, setVersion] = useState('');
  const updateStatus = useUpdateStore((s) => s.status);
  const checkUpdate = useUpdateStore((s) => s.check);
  const installUpdate = useUpdateStore((s) => s.install);

  const checking = updateStatus.state === 'checking';
  const percent = Math.max(0, Math.min(100, updateStatus.percent ?? 0));
  const notes = (updateStatus.releaseNotes ?? '').trim();
  const chip = updateStatus.state === 'downloaded'
    ? { label: '等待安装', cls: 'bg-primary text-on-primary' }
    : updateStatus.state === 'available'
      ? { label: '有新版本', cls: 'bg-primary-container text-on-primary-container' }
      : updateStatus.state === 'downloading'
        ? { label: '下载中', cls: 'bg-primary-container text-on-primary-container' }
        : updateStatus.state === 'checking'
          ? { label: '检查中', cls: 'bg-surface-container text-on-surface-variant' }
          : updateStatus.state === 'error'
            ? { label: '检查失败', cls: 'bg-error-container text-on-error-container' }
            : updateStatus.state === 'latest'
              ? { label: '已是最新', cls: 'bg-surface-container text-on-surface-variant' }
              : { label: '未检查', cls: 'bg-surface-container text-on-surface-variant' };

  useEffect(() => {
    let alive = true;
    window.electronAPI?.app.getVersion()
      .then((v) => { if (alive) setVersion(v); })
      .catch(() => { /* 读不到就不显示版本号 */ });
    return () => { alive = false; };
  }, []);

  return (
    <div className="w-full space-y-6">
      <div className="text-center py-8">
        <div className="w-20 h-20 mx-auto rounded-lg bg-primary text-on-primary flex items-center justify-center mb-4">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
            <path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z" />
          </svg>
        </div>
        <h2 className="text-2xl font-bold text-on-surface">ASMRrPlayer</h2>
        <p className="text-sm text-on-surface-variant mt-1">
          {version ? `版本 ${version}` : ''}
        </p>
      </div>

      <div className="m3-surface p-6 space-y-4">
        <p className="text-sm text-on-surface">
          ASMRrPlayer 是 EaraAsmrPlayer 的 Windows 移植版本，
          一款专为 DLsite 音声作品设计的 ASMR 播放器。
        </p>
        <p className="text-xs text-on-surface-variant">
          Electron + React + TypeScript
        </p>
      </div>

      <div className="m3-surface p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-medium">自动更新</span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${chip.cls}`}>{chip.label}</span>
          </div>
          <button
            onClick={() => { void checkUpdate(true); }}
            disabled={checking}
            className="group inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-on-primary transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <svg
              className={`h-4 w-4 ${checking ? 'animate-spin' : 'transition-transform duration-500 group-hover:rotate-180'}`}
              viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            {checking ? '检查中…' : '检查更新'}
          </button>
        </div>

        <p className="text-xs text-on-surface-variant">{updateSummary(updateStatus)}</p>

        {updateStatus.state === 'downloading' && (
          <div className="space-y-1.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className="text-[11px] text-on-surface-variant/80">正在后台下载，完成后可在顶部一键重启安装</p>
          </div>
        )}

        {updateStatus.state === 'downloaded' && (
          <button
            onClick={() => { void installUpdate(); }}
            className="group relative overflow-hidden rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition-all duration-200 hover:brightness-110"
          >
            <span className="flex items-center gap-2">
              <svg
                className="h-4 w-4 transition-transform duration-500 group-hover:rotate-180"
                viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
              立即重启并安装 {updateStatus.version ?? ''}
            </span>
            <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
          </button>
        )}

        {notes && (
          <div className="overflow-hidden rounded-xl border border-outline-variant/60 bg-surface-container/40">
            <div className="flex items-center justify-between border-b border-outline-variant/50 px-4 py-2.5">
              <span className="text-xs font-semibold text-on-surface">更新内容</span>
              <span className="text-[11px] text-on-surface-variant">
                {updateStatus.releaseName || (updateStatus.version ? `v${updateStatus.version}` : '')}
              </span>
            </div>
            <div className="max-h-60 overflow-y-auto p-4">
              <ReleaseNotes text={notes} />
            </div>
          </div>
        )}

        <p className="text-[11px] text-on-surface-variant/80 leading-relaxed pt-2 border-t border-outline-variant/40">
          更新由 GitHub 公开仓库 <code>lurww/ASMRrPlayer</code> 的 Release 提供，资产可匿名读取，无需配置 Token。
        </p>
      </div>

      <div className="space-y-2 text-sm">
        <p className="text-on-surface-variant">原项目: <a href="https://github.com/eValDoll/EaraAsmrPlayer" className="text-primary hover:underline" target="_blank" rel="noopener">GitHub</a></p>
        <p className="text-on-surface-variant">本项目: <a href="https://github.com/lurww/ASMRrPlayer" className="text-primary hover:underline" target="_blank" rel="noopener">lurww/ASMRrPlayer</a></p>
      </div>
    </div>
  );
}

function SettingSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-medium text-on-surface-variant uppercase tracking-wide">{title}</h3>
      {children}
    </div>
  );
}

function ToggleSetting({ label, description, checked, onChange }: {
  label: string; description?: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <p className="text-sm text-on-surface">{label}</p>
        {description && <p className="text-xs text-on-surface-variant mt-0.5">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full transition-colors flex-shrink-0 mt-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
          checked ? 'bg-primary' : 'bg-surface-bright'
        }`}
      >
        <span
          className={`absolute top-0.5 w-5 h-5 rounded-full bg-on-surface transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}
