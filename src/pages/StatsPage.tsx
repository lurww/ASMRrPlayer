// 收听统计 —— 数据全部来自历史记录（historyStore），不再用随机数
import { useEffect, useMemo, useState } from 'react';
import { useHistoryStore, type HistoryEntry } from '../stores/historyStore';
import { useLibraryStore } from '../stores/libraryStore';
import { circleNameOf } from '../lib/circleName';
import { DAY_MS, forEachListenedDay, secondsOf, startOfDay } from '../lib/listenStats';

const HEATMAP_WEEKS = 20;
/**
 * 热力图色阶。
 * 主题色在 tailwind.config 里已声明为 `rgb(var(--x-rgb) / <alpha-value>)`，
 * 因此可以直接使用颜色透明度写法。
 */
const LEVEL_COLORS = [
  'bg-on-surface/10',
  'bg-primary/25',
  'bg-primary/40',
  'bg-primary/60',
  'bg-primary/80',
  'bg-primary',
];

function fmtShort(seconds: number): string {
  if (!seconds || seconds <= 0) return '0 分钟';
  if (seconds >= 3600) return `${(seconds / 3600).toFixed(1)} 小时`;
  return `${Math.round(seconds / 60)} 分钟`;
}

function fmtMinute(seconds: number): string {
  if (!seconds || seconds <= 0) return '0m';
  const m = Math.round(seconds / 60);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}m`;
}

/**
 * 条目展示标题（作品 / 曲目名）。
 * 本地条目的 album 是社团名（下载入库约定），不能当作品名用。
 */
export function titleOf(e: HistoryEntry): string {
  for (const value of [e.title, e.fileName, e.album]) {
    const text = (value ?? '').trim();
    if (text) return text;
  }
  return '未知曲目';
}

/**
 * 「最常播放」按作品聚合的 key。
 * 在线条目本身就是作品维度（key = `online:<workId>`）；
 * 本地下载的作品每首曲目各有一条历史，必须按 RJ 号并起来，
 * 否则一部两小时的作品会被拆成十几条，每条只显示十几分钟。
 */
export function workKeyOf(e: HistoryEntry): string {
  const rj = (e.sourceId ?? '').trim().toUpperCase();
  if (rj) return `rj:${rj}`;
  if (e.kind === 'online' && e.workId) return `work:${e.workId}`;
  // 没有来源编号的普通本地曲目：按「标题 + 专辑」区分单曲
  return `track:${(e.title ?? '').trim()}|${(e.album ?? '').trim()}`;
}

export interface TopWork {
  key: string;
  /** 代表条目：取第一条，优先保留带封面的那条 */
  rep: HistoryEntry;
  seconds: number;
  plays: number;
}

/** 最常播放作品榜：同一作品的多首曲目合并时长与次数 */
export function aggregateTopWorks(entries: HistoryEntry[], limit = 5): TopWork[] {
  const map = new Map<string, TopWork>();
  for (const e of entries) {
    const key = workKeyOf(e);
    const cur = map.get(key);
    if (!cur) {
      map.set(key, { key, rep: e, seconds: secondsOf(e), plays: e.playCount || 0 });
      continue;
    }
    cur.seconds += secondsOf(e);
    cur.plays += e.playCount || 0;
    if (!cur.rep.coverUrl && e.coverUrl) cur.rep = e;
  }
  return [...map.values()]
    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds)
    .slice(0, limit);
}

function levelOf(seconds: number): number {
  if (seconds <= 0) return 0;
  if (seconds < 600) return 1;
  if (seconds < 1800) return 2;
  if (seconds < 3600) return 3;
  if (seconds < 7200) return 4;
  return 5;
}

// === 多维排行（社团 / 声优 / 标签）===
type RankDim = 'circle' | 'va' | 'tag';

const RANK_DIMS: { id: RankDim; label: string; icon: string }[] = [
  { id: 'circle', label: '社团', icon: '🏢' },
  { id: 'va', label: '声优', icon: '🎙️' },
  { id: 'tag', label: '标签', icon: '🏷️' },
];

export interface RankRow {
  name: string;
  seconds: number;
  plays: number;
}

/**
 * 条目所属社团。
 * - 在线条目：album 是作品标题，只能看 circle；
 * - 本地条目：下载入库时社团写在 album，用播放页同一套占位过滤规则。
 */
function circleOf(e: HistoryEntry): string {
  if (e.kind === 'local') return circleNameOf(e);
  return (e.circle ?? '').trim();
}

function splitVoiceActors(e: HistoryEntry): string[] {
  const raw = (e.artist ?? '').trim();
  if (!raw) return [];
  // 没有声优时 artist 存的是社团名，这类条目不能算声优
  const circle = circleOf(e);
  return raw
    .split(/[,、/]/)
    .map((s) => s.trim())
    .filter((s) => !!s && s !== circle);
}

function namesForDim(e: HistoryEntry, dim: RankDim): string[] {
  if (dim === 'circle') {
    const circle = circleOf(e);
    return circle ? [circle] : [];
  }
  if (dim === 'va') return splitVoiceActors(e);
  return (e.tags ?? []).map((t) => t.trim()).filter(Boolean);
}

/** 按维度聚合收听时长与播放次数，按时长降序 */
export function aggregateRanking(entries: HistoryEntry[], dim: RankDim): RankRow[] {
  const map = new Map<string, RankRow>();
  for (const e of entries) {
    const names = namesForDim(e, dim);
    if (names.length === 0) continue;
    const seconds = secondsOf(e);
    const plays = e.playCount || 0;
    // 同一维度内去重（避免标签重复写入导致重复计数）
    for (const name of new Set(names)) {
      const row = map.get(name) ?? { name, seconds: 0, plays: 0 };
      row.seconds += seconds;
      row.plays += plays;
      map.set(name, row);
    }
  }
  return [...map.values()].sort(
    (a, b) => b.seconds - a.seconds || b.plays - a.plays || a.name.localeCompare(b.name),
  );
}

/**
 * 合并「现存明细」与「已归档的旧记录」→ 按天总时长。
 * 明细超过上限后最旧记录会被裁掉，仅靠 entries 会让热力图 / 每日时长倒退，
 * 所以这里把归档一起累加。
 */
export function buildDailyTotals(
  entries: HistoryEntry[],
  archivedDaily: Record<string, number>,
): Map<number, number> {
  const perDay = new Map<number, number>();
  for (const [day, seconds] of Object.entries(archivedDaily)) {
    if (!(seconds > 0)) continue;
    const ts = new Date(`${day}T00:00:00`).getTime();
    if (!Number.isFinite(ts)) continue;
    const key = startOfDay(ts);
    perDay.set(key, (perDay.get(key) ?? 0) + seconds);
  }
  for (const e of entries) {
    forEachListenedDay(e, (day, seconds) => perDay.set(day, (perDay.get(day) ?? 0) + seconds));
  }
  return perDay;
}

export default function StatsPage() {
  const entries = useHistoryStore((s) => s.entries);
  const archivedDaily = useHistoryStore((s) => s.archivedDaily);
  const loaded = useHistoryStore((s) => s.loaded);
  const backfillWorkMeta = useHistoryStore((s) => s.backfillWorkMeta);
  // 本地条目没有在线封面，靠库内专辑封面兜底
  const albums = useLibraryStore((s) => s.albums);

  // 旧记录没有社团 / 标签，进入统计页时补一次（失败静默，内部有上限与去重）
  useEffect(() => {
    if (loaded) void backfillWorkMeta();
  }, [loaded, backfillWorkMeta]);

  const [dim, setDim] = useState<RankDim>('circle');

  const stats = useMemo(() => {
    let totalSeconds = 0;
    let totalPlays = 0;
    const days = new Set<number>();

    for (const e of entries) {
      totalSeconds += secondsOf(e);
      totalPlays += e.playCount || 0;
      days.add(startOfDay(e.playedAt));
    }
    // 被裁掉的旧记录：时长在归档里，条数与次数已无法还原，但总时长 / 活跃天数要算上
    for (const [day, seconds] of Object.entries(archivedDaily)) {
      if (seconds > 0) totalSeconds += seconds;
      const ts = new Date(`${day}T00:00:00`).getTime();
      if (Number.isFinite(ts)) days.add(startOfDay(ts));
    }

    return { totalSeconds, totalPlays, activeDays: days.size };
  }, [entries, archivedDaily]);

  // 近 20 周热力图（列 = 周，行 = 周一…周日）
  const heatmap = useMemo(() => {
    const today = startOfDay(Date.now());
    const mondayOffset = (new Date(today).getDay() + 6) % 7;
    const thisMonday = today - mondayOffset * DAY_MS;
    const start = thisMonday - (HEATMAP_WEEKS - 1) * 7 * DAY_MS;

    const perDay = buildDailyTotals(entries, archivedDaily);

    const weeks: { day: number; seconds: number }[][] = [];
    for (let w = 0; w < HEATMAP_WEEKS; w++) {
      const week: { day: number; seconds: number }[] = [];
      for (let d = 0; d < 7; d++) {
        const day = start + (w * 7 + d) * DAY_MS;
        week.push({ day, seconds: day > today ? 0 : perDay.get(day) ?? 0 });
      }
      weeks.push(week);
    }
    return weeks;
  }, [entries, archivedDaily]);

  // 近 14 天每日收听时长
  const daily = useMemo(() => {
    const today = startOfDay(Date.now());
    const perDay = buildDailyTotals(entries, archivedDaily);
    const out: { day: number; seconds: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const day = today - i * DAY_MS;
      out.push({ day, seconds: perDay.get(day) ?? 0 });
    }
    return out;
  }, [entries, archivedDaily]);

  const maxDaily = Math.max(1, ...daily.map((d) => d.seconds));

  const top = useMemo(() => aggregateTopWorks(entries, 5), [entries]);

  // 社团 / 声优 / 标签排行（前 8，按时长）
  const ranking = useMemo(() => aggregateRanking(entries, dim).slice(0, 8), [entries, dim]);
  const rankingMax = Math.max(1, ...ranking.map((r) => r.seconds));

  // 冠军卡展示「收听时长最多的声优」
  const topVoiceActor = useMemo(
    () => aggregateRanking(entries, 'va')[0]?.name ?? '—',
    [entries],
  );

  /**
   * 条目封面：在线条目直接用记录里的封面；
   * 本地条目没有 coverUrl，用库内专辑封面兜底（专辑名即社团名）。
   */
  const coverOf = (e: HistoryEntry): string | undefined => {
    if (e.coverUrl) return e.coverUrl;
    if (e.kind !== 'local') return undefined;
    const album = (e.album ?? '').trim();
    if (!album) return undefined;
    const exact = albums.find(
      (a) => a.title === album && (a.artist ?? '') === (e.artist ?? ''),
    );
    return exact?.coverUrl ?? albums.find((a) => a.title === album)?.coverUrl;
  };

  if (!loaded) {
    return (
      <div className="space-y-6">
        <h2 className="text-xl font-bold text-on-surface">收听统计</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="m3-card p-6 h-28 animate-pulse bg-surface-container rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className="space-y-6">
        <h2 className="text-xl font-bold text-on-surface">收听统计</h2>
        <div className="m3-surface p-16 text-center">
          <div className="text-5xl mb-4">📊</div>
          <p className="text-on-surface-variant mb-2">还没有收听记录</p>
          <p className="text-xs text-on-surface-variant">
            播放本地曲目或在线试听之后，这里会自动统计收听时长、活跃天数与热门作品
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-bold text-on-surface">收听统计</h2>

      {/* 概览卡片 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <OverviewCard icon="⏱️" value={fmtShort(stats.totalSeconds)} label="累计收听时长" />
        <OverviewCard icon="🎵" value={String(stats.totalPlays)} label="播放次数" />
        <OverviewCard icon="📅" value={String(stats.activeDays)} label="活跃天数" />
        <OverviewCard icon="🎙️" value={topVoiceActor} label="最常听声优" small />
      </div>

      {/* 热力图 + 每日时长：宽屏并排（3:2），窄屏上下堆叠 */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* 活跃热力图 */}
        <div className="lg:col-span-3 m3-surface p-6 flex flex-col gap-4">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-medium text-on-surface">活跃热力图（近 5 个月）</h3>
            <span className="text-[11px] text-on-surface-variant">按当日已听时长着色</span>
          </div>
          <div className="flex-1 overflow-x-auto">
            <div className="flex gap-1 min-w-full">
              {heatmap.map((week, wi) => (
                <div key={wi} className="flex flex-col gap-1">
                  {week.map((cell) => (
                    <div
                      key={cell.day}
                      className={`w-3 h-3 rounded-sm ${LEVEL_COLORS[levelOf(cell.seconds)]}`}
                      title={`${new Date(cell.day).toLocaleDateString('zh-CN')} · ${fmtMinute(cell.seconds)}`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-on-surface-variant">
            <span>少</span>
            {LEVEL_COLORS.map((c, i) => (
              <div key={i} className={`w-3 h-3 rounded-sm ${c}`} />
            ))}
            <span>多</span>
          </div>
        </div>

        {/* 每日收听时长 */}
        <div className="lg:col-span-2 m3-surface p-6 flex flex-col">
          <h3 className="text-sm font-medium text-on-surface mb-4">每日收听时长（近 14 天）</h3>
          <div className="flex-1 min-h-[160px] flex items-end gap-2">
            {daily.map((d) => {
              const height = d.seconds > 0 ? Math.max(2, Math.round((d.seconds / maxDaily) * 100)) : 0;
              return (
                <div key={d.day} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                  <div
                    className={`w-full rounded-t transition-all ${d.seconds > 0 ? 'bg-primary/75 hover:bg-primary' : 'bg-on-surface/10'}`}
                    style={{ height: `${Math.max(height, d.seconds > 0 ? 2 : 1)}%` }}
                    title={`${new Date(d.day).toLocaleDateString('zh-CN')} · ${fmtMinute(d.seconds)}`}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex justify-between text-xs text-on-surface-variant mt-2">
            <span>14 天前</span>
            <span>今天</span>
          </div>
        </div>
      </div>

      {/* 排行 + 最常播放：宽屏并排，窄屏上下堆叠 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* 多维排行：社团 / 声优 / 标签 */}
      <div className="m3-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="text-sm font-medium text-on-surface">多维排行</h3>
          <div className="flex gap-1 p-1 rounded-full bg-surface-container-high">
            {RANK_DIMS.map((d) => (
              <button
                key={d.id}
                onClick={() => setDim(d.id)}
                className={`px-3 py-1 rounded-full text-xs transition-colors ${
                  dim === d.id
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {d.icon} {d.label}
              </button>
            ))}
          </div>
        </div>

        {ranking.length === 0 ? (
          <p className="text-xs text-on-surface-variant py-6 text-center leading-relaxed">
            暂无{RANK_DIMS.find((d) => d.id === dim)?.label}数据
            <br />
            播放带有社团 / 声优 / 标签信息的作品后，这里会自动累计排行
          </p>
        ) : (
          <div className="space-y-3">
            {ranking.map((row, i) => (
              <div key={row.name} className="flex items-center gap-3">
                <span className="w-5 text-right text-xs tabular-nums text-on-surface-variant flex-shrink-0">
                  {i + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm text-on-surface truncate" title={row.name}>{row.name}</span>
                    <span className="text-xs text-on-surface-variant tabular-nums flex-shrink-0">
                      {fmtMinute(row.seconds)} · {row.plays} 次
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-surface-container-high overflow-hidden">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.max(2, Math.round((row.seconds / rankingMax) * 100))}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 热门内容 */}
      <div className="m3-surface p-6">
        <h3 className="text-sm font-medium text-on-surface mb-4">🔥 最常播放</h3>
        <div className="space-y-3">
          {top.map((w, i) => {
            const e = w.rep;
            return (
            <div key={w.key} className="flex items-center gap-4 p-3 rounded-lg hover:bg-surface-container-high transition-colors">
              <span className="text-2xl font-bold text-primary w-8">#{i + 1}</span>
              <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-primary-container to-secondary-container flex-shrink-0 overflow-hidden">
                {coverOf(e) ? (
                  <img src={coverOf(e)} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-lg">
                    {e.kind === 'online' ? '🎧' : '💿'}
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-on-surface truncate" title={titleOf(e)}>{titleOf(e)}</p>
                <p className="text-xs text-on-surface-variant truncate">
                  {e.artist || circleOf(e) || '未知'} · {e.kind === 'online' ? '在线作品' : '本地曲目'}
                </p>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="text-sm text-on-surface tabular-nums">{w.plays} 次</p>
                <p className="text-[11px] text-on-surface-variant tabular-nums">已听 {fmtMinute(w.seconds)}</p>
              </div>
            </div>
            );
          })}
        </div>
      </div>
      </div>

      <p className="text-center text-xs text-on-surface-variant">
        📊 统计基于本地收听历史（最多保留 1000 条明细，更早的时长已归档进统计）；时长按实际播放墙钟时间累计，旧记录按播放进度估算
      </p>
    </div>
  );
}

function OverviewCard({ icon, value, label, small }: {
  icon: string; value: string; label: string; small?: boolean;
}) {
  return (
    <div className="m3-card p-6">
      <div className="flex items-start justify-between">
        <span className="text-2xl">{icon}</span>
      </div>
      <p
        className={`font-bold text-on-surface mt-3 truncate ${small ? 'text-base' : 'text-3xl'}`}
        title={value}
      >
        {value}
      </p>
      <p className="text-xs text-on-surface-variant">{label}</p>
    </div>
  );
}
