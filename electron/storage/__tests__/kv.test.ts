import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KvStore, kvDomainFor } from '../kv';

let dir = '';

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asmrrplayer-kv-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('kvDomainFor', () => {
  it.each([
    ['settings', 'settings'],
    ['theme', 'settings'],
    ['windowState', 'settings'],
    ['overlay.bounds', 'settings'],
    ['overlay.fontSize', 'settings'],
    ['asmrOne.endpoint', 'settings'],
    ['player.lyricOffsets', 'state'],
    ['player.playSegments', 'state'],
    ['playHistory', 'state'],
    ['historyArchive', 'state'],
    ['playlists', 'state'],
    ['favoriteAlbums', 'state'],
    ['lastPlayback', 'state'],
    ['myReviews', 'cache'],
    ['myReviewsMeta', 'cache'],
    ['asmrOne.reviewCacheKeys', 'cache'],
    ['asmrOne.reviewCache.user.all', 'cache'],
    ['media.corsHosts', 'cache'],
    ['ai.translations', 'cache'],
    ['asmrOne.authEnc', 'secure'],
    ['ai.deepseekKeyEnc', 'secure'],
    ['update.githubTokenEnc', 'secure'],
  ])('%s → %s', (key, domain) => {
    expect(kvDomainFor(key)).toBe(domain);
  });

  it('未登记的键默认落到 settings（小文件）', () => {
    expect(kvDomainFor('someFutureFlag')).toBe('settings');
  });
});

describe('KvStore', () => {
  it('按域写入不同文件，互不影响', () => {
    const kv = new KvStore(dir, { debounceMs: 0 });
    kv.set('settings', { volume: 0.5 });
    kv.set('playHistory', [{ id: 1 }]);
    kv.set('asmrOne.authEnc', 'cipher');
    kv.flushSync();

    expect(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))).toEqual({
      settings: { volume: 0.5 },
    });
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))).toEqual({
      playHistory: [{ id: 1 }],
    });
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'secure.json'), 'utf8'))).toEqual({
      'asmrOne.authEnc': 'cipher',
    });
    expect(fs.existsSync(path.join(dir, 'cache.json'))).toBe(false);
  });

  it('重启后能读回写入的值', () => {
    const kv = new KvStore(dir, { debounceMs: 0 });
    kv.set('playlists', [{ id: 7, name: '睡前' }]);
    kv.flushSync();

    const reopened = new KvStore(dir);
    expect(reopened.get('playlists')).toEqual([{ id: 7, name: '睡前' }]);
  });

  it('删除键后写回磁盘时不再出现', () => {
    const kv = new KvStore(dir, { debounceMs: 0 });
    kv.set('theme', 'dark');
    kv.set('theme2', 'light');
    expect(kv.delete('theme')).toBe(true);
    expect(kv.delete('theme')).toBe(false);

    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
    expect(saved).toEqual({ theme2: 'light' });
  });

  it('reloadAll 丢弃内存副本（导入备份后使用）', () => {
    const kv = new KvStore(dir, { debounceMs: 0 });
    kv.set('settings', { a: 1 });
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ settings: { a: 2 } }), 'utf8');

    expect(kv.get('settings')).toEqual({ a: 1 });
    kv.reloadAll();
    expect(kv.get('settings')).toEqual({ a: 2 });
  });

  it('写盘失败通过回调上报域名', () => {
    const file = path.join(dir, 'blocker');
    fs.writeFileSync(file, 'x', 'utf8');
    const errors: string[] = [];
    // rootDir 是文件 → 目录创建失败
    const kv = new KvStore(file, { debounceMs: 0, onWriteError: (_e, domain) => errors.push(domain) });
    kv.set('settings', { a: 1 });
    expect(errors).toEqual(['settings']);
  });
});
