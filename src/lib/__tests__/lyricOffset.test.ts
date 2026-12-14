import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Track } from '@shared/types';

/** 只需要 trackKeyOf 用到的字段 */
function track(overrides: Partial<Track>): Track {
  return { id: -1, path: 'https://x/a.mp3', ...overrides } as Track;
}

beforeEach(() => {
  // 模块内的「只读一次」缓存随模块重置，才能模拟一次新的启动
  vi.resetModules();
  vi.mocked(window.electronAPI!.store.get).mockReset();
});

describe('lyricOffset · 启动时读盘', () => {
  it('读取持久化的字幕偏移，并按曲目取回', async () => {
    vi.mocked(window.electronAPI!.store.get).mockResolvedValue({
      '42|a.mp3': 1.5,
      '-1|b.mp3': -0.5,
    } as never);

    const mod = await import('../lyricOffset');
    await mod.loadLyricOffsetsOnce();

    expect(mod.offsetForTrack(track({ sourceWorkId: 42, fileName: 'a.mp3' }))).toBe(1.5);
    expect(mod.offsetForTrack(track({ id: -1, fileName: 'b.mp3' }))).toBe(-0.5);
    // 没记录过的曲目回落到 0
    expect(mod.offsetForTrack(track({ fileName: 'c.mp3' }))).toBe(0);
  });

  it('重复调用只读一次盘（重启后浮层与面板共用同一份内存）', async () => {
    vi.mocked(window.electronAPI!.store.get).mockResolvedValue({ '42|a.mp3': 2 } as never);

    const mod = await import('../lyricOffset');
    await mod.loadLyricOffsetsOnce();
    await mod.loadLyricOffsetsOnce();

    expect(window.electronAPI!.store.get).toHaveBeenCalledTimes(1);
  });

  it('读盘失败时按无偏移处理，不抛错', async () => {
    vi.mocked(window.electronAPI!.store.get).mockRejectedValue(new Error('io error'));

    const mod = await import('../lyricOffset');
    await expect(mod.loadLyricOffsetsOnce()).resolves.toBeUndefined();
    expect(mod.offsetForTrack(track({ sourceWorkId: 42, fileName: 'a.mp3' }))).toBe(0);
  });
});
