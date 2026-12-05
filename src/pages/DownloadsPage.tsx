// 下载管理页面
import { useEffect, useState } from 'react';
import type { DownloadTask, DownloadState } from '../env.d';
import { canCancelDownload, canPauseDownload, canResumeDownload } from '@shared/downloadControls';

const stateLabels: Record<DownloadState, string> = {
  queued: '排队中',
  downloading: '下载中',
  paused: '已暂停',
  completed: '已完成',
  error: '失败',
  cancelled: '已取消',
};

const stateColors: Record<DownloadState, string> = {
  queued: 'text-on-surface-variant',
  downloading: 'text-primary',
  paused: 'text-amber-500',
  completed: 'text-green-400',
  error: 'text-error',
  cancelled: 'text-on-surface-variant',
};

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '--';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1)} ${units[i]}`;
}

function formatTime(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
}

export default function DownloadsPage() {
  const [tasks, setTasks] = useState<DownloadTask[]>([]);

  const refresh = async () => {
    if (!window.electronAPI) return;
    const list = await window.electronAPI.download.list();
    setTasks(list);
  };

  useEffect(() => {
    refresh();
    if (!window.electronAPI) return;

    const unsub1 = window.electronAPI.onDownloadProgress((e) => {
      setTasks(prev => prev.map(t =>
        t.id === e.id
          ? { ...t, received: e.received ?? t.received, total: e.total ?? t.total, state: e.state ?? t.state }
          : t
      ));
    });

    const unsub2 = window.electronAPI.onDownloadComplete((e) => {
      setTasks(prev => prev.map(t =>
        t.id === e.id ? { ...t, state: 'completed', destPath: e.filePath, completedAt: Date.now() } : t
      ));
      setTimeout(refresh, 500);
    });

    const unsub3 = window.electronAPI.onDownloadError((e) => {
      setTasks(prev => prev.map(t =>
        t.id === e.id ? { ...t, state: 'error', error: e.error } : t
      ));
    });

    return () => { unsub1(); unsub2(); unsub3(); };
  }, []);

  const handleCancel = async (id: string) => {
    await window.electronAPI?.download.cancel(id);
    refresh();
  };

  const handlePause = async (id: string) => {
    await window.electronAPI?.download.pause(id);
    refresh();
  };

  const handleResume = async (id: string) => {
    await window.electronAPI?.download.resume(id);
    refresh();
  };

  const handlePauseAll = async () => {
    const ids = tasks.filter(t => canPauseDownload(t.state)).map(t => t.id);
    for (const id of ids) await window.electronAPI?.download.pause(id);
    refresh();
  };

  const handleResumeAll = async () => {
    const ids = tasks.filter(t => t.state === 'paused').map(t => t.id);
    for (const id of ids) await window.electronAPI?.download.resume(id);
    refresh();
  };

  const handleRemove = async (id: string) => {
    const task = tasks.find(t => t.id === id);
    const activeTask = !!task && canCancelDownload(task.state);
    const ok = window.confirm(activeTask
      ? '删除这条下载？\n\n任务会先被取消，已下载的部分会被丢弃；磁盘上已完成的文件不受影响。'
      : '删除这条下载记录？\n\n已下载到磁盘的文件不会被删除。');
    if (!ok) return;
    await window.electronAPI?.download.remove(id);
    refresh();
  };

  const handleRetry = async (id: string) => {
    await window.electronAPI?.download.retry(id);
    refresh();
  };

  const handleShowInFolder = async (id: string) => {
    await window.electronAPI?.download.showInFolder(id);
  };

  const handleClearCompleted = async () => {
    await window.electronAPI?.download.clearCompleted();
    refresh();
    // 通知其它页面（作品详情）重新读下载目录，刷新「已下载」标记
    window.dispatchEvent(new CustomEvent('downloads:refresh'));
  };

  const active = tasks.filter(t => t.state === 'downloading' || t.state === 'queued' || t.state === 'paused');
  const done = tasks.filter(t => t.state !== 'downloading' && t.state !== 'queued' && t.state !== 'paused');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-semibold text-on-surface">下载管理</h2>
        {done.length > 0 && (
          <button
            onClick={handleClearCompleted}
            className="text-sm text-on-surface-variant hover:text-on-surface"
          >
            清除已完成/失败
          </button>
        )}
      </div>

      {/* 活跃下载 */}
      {active.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-on-surface-variant uppercase tracking-wide">
              下载中 ({active.length})
            </h3>
            <div className="flex items-center gap-2">
              {tasks.some(t => canPauseDownload(t.state)) && (
                <button
                  onClick={handlePauseAll}
                  className="text-xs px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors"
                  title="暂停所有进行中的下载（已下载部分会保留）"
                >
                  全部暂停
                </button>
              )}
              {tasks.some(t => t.state === 'paused') && (
                <button
                  onClick={handleResumeAll}
                  className="text-xs px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors"
                  title="继续所有已暂停的下载"
                >
                  全部继续
                </button>
              )}
            </div>
          </div>
          <div className="space-y-2">
            {active.map(t => (
              <TaskRow
                key={t.id}
                task={t}
                onCancel={() => handleCancel(t.id)}
                onPause={() => handlePause(t.id)}
                onResume={() => handleResume(t.id)}
                onRetry={() => handleRetry(t.id)}
                onRemove={() => handleRemove(t.id)}
                onShowInFolder={() => handleShowInFolder(t.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* 已完成/失败 */}
      {done.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-medium text-on-surface-variant uppercase tracking-wide">
            历史记录 ({done.length})
          </h3>
          <div className="space-y-2">
            {done.map(t => (
              <TaskRow
                key={t.id}
                task={t}
                onCancel={() => handleCancel(t.id)}
                onPause={() => handlePause(t.id)}
                onResume={() => handleResume(t.id)}
                onRetry={() => handleRetry(t.id)}
                onRemove={() => handleRemove(t.id)}
                onShowInFolder={() => handleShowInFolder(t.id)}
                compact
              />
            ))}
          </div>
        </section>
      )}

      {/* 空状态 */}
      {tasks.length === 0 && (
        <div className="m3-surface p-12 text-center max-w-md mx-auto">
          <div className="text-5xl mb-4">📥</div>
          <p className="text-on-surface-variant mb-2">暂无下载任务</p>
          <p className="text-xs text-on-surface-variant">
            在线发现页面点击作品详情 → 曲目旁可发起下载
          </p>
        </div>
      )}
    </div>
  );
}

function TaskRow({
  task, onCancel, onPause, onResume, onRetry, onRemove, onShowInFolder, compact,
}: {
  task: DownloadTask;
  onCancel: () => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
  onRemove: () => void;
  onShowInFolder: () => void;
  compact?: boolean;
}) {
  const percent = task.total > 0 ? Math.min(100, (task.received / task.total) * 100) : 0;
  const showProgress = task.state === 'downloading' || task.state === 'paused';

  return (
    <div className="m3-surface-low p-3 rounded-xl">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-medium text-on-surface truncate">{task.title}</h4>
          <div className="flex items-center gap-3 text-xs text-on-surface-variant mt-0.5">
            <span className={stateColors[task.state]}>{stateLabels[task.state]}</span>
            {showProgress && task.total > 0 && (
              <span>{formatSize(task.received)} / {formatSize(task.total)}</span>
            )}
            {task.state === 'completed' && task.completedAt && (
              <span>完成于 {formatTime(task.completedAt)}</span>
            )}
            {task.state === 'error' && task.error && (
              <span className="truncate max-w-xs text-error">{task.error}</span>
            )}
          </div>
        </div>
        {canPauseDownload(task.state) && !compact && (
          <button
            onClick={onPause}
            className="m3-icon-button"
            title="暂停（已下载部分会保留）"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          </button>
        )}
        {canCancelDownload(task.state) && !compact && (
          <button
            onClick={onCancel}
            className="m3-icon-button"
            title="取消（丢弃已下载部分）"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        )}
        {task.state === 'paused' && (
          <button
            onClick={onResume}
            className="text-xs px-3 py-1 rounded-full bg-primary text-on-primary hover:opacity-90 transition-opacity flex-shrink-0"
            title="从已下载的位置继续"
          >
            ▶ 继续
          </button>
        )}
        {task.state === 'completed' && (
          <button
            onClick={onShowInFolder}
            className="text-xs px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors flex-shrink-0"
            title="在资源管理器中显示"
          >
            📂 打开文件夹
          </button>
        )}
        {(task.state === 'error' || task.state === 'cancelled') && canResumeDownload(task.state) && (
          <button
            onClick={onRetry}
            className="text-xs px-3 py-1 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors flex-shrink-0"
            title="重新下载"
          >
            ↻ 重试
          </button>
        )}
        {(task.state === 'completed' || task.state === 'error' || task.state === 'cancelled') && (
          <button
            onClick={onRemove}
            className="m3-icon-button"
            title="删除这条记录（不删除磁盘文件）"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* 进度条：暂停时冻结在当前位置 */}
      {showProgress && (
        <div className="mt-2 h-1.5 bg-surface-container-high rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-200 ${task.state === 'paused' ? 'bg-amber-500' : 'bg-primary'}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );
}
