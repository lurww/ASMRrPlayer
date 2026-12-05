// 单个 JSON 文件的读写封装（替代 electron-store 的「一个文件装全部」）。
//
// 关键点：
// - 读：惰性加载；文件损坏时留档为 .corrupt-* 并当作空数据，避免整个应用起不来。
// - 写：默认合并 400ms 内的多次修改，tmp + rename 原子替换，失败只回调不抛异常
//   （%APPDATA% 只读的受限终端里不能因为写盘失败把主进程搞崩）。
import fs from 'node:fs';
import path from 'node:path';

export interface JsonFileOptions {
  /** 写盘节流（毫秒）；<= 0 表示立即写 */
  debounceMs?: number;
  onWriteError?: (err: unknown, filePath: string) => void;
  /** 每次成功落盘（含从失败中恢复）时回调 */
  onWriteOk?: (filePath: string) => void;
}

/** 安全读取一个 JSON 对象文件；不存在或损坏都返回 null（损坏时留档） */
export function readJsonObjectSafe(filePath: string): Record<string, unknown> | null {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* 落到下面统一留档 */
  }
  try {
    fs.renameSync(filePath, `${filePath}.corrupt-${Date.now()}`);
  } catch {
    /* 留档失败也不影响用空数据继续 */
  }
  return null;
}

export class JsonFile {
  private data: Record<string, unknown> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private writeErrorLogged = false;
  private readonly debounceMs: number;

  constructor(
    readonly filePath: string,
    private readonly opts: JsonFileOptions = {},
  ) {
    this.debounceMs = opts.debounceMs ?? 400;
  }

  private load(): Record<string, unknown> {
    if (this.data) return this.data;
    this.data = readJsonObjectSafe(this.filePath) ?? {};
    return this.data;
  }

  get<T>(key: string): T | undefined {
    return this.load()[key] as T | undefined;
  }

  keys(): string[] {
    return Object.keys(this.load());
  }

  set(key: string, value: unknown): void {
    this.load()[key] = value;
    this.schedule();
  }

  delete(key: string): boolean {
    const data = this.load();
    if (!(key in data)) return false;
    delete data[key];
    this.schedule();
    return true;
  }

  /** 丢弃内存副本，下次访问重新从磁盘读（导入备份后使用） */
  reload(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.dirty = false;
    this.data = null;
  }

  private schedule(): void {
    this.dirty = true;
    if (this.debounceMs <= 0) {
      this.flushSync();
      return;
    }
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flushSync();
    }, this.debounceMs);
    // 不因为一个待写定时器把进程吊住
    this.timer.unref?.();
  }

  flushSync(): boolean {
    if (!this.dirty || !this.data) return true;
    this.dirty = false;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmp, this.filePath);
      this.writeErrorLogged = false;
      this.opts.onWriteOk?.(this.filePath);
      return true;
    } catch (err) {
      this.dirty = true;
      if (!this.writeErrorLogged) {
        this.writeErrorLogged = true;
        this.opts.onWriteError?.(err, this.filePath);
      }
      return false;
    }
  }
}
