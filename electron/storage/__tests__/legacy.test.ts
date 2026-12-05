import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Track } from '../../../shared/types';
import { KvStore } from '../kv';
import { LibraryDb } from '../library-db';
import { migrateLegacyStore } from '../legacy';

let dir = '';
let legacyPath = '';
let kv: KvStore;
let db: LibraryDb;

function makeTrack(id: number, over: Partial<Track> = {}): Track {
  return {
    id,
    path: `C:/music/${id}.mp3`,
    fileName: `${id}.mp3`,
    title: `track-${id}`,
    duration: 60,
    size: 1024,
    format: 'mp3',
    playCount: 0,
    addedAt: 1,
    playbackPosition: 0,
    ...over,
  };
}

function writeLegacy(data: Record<string, unknown>): void {
  fs.writeFileSync(legacyPath, JSON.stringify(data), 'utf8');
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asmrrplayer-legacy-'));
  legacyPath = path.join(dir, 'eara-data.json');
  kv = new KvStore(path.join(dir, 'data'), { debounceMs: 0 });
  db = new LibraryDb(path.join(dir, 'data', 'library.db'));
  db.open();
});

afterEach(() => {
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('旧版单文件 → 拆分存储迁移', () => {
  it('曲库进 SQLite，配置按域拆分，旧文件改名留档', () => {
    writeLegacy({
      tracks: [makeTrack(1), makeTrack(2)],
      scanPaths: ['C:/music'],
      downloads: [{ id: 'dl-1' }],
      settings: { volume: 0.4 },
      playHistory: [{ id: 1 }],
      asmrOne: { authEnc: 'cipher' },
      'asmrOne.authEnc': 'cipher',
    });

    const result = migrateLegacyStore(legacyPath, kv, db);

    expect(result.ok).toBe(true);
    expect(result.tracks).toBe(2);
    expect(db.loadAll().tracks.map((t) => t.id)).toEqual([1, 2]);
    expect(db.loadAll().scanPaths).toEqual(['C:/music']);
    expect(db.readDownloads()).toEqual([{ id: 'dl-1' }]);
    expect(kv.get('settings')).toEqual({ volume: 0.4 });
    expect(kv.get('playHistory')).toEqual([{ id: 1 }]);
    expect(kv.get('asmrOne.authEnc')).toBe('cipher');

    expect(fs.existsSync(legacyPath)).toBe(false);
    expect(fs.readdirSync(dir).some((n) => n.startsWith('eara-data.json.migrated-'))).toBe(true);
  });

  it('第二次调用没有旧文件时返回 ok=false', () => {
    writeLegacy({ settings: { a: 1 } });
    expect(migrateLegacyStore(legacyPath, kv, db).ok).toBe(true);
    expect(migrateLegacyStore(legacyPath, kv, db).ok).toBe(false);
  });

  it('目标已有数据时不覆盖（正常升级只会写空库）', () => {
    kv.set('settings', { volume: 0.9 });
    db.replaceTracks([makeTrack(9)]);
    writeLegacy({ tracks: [makeTrack(1)], settings: { volume: 0.1 } });

    migrateLegacyStore(legacyPath, kv, db);

    expect(kv.get('settings')).toEqual({ volume: 0.9 });
    expect(db.loadAll().tracks.map((t) => t.id)).toEqual([9]);
  });

  it('overwrite 模式用于导入旧格式备份：覆盖现有数据且不改名', () => {
    kv.set('settings', { volume: 0.9 });
    db.replaceTracks([makeTrack(9)]);
    db.setScanPaths(['D:/old']);
    writeLegacy({ tracks: [makeTrack(1)], scanPaths: ['C:/new'], settings: { volume: 0.1 } });

    migrateLegacyStore(legacyPath, kv, db, { overwrite: true });

    expect(kv.get('settings')).toEqual({ volume: 0.1 });
    expect(db.loadAll().tracks.map((t) => t.id)).toEqual([1]);
    expect(db.loadAll().scanPaths).toEqual(['C:/new']);
    expect(fs.existsSync(legacyPath)).toBe(true);
  });

  it('曲库写失败时保留旧文件，下次启动可重试', () => {
    writeLegacy({ tracks: [makeTrack(1)], settings: { a: 1 } });
    const blocker = path.join(dir, 'blocker');
    fs.writeFileSync(blocker, 'x', 'utf8');
    const brokenDb = new LibraryDb(path.join(blocker, 'sub', 'library.db'));
    expect(brokenDb.open()).toBe(false);

    const result = migrateLegacyStore(legacyPath, kv, brokenDb);

    expect(result.ok).toBe(true);
    expect(result.tracks).toBe(0);
    // 关键：旧文件还在，配置也已迁移
    expect(fs.existsSync(legacyPath)).toBe(true);
    expect(kv.get('settings')).toEqual({ a: 1 });
  });

  it('跳过 id / path 不合法的曲目行', () => {
    writeLegacy({ tracks: [{ nope: true }, makeTrack(1), { id: 2 }] });
    const result = migrateLegacyStore(legacyPath, kv, db);
    expect(result.tracks).toBe(1);
    expect(db.loadAll().tracks.map((t) => t.id)).toEqual([1]);
  });
});
