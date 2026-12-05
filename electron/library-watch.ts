// 本地库目录监听：用 fs.watch(recursive) 监听扫描路径，文件增删改后通知主进程增量刷新。
//
// 只负责「收到事件 → 回调」；合并 / 防抖 / 扫描由 main.ts 处理。
// Windows 原生支持 recursive watch（ReadDirectoryChangesW），这也是本应用唯一的目标平台。
import fs from 'node:fs';

export interface LibraryWatcherOptions {
  /** root = 被监听的扫描路径；relPath = 相对 root 的路径（可能为空） */
  onEvent: (root: string, relPath: string) => void;
  onError?: (err: unknown, root: string) => void;
}

/** 这些变化不需要触发重新扫描：隐藏文件、写盘中的临时文件、下载中的 .part */
export function shouldIgnoreLibraryEvent(relPath: string): boolean {
  if (!relPath) return true;
  const parts = relPath.split(/[\\/]/);
  if (parts.some((p) => p.startsWith('.'))) return true;
  const lower = parts[parts.length - 1].toLowerCase();
  return lower.endsWith('.part') || lower.endsWith('.tmp') || lower.endsWith('.crdownload');
}

export class LibraryWatcher {
  private readonly watchers = new Map<string, fs.FSWatcher>();

  constructor(private readonly opts: LibraryWatcherOptions) {}

  get roots(): string[] {
    return [...this.watchers.keys()];
  }

  /** 差量同步监听路径：新增的挂上 watcher，移除的关掉 */
  sync(roots: string[]): void {
    const wanted = new Set(roots.filter(Boolean));
    for (const [root, watcher] of this.watchers) {
      if (wanted.has(root)) continue;
      try {
        watcher.close();
      } catch {
        /* 关闭失败不影响其它路径 */
      }
      this.watchers.delete(root);
    }
    for (const root of wanted) {
      if (this.watchers.has(root)) continue;
      this.watchRoot(root);
    }
  }

  private watchRoot(root: string): void {
    if (!fs.existsSync(root)) {
      this.opts.onError?.(new Error('目录不存在'), root);
      return;
    }
    try {
      const watcher = fs.watch(root, { recursive: true, persistent: false }, (_event, filename) => {
        this.opts.onEvent(root, filename ? String(filename) : '');
      });
      watcher.on('error', (err) => {
        try {
          watcher.close();
        } catch {
          /* ignore */
        }
        this.watchers.delete(root);
        this.opts.onError?.(err, root);
      });
      this.watchers.set(root, watcher);
    } catch (err) {
      this.opts.onError?.(err, root);
    }
  }

  close(): void {
    for (const watcher of this.watchers.values()) {
      try {
        watcher.close();
      } catch {
        /* ignore */
      }
    }
    this.watchers.clear();
  }
}
