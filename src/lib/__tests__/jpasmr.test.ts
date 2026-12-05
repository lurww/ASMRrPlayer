import { describe, it, expect } from 'vitest';
import {
  isHlsStreamUrl,
  jpAsmrItemToWork,
  jpAsmrPageOffset,
  parseJpAsmrChapterUrl,
  type JpAsmrSearchItem,
} from '@shared/jpasmr';

describe('parseJpAsmrChapterUrl', () => {
  it('解析章节起止时间与文件信息', () => {
    const url = 'https://v.weeab0o.xyz/RJ01750186.m3u8#eara-chapter=0,510000&file=01_xxx.m4a&download=https%3A%2F%2Fts.buzzheavier.com%2Fd%2Fabc';
    const chapter = parseJpAsmrChapterUrl(url);
    expect(chapter).not.toBeNull();
    expect(chapter!.m3u8Url).toBe('https://v.weeab0o.xyz/RJ01750186.m3u8');
    expect(chapter!.startMs).toBe(0);
    expect(chapter!.endMs).toBe(510000);
    expect(chapter!.fileName).toBe('01_xxx.m4a');
    expect(chapter!.downloadUrl).toBe('https://ts.buzzheavier.com/d/abc');
  });

  it('最后一章结束时间为空 → endMs = null（播放到文件结尾）', () => {
    const chapter = parseJpAsmrChapterUrl('https://v.weeab0o.xyz/RJ01750186.m3u8#eara-chapter=300000,');
    expect(chapter).not.toBeNull();
    expect(chapter!.startMs).toBe(300000);
    expect(chapter!.endMs).toBeNull();
  });

  it('没有 #eara-chapter 片段时返回 null', () => {
    expect(parseJpAsmrChapterUrl('https://v.weeab0o.xyz/RJ01750186.m3u8')).toBeNull();
    expect(parseJpAsmrChapterUrl('https://example.com/a.m4a')).toBeNull();
    expect(parseJpAsmrChapterUrl('')).toBeNull();
  });

  it('非法起始时间返回 null', () => {
    expect(parseJpAsmrChapterUrl('https://v.weeab0o.xyz/a.m3u8#eara-chapter=abc,100')).toBeNull();
  });
});

describe('isHlsStreamUrl', () => {
  it('识别 m3u8（含 fragment）', () => {
    expect(isHlsStreamUrl('https://v.weeab0o.xyz/a.m3u8#eara-chapter=0,1000')).toBe(true);
    expect(isHlsStreamUrl('https://v.weeab0o.xyz/a.m3u8')).toBe(true);
    expect(isHlsStreamUrl('https://example.com/a.m4a')).toBe(false);
  });
});

describe('jpAsmrItemToWork', () => {
  const base: JpAsmrSearchItem = {
    workId: 151986,
    rj: 'RJ01750186',
    title: 'テスト作品',
    circle: 'サークル',
    cvs: ['声優A'],
    tagDetails: [
      { originalName: '耳舐め', names: { 'zh-CN': '舔耳' } },
      { originalName: '囁き' },
    ],
    mainCoverUrl: 'https://pic.weeabo0.xyz/cover.jpg',
    releaseDate: '2025-06-01',
  };

  it('映射为通用作品结构', () => {
    const work = jpAsmrItemToWork(base);
    expect(work.id).toBe(151986);
    expect(work.source_id).toBe('RJ01750186');
    expect(work.title).toBe('テスト作品');
    expect(work.circle?.name).toBe('サークル');
    expect(work.vas?.[0]?.name).toBe('声優A');
    expect(work.tags?.map((t) => t.name)).toEqual(['舔耳', '囁き']);
    expect(work.mainCoverUrl).toBe('https://pic.weeabo0.xyz/cover.jpg');
    expect(work.release).toBe('2025-06-01');
  });

  it('workId 缺失时用 RJ 号数字兜底', () => {
    const work = jpAsmrItemToWork({ ...base, workId: undefined });
    expect(work.id).toBe(1750186);
  });
});

describe('jpAsmrPageOffset', () => {
  it('按页码换算 offset', () => {
    expect(jpAsmrPageOffset(1, 24)).toBe(0);
    expect(jpAsmrPageOffset(3, 24)).toBe(48);
    expect(jpAsmrPageOffset(0, 24)).toBe(0);
  });
});
