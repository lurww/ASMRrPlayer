import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Track, DownloadTask } from '../../../shared/types';
import { LibraryDb } from '../library-db';

let dir = '';
let dbFile = '';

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

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asmrrplayer-db-'));
  dbFile = path.join(dir, 'library.db');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('LibraryDb', () => {
  it('建库后为空，替换后可按原样读回', () => {
    const db = new LibraryDb(dbFile);
    expect(db.open()).toBe(true);
    expect(db.trackCount()).toBe(0);

    const tracks = [
      makeTrack(1, { artist: '声优', album: '社团', coverPath: 'C:/covers/1.jpg', favorite: true }),
      makeTrack(2, { sourceId: 'RJ123456' }),
    ];
    expect(db.replaceTracks(tracks)).toBe(true);
    expect(db.trackCount()).toBe(2);
    expect(db.loadAll().tracks).toEqual(tracks);
    db.close();
  });

  it('增量 upsert 只更新目标行', () => {
    const db = new LibraryDb(dbFile);
    db.open();
    db.replaceTracks([makeTrack(1), makeTrack(2)]);

    db.upsertTracks([makeTrack(1, { playbackPosition: 42, playCount: 1 })]);
    const tracks = db.loadAll().tracks;
    expect(tracks.find((t) => t.id === 1)?.playbackPosition).toBe(42);
    expect(tracks.find((t) => t.id === 1)?.playCount).toBe(1);
    expect(tracks.find((t) => t.id === 2)?.playbackPosition).toBe(0);
    expect(tracks).toHaveLength(2);

    db.upsertTracks([makeTrack(3)]);
    expect(db.trackCount()).toBe(3);
    db.close();
  });

  it('扫描路径与下载任务写入 meta 并持久化', () => {
    const db = new LibraryDb(dbFile);
    db.open();
    const downloads = [{ id: 'a', state: 'completed' }] as unknown as DownloadTask[];
    db.setScanPaths(['C:/music', 'D:/asmr']);
    db.setDownloads(downloads);
    db.close();

    const reopened = new LibraryDb(dbFile);
    reopened.open();
    expect(reopened.loadAll().scanPaths).toEqual(['C:/music', 'D:/asmr']);
    expect(reopened.readDownloads()).toEqual(downloads);
    reopened.close();
  });

  it('关库再开会话保留全部曲目', () => {
    const first = new LibraryDb(dbFile);
    first.open();
    first.replaceTracks([makeTrack(1), makeTrack(2), makeTrack(3)]);
    first.close();

    const second = new LibraryDb(dbFile);
    second.open();
    expect(second.loadAll().tracks.map((t) => t.id)).toEqual([1, 2, 3]);
    second.close();
  });

  it('数据库不可用时返回安全默认值并上报错误', () => {
    const blocker = path.join(dir, 'blocker');
    fs.writeFileSync(blocker, 'x', 'utf8');
    const errors: string[] = [];
    const db = new LibraryDb(path.join(blocker, 'sub', 'library.db'), {
      onError: (_err, action) => errors.push(action),
    });

    expect(db.open()).toBe(false);
    expect(db.isOpen).toBe(false);
    expect(db.loadAll()).toEqual({ tracks: [], scanPaths: [], downloads: [] });
    expect(db.replaceTracks([makeTrack(1)])).toBe(false);
    expect(errors).toContain('open');
  });
});
