// DeepSeek 字幕翻译客户端（主进程）
//
// - API Key 用 electron-store + safeStorage 加密保存，**只在主进程使用**，不下发到渲染进程；
// - 逐批翻译（shared/translate.ts 切批与解析），结果写入本地缓存，重复字幕不再请求；
// - 网络失败重试 2 次；401 / 402 直接报可读错误（Key 无效 / 余额不足）。
import { net, safeStorage } from 'electron';
import {
  buildSystemPrompt,
  buildUserPrompt,
  chunkLyrics,
  isTranslationComplete,
  parseTranslatedLines,
  translationCacheKey,
  TRANSLATE_BATCH_SIZE,
  type TranslateTarget,
} from '../../shared/translate.js';

const API_URL = 'https://api.deepseek.com/chat/completions';
const MODEL = 'deepseek-chat';
const TIMEOUT = 60_000;

// === API Key 存储（safeStorage 加密）===
const KEY_ENC = 'ai.deepseekKeyEnc';
const KEY_PLAIN = 'ai.deepseekKey';

interface KeyStore {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
  delete: (key: string) => void;
}

let keyStore: KeyStore | null = null;

export function initAiStore(store: KeyStore): void {
  keyStore = store;
}

export function readApiKey(): string {
  if (!keyStore) return '';
  const enc = keyStore.get(KEY_ENC);
  if (typeof enc === 'string' && enc) {
    try {
      return safeStorage.decryptString(Buffer.from(enc, 'base64'));
    } catch {
      return '';
    }
  }
  const legacy = keyStore.get(KEY_PLAIN);
  return typeof legacy === 'string' ? legacy : '';
}

export function saveApiKey(raw: string): boolean {
  if (!keyStore) return false;
  const key = raw.trim();
  if (!key) {
    keyStore.delete(KEY_ENC);
    keyStore.delete(KEY_PLAIN);
    return true;
  }
  if (safeStorage.isEncryptionAvailable()) {
    try {
      keyStore.set(KEY_ENC, safeStorage.encryptString(key).toString('base64'));
      keyStore.delete(KEY_PLAIN);
      return true;
    } catch {
      // 加密不可用时降级（功能优先）
    }
  }
  keyStore.set(KEY_PLAIN, key);
  return true;
}

/** 只回传「是否已配置 + 尾号」，避免 Key 泄露到渲染进程 */
export function apiKeyStatus(): { configured: boolean; hint: string } {
  const key = readApiKey();
  if (!key) return { configured: false, hint: '' };
  return { configured: true, hint: key.length > 4 ? `****${key.slice(-4)}` : '****' };
}

// === 翻译缓存 ===
const CACHE_KEY = 'ai.translations';
const CACHE_LIMIT = 400;

type CacheMap = Record<string, string[]>;

function readCache(): CacheMap {
  const raw = keyStore?.get(CACHE_KEY);
  return raw && typeof raw === 'object' ? (raw as CacheMap) : {};
}

function cacheGet(key: string): string[] | null {
  const v = readCache()[key];
  return Array.isArray(v) ? v : null;
}

function cacheSet(key: string, value: string[]): void {
  let map = readCache();
  // 简单容量控制：超过上限直接清空（译文可再生，不做 LRU 复杂化）
  if (Object.keys(map).length >= CACHE_LIMIT) map = {};
  map[key] = value;
  keyStore?.set(CACHE_KEY, map);
}

// === API 调用 ===

class ApiError extends Error {
  constructor(message: string, readonly fatal: boolean) {
    super(message);
  }
}

async function requestOnce(apiKey: string, system: string, user: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    const res = await net.fetch(API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.2,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });

    if (res.status === 401) throw new ApiError('API Key 无效或已过期', true);
    if (res.status === 402) throw new ApiError('DeepSeek 账户余额不足', true);
    if (res.status === 429) throw new ApiError('请求过于频繁（429），请稍后重试', true);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new ApiError(`翻译请求失败：HTTP ${res.status} ${body.slice(0, 120)}`, false);
    }

    const json: any = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new ApiError('翻译返回格式异常', false);
    return content;
  } catch (err: any) {
    if (err instanceof ApiError) throw err;
    if (err?.name === 'AbortError') throw new ApiError('翻译请求超时', false);
    throw new ApiError(err?.message ?? '翻译请求失败', false);
  } finally {
    clearTimeout(timer);
  }
}

async function requestWithRetry(apiKey: string, system: string, user: string): Promise<string> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await requestOnce(apiKey, system, user);
    } catch (err: any) {
      lastError = err;
      if (err instanceof ApiError && err.fatal) throw err;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw new Error(lastError?.message ?? '翻译请求失败');
}

/**
 * 批量翻译字幕文本（保留原行号顺序）。
 * 空行不发送、原样返回空串；全部命中缓存时不发请求。
 */
export async function translateLines(
  lines: string[],
  target: TranslateTarget = 'zh',
): Promise<{ ok: true; lines: string[] } | { ok: false; error: string }> {
  const apiKey = readApiKey();
  if (!apiKey) return { ok: false, error: '请先在 设置 → 字幕翻译 里填写 DeepSeek API Key' };

  const src = lines.map((l) => l ?? '');
  if (src.every((l) => !l.trim())) return { ok: true, lines: src.map(() => '') };

  const wholeKey = translationCacheKey(src, target);
  const cached = cacheGet(wholeKey);
  if (cached && cached.length === src.length) return { ok: true, lines: cached };

  const out: string[] = new Array(src.length).fill('');
  const batches = chunkLyrics(src, TRANSLATE_BATCH_SIZE);
  const system = buildSystemPrompt(target);

  try {
    for (const batch of batches) {
      // 全空批次直接跳过（纯音乐段落）
      if (batch.lines.every((l) => !l.trim())) continue;

      const batchKey = translationCacheKey(batch.lines, target);
      const hit = cacheGet(batchKey);
      const translated = hit && hit.length === batch.lines.length
        ? hit
        : await (async () => {
            // 空行用空串占位一起发，保持行号绝对对齐
            const raw = await requestWithRetry(apiKey, system, buildUserPrompt(batch.lines));
            const parsed = parseTranslatedLines(raw, batch.lines);
            if (!isTranslationComplete(parsed, batch.lines)) {
              throw new ApiError('翻译结果行数不匹配，请重试', false);
            }
            cacheSet(batchKey, parsed);
            return parsed;
          })();

      for (let i = 0; i < translated.length; i += 1) out[batch.offset + i] = translated[i];
    }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? '翻译失败' };
  }

  cacheSet(wholeKey, out);
  return { ok: true, lines: out };
}

/** 连通性测试：发一句极短文本，验证 Key 与网络 */
export async function testApiKey(key?: string): Promise<{ ok: boolean; error?: string }> {
  const apiKey = (key ?? readApiKey()).trim();
  if (!apiKey) return { ok: false, error: '未填写 API Key' };
  try {
    await requestOnce(apiKey, '你是一个翻译函数，只输出 JSON 数组。', buildUserPrompt(['こんばんは']));
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? '测试失败' };
  }
}
