// 自动更新状态（主进程推送 → 渲染进程展示）
import { create } from 'zustand';
import type { UpdateStatus } from '@shared/types';
import { describeUpdateError } from '@shared/updateErrors';

interface UpdateStore {
  status: UpdateStatus;
  /** 顶部提示被手动关掉（同级进度更新不会重复弹出，只有换版本 / 下载完成才重新出来） */
  dismissed: boolean;
  init: () => void;
  check: (manual?: boolean) => Promise<void>;
  install: () => Promise<boolean>;
  dismiss: () => void;
}

/** 事件订阅只注册一次：App 与设置页都会调用 init() */
let subscribed = false;

/**
 * 合并新状态时的「是否重新提示」判断：
 * 下载进度每秒推一次，如果每次都对 dismissed 清零，用户点掉提示后它会反复弹回来。
 */
function mergeStatus(prev: UpdateStatus, next: UpdateStatus): { status: UpdateStatus; dismissed?: boolean } {
  const versionChanged = Boolean(next.version) && next.version !== prev.version;
  const justDownloaded = next.state === 'downloaded' && prev.state !== 'downloaded';
  // 下载进度 / 检查中等事件不带 releaseNotes：同一版本时沿用已获取到的更新内容
  const status: UpdateStatus = { ...next };
  if (!status.releaseNotes && prev.releaseNotes && status.version && status.version === prev.version) {
    status.releaseNotes = prev.releaseNotes;
    status.releaseName = status.releaseName ?? prev.releaseName;
  }
  return { status, ...(versionChanged || justDownloaded ? { dismissed: false } : {}) };
}

export const useUpdateStore = create<UpdateStore>((set, get) => ({
  status: { state: 'idle' },
  dismissed: false,

  init: () => {
    if (subscribed) return;
    subscribed = true;
    window.electronAPI?.app.onUpdateStatus?.((status) => {
      if (!status) return;
      set(mergeStatus(get().status, status));
    });
  },

  check: async (manual = false) => {
    const api = window.electronAPI?.app;
    if (!api?.checkUpdate) return;
    // 保留上一轮的 version / 更新内容：否则 checking 会把它抹掉，紧接着的进度事件会被误判成「换了新版本」
    const prev = get().status;
    set({
      status: {
        state: 'checking',
        manual,
        version: prev.version,
        releaseName: prev.releaseName,
        releaseNotes: prev.releaseNotes,
      },
    });
    try {
      const status = await api.checkUpdate(manual);
      if (status) set(mergeStatus(get().status, status));
    } catch (err: any) {
      // IPC 层异常（主进程崩了 / 通道缺失）：原始信息只进控制台
      console.error('[update] 检查更新失败:', err);
      set(mergeStatus(get().status, {
        state: 'error',
        message: describeUpdateError(err?.message ?? String(err)),
        manual,
      }));
    }
  },

  install: async () => {
    const api = window.electronAPI?.app;
    if (!api?.installUpdate) return false;
    try {
      return await api.installUpdate();
    } catch {
      return false;
    }
  },

  dismiss: () => set({ dismissed: true }),
}));

/** 状态 → 一句话说明（顶部提示 / 设置页共用）；只保留短文案，原始错误码留在控制台 */
export function updateSummary(status: UpdateStatus): string {
  switch (status.state) {
    case 'checking':
      return status.manual ? '正在检查更新…' : '正在后台检查更新…';
    case 'available':
      return status.version ? `发现新版本 ${status.version}` : '发现新版本';
    case 'downloading':
      return status.version
        ? `正在下载 ${status.version}（${status.percent ?? 0}%）`
        : `正在下载（${status.percent ?? 0}%）`;
    case 'downloaded':
      return status.version ? `新版本 ${status.version} 已就绪` : '新版本已就绪';
    case 'latest':
      return '已是最新版本';
    case 'error':
      return shortText(status.message) || '检查更新失败';
    case 'unsupported':
      return shortText(status.message) || '当前版本不支持自动更新';
    default:
      return '尚未检查更新';
  }
}

/** 兜底：外部传入的长错误只保留前 60 个字符，避免撑爆卡片 */
function shortText(message?: string): string {
  if (!message) return '';
  const text = message.replace(/\s+/g, ' ').trim();
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}
