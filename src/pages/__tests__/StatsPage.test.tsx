import { describe, it, expect } from 'vitest';
import { aggregateRanking, aggregateTopWorks, buildDailyTotals, titleOf, workKeyOf } from '../StatsPage';
import type { HistoryEntry } from '../../stores/historyStore';

function makeEntry(over: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    key: `online:${Math.random()}`,
    kind: 'online',
    title: '作品',
    duration: 3600,
    position: 0,
    playedAt: Date.now(),
    playCount: 1,
    listenedSeconds: 600,
    ...over,
  };
}

describe('aggregateRanking', () => {
  it('按社团聚合收听时长与次数并降序', () => {
    const entries = [
      makeEntry({ circle: '社团A', listenedSeconds: 600 }),
      makeEntry({ circle: '社团A', listenedSeconds: 900, playCount: 2 }),
      makeEntry({ circle: '社团B', listenedSeconds: 3000 }),
    ];
    const rows = aggregateRanking(entries, 'circle');
    expect(rows.map((r) => r.name)).toEqual(['社团B', '社团A']);
    expect(rows[1].seconds).toBe(1500);
    expect(rows[1].plays).toBe(3);
  });

  it('声优按分隔符拆开，并排除与社团同名的 artist', () => {
    const entries = [
      makeEntry({ artist: '声优甲, 声优乙', listenedSeconds: 600 }),
      makeEntry({ artist: '声优甲', listenedSeconds: 300 }),
      // 没有声优时 artist 存的是社团名，不应计入声优榜
      makeEntry({ artist: '某社团', circle: '某社团', listenedSeconds: 9999 }),
    ];
    const rows = aggregateRanking(entries, 'va');
    expect(rows.map((r) => r.name).sort()).toEqual(['声优乙', '声优甲']);
    const jia = rows.find((r) => r.name === '声优甲')!;
    expect(jia.seconds).toBe(900);
    expect(jia.plays).toBe(2);
  });

  it('标签维度：作品的时长计入它的每个标签', () => {
    const entries = [
      makeEntry({ tags: ['耳语', '睡眠'], listenedSeconds: 1200 }),
      makeEntry({ tags: ['耳语'], listenedSeconds: 600 }),
    ];
    const rows = aggregateRanking(entries, 'tag');
    expect(rows.map((r) => r.name)).toEqual(['耳语', '睡眠']);
    expect(rows[0].seconds).toBe(1800);
    expect(rows[1].seconds).toBe(1200);
  });

  it('缺少对应维度字段的条目被忽略', () => {
    const entries = [makeEntry({ circle: undefined }), makeEntry({ circle: '有社团' })];
    const rows = aggregateRanking(entries, 'circle');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('有社团');
  });

  it('本地条目的社团取 album（下载入库时社团写在 album）', () => {
    const entries = [
      makeEntry({ kind: 'local', circle: undefined, album: '社团X', listenedSeconds: 900 }),
      makeEntry({ kind: 'local', circle: undefined, album: '社团X', listenedSeconds: 300 }),
    ];
    const rows = aggregateRanking(entries, 'circle');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('社团X');
    expect(rows[0].seconds).toBe(1200);
  });

  it('在线条目的 album 是作品标题，不会被当成社团', () => {
    const entries = [makeEntry({ kind: 'online', circle: undefined, album: '某个作品名' })];
    expect(aggregateRanking(entries, 'circle')).toHaveLength(0);
  });

  it('circle 有值时优先于 album', () => {
    const entries = [makeEntry({ kind: 'local', circle: '真实社团', album: '专辑名' })];
    expect(aggregateRanking(entries, 'circle')[0].name).toBe('真实社团');
  });

  it('旧记录没有 listenedSeconds 时按播放进度估算', () => {
    const entries = [
      makeEntry({ circle: '社团A', listenedSeconds: undefined, position: 120, duration: 600 }),
    ];
    expect(aggregateRanking(entries, 'circle')[0].seconds).toBe(120);
  });
});

describe('titleOf', () => {
  it('在线条目用作品标题', () => {
    expect(titleOf(makeEntry({ kind: 'online', title: '作品名', album: '作品名' }))).toBe('作品名');
  });

  it('本地条目的 album 是社团名，标题仍取 title', () => {
    expect(titleOf(makeEntry({ kind: 'local', title: '作品名', album: '社团名' }))).toBe('作品名');
  });

  it('title 缺失时回退文件名', () => {
    expect(titleOf(makeEntry({ kind: 'local', title: '', fileName: '01_track.mp3', album: '社团名' })))
      .toBe('01_track.mp3');
  });

  it('全部为空时显示未知曲目', () => {
    expect(titleOf(makeEntry({ title: '', fileName: '', album: '' }))).toBe('未知曲目');
  });
});

describe('最常播放按作品聚合', () => {
  it('同一 RJ 的多个曲目合并时长与次数', () => {
    const entries = [
      makeEntry({ kind: 'local', sourceId: 'RJ01730325', title: '作品A', listenedSeconds: 600, playCount: 2 }),
      makeEntry({ kind: 'local', sourceId: 'rj01730325', title: '作品A', listenedSeconds: 900, playCount: 1 }),
    ];
    const top = aggregateTopWorks(entries);
    expect(top).toHaveLength(1);
    expect(top[0].seconds).toBe(1500);
    expect(top[0].plays).toBe(3);
    expect(top[0].rep.title).toBe('作品A');
  });

  it('不同作品不会被合并', () => {
    const entries = [
      makeEntry({ kind: 'online', workId: 1, title: '作品A' }),
      makeEntry({ kind: 'online', workId: 2, title: '作品B' }),
    ];
    expect(aggregateTopWorks(entries)).toHaveLength(2);
  });

  it('无来源编号的本地曲目按标题区分', () => {
    const entries = [
      makeEntry({ kind: 'local', title: '曲目1', album: '社团X' }),
      makeEntry({ kind: 'local', title: '曲目2', album: '社团X' }),
    ];
    expect(aggregateTopWorks(entries)).toHaveLength(2);
  });

  it('按播放次数排序，次数相同再看时长，并限制条数', () => {
    const entries = [
      makeEntry({ sourceId: 'RJ1', title: '作品1', playCount: 1, listenedSeconds: 9999 }),
      makeEntry({ sourceId: 'RJ2', title: '作品2', playCount: 5, listenedSeconds: 60 }),
      makeEntry({ sourceId: 'RJ3', title: '作品3', playCount: 3, listenedSeconds: 600 }),
    ];
    const top = aggregateTopWorks(entries, 2);
    expect(top.map((t) => t.rep.title)).toEqual(['作品2', '作品3']);
  });

  it('代表条目优先保留带封面的那条', () => {
    const entries = [
      makeEntry({ sourceId: 'RJ9', title: '作品', coverUrl: undefined, listenedSeconds: 60 }),
      makeEntry({ sourceId: 'RJ9', title: '作品', coverUrl: 'https://x/cover.jpg', listenedSeconds: 30 }),
    ];
    expect(aggregateTopWorks(entries)[0].rep.coverUrl).toBe('https://x/cover.jpg');
  });

  it('workKeyOf：优先 RJ，其次 workId，最后标题+专辑', () => {
    expect(workKeyOf(makeEntry({ kind: 'local', sourceId: 'rj123', workId: 9 }))).toBe('rj:RJ123');
    expect(workKeyOf(makeEntry({ kind: 'online', workId: 9 }))).toBe('work:9');
    expect(workKeyOf(makeEntry({ kind: 'local', title: '曲目', album: '专辑' }))).toBe('track:曲目|专辑');
  });
});

describe('buildDailyTotals', () => {
  it('把归档与现存明细按天相加', () => {
    const dayTs = new Date('2026-03-01T00:00:00').getTime();
    const entries = [makeEntry({
      playedAt: dayTs,
      listenedSeconds: 30,
      dailyListened: { '2026-03-01': 30 },
    })];
    const perDay = buildDailyTotals(entries, { '2026-03-01': 90, '2026-02-01': 45 });
    expect(perDay.get(dayTs)).toBe(120);
    expect(perDay.size).toBe(2);
  });

  it('忽略非法日期与 0 值', () => {
    const perDay = buildDailyTotals([], { 'not-a-date': 10, '2026-04-01': 0 });
    expect(perDay.size).toBe(0);
  });
});
