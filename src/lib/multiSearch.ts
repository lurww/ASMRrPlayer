// 多关键词搜索：拆分 / 去重 / 与或合并
// asmr.one 的搜索接口只接受一个 keyword，空格分隔时由后端按 AND 匹配；
// 多个 RJ/BJ/VJ 作品号无法一次查出，因此按词分别请求后在前端合并。
import type { AsmrOneWorkDetails } from '../env.d';

export type SearchOperator = 'and' | 'or';

/** 关键词数量上限：避免一次粘贴几十个词造成请求风暴 */
export const MAX_SEARCH_TERMS = 32;

const TERM_SPLIT_RE = /[\s,，、;；]+/;

/** 按空格 / 中英文逗号 / 顿号 / 分号拆分关键词 */
export function splitSearchTerms(input: string): string[] {
  return input.split(TERM_SPLIT_RE).map((t) => t.trim()).filter(Boolean);
}

/** 拆分并去重（忽略大小写），超出上限时截断 */
export function normalizeSearchTerms(input: string, max = MAX_SEARCH_TERMS): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const term of splitSearchTerms(input)) {
    const dedupeKey = term.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    terms.push(term);
    if (terms.length >= max) break;
  }
  return terms;
}

/** RJ / BJ / VJ 作品号：后端会直接精确定位作品，不能与其它词拼成一个查询 */
export function isWorkIdTerm(term: string): boolean {
  return /^(?:RJ|BJ|VJ)\d{4,}$/i.test(term.trim());
}

/** 跨来源的作品唯一键（优先用 RJ 号，在线临时 id 不可靠） */
export function workKey(work: AsmrOneWorkDetails): string {
  return work.source_id || String(work.id);
}

/** 按作品键合并多个结果列表，保持首次出现的顺序 */
export function mergeWorks(lists: AsmrOneWorkDetails[][]): AsmrOneWorkDetails[] {
  const seen = new Set<string>();
  const merged: AsmrOneWorkDetails[] = [];
  for (const list of lists) {
    for (const work of list) {
      const key = workKey(work);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(work);
    }
  }
  return merged;
}

/** 交集：只保留在所有列表中都出现的作品 */
export function intersectWorks(lists: AsmrOneWorkDetails[][]): AsmrOneWorkDetails[] {
  if (lists.length === 0) return [];
  const rest = lists.slice(1).map((list) => new Set(list.map(workKey)));
  const seen = new Set<string>();
  return lists[0].filter((work) => {
    const key = workKey(work);
    if (seen.has(key)) return false;
    if (!rest.every((keys) => keys.has(key))) return false;
    seen.add(key);
    return true;
  });
}

/**
 * 单个关键词是否出现在作品的标题 / 社团 / 声优 / 标签里。
 * 标签带多语言名（i18n），所以中文、日文、英文关键词都能命中。
 */
export function workMatchesTerm(work: AsmrOneWorkDetails, term: string): boolean {
  const needle = term.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    work.title ?? '',
    work.circle?.name ?? '',
    ...(work.vas ?? []).map((v) => v.name ?? ''),
    ...(work.tags ?? []).flatMap((tag) => [
      tag.name ?? '',
      ...Object.values(tag.i18n ?? {}).map((v) => v?.name ?? ''),
    ]),
  ].join('\n').toLowerCase();
  return haystack.includes(needle);
}

export interface SearchOneResult {
  ok: boolean;
  works?: AsmrOneWorkDetails[];
  totalCount?: number;
  error?: string;
}

/** 单个关键词的单页查询（由调用方注入，便于测试与复用） */
export type SearchOne = (keyword: string, page: number) => Promise<SearchOneResult>;

export interface SearchTermsParams {
  /** 已拆分、去重后的关键词 */
  terms: string[];
  operator: SearchOperator;
  page: number;
  searchOne: SearchOne;
}

export interface SearchTermsResult {
  ok: boolean;
  works: AsmrOneWorkDetails[];
  totalCount: number;
  error?: string;
}

/**
 * 执行多关键词搜索：
 * - or：每个词各查一页，结果并集（去重），totalCount 为各词总数之和
 * - and（纯文本）：拼成空格分隔的单个查询，由后端做 AND 匹配
 * - and（含 RJ 号）：每个作品号精确查一条，再按其余关键词过滤作品字段
 * - and（多个 RJ 号）：取交集（不同 RJ 号不可能同时命中，通常为空）
 */
export async function searchWithTerms({
  terms,
  operator,
  page,
  searchOne,
}: SearchTermsParams): Promise<SearchTermsResult> {
  if (terms.length === 0) return { ok: true, works: [], totalCount: 0 };

  if (terms.length === 1) {
    const one = await searchOne(terms[0], page);
    if (!one.ok) return { ok: false, works: [], totalCount: 0, error: one.error ?? '搜索失败' };
    const works = one.works ?? [];
    return { ok: true, works, totalCount: one.totalCount ?? works.length };
  }

  if (operator === 'or') {
    const results = await Promise.all(terms.map((term) => searchOne(term, page)));
    const succeeded = results.filter((r) => r.ok);
    if (succeeded.length === 0) {
      return { ok: false, works: [], totalCount: 0, error: results[0]?.error ?? '搜索失败' };
    }
    const works = mergeWorks(succeeded.map((r) => r.works ?? []));
    const totalCount = succeeded.reduce(
      (sum, r) => sum + (r.totalCount ?? (r.works?.length ?? 0)),
      0,
    );
    return { ok: true, works, totalCount };
  }

  // === 与 ===
  const idTerms = terms.filter(isWorkIdTerm);
  const textTerms = terms.filter((term) => !isWorkIdTerm(term));

  if (idTerms.length === 0) {
    const one = await searchOne(terms.join(' '), page);
    if (!one.ok) return { ok: false, works: [], totalCount: 0, error: one.error ?? '搜索失败' };
    const works = one.works ?? [];
    return { ok: true, works, totalCount: one.totalCount ?? works.length };
  }

  // 作品号只能精确定位，逐个查询（始终取第 1 页，单条结果）
  const idResults = await Promise.all(idTerms.map((term) => searchOne(term, 1)));
  const failed = idResults.find((r) => !r.ok);
  if (failed) return { ok: false, works: [], totalCount: 0, error: failed.error ?? '搜索失败' };

  const lists = idResults.map((r) => r.works ?? []);
  const filtered = textTerms.length === 0
    ? intersectWorks(lists)
    : mergeWorks(lists).filter((work) => textTerms.every((term) => workMatchesTerm(work, term)));

  return {
    ok: true,
    works: page === 1 ? filtered : [],
    totalCount: filtered.length,
  };
}
