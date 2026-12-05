// 旧版单文件存储（eara-data.json）→ 新的拆分存储 + SQLite 曲库。
//
// 老版本把曲库、设置、历史、凭据全塞在一个 JSON 里。升级后第一次启动跑一次迁移：
//   1. tracks / scanPaths / downloads 写进 data/library.db
//   2. 其它键按域路由写进 data/*.json
//   3. 旧文件重命名为 eara-data.json.migrated-<时间戳>
//
// 旧文件保留不删：万一需要回退旧版，或者迁移中途出问题，数据都还在。
import fs from 'node:fs';
import type { Track, DownloadTask } from '../../shared/types.js';
import { readJsonObjectSafe } from './json-file';
import type { KvStore } from './kv';
import type { LibraryDb } from './library-db';

const LIBRARY_KEYS = new Set(['tracks', 'scanPaths', 'downloads']);

export interface LegacyMigrationOptions {
  /** 导入备份时为 true：覆盖现有数据，且不重命名源文件 */
  overwrite?: boolean;
}

export interface LegacyMigrationResult {
  ok: boolean;
  keys: number;
  tracks: number;
}

function isTrack(value: unknown): value is Track {
  const t = value as Track | null;
  return !!t && typeof t === 'object' && typeof t.id === 'number' && typeof t.path === 'string';
}

export function migrateLegacyStore(
  legacyPath: string,
  kv: KvStore,
  db: LibraryDb | null,
  opts: LegacyMigrationOptions = {},
): LegacyMigrationResult {
  const data = readJsonObjectSafe(legacyPath);
  if (!data) return { ok: false, keys: 0, tracks: 0 };

  let keys = 0;
  for (const [key, value] of Object.entries(data)) {
    if (LIBRARY_KEYS.has(key)) continue;
    if (!opts.overwrite && kv.get(key) !== undefined) continue;
    kv.set(key, value);
    keys++;
  }

  let trackCount = 0;
  let libraryOk = true;
  if (db) {
    const legacyTracks = Array.isArray(data.tracks) ? data.tracks.filter(isTrack) : [];
    const shouldWriteTracks = opts.overwrite || db.trackCount() === 0;
    if (shouldWriteTracks && legacyTracks.length > 0) {
      if (db.replaceTracks(legacyTracks)) {
        trackCount = legacyTracks.length;
      } else {
        libraryOk = false;
      }
    }

    if (opts.overwrite || db.readScanPaths().length === 0) {
      if (Array.isArray(data.scanPaths) && !db.setScanPaths(data.scanPaths.filter((p): p is string => typeof p === 'string'))) {
        libraryOk = false;
      }
    }
    if (opts.overwrite || db.readDownloads().length === 0) {
      if (Array.isArray(data.downloads) && !db.setDownloads(data.downloads as DownloadTask[])) {
        libraryOk = false;
      }
    }
  }

  kv.flushSync();
  // 曲库写失败时不要把旧文件改名：保留原文件，下次启动重试，避免「迁移失败 + 原数据被藏起来」
  if (!opts.overwrite && libraryOk) {
    try {
      fs.renameSync(legacyPath, `${legacyPath}.migrated-${Date.now()}`);
    } catch {
      /* 改名失败保留原文件，下次启动会再迁移一次（幂等） */
    }
  }
  return { ok: true, keys, tracks: trackCount };
}
