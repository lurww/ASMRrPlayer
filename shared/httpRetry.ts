// HTTP 重试策略（纯逻辑，便于单元测试）
// 只对「可恢复」的失败重试：超时 / 限流 / 5xx；404、401、403 等业务状态立即交给调用方

export const RETRY_MAX_ATTEMPTS = 3;
export const RETRY_BASE_DELAY_MS = 500;
export const RETRY_MAX_DELAY_MS = 4000;

export interface RetryResponse {
  ok: boolean;
  status: number;
}

/** 可重试状态码：408 请求超时 / 429 限流 / 5xx 服务端错误 */
export function shouldRetryStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

/**
 * 第 attempt 次失败后的等待时间（attempt 从 1 开始），指数退避并封顶。
 * 例如 base=500：500 → 1000 → 2000 → 4000（上限）。
 */
export function retryDelayMs(
  attempt: number,
  base = RETRY_BASE_DELAY_MS,
  max = RETRY_MAX_DELAY_MS,
): number {
  const n = Math.max(1, Math.floor(attempt));
  return Math.min(max, base * 2 ** (n - 1));
}

export interface FetchWithRetryOptions {
  /** 最多尝试次数（含首次），默认 3 */
  attempts?: number;
  /** 是否对这个状态码重试（默认 shouldRetryStatus） */
  shouldRetryResponse?: (status: number) => boolean;
  /** 抛错是否重试（默认不重试 AbortError，其余都重试） */
  shouldRetryError?: (err: unknown) => boolean;
  /** 等待实现，默认 setTimeout；测试可注入同步实现 */
  wait?: (ms: number) => Promise<void>;
  /** 每次重试前的回调，便于日志 */
  onRetry?: (attempt: number, reason: unknown) => void;
  /** 退避基数 / 上限 */
  baseDelayMs?: number;
  maxDelayMs?: number;
}

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultShouldRetryError(err: unknown): boolean {
  return !(err instanceof Error && err.name === 'AbortError');
}

/**
 * 执行一次请求并在可恢复失败时重试。
 * - 成功 / 不可重试的状态码：直接返回 response，由调用方判断 res.ok
 * - 全部尝试耗尽仍抛错：throw 最后一次错误
 */
export async function fetchWithRetry<R extends RetryResponse>(
  request: () => Promise<R>,
  options: FetchWithRetryOptions = {},
): Promise<R> {
  const attempts = Math.max(1, Math.floor(options.attempts ?? RETRY_MAX_ATTEMPTS));
  const shouldRetryResponse = options.shouldRetryResponse ?? shouldRetryStatus;
  const shouldRetryError = options.shouldRetryError ?? defaultShouldRetryError;
  const wait = options.wait ?? defaultWait;

  let lastError: unknown = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await request();
      if (res.ok || !shouldRetryResponse(res.status) || attempt === attempts) {
        return res;
      }
      lastError = new Error(`HTTP ${res.status}`);
      options.onRetry?.(attempt, lastError);
    } catch (err) {
      lastError = err;
      if (!shouldRetryError(err) || attempt === attempts) throw err;
      options.onRetry?.(attempt, err);
    }

    await wait(retryDelayMs(attempt, options.baseDelayMs, options.maxDelayMs));
  }

  // 正常情况下循环内已 return / throw；这里只兜底非 ok 且用完次数的情况
  throw lastError ?? new Error('请求失败');
}
