import { describe, it, expect, beforeEach, vi } from 'vitest';
import { isSameFolder, useLibraryStore } from '../libraryStore';
import type { Track } from '@shared/types';

function makeTrack(id: number, path: string): Track {
  return {
    id,
    path,
    fileName: path.split('/').pop()!,
    title: `Track ${id}`,
    duration: 60,
    size: 1,
    format: 'mp3',
    playCount: 0,
    addedAt: 1,
    playbackPosition: 0,
  };
}

const api = () => window.electronAPI.library;

beforeEach(() => {
  useLibraryStore.setState({
    tracks: [],
    albums: [],
    scanPaths: [],
    isScanning: false,
    scanProgress: { current: 0, total: 0, file: '' },
  });
  vi.mocked(api().scanFolder).mockReset().mockResolvedValue([]);
  vi.mocked(api().refresh).mockReset().mockResolvedValue([]);
  vi.mocked(api().addScanPath).mockReset().mockResolvedValue([]);
  vi.mocked(api().getScanPaths).mockReset().mockResolvedValue([]);
  vi.mocked(api().getAllAlbums).mockReset().mockResolvedValue([]);
});

describe('isSameFolder', () => {
  it('忽略大小写、分隔符方向与末尾分隔符', () => {
    expect(isSameFolder('C:\\Music\\', 'c:/music')).toBe(true);
    expect(isSameFolder('C:/Music//', 'C:\\MUSIC')).toBe(true);
    expect(isSameFolder('C:/Music', 'C:/Music2')).toBe(false);
  });
});

describe('首次添加文件夹才扫描', () => {
  it('首次加入：扫描一次并写入扫描路径', async () => {
    const tracks = [makeTrack(1, 'C:/Music/1.mp3')];
    vi.mocked(api().scanFolder).mockResolvedValue(tracks);
    vi.mocked(api().addScanPath).mockResolvedValue(['C:/Music']);

    const result = await useLibraryStore.getState().addLibraryFolder('C:/Music');

    expect(api().scanFolder).toHaveBeenCalledTimes(1);
    expect(api().scanFolder).toHaveBeenCalledWith('C:/Music');
    expect(api().addScanPath).toHaveBeenCalledWith('C:/Music');
    expect(result).toEqual(tracks);
    expect(useLibraryStore.getState().scanPaths).toEqual(['C:/Music']);
  });

  it('已在扫描路径中：不再扫描，只同步路径', async () => {
    useLibraryStore.setState({ tracks: [makeTrack(1, 'C:/Music/1.mp3')] });
    vi.mocked(api().getScanPaths).mockResolvedValue(['C:/Music']);

    const result = await useLibraryStore.getState().addLibraryFolder('C:/Music');

    expect(api().scanFolder).not.toHaveBeenCalled();
    expect(api().addScanPath).not.toHaveBeenCalled();
    expect(result).toHaveLength(1);
    expect(useLibraryStore.getState().scanPaths).toEqual(['C:/Music']);
  });

  it('同一路径的等价写法（大小写 / 反斜杠 / 末尾分隔符）也不会重复扫描', async () => {
    vi.mocked(api().getScanPaths).mockResolvedValue(['C:\\Music']);

    await useLibraryStore.getState().addLibraryFolder('c:/music/');

    expect(api().scanFolder).not.toHaveBeenCalled();
  });

  it('以主进程持久化的路径为准，store 尚未加载也不会误扫', async () => {
    // store 内 scanPaths 为空，但主进程已有记录
    vi.mocked(api().getScanPaths).mockResolvedValue(['D:/ASMR']);

    await useLibraryStore.getState().addLibraryFolder('d:/asmr');

    expect(api().scanFolder).not.toHaveBeenCalled();
    expect(useLibraryStore.getState().scanPaths).toEqual(['D:/ASMR']);
  });
});

describe('用户主动触发的扫描', () => {
  it('单个文件夹重新扫描不受「已加入」限制', async () => {
    vi.mocked(api().scanFolder).mockResolvedValue([makeTrack(1, 'C:/Music/1.mp3')]);
    vi.mocked(api().addScanPath).mockResolvedValue(['C:/Music']);
    useLibraryStore.setState({ scanPaths: ['C:/Music'] });

    await useLibraryStore.getState().scanFolder('C:/Music');

    expect(api().scanFolder).toHaveBeenCalledTimes(1);
  });

  it('刷新会重扫全部已加入的文件夹（由主进程统一处理）', async () => {
    const tracks = [makeTrack(1, 'C:/Music/1.mp3')];
    vi.mocked(api().refresh).mockResolvedValue(tracks);
    vi.mocked(api().getScanPaths).mockResolvedValue(['C:/Music', 'D:/ASMR']);
    useLibraryStore.setState({ scanPaths: ['C:/Music', 'D:/ASMR'] });

    await useLibraryStore.getState().refreshLibrary();

    expect(api().refresh).toHaveBeenCalledTimes(1);
    expect(useLibraryStore.getState().tracks).toEqual(tracks);
    expect(useLibraryStore.getState().scanPaths).toEqual(['C:/Music', 'D:/ASMR']);
    expect(useLibraryStore.getState().isScanning).toBe(false);
  });

  it('扫描进行中不会重复触发刷新', async () => {
    useLibraryStore.setState({ isScanning: true });

    await useLibraryStore.getState().refreshLibrary();

    expect(api().refresh).not.toHaveBeenCalled();
  });

  it('刷新失败时也会退出扫描态', async () => {
    vi.mocked(api().refresh).mockRejectedValue(new Error('boom'));
    useLibraryStore.setState({ scanPaths: ['C:/Music'] });

    await useLibraryStore.getState().refreshLibrary();

    expect(useLibraryStore.getState().isScanning).toBe(false);
  });
});
