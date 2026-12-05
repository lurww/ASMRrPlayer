// Electron 网络请求工具：net.fetch（继承系统代理）+ 统一重试策略
// 纯策略逻辑在 shared/httpRetry.ts；这里只负责把它绑定到 Electron 的网络栈

import { net } from 'electron';
import {
  fetchWithRetry,
  RETRY_MAX_ATTEMPTS,
  type FetchWithRetryOptions,
} from '../../shared/httpRetry.js';

type NetFetchInit = Parameters<typeof net.fetch>[1];

/** 带重试的 net.fetch（返回值同 Response，状态码由调用方判断） */
export function netFetchWithRetry(
  url: string,
  init: NetFetchInit,
  options: FetchWithRetryOptions = {},
): Promise<Response> {
  return fetchWithRetry(() => net.fetch(url, init), {
    attempts: RETRY_MAX_ATTEMPTS,
    ...options,
  });
}

export { fetchWithRetry, shouldRetryStatus, retryDelayMs } from '../../shared/httpRetry.js';
