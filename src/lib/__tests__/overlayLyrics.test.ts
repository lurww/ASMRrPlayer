import { describe, it, expect } from 'vitest';
import { buildOverlayLyricsPayload, findActiveLyricIndex, overlayPayloadSignature } from '../overlayLyrics';
import type { LyricLine } from '../lyrics';

const lines: LyricLine[] = [
  { time: 1, text: '第一行' },
  { time: 5, text: '第二行' },
  { time: 9, text: '第三行' },
  { time: 13, text: '第四行' },
  { time: 17, text: '第五行' },
];

function payloadAt(currentTime: number, offset = 0) {
  return buildOverlayLyricsPayload({
    lines,
    currentTime,
    offset,
    title: '作品',
    subtitle: '社团',
    playing: true,
    theme: 'dark',
  });
}

describe('findActiveLyricIndex', () => {
  it('第一句之前没有当前行', () => {
    expect(findActiveLyricIndex(lines, 0)).toBe(-1);
  });

  it('命中最后一句之后保持最后一行', () => {
    expect(findActiveLyricIndex(lines, 4.8)).toBe(0);
    expect(findActiveLyricIndex(lines, 5)).toBe(1);
    expect(findActiveLyricIndex(lines, 99)).toBe(4);
  });

  it('偏移会影响当前行判定（正数延后、负数提前）', () => {
    expect(findActiveLyricIndex(lines, 4.5, 0)).toBe(0);
    expect(findActiveLyricIndex(lines, 4.5, 1)).toBe(0);
    expect(findActiveLyricIndex(lines, 4.5, -1)).toBe(1);
  });
});

describe('buildOverlayLyricsPayload', () => {
  it('取当前行前后各一行，只有当前行标记 active', () => {
    const p = payloadAt(9.2);
    expect(p.lines).toEqual([
      { text: '第二行', active: false },
      { text: '第三行', active: true },
      { text: '第四行', active: false },
    ]);
    expect(p.title).toBe('作品');
    expect(p.playing).toBe(true);
    expect(p.theme).toBe('dark');
  });

  it('开头 / 结尾自动收窄窗口', () => {
    expect(payloadAt(1.2).lines).toHaveLength(2);
    expect(payloadAt(17.1).lines).toEqual([
      { text: '第四行', active: false },
      { text: '第五行', active: true },
    ]);
  });

  it('还没到第一句时不给歌词行（悬浮窗显示暂无字幕）', () => {
    expect(payloadAt(0).lines).toEqual([]);
  });

  it('空歌词文件不会崩', () => {
    const p = buildOverlayLyricsPayload({
      lines: [], currentTime: 10, title: 't', subtitle: '', playing: false, theme: 'light',
    });
    expect(p.lines).toEqual([]);
  });
});

describe('overlayPayloadSignature', () => {
  it('内容相同签名一致，可在 currentTime 每帧变化时去重', () => {
    expect(overlayPayloadSignature(payloadAt(9.2))).toBe(overlayPayloadSignature(payloadAt(9.6)));
  });

  it('当前行 / 播放状态 / 主题变化都会改变签名', () => {
    const base = overlayPayloadSignature(payloadAt(9.2));
    expect(overlayPayloadSignature(payloadAt(13.2))).not.toBe(base);

    const paused = { ...payloadAt(9.2), playing: false };
    expect(overlayPayloadSignature(paused)).not.toBe(base);

    const light = { ...payloadAt(9.2), theme: 'light' as const };
    expect(overlayPayloadSignature(light)).not.toBe(base);
  });
});
