import { describe, it, expect } from 'vitest';
import { pickEmbeddedLyrics, looksLikeLrc } from '@shared/embeddedLyrics';
import { parseTimedText } from '../lyrics';

describe('looksLikeLrc', () => {
  it('识别 [mm:ss] / [mm:ss.xx] 时间轴', () => {
    expect(looksLikeLrc('[00:12.50]你好')).toBe(true);
    expect(looksLikeLrc('[01:02]你好')).toBe(true);
    expect(looksLikeLrc('只是纯文本\n第二行')).toBe(false);
    expect(looksLikeLrc('[ti:标题]')).toBe(false);
  });
});

describe('pickEmbeddedLyrics', () => {
  it('兼容旧版 string[] 结构', () => {
    const lyrics = pickEmbeddedLyrics({ lyrics: ['  第一句\n第二句  '] });
    expect(lyrics).toEqual({ format: 'txt', content: '第一句\n第二句' });
  });

  it('兼容新版 { text, language } 结构', () => {
    const lyrics = pickEmbeddedLyrics({
      lyrics: [{ text: '第一句', language: 'jpn' }, { text: '第二句', language: 'chi' }],
    });
    expect(lyrics).toEqual({ format: 'txt', content: '第一句' });
  });

  it('多条时优先带时间轴的 LRC', () => {
    const lyrics = pickEmbeddedLyrics({
      lyrics: ['纯文本歌词', { text: '[00:01.00]同步歌词' }],
    });
    expect(lyrics?.format).toBe('lrc');
    expect(lyrics?.content).toContain('[00:01.00]');
  });

  it('清理 NUL 填充与 CRLF', () => {
    expect(pickEmbeddedLyrics({ lyrics: ['\u0000你好\r\n世界\u0000'] }))
      .toEqual({ format: 'txt', content: '你好\n世界' });
  });

  it('空内容 / 非法输入返回 null', () => {
    expect(pickEmbeddedLyrics(null)).toBeNull();
    expect(pickEmbeddedLyrics({})).toBeNull();
    expect(pickEmbeddedLyrics({ lyrics: [] })).toBeNull();
    expect(pickEmbeddedLyrics({ lyrics: ['   ', ''] })).toBeNull();
    expect(pickEmbeddedLyrics({ lyrics: 'not-array' })).toBeNull();
    expect(pickEmbeddedLyrics({ lyrics: [null, 42] })).toBeNull();
  });

  it('内嵌 LRC 能被后续时间轴解析器解析', () => {
    const lyrics = pickEmbeddedLyrics({ lyrics: ['[00:02.00]第一句\n[00:05.00]第二句'] });
    expect(lyrics?.format).toBe('lrc');
    const lines = parseTimedText(lyrics!.content, lyrics!.format);
    expect(lines).toEqual([
      { time: 2, text: '第一句' },
      { time: 5, text: '第二句' },
    ]);
  });
});
