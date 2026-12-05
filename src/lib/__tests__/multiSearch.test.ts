import { describe, it, expect, vi } from 'vitest';
import {
  splitSearchTerms,
  normalizeSearchTerms,
  isWorkIdTerm,
  workKey,
  mergeWorks,
  intersectWorks,
  workMatchesTerm,
  searchWithTerms,
  type SearchOneResult,
} from '../multiSearch';
import type { AsmrOneWorkDetails } from '../../env.d';

function work(sourceId: string, extra: Partial<AsmrOneWorkDetails> = {}): AsmrOneWorkDetails {
  return {
    id: Number(sourceId.replace(/\D/g, '')) || 1,
    source_id: sourceId,
    title: sourceId,
    duration: 0,
    mainCoverUrl: '',
    dl_count: 0,
    price: 0,
    ...extra,
  };
}

const ok = (works: AsmrOneWorkDetails[], totalCount = works.length): SearchOneResult => ({
  ok: true, works, totalCount,
});

describe('splitSearchTerms', () => {
  it('按空格 / 中英文逗号 / 顿号 / 分号 / 换行拆分', () => {
    expect(splitSearchTerms('耳舐め  添い寝,舔耳，ASMR、睡眠；囁き\n吐息')).toEqual([
      '耳舐め', '添い寝', '舔耳', 'ASMR', '睡眠', '囁き', '吐息',
    ]);
  });

  it('忽略多余分隔符与首尾空白', () => {
    expect(splitSearchTerms('  ,, a ,  ')).toEqual(['a']);
    expect(splitSearchTerms('   ')).toEqual([]);
  });
});

describe('normalizeSearchTerms', () => {
  it('去重时忽略大小写并保留首次写法', () => {
    expect(normalizeSearchTerms('RJ01122913 rj01122913 RJ01682088')).toEqual([
      'RJ01122913', 'RJ01682088',
    ]);
  });

  it('超过上限时截断', () => {
    expect(normalizeSearchTerms('a b c d', 2)).toEqual(['a', 'b']);
    expect(normalizeSearchTerms('a b c d', 10)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('isWorkIdTerm', () => {
  it('识别 RJ / BJ / VJ 作品号（不区分大小写）', () => {
    expect(isWorkIdTerm('RJ01122913')).toBe(true);
    expect(isWorkIdTerm('rj01122913')).toBe(true);
    expect(isWorkIdTerm('BJ1234567')).toBe(true);
    expect(isWorkIdTerm('VJ0123456')).toBe(true);
  });

  it('普通关键词与过短编号不算作品号', () => {
    expect(isWorkIdTerm('RJ123')).toBe(false);
    expect(isWorkIdTerm('添い寝')).toBe(false);
    expect(isWorkIdTerm('RJ01122913 添い寝')).toBe(false);
  });
});

describe('workKey / mergeWorks / intersectWorks', () => {
  const a = work('RJ011', { title: 'A' });
  const b = work('RJ012', { title: 'B' });
  const c = work('RJ013', { title: 'C' });

  it('优先用 RJ 号作为唯一键', () => {
    expect(workKey(a)).toBe('RJ011');
    expect(workKey(work('', { id: 42 }))).toBe('42');
  });

  it('合并时按作品键去重并保留顺序', () => {
    expect(mergeWorks([[a, b], [b, c], [a]]).map(workKey)).toEqual(['RJ011', 'RJ012', 'RJ013']);
  });

  it('交集只保留所有列表都有的作品', () => {
    expect(intersectWorks([[a, b], [b, c]]).map(workKey)).toEqual(['RJ012']);
    expect(intersectWorks([[a], [b]])).toEqual([]);
    expect(intersectWorks([])).toEqual([]);
  });
});

describe('workMatchesTerm', () => {
  const w = work('RJ011', {
    title: '耳舐め 添い寝',
    circle: { name: 'サークル' },
    vas: [{ name: '声優' }],
    tags: [{ name: '舔耳', i18n: { 'ja-jp': { name: '耳舐め' }, 'en-us': { name: 'Ear Licking' } } }],
  });

  it('命中标题 / 社团 / 声优 / 标签多语言名', () => {
    expect(workMatchesTerm(w, '添い寝')).toBe(true);
    expect(workMatchesTerm(w, 'サークル')).toBe(true);
    expect(workMatchesTerm(w, '声優')).toBe(true);
    expect(workMatchesTerm(w, '舔耳')).toBe(true);
    expect(workMatchesTerm(w, '耳舐め')).toBe(true);
    expect(workMatchesTerm(w, 'ear licking')).toBe(true);
  });

  it('不命中无关词', () => {
    expect(workMatchesTerm(w, 'マッサージ')).toBe(false);
  });
});

describe('searchWithTerms', () => {
  it('单个关键词直接透传页码与结果', async () => {
    const w = work('RJ011');
    const searchOne = vi.fn(async () => ok([w], 100));
    const r = await searchWithTerms({ terms: ['耳舐め'], operator: 'or', page: 2, searchOne });
    expect(searchOne).toHaveBeenCalledWith('耳舐め', 2);
    expect(r).toEqual({ ok: true, works: [w], totalCount: 100 });
  });

  it('或：每个词各查一页，合并去重且总数相加', async () => {
    const a = work('RJ011');
    const b = work('RJ012');
    const c = work('RJ013');
    const searchOne = vi.fn(async (kw: string) => kw === 'x' ? ok([a, b], 2) : ok([b, c], 2));
    const r = await searchWithTerms({ terms: ['x', 'y'], operator: 'or', page: 1, searchOne });
    expect(searchOne).toHaveBeenCalledWith('x', 1);
    expect(searchOne).toHaveBeenCalledWith('y', 1);
    expect(r.works.map(workKey)).toEqual(['RJ011', 'RJ012', 'RJ013']);
    expect(r.totalCount).toBe(4);
  });

  it('或：部分关键词失败时仍返回成功部分', async () => {
    const a = work('RJ011');
    const searchOne = vi.fn(async (kw: string) =>
      kw === 'x' ? ok([a], 1) : { ok: false, error: 'boom' });
    const r = await searchWithTerms({ terms: ['x', 'y'], operator: 'or', page: 1, searchOne });
    expect(r.ok).toBe(true);
    expect(r.works.map(workKey)).toEqual(['RJ011']);
  });

  it('或：全部失败时返回错误', async () => {
    const searchOne = vi.fn(async () => ({ ok: false, error: 'boom' } as SearchOneResult));
    const r = await searchWithTerms({ terms: ['x', 'y'], operator: 'or', page: 1, searchOne });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('boom');
    expect(r.works).toEqual([]);
  });

  it('与（纯文本）：拼成一个空格查询交给后端 AND', async () => {
    const w = work('RJ011');
    const searchOne = vi.fn(async () => ok([w], 10));
    const r = await searchWithTerms({ terms: ['耳舐め', '添い寝'], operator: 'and', page: 3, searchOne });
    expect(searchOne).toHaveBeenCalledTimes(1);
    expect(searchOne).toHaveBeenCalledWith('耳舐め 添い寝', 3);
    expect(r.works).toEqual([w]);
  });

  it('与（多个不同作品号）：逐个精确查询后取交集，结果为空', async () => {
    const a = work('RJ01122913');
    const b = work('RJ01682088');
    const searchOne = vi.fn(async (kw: string) => ok([kw === 'RJ01122913' ? a : b]));
    const r = await searchWithTerms({ terms: ['RJ01122913', 'RJ01682088'], operator: 'and', page: 1, searchOne });
    expect(searchOne).toHaveBeenCalledWith('RJ01122913', 1);
    expect(searchOne).toHaveBeenCalledWith('RJ01682088', 1);
    expect(r.works).toEqual([]);
    expect(r.totalCount).toBe(0);
  });

  it('与（作品号 + 文本）：按作品字段校验文本关键词', async () => {
    const w = work('RJ01122913', {
      tags: [{ name: '舔耳', i18n: { 'ja-jp': { name: '耳舐め' } } }],
    });
    const searchOne = vi.fn(async (kw: string) => ok([w]));
    const hit = await searchWithTerms({ terms: ['RJ01122913', '耳舐め'], operator: 'and', page: 1, searchOne });
    expect(hit.works.map(workKey)).toEqual(['RJ01122913']);

    const miss = await searchWithTerms({ terms: ['RJ01122913', 'マッサージ'], operator: 'and', page: 1, searchOne });
    expect(miss.works).toEqual([]);
    expect(miss.totalCount).toBe(0);
  });

  it('与（作品号）：第 2 页不重复返回单条结果，但总数保持', async () => {
    const w = work('RJ01122913', { title: '耳舐め' });
    const searchOne = vi.fn(async () => ok([w]));
    const r = await searchWithTerms({ terms: ['RJ01122913', '耳舐め'], operator: 'and', page: 2, searchOne });
    expect(r.ok).toBe(true);
    expect(r.works).toEqual([]);
    expect(r.totalCount).toBe(1);
  });

  it('空关键词返回空结果且不请求', async () => {
    const searchOne = vi.fn();
    const r = await searchWithTerms({ terms: [], operator: 'and', page: 1, searchOne });
    expect(r).toEqual({ ok: true, works: [], totalCount: 0 });
    expect(searchOne).not.toHaveBeenCalled();
  });
});
