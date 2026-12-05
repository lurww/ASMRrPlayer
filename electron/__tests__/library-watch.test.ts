import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LibraryWatcher, shouldIgnoreLibraryEvent } from '../library-watch';

describe('shouldIgnoreLibraryEvent', () => {
  it.each([
    ['.git/config', true],
    ['album/.DS_Store', true],
    ['a.mp3.part', true],
    ['a.mp3.tmp', true],
    ['a.mp3.crdownload', true],
    ['', true],
  ])('%s → 忽略', (rel, expected) => {
    expect(shouldIgnoreLibraryEvent(rel)).toBe(expected);
  });

  it.each(['a.mp3', 'RJ123456/track01.flac', 'album/cover.jpg'])('%s → 不忽略', (rel) => {
    expect(shouldIgnoreLibraryEvent(rel)).toBe(false);
  });
});

describe('LibraryWatcher', () => {
  let dir = '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asmrrplayer-watch-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('sync 只保留需要的监听路径', () => {
    const watcher = new LibraryWatcher({ onEvent: () => {} });
    const a = path.join(dir, 'a');
    const b = path.join(dir, 'b');
    fs.mkdirSync(a);
    fs.mkdirSync(b);

    watcher.sync([a, b]);
    expect(watcher.roots.sort()).toEqual([a, b].sort());

    watcher.sync([b]);
    expect(watcher.roots).toEqual([b]);

    watcher.sync([]);
    expect(watcher.roots).toEqual([]);
    watcher.close();
  });

  it('不存在的路径不会建立监听并回调错误', () => {
    const errors: string[] = [];
    const watcher = new LibraryWatcher({
      onEvent: () => {},
      onError: (_err, root) => errors.push(root),
    });
    watcher.sync([path.join(dir, 'missing')]);
    expect(watcher.roots).toEqual([]);
    expect(errors).toHaveLength(1);
    watcher.close();
  });

  it('文件变化会触发事件（包含相对路径）', async () => {
    const events: Array<{ root: string; rel: string }> = [];
    const watcher = new LibraryWatcher({
      onEvent: (root, rel) => events.push({ root, rel }),
    });
    watcher.sync([dir]);

    const done = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('未收到文件监听事件')), 5000);
      const check = setInterval(() => {
        if (events.some((e) => e.rel.includes('new-track.mp3'))) {
          clearInterval(check);
          clearTimeout(timer);
          resolve();
        }
      }, 50);
      check.unref?.();
    });

    fs.writeFileSync(path.join(dir, 'new-track.mp3'), 'x');
    await done;

    expect(events[0].root).toBe(dir);
    expect(events.some((e) => e.rel.includes('new-track.mp3'))).toBe(true);
    watcher.close();
  });
});
