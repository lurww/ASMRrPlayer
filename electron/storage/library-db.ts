// 曲库 SQLite 存储（node-sqlite3-wasm：纯 WASM，无需原生编译 / 无需 electron-rebuild）。
//
// 为什么用 SQLite：以前曲库整体存在 eara-data.json 的 "tracks" 键里，
// 播放位置这种单条更新会让主进程 JSON.stringify 整个曲库再原子写盘。
// 现在曲目一行一条：更新播放位置只 UPDATE 一行，新增曲目只 INSERT 新行。
//
// 表结构刻意保持简单：id / path / 几个用于排查与索引的列 + 原始 JSON。
// 原始 JSON 是唯一数据源，避免 Track 加字段时还要改表结构。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { Track, DownloadTask } from '../../shared/types.js';

type SqliteModule = typeof import('node-sqlite3-wasm');
type SqliteDatabase = InstanceType<SqliteModule['Database']>;

const nodeRequire = createRequire(import.meta.url);
let ctor: SqliteModule['Database'] | null = null;

function sqliteCtor(): SqliteModule['Database'] {
  if (!ctor) {
    const mod = nodeRequire('node-sqlite3-wasm') as SqliteModule;
    ctor = mod.Database;
  }
  return ctor;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tracks (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  album TEXT,
  artist TEXT,
  title TEXT,
  source_id TEXT,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tracks_album ON tracks(album);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const INSERT_TRACK = `INSERT INTO tracks(id, path, album, artist, title, source_id, data)
VALUES(?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET
  path = excluded.path,
  album = excluded.album,
  artist = excluded.artist,
  title = excluded.title,
  source_id = excluded.source_id,
  data = excluded.data`;

export interface LibrarySnapshot {
  tracks: Track[];
  scanPaths: string[];
  downloads: DownloadTask[];
}

export interface LibraryDbOptions {
  onError?: (err: unknown, action: string) => void;
}

export class LibraryDb {
  private db: SqliteDatabase | null = null;

  constructor(readonly filePath: string, private readonly opts: LibraryDbOptions = {}) {}

  get isOpen(): boolean {
    return !!this.db;
  }

  /** 打开数据库并建表；失败返回 false（调用方回退到纯内存模式） */
  open(): boolean {
    if (this.db) return true;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const Database = sqliteCtor();
      this.db = new Database(this.filePath);
      this.db.exec(SCHEMA);
      return true;
    } catch (err) {
      this.db = null;
      this.opts.onError?.(err, 'open');
      return false;
    }
  }

  private withDb<T>(action: string, fn: (db: SqliteDatabase) => T, fallback: T): T {
    const db = this.db;
    if (!db) return fallback;
    try {
      return fn(db);
    } catch (err) {
      this.opts.onError?.(err, action);
      return fallback;
    }
  }

  private getMeta(db: SqliteDatabase, key: string): string | null {
    const row = db.get('SELECT value FROM meta WHERE key = ?', [key]);
    return row ? String(row.value) : null;
  }

  private setMeta(db: SqliteDatabase, key: string, value: string): void {
    db.run('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
      key,
      value,
    ]);
  }

  private readMetaArray<T>(db: SqliteDatabase, key: string): T[] {
    const raw = this.getMeta(db, key);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  trackCount(): number {
    return this.withDb(
      'trackCount',
      (db) => {
        const row = db.get('SELECT COUNT(*) AS n FROM tracks');
        return row ? Number(row.n) : 0;
      },
      0,
    );
  }

  /** 只读取下载任务（下载页高频调用，不需要整库） */
  readDownloads(): DownloadTask[] {
    return this.withDb('readDownloads', (db) => this.readMetaArray<DownloadTask>(db, 'downloads'), []);
  }

  readScanPaths(): string[] {
    return this.withDb('readScanPaths', (db) => this.readMetaArray<string>(db, 'scanPaths'), []);
  }

  loadAll(): LibrarySnapshot {
    return this.withDb(
      'load',
      (db) => {
        const rows = db.all('SELECT data FROM tracks ORDER BY id');
        const tracks: Track[] = [];
        for (const row of rows) {
          try {
            const t = JSON.parse(String(row.data)) as Track;
            if (t && typeof t.path === 'string') tracks.push(t);
          } catch {
            /* 单行损坏不影响其它曲目 */
          }
        }
        return {
          tracks,
          scanPaths: this.readMetaArray<string>(db, 'scanPaths'),
          downloads: this.readMetaArray<DownloadTask>(db, 'downloads'),
        };
      },
      { tracks: [], scanPaths: [], downloads: [] },
    );
  }

  /** 全量重写曲库（扫描、刷新、删除扫描路径这类结构性变更） */
  replaceTracks(tracks: Track[]): boolean {
    return this.withDb(
      'replaceTracks',
      (db) => {
        db.exec('BEGIN');
        try {
          db.run('DELETE FROM tracks');
          const stmt = db.prepare(
            'INSERT INTO tracks(id, path, album, artist, title, source_id, data) VALUES(?, ?, ?, ?, ?, ?, ?)',
          );
          try {
            for (const t of tracks) {
              stmt.run([
                t.id,
                t.path,
                t.album ?? null,
                t.artist ?? null,
                t.title ?? null,
                t.sourceId ?? null,
                JSON.stringify(t),
              ]);
            }
          } finally {
            stmt.finalize();
          }
          db.exec('COMMIT');
          return true;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      },
      false,
    );
  }

  /** 增量写入（播放位置 / 收藏 / 元数据补齐） */
  upsertTracks(tracks: Track[]): boolean {
    if (tracks.length === 0) return true;
    return this.withDb(
      'upsertTracks',
      (db) => {
        db.exec('BEGIN');
        try {
          const stmt = db.prepare(INSERT_TRACK);
          try {
            for (const t of tracks) {
              stmt.run([
                t.id,
                t.path,
                t.album ?? null,
                t.artist ?? null,
                t.title ?? null,
                t.sourceId ?? null,
                JSON.stringify(t),
              ]);
            }
          } finally {
            stmt.finalize();
          }
          db.exec('COMMIT');
          return true;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      },
      false,
    );
  }

  setScanPaths(paths: string[]): boolean {
    return this.withDb(
      'setScanPaths',
      (db) => {
        this.setMeta(db, 'scanPaths', JSON.stringify(paths));
        return true;
      },
      false,
    );
  }

  setDownloads(tasks: DownloadTask[]): boolean {
    return this.withDb(
      'setDownloads',
      (db) => {
        this.setMeta(db, 'downloads', JSON.stringify(tasks));
        return true;
      },
      false,
    );
  }

  close(): void {
    if (!this.db) return;
    try {
      this.db.close();
    } catch {
      /* 关闭失败不阻塞退出 */
    }
    this.db = null;
  }
}
