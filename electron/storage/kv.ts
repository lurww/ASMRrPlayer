// 配置按域拆分到多个 JSON 文件：
//   data/settings.json  设置 / 窗口状态 / 悬浮窗 / 歌词偏移等（小而常写）
//   data/state.json     播放历史 / 歌单 / 切片 / 上次播放（中）
//   data/cache.json     评价缓存 / 翻译缓存 / CORS 探测结果（可重建）
//   data/secure.json    登录凭据 / API Key / GitHub Token（加密后的字符串）
//
// 曲库（tracks / scanPaths / downloads）在 SQLite 里，见 library-db.ts。
//
// 拆分的目的：以前所有东西都在 eara-data.json，曲库 20MB 时改一个音量开关
// 也要 JSON.stringify 全库再写盘。现在写设置不会碰曲库，写曲库也不会碰设置。
import path from 'node:path';
import { JsonFile } from './json-file';

export type KvDomain = 'settings' | 'state' | 'cache' | 'secure';

/** 加密落盘的敏感键（值本身已是 safeStorage 加密后的 base64） */
const SECURE_KEYS = new Set([
  'asmrOne.auth',
  'asmrOne.authEnc',
  'ai.deepseekKey',
  'ai.deepseekKeyEnc',
  'update.githubToken',
  'update.githubTokenEnc',
]);

/** 可重建的缓存键 */
const CACHE_KEYS = new Set(['ai.translations', 'myReviews', 'myReviewsMeta', 'media.corsHosts']);

/** 播放状态 / 历史类数据 */
const STATE_KEYS = new Set(['playHistory', 'historyArchive', 'playlists', 'favoriteAlbums', 'lastPlayback']);

/**
 * 键 → 文件路由。未登记的键默认进 settings.json，
 * 这样以后新增键即使忘了登记也只会落到小文件里，不会再出现「改一个开关写 20MB」。
 */
export function kvDomainFor(key: string): KvDomain {
  if (SECURE_KEYS.has(key)) return 'secure';
  if (CACHE_KEYS.has(key) || key.startsWith('asmrOne.review')) return 'cache';
  if (STATE_KEYS.has(key) || key.startsWith('player.')) return 'state';
  return 'settings';
}

const DOMAIN_FILE: Record<KvDomain, string> = {
  settings: 'settings.json',
  state: 'state.json',
  cache: 'cache.json',
  secure: 'secure.json',
};

export interface KvStoreOptions {
  debounceMs?: number;
  onWriteError?: (err: unknown, domain: KvDomain, filePath: string) => void;
  onWriteOk?: (domain: KvDomain, filePath: string) => void;
}

export class KvStore {
  private readonly files = new Map<KvDomain, JsonFile>();

  constructor(readonly rootDir: string, private readonly opts: KvStoreOptions = {}) {}

  domainFilePath(domain: KvDomain): string {
    return path.join(this.rootDir, DOMAIN_FILE[domain]);
  }

  private file(domain: KvDomain): JsonFile {
    let f = this.files.get(domain);
    if (!f) {
      f = new JsonFile(this.domainFilePath(domain), {
        debounceMs: this.opts.debounceMs,
        onWriteError: (err, filePath) => this.opts.onWriteError?.(err, domain, filePath),
        onWriteOk: (filePath) => this.opts.onWriteOk?.(domain, filePath),
      });
      this.files.set(domain, f);
    }
    return f;
  }

  get<T>(key: string): T | undefined {
    return this.file(kvDomainFor(key)).get<T>(key);
  }

  set(key: string, value: unknown): boolean {
    this.file(kvDomainFor(key)).set(key, value);
    return true;
  }

  delete(key: string): boolean {
    return this.file(kvDomainFor(key)).delete(key);
  }

  /** 退出 / 导出备份前强制落盘 */
  flushSync(): void {
    for (const f of this.files.values()) f.flushSync();
  }

  /** 导入备份后丢弃内存副本，避免旧值覆盖刚恢复的文件 */
  reloadAll(): void {
    for (const f of this.files.values()) f.reload();
  }
}
