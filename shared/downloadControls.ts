// 下载任务的操作可用性判断（主进程与渲染进程共用，避免两边规则不一致）
import type { DownloadState } from './types.js';

/** 只有排队中 / 下载中的任务可以暂停 */
export function canPauseDownload(state: DownloadState): boolean {
  return state === 'queued' || state === 'downloading';
}

/** 暂停后继续；失败 / 取消也允许重新开始 */
export function canResumeDownload(state: DownloadState): boolean {
  return state === 'paused' || state === 'error' || state === 'cancelled';
}

/** 取消：进行中的任务都可以停掉（已完成的不行） */
export function canCancelDownload(state: DownloadState): boolean {
  return state === 'queued' || state === 'downloading' || state === 'paused';
}
