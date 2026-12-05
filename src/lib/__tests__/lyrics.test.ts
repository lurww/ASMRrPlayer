import { describe, it, expect } from 'vitest';
import {
  parseLrc,
  parseCueSubtitles,
  parseAss,
  parseTimedText,
  parseSubtitle,
  stripCueFormat,
  fileExtOf,
  isSubtitleFile,
} from '../lyrics';

describe('fileExtOf / isSubtitleFile', () => {
  it('取小写扩展名，无扩展名返回空串', () => {
    expect(fileExtOf('Track.VTT')).toBe('vtt');
    expect(fileExtOf('a.b.lrc')).toBe('lrc');
    expect(fileExtOf('.hidden')).toBe(''); // 隐藏文件不算带扩展名
    expect(fileExtOf('noext')).toBe('');
  });

  it('常见字幕扩展名判定', () => {
    expect(isSubtitleFile('track.vtt')).toBe(true);
    expect(isSubtitleFile('track.LRC')).toBe(true);
    expect(isSubtitleFile('track.srt')).toBe(true);
    expect(isSubtitleFile('track.ass')).toBe(true);
    expect(isSubtitleFile('track.mp3')).toBe(false);
    expect(isSubtitleFile('track.txt')).toBe(false);
  });
});

describe('parseLrc', () => {
  it('解析 [mm:ss.xx] 并忽略元信息与空行', () => {
    const content = [
      '[ti:标题]',
      '[ar:社团]',
      '[00:02.50]第一句',
      '[00:05]第二句',
      '',
    ].join('\n');
    expect(parseLrc(content)).toEqual([
      { time: 2.5, text: '第一句' },
      { time: 5, text: '第二句' },
    ]);
  });

  it('乱序行按时间排序', () => {
    const content = '[00:10.00]后\n[00:01.00]前';
    expect(parseLrc(content).map((l) => l.text)).toEqual(['前', '后']);
  });
});

describe('parseCueSubtitles（VTT / SRT）', () => {
  it('解析 VTT：跳过 WEBVTT 头，支持无小时的时间轴', () => {
    const content = [
      'WEBVTT',
      '',
      '00:01.000 --> 00:03.000',
      '你好',
      '',
      '00:04.500 --> 00:06.000',
      '再见',
    ].join('\n');
    expect(parseCueSubtitles(content)).toEqual([
      { time: 1, text: '你好' },
      { time: 4.5, text: '再见' },
    ]);
  });

  it('解析 SRT：跳过序号，逗号毫秒与多行正文', () => {
    const content = [
      '1',
      '00:00:01,000 --> 00:00:04,000',
      '第一行',
      '第二行',
      '',
      '2',
      '00:00:05,000 --> 00:00:08,000',
      '第三行',
    ].join('\n');
    expect(parseCueSubtitles(content)).toEqual([
      { time: 1, text: '第一行\n第二行' },
      { time: 5, text: '第三行' },
    ]);
  });

  it('去掉 <i> / <v 声优> 等标签', () => {
    const content = '00:01.000 --> 00:02.000\n<v 声优>「<i>你好</i>」';
    expect(parseCueSubtitles(content)[0].text).toBe('「你好」');
  });

  it('没有时间轴的内容返回空数组', () => {
    expect(parseCueSubtitles('纯文本内容\n没有时间轴')).toEqual([]);
  });
});

describe('parseAss', () => {
  const header = [
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ].join('\n');

  it('解析 Dialogue 行并去掉样式标签、转换 \\N 换行', () => {
    const content = [
      header,
      'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\i1}第一句{\\i0}',
      'Dialogue: 0,0:00:05.50,0:00:08.00,Default,,0,0,0,,第二句\\N换行\\h空格',
    ].join('\n');
    expect(parseAss(content)).toEqual([
      { time: 1, text: '第一句' },
      { time: 5.5, text: '第二句\n换行 空格' },
    ]);
  });

  it('Text 字段里的逗号不被截断', () => {
    const content = `${header}\nDialogue: 0,0:00:02.00,0:00:04.00,Default,,0,0,0,,你好,世界`;
    expect(parseAss(content)[0].text).toBe('你好,世界');
  });

  it('无 Dialogue 行返回空', () => {
    expect(parseAss(header)).toEqual([]);
  });
});

describe('stripCueFormat', () => {
  it('ASS：去掉段头 / 结构行，保留 Dialogue 正文', () => {
    const content = [
      '[Script Info]',
      'ScriptType: v4.00+',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\i1}你好{\\i0}',
    ].join('\n');
    const text = stripCueFormat(content);
    expect(text).not.toContain('[Events]');
    expect(text).not.toContain('Dialogue:');
    expect(text).toContain('你好');
  });

  it('MicroDVD：去掉 {start}{end} 帧号前缀', () => {
    expect(stripCueFormat('{100}{200}第一句\n{300}{400}第二句')).toBe('第一句\n第二句');
  });

  it('VTT / SRT：去掉头、序号、时间轴与标签', () => {
    const content = ['WEBVTT', '', '1', '00:00:01.000 --> 00:00:02.000', '<i>台词</i>'].join('\n');
    expect(stripCueFormat(content)).toBe('台词');
  });
});

describe('parseTimedText 对 MicroDVD（.sub）', () => {
  it('不做同步解析（返回空，交给纯文本兜底）', () => {
    expect(parseTimedText('{100}{200}hi', 'sub')).toEqual([]);
  });
});

describe('parseTimedText / parseSubtitle', () => {
  it('按格式分发到对应解析器', () => {
    expect(parseTimedText('[00:01.00]a', 'lrc')).toEqual([{ time: 1, text: 'a' }]);
    expect(parseTimedText('00:01.000 --> 00:02.000\nb', 'vtt')).toEqual([{ time: 1, text: 'b' }]);
    expect(parseTimedText('00:00:01,000 --> 00:00:02,000\nc', 'srt')).toEqual([{ time: 1, text: 'c' }]);
    expect(parseTimedText('', 'txt')).toEqual([]);
  });

  it('parseSubtitle 用文件名扩展名选格式并返回大写格式名', () => {
    const vtt = parseSubtitle('00:01.000 --> 00:02.000\n台词', 'track.vtt');
    expect(vtt.format).toBe('VTT');
    expect(vtt.lines[0].text).toBe('台词');

    const unknown = parseSubtitle('随便写点', 'note');
    expect(unknown.format).toBe('TXT');
    expect(unknown.lines).toEqual([]);
  });
});
