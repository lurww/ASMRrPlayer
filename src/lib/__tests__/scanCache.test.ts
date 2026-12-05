import { describe, it, expect } from 'vitest';
import { isScanCacheHit, canReuseScanEntry, type ScanCacheEntry } from '@shared/scanCache';
import type { Track } from '@shared/types';

const track = (patch: Partial<Track> = {}): Track => ({
  id: 1,
  path: 'C:/music/01.mp3',
  fileName: '01.mp3',
  title: '作品名',
  duration: 60,
  size: 1000,
  format: 'mp3',
  playCount: 0,
  addedAt: 1,
  playbackPosition: 0,
  ...patch,
});

const entry = (patch: Partial<ScanCacheEntry> = {}): ScanCacheEntry => ({
  mtimeMs: 100,
  size: 1000,
  track: track(),
  ...patch,
});

describe('isScanCacheHit', () => {
  it('mtime 与 size 都相同才算命中', () => {
    expect(isScanCacheHit(entry(), { mtimeMs: 100, size: 1000 })).toBe(true);
    expect(isScanCacheHit(entry(), { mtimeMs: 101, size: 1000 })).toBe(false);
    expect(isScanCacheHit(entry(), { mtimeMs: 100, size: 1001 })).toBe(false);
  });

  it('没有缓存记录时不命中', () => {
    expect(isScanCacheHit(undefined, { mtimeMs: 100, size: 1000 })).toBe(false);
    expect(isScanCacheHit(null, { mtimeMs: 100, size: 1000 })).toBe(false);
  });
});

describe('canReuseScanEntry', () => {
  it('无封面时命中即可复用', () => {
    expect(canReuseScanEntry(entry(), { mtimeMs: 100, size: 1000 }, () => false)).toBe(true);
  });

  it('有封面且封面文件存在时复用', () => {
    const e = entry({ track: track({ coverPath: 'C:/covers/a.jpg' }) });
    expect(canReuseScanEntry(e, { mtimeMs: 100, size: 1000 }, () => true)).toBe(true);
  });

  it('封面被外部删除时重新解析', () => {
    const e = entry({ track: track({ coverPath: 'C:/covers/a.jpg' }) });
    expect(canReuseScanEntry(e, { mtimeMs: 100, size: 1000 }, () => false)).toBe(false);
  });

  it('文件已变化时即使封面存在也重新解析', () => {
    const e = entry({ track: track({ coverPath: 'C:/covers/a.jpg' }) });
    expect(canReuseScanEntry(e, { mtimeMs: 101, size: 1000 }, () => true)).toBe(false);
  });
});
