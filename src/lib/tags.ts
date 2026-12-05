// 标签聚合：从当前作品列表里统计高频标签，供在线发现的「标签」快捷筛选使用
//
// asmr.one 的标签是作品级字段（每部作品 tags[]），没有公开的「全部标签」端点，
// 所以这里从已加载的作品里聚合，作为浏览入口；点击后用 /works?tag= 精确筛选。

import type { AsmrOneWorkDetails } from '../env.d';

export interface TagCount {
  name: string;
  count: number;
}

/** 统计标签在多少部作品里出现过，按「次数降序 → 名称升序」排序并截断；空标签忽略 */
export function topTags(works: AsmrOneWorkDetails[], limit = 18): TagCount[] {
  const counter = new Map<string, number>();
  for (const work of works) {
    // 每部作品内去重：同一标签重复出现只代表「这部作品有这个标签」
    const seen = new Set<string>();
    for (const tag of work.tags ?? []) {
      const name = (tag?.name ?? '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      counter.set(name, (counter.get(name) ?? 0) + 1);
    }
  }
  return Array.from(counter.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, Math.max(0, limit));
}
