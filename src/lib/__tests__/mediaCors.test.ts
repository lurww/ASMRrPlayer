import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  canRouteOnlineMedia,
  isProbeableMediaUrl,
  mediaHostOf,
  resetOnlineMediaProbeCache,
} from '../mediaCors';

const probeCors = () => window.electronAPI.media.probeCors;

beforeEach(() => {
  resetOnlineMediaProbeCache();
  vi.mocked(probeCors()).mockReset().mockResolvedValue(true);
  vi.mocked(window.electronAPI.store.get).mockReset().mockResolvedValue(undefined);
  vi.mocked(window.electronAPI.store.set).mockReset().mockResolvedValue(true);
});

describe('在线音频 URL 分类', () => {
  it('只有 http(s) 直链需要探测', () => {
    expect(isProbeableMediaUrl('https://raw.example.com/a.mp3')).toBe(true);
    expect(isProbeableMediaUrl('http://example.com/a.mp3')).toBe(true);
    expect(isProbeableMediaUrl('blob:file:///abc')).toBe(false);
    expect(isProbeableMediaUrl('local-media://abc')).toBe(false);
    expect(isProbeableMediaUrl('not-a-url')).toBe(false);
  });

  it('提取 host（含端口）', () => {
    expect(mediaHostOf('https://raw.example.com:8443/a.mp3?x=1')).toBe('raw.example.com:8443');
    expect(mediaHostOf('bad')).toBeNull();
  });
});

describe('canRouteOnlineMedia', () => {
  it('探测通过时允许接图', async () => {
    await expect(canRouteOnlineMedia('https://raw.example.com/a.mp3')).resolves.toBe(true);
    expect(probeCors()).toHaveBeenCalledTimes(1);
  });

  it('探测不通过时保持直出', async () => {
    vi.mocked(probeCors()).mockResolvedValue(false);
    await expect(canRouteOnlineMedia('https://no-cors.example.com/a.mp3')).resolves.toBe(false);
  });

  it('同一 host 只探测一次（不同曲目复用结果）', async () => {
    await canRouteOnlineMedia('https://raw.example.com/a.mp3');
    await canRouteOnlineMedia('https://raw.example.com/b.mp3');

    expect(probeCors()).toHaveBeenCalledTimes(1);
  });

  it('不同 host 分别探测', async () => {
    await canRouteOnlineMedia('https://a.example.com/a.mp3');
    await canRouteOnlineMedia('https://b.example.com/a.mp3');

    expect(probeCors()).toHaveBeenCalledTimes(2);
  });

  it('探测抛错按不支持处理', async () => {
    vi.mocked(probeCors()).mockRejectedValue(new Error('ipc failed'));
    await expect(canRouteOnlineMedia('https://err.example.com/a.mp3')).resolves.toBe(false);
  });

  it('非 http(s) 不调用探测', async () => {
    await expect(canRouteOnlineMedia('blob:file:///abc')).resolves.toBe(false);
    expect(probeCors()).not.toHaveBeenCalled();
  });

  it('探测结果会持久化，重启后可直接复用而不重新探测', async () => {
    await canRouteOnlineMedia('https://persist.example.com/a.mp3', vi.fn().mockResolvedValue(false));

    // 模拟重启：清空内存缓存，仅保留 electron-store 里的结果
    const saved = vi.mocked(window.electronAPI.store.set).mock.calls.at(-1)?.[1];
    expect(saved).toMatchObject({ 'persist.example.com': false });
    resetOnlineMediaProbeCache();
    vi.mocked(window.electronAPI.store.get).mockResolvedValue(saved as any);

    const probe = vi.fn().mockResolvedValue(true);
    await expect(canRouteOnlineMedia('https://persist.example.com/b.mp3', probe)).resolves.toBe(false);
    expect(probe).not.toHaveBeenCalled();
  });

  it('支持注入探测函数（测试 / 降级用）', async () => {
    const probe = vi.fn().mockResolvedValue(true);
    await expect(canRouteOnlineMedia('https://custom.example.com/a.mp3', probe)).resolves.toBe(true);
    expect(probe).toHaveBeenCalledWith('https://custom.example.com/a.mp3');
    expect(probeCors()).not.toHaveBeenCalled();
  });
});
