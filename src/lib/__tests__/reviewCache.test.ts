import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  reviewListFreshness,
  readReviewListMem,
  readReviewListDisk,
  writeReviewList,
  clearReviewListMem,
  onReviewListInvalidated,
  patchReviewListWork,
  markAllReviewListsStale,
  saveMyReview,
  syncReviewsFromServer,
  type ReviewListEntry,
} from '../reviewCache';
import type { AsmrOneReviewWork } from '../../env.d';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const INDEX_KEY = 'asmrOne.reviewCacheKeys';
const listKey = (user: string, filter: string) => `asmrOne.reviewCache.${user}.${filter}`;

/** 内存里的假 electron-store（set 做深拷贝，模拟 IPC 序列化） */
const storeData = new Map<string, unknown>();

function resetStore(): void {
  storeData.clear();
  const store = window.electronAPI.store as any;
  store.get.mockImplementation(async (key: string) => storeData.get(key));
  store.set.mockImplementation(async (key: string, value: unknown) => {
    storeData.set(key, JSON.parse(JSON.stringify(value)));
    return true;
  });
  store.delete.mockImplementation(async (key: string) => {
    storeData.delete(key);
    return true;
  });
}

function makeWork(id: number, extra: Partial<AsmrOneReviewWork> = {}): AsmrOneReviewWork {
  return { id, title: `work-${id}`, ...extra } as AsmrOneReviewWork;
}

/** 直接塞入磁盘缓存（绕过 writeReviewList，便于构造过期数据） */
function seedDisk(user: string, filter: string, entry: ReviewListEntry): void {
  storeData.set(listKey(user, filter), entry);
  storeData.set(INDEX_KEY, [...((storeData.get(INDEX_KEY) as string[]) ?? []), listKey(user, filter)]);
}

beforeEach(() => {
  resetStore();
  clearReviewListMem();
});

describe('reviewListFreshness', () => {
  it('无缓存 / 空列表 → none', () => {
    expect(reviewListFreshness(null)).toBe('none');
    expect(reviewListFreshness({ at: Date.now(), works: [] })).toBe('none');
  });

  it('at=0（强制失效标记）→ stale', () => {
    expect(reviewListFreshness({ at: 0, works: [makeWork(1)] })).toBe('stale');
  });

  it('10 分钟内 → fresh', () => {
    expect(reviewListFreshness({ at: Date.now() - MIN, works: [makeWork(1)] })).toBe('fresh');
    expect(reviewListFreshness({ at: Date.now() - 9 * MIN, works: [makeWork(1)] })).toBe('fresh');
  });

  it('10 分钟 ~ 7 天 → stale', () => {
    expect(reviewListFreshness({ at: Date.now() - 11 * MIN, works: [makeWork(1)] })).toBe('stale');
    expect(reviewListFreshness({ at: Date.now() - 6 * DAY, works: [makeWork(1)] })).toBe('stale');
  });

  it('超过 7 天 → expired', () => {
    expect(reviewListFreshness({ at: Date.now() - 7 * DAY - MIN, works: [makeWork(1)] })).toBe('expired');
  });
});

describe('writeReviewList / readReviewListMem', () => {
  it('写入后内存可读，at 为当前时间', async () => {
    const before = Date.now();
    await writeReviewList('user', 'all', [makeWork(1), makeWork(2)]);
    const entry = readReviewListMem('user', 'all');
    expect(entry).not.toBeNull();
    expect(entry!.works).toHaveLength(2);
    expect(entry!.at).toBeGreaterThanOrEqual(before);
  });

  it('不同 filter 相互隔离', async () => {
    await writeReviewList('user', 'all', [makeWork(1)]);
    await writeReviewList('user', 'listened', [makeWork(2), makeWork(3)]);
    expect(readReviewListMem('user', 'all')!.works).toHaveLength(1);
    expect(readReviewListMem('user', 'listened')!.works).toHaveLength(2);
  });

  it('同时落盘并登记索引键，重复写入不重复登记', async () => {
    await writeReviewList('user', 'all', [makeWork(1)]);
    await writeReviewList('user', 'all', [makeWork(1), makeWork(2)]);

    const disk = storeData.get(listKey('user', 'all')) as ReviewListEntry;
    expect(disk.works).toHaveLength(2);
    expect(storeData.get(INDEX_KEY)).toEqual([listKey('user', 'all')]);
  });
});

describe('readReviewListDisk', () => {
  it('磁盘中的新鲜数据可直接读取', async () => {
    seedDisk('user', 'all', { at: Date.now() - MIN, works: [makeWork(7)] });
    const entry = await readReviewListDisk('user', 'all');
    expect(entry!.works[0].id).toBe(7);
  });

  it('过期数据返回 null 并顺手删除，避免无限膨胀', async () => {
    seedDisk('user', 'all', { at: Date.now() - 8 * DAY, works: [makeWork(9)] });
    expect(await readReviewListDisk('user', 'all')).toBeNull();
    expect(storeData.has(listKey('user', 'all'))).toBe(false);
    expect(window.electronAPI.store.delete).toHaveBeenCalledWith(listKey('user', 'all'));
  });

  it('结构损坏（works 不是数组）→ null', async () => {
    storeData.set(listKey('user', 'all'), { at: Date.now(), works: 'broken' });
    expect(await readReviewListDisk('user', 'all')).toBeNull();
  });

  it('读盘抛错 → null，不向调用方抛出', async () => {
    (window.electronAPI.store as any).get.mockRejectedValueOnce(new Error('disk error'));
    expect(await readReviewListDisk('user', 'all')).toBeNull();
  });
});

describe('clearReviewListMem', () => {
  it('清空内存缓存，磁盘缓存保留（重新登录可秒开）', async () => {
    await writeReviewList('user', 'all', [makeWork(1)]);
    clearReviewListMem();
    expect(readReviewListMem('user', 'all')).toBeNull();
    expect(storeData.has(listKey('user', 'all'))).toBe(true);
  });
});

describe('patchReviewListWork（详情页写回后就地修补）', () => {
  const updatedAt = 1_700_000_000_000;

  it('修补内存与磁盘中的评分/进度/更新时间，并标记为 stale', async () => {
    await writeReviewList('user', 'all', [makeWork(1), makeWork(2)]);

    await patchReviewListWork(1, { rating: 4, progress: 'listened', updatedAt });

    const mem = readReviewListMem('user', 'all')!;
    expect(mem.works[0].userRating).toBe(4);
    expect(mem.works[0].progress).toBe('listened');
    expect(mem.works[0].updated_at).toBe(new Date(updatedAt).toISOString().slice(0, 10));
    expect(mem.at).toBe(0); // 就地修补只保证即时可见，仍需后台重拉
    // 其它作品不受影响
    expect(mem.works[1].userRating).toBeUndefined();

    const disk = storeData.get(listKey('user', 'all')) as ReviewListEntry;
    expect(disk.works[0].userRating).toBe(4);
    expect(disk.at).toBe(0);
  });

  it('评价被清空时移除 rating 并把 progress 置空', async () => {
    await writeReviewList('user', 'all', [
      makeWork(1, { userRating: 5, progress: 'listened' }),
    ]);
    await patchReviewListWork(1, null);

    const mem = readReviewListMem('user', 'all')!;
    expect(mem.works[0].userRating).toBeUndefined();
    expect(mem.works[0].progress).toBeNull();
  });

  it('通知订阅者；取消订阅后不再触发', async () => {
    const listener = vi.fn();
    const off = onReviewListInvalidated(listener);

    await patchReviewListWork(1, { rating: 3, updatedAt });
    expect(listener).toHaveBeenCalledTimes(1);

    off();
    await patchReviewListWork(1, { rating: 5, updatedAt });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('索引中存在但已删除的键不会导致崩溃', async () => {
    storeData.set(INDEX_KEY, ['asmrOne.reviewCache.user.missing']);
    await expect(patchReviewListWork(1, { rating: 3, updatedAt })).resolves.toBeUndefined();
  });
});

describe('markAllReviewListsStale（同步完成后失效）', () => {
  it('保留数据内容，把所有列表标 stale 并通知', async () => {
    await writeReviewList('user', 'all', [makeWork(1)]);
    await writeReviewList('user', 'listened', [makeWork(2)]);

    const listener = vi.fn();
    const off = onReviewListInvalidated(listener);

    await markAllReviewListsStale();

    for (const filter of ['all', 'listened']) {
      expect(readReviewListMem('user', filter)!.at).toBe(0);
      expect((storeData.get(listKey('user', filter)) as ReviewListEntry).at).toBe(0);
    }
    expect(readReviewListMem('user', 'all')!.works).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);

    off();
  });
});

describe('saveMyReview 联动列表缓存', () => {
  it('写回评分后列表缓存立即反映（无需等待网络）', async () => {
    await writeReviewList('user', 'all', [makeWork(1)]);
    storeData.set('myReviews', {}); // 评价单条缓存为空的基线

    await saveMyReview(1, { rating: 5, progress: 'listening', updatedAt: Date.now() });

    // saveMyReview 不阻塞等待列表修补（写回 UI 优先），这里等异步修补落地
    await vi.waitFor(() => {
      const mem = readReviewListMem('user', 'all')!;
      expect(mem.works[0].userRating).toBe(5);
      expect(mem.works[0].progress).toBe('listening');
      expect(mem.at).toBe(0);
    });
  });
});

describe('syncReviewsFromServer 节流', () => {
  it('10 分钟内自动同步直接复用上次结果，不发请求', async () => {
    const getMyWorks = window.electronAPI.asmrOne.getMyWorks as any;
    getMyWorks.mockReset();
    storeData.set('myReviewsMeta', { at: Date.now(), count: 2486, pages: 25 });

    const res = await syncReviewsFromServer(undefined);

    expect(res).toEqual({ count: 2486, pages: 25 });
    expect(getMyWorks).not.toHaveBeenCalled();
  });

  it('force=true 时跳过节流重新拉取', async () => {
    const getMyWorks = window.electronAPI.asmrOne.getMyWorks as any;
    getMyWorks.mockReset();
    getMyWorks.mockResolvedValue({
      ok: true,
      data: {
        works: [makeWork(1, { progress: 'listened' })],
        pagination: { currentPage: 1, pageSize: 100, totalCount: 1 },
      },
    });
    storeData.set('myReviewsMeta', { at: Date.now(), count: 1, pages: 1 });

    const res = await syncReviewsFromServer(undefined, true);

    expect(getMyWorks).toHaveBeenCalledTimes(1);
    expect(res.count).toBe(1);
  });
});

describe('syncReviewsFromServer 分页', () => {
  it('用 pageSize=100 同步超过 400 条的全量数据', async () => {
    const getMyWorks = window.electronAPI.asmrOne.getMyWorks as any;
    getMyWorks.mockReset();
    const total = 2486;
    getMyWorks.mockImplementation(async ({ page = 1, pageSize = 20 }: any) => {
      const start = (page - 1) * pageSize;
      const count = Math.max(0, Math.min(pageSize, total - start));
      const works = Array.from({ length: count }, (_, i) =>
        makeWork(start + i + 1, { progress: 'postponed' }),
      );
      return { ok: true, data: { works, pagination: { currentPage: page, pageSize, totalCount: total } } };
    });

    const res = await syncReviewsFromServer(undefined);

    expect(res.count).toBe(total);
    expect(res.pages).toBe(25);
    expect(getMyWorks).toHaveBeenCalledTimes(25);
    expect(getMyWorks.mock.calls[0][0]).toMatchObject({ filter: 'all', page: 1, pageSize: 100 });
  });
});

