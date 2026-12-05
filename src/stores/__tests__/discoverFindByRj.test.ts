import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useDiscoverStore } from '../discoverStore';

const asmrApi = window.electronAPI!.asmrOne;

function work(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    source_id: 'RJ01234567',
    title: '测试作品',
    duration: 3600,
    mainCoverUrl: '',
    ...overrides,
  } as any;
}

beforeEach(() => {
  vi.clearAllMocks();
  useDiscoverStore.setState({ activeWork: null, activeTracks: [], source: 'asmrone' });
});

describe('discoverStore · findWorkByRj', () => {
  it('按 RJ 号搜索并返回完全匹配的作品，不打开详情', async () => {
    (asmrApi.search as any).mockResolvedValue({
      ok: true,
      data: {
        works: [work({ id: 9, source_id: 'RJ99999999' }), work({ id: 2 })],
        pagination: { currentPage: 1, pageSize: 20, totalCount: 2 },
      },
    });

    const res = await useDiscoverStore.getState().findWorkByRj('RJ01234567');

    expect(res.ok).toBe(true);
    expect(res.work?.id).toBe(2);
    expect(asmrApi.search).toHaveBeenCalledWith(expect.objectContaining({ keyword: 'RJ01234567', page: 1 }));
    // 只查找，不改详情状态（打开时机由调用方决定）
    expect(useDiscoverStore.getState().activeWork).toBeNull();
  });

  it('数字型 sourceId 也能补齐 RJ 前缀', async () => {
    (asmrApi.search as any).mockResolvedValue({
      ok: true,
      data: { works: [work({ id: 3, source_id: '01234567' })], pagination: { currentPage: 1, pageSize: 20, totalCount: 1 } },
    });

    const res = await useDiscoverStore.getState().findWorkByRj('01234567');
    expect(res.ok).toBe(true);
    expect(asmrApi.search).toHaveBeenCalledWith(expect.objectContaining({ keyword: 'RJ01234567' }));
  });

  it('搜不到时返回可读错误', async () => {
    (asmrApi.search as any).mockResolvedValue({
      ok: true,
      data: { works: [], pagination: { currentPage: 1, pageSize: 20, totalCount: 0 } },
    });

    const res = await useDiscoverStore.getState().findWorkByRj('RJ01234567');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('RJ01234567');
  });

  it('搜索接口报错时透传错误信息', async () => {
    (asmrApi.search as any).mockResolvedValue({ ok: false, error: '网络不可用' });
    const res = await useDiscoverStore.getState().findWorkByRj('RJ01234567');
    expect(res).toEqual({ ok: false, error: '网络不可用' });
  });

  it('没有 RJ 号时直接失败，不发起请求', async () => {
    const res = await useDiscoverStore.getState().findWorkByRj('   ');
    expect(res.ok).toBe(false);
    expect(asmrApi.search).not.toHaveBeenCalled();
  });
});
