import { describe, it, expect, vi } from 'vitest';
import {
  shouldRetryStatus,
  retryDelayMs,
  fetchWithRetry,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
  type RetryResponse,
} from '@shared/httpRetry';

const res = (status: number): RetryResponse => ({ ok: status >= 200 && status < 300, status });
const noWait = async () => {};

describe('shouldRetryStatus', () => {
  it('408 / 429 / 5xx 可重试', () => {
    expect(shouldRetryStatus(408)).toBe(true);
    expect(shouldRetryStatus(429)).toBe(true);
    expect(shouldRetryStatus(500)).toBe(true);
    expect(shouldRetryStatus(503)).toBe(true);
    expect(shouldRetryStatus(599)).toBe(true);
  });

  it('业务错误与成功状态不重试', () => {
    expect(shouldRetryStatus(200)).toBe(false);
    expect(shouldRetryStatus(400)).toBe(false);
    expect(shouldRetryStatus(401)).toBe(false);
    expect(shouldRetryStatus(403)).toBe(false);
    expect(shouldRetryStatus(404)).toBe(false);
  });
});

describe('retryDelayMs', () => {
  it('指数退避并在上限封顶', () => {
    expect(retryDelayMs(1)).toBe(RETRY_BASE_DELAY_MS);
    expect(retryDelayMs(2)).toBe(RETRY_BASE_DELAY_MS * 2);
    expect(retryDelayMs(3)).toBe(RETRY_BASE_DELAY_MS * 4);
    expect(retryDelayMs(10)).toBe(RETRY_MAX_DELAY_MS);
  });

  it('非法 attempt 从第一次开始计算', () => {
    expect(retryDelayMs(0)).toBe(RETRY_BASE_DELAY_MS);
    expect(retryDelayMs(-1)).toBe(RETRY_BASE_DELAY_MS);
  });
});

describe('fetchWithRetry', () => {
  it('首次成功只请求一次', async () => {
    const fetcher = vi.fn(async () => res(200));
    expect(await fetchWithRetry(fetcher, { wait: noWait })).toEqual(res(200));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('5xx 后重试成功', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(res(503))
      .mockResolvedValueOnce(res(200));
    expect(await fetchWithRetry(fetcher, { wait: noWait })).toEqual(res(200));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('404 不重试，直接交给调用方', async () => {
    const fetcher = vi.fn(async () => res(404));
    expect(await fetchWithRetry(fetcher, { wait: noWait })).toEqual(res(404));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('重试次数耗尽后返回最后一次响应', async () => {
    const fetcher = vi.fn(async () => res(500));
    const onRetry = vi.fn();
    expect(await fetchWithRetry(fetcher, { wait: noWait, onRetry })).toEqual(res(500));
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2); // 最后一次失败不再重试
  });

  it('网络错误重试后仍失败则抛出', async () => {
    const fetcher = vi.fn(async () => { throw new Error('ECONNRESET'); });
    await expect(fetchWithRetry(fetcher, { wait: noWait })).rejects.toThrow('ECONNRESET');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('AbortError 不重试（超时/取消应立刻返回）', async () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    const fetcher = vi.fn(async () => { throw abort; });
    await expect(fetchWithRetry(fetcher, { wait: noWait })).rejects.toThrow('aborted');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('attempts 可覆盖默认次数', async () => {
    const fetcher = vi.fn(async () => res(500));
    await fetchWithRetry(fetcher, { attempts: 2, wait: noWait });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
