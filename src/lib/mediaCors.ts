// 在线音频能否接入 Web Audio 的判定
// MediaElementAudioSourceNode 对未放行 CORS 的媒体会输出静音，且一旦接管元素就无法退回直出，
// 所以必须在设置 src 之前判断：结果按 host 缓存，并持久化到 electron-store 减少重启后的探测。

const CACHE_KEY = 'media.corsHosts';
const hostCache = new Map<string, boolean>();
let cacheLoaded = false;
let loadPromise: Promise<void> | null = null;

async function ensureCacheLoaded(): Promise<void> {
  if (cacheLoaded) return;
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const saved = await window.electronAPI?.store.get<Record<string, boolean>>(CACHE_KEY);
        if (saved && typeof saved === 'object') {
          for (const [host, ok] of Object.entries(saved)) {
            if (typeof ok === 'boolean' && !hostCache.has(host)) hostCache.set(host, ok);
          }
        }
      } catch {
        // 读取失败按「没有缓存」处理
      } finally {
        cacheLoaded = true;
      }
    })();
  }
  return loadPromise;
}

function persistCache(): void {
  const obj: Record<string, boolean> = {};
  for (const [host, ok] of hostCache) obj[host] = ok;
  window.electronAPI?.store.set(CACHE_KEY, obj).catch(() => { /* 写盘失败不影响本次 */ });
}

/** 只探测 http(s) 直链；blob:（MSE）本身同源，不经过这里 */
export function isProbeableMediaUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function mediaHostOf(url: string): string | null {
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}

/**
 * 判断该在线音源能否接入效果链。
 * - 非 http(s)、无法解析 → false（保持直出）
 * - 同一 host 的探测结果会缓存并持久化，避免每首歌 / 每次重启都请求
 */
export async function canRouteOnlineMedia(
  url: string,
  probe?: (url: string) => Promise<boolean>,
): Promise<boolean> {
  if (!isProbeableMediaUrl(url)) return false;
  const host = mediaHostOf(url);
  if (!host) return false;

  await ensureCacheLoaded();
  const cached = hostCache.get(host);
  if (cached !== undefined) return cached;

  const runProbe = probe ?? ((u: string) => window.electronAPI?.media?.probeCors(u) ?? Promise.resolve(false));
  let ok = false;
  try {
    ok = Boolean(await runProbe(url));
  } catch {
    ok = false;
  }
  hostCache.set(host, ok);
  persistCache();
  return ok;
}

/** 测试 / 网络环境切换时清空 host 缓存 */
export function resetOnlineMediaProbeCache(): void {
  hostCache.clear();
  cacheLoaded = false;
  loadPromise = null;
}
