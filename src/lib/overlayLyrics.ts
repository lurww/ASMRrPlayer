// 悬浮歌词快照：从完整歌词里截取「当前行 ± 1 行」，并生成用于去重的签名。
// 放在纯函数里，便于单测，也让悬浮窗同步逻辑不依赖播放页是否挂载。
import type { LyricLine } from './lyrics';
import type { OverlayLyricsPayload } from '../env.d';

/** 当前行判定：与播放页歌词面板保持一致（0.15s 提前量） */
export function findActiveLyricIndex(
  lines: LyricLine[],
  currentTime: number,
  offset = 0,
): number {
  let idx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].time + offset <= currentTime + 0.15) idx = i;
    else break;
  }
  return idx;
}

export function buildOverlayLyricsPayload(params: {
  lines: LyricLine[];
  currentTime: number;
  offset?: number;
  title: string;
  subtitle: string;
  playing: boolean;
  theme: 'dark' | 'light';
}): OverlayLyricsPayload {
  const { lines, currentTime, offset = 0, title, subtitle, playing, theme } = params;
  const activeIndex = findActiveLyricIndex(lines, currentTime, offset);

  let windowLines: { text: string; active: boolean }[] = [];
  if (activeIndex >= 0) {
    const start = Math.max(0, activeIndex - 1);
    const end = Math.min(lines.length, activeIndex + 2);
    windowLines = lines.slice(start, end).map((line, i) => ({
      text: line.text,
      active: start + i === activeIndex,
    }));
  }

  return { title, subtitle, lines: windowLines, playing, theme };
}

/** 内容签名：只有可见内容变化时才推送 IPC，避免随 currentTime 每帧发送 */
export function overlayPayloadSignature(payload: OverlayLyricsPayload): string {
  return [
    payload.title,
    payload.subtitle,
    payload.playing ? '1' : '0',
    payload.theme,
    payload.lines.map((l) => `${l.active ? '1' : '0'}${l.text}`).join('\u0001'),
  ].join('\u0002');
}
