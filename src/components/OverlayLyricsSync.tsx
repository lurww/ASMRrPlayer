import { useEffect, useMemo, useRef, useState } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { useThemeStore } from '../stores/themeStore';
import { useLyrics } from '../hooks/useLyrics';
import { circleNameOf } from '../lib/circleName';
import { offsetForTrack, loadLyricOffsetsOnce } from '../lib/lyricOffset';
import { buildOverlayLyricsPayload, overlayPayloadSignature } from '../lib/overlayLyrics';

/**
 * 悬浮歌词的全局数据源。
 * 之前这份逻辑在播放页的歌词面板里，离开播放页（或关闭正在播放页）后就会停止推送，
 * 表现为「悬浮歌词一段时间后不再滚动」。挂在 App 根节点后，只要悬浮窗开着就持续同步。
 */
export default function OverlayLyricsSync() {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const theme = useThemeStore((s) => s.theme);

  /** 悬浮窗是否可见 / 是否曾经打开过（没打开过就不必为每首歌读字幕） */
  const [overlayOn, setOverlayOn] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  /** 上一次推送的内容签名：内容没变就不走 IPC */
  const lastSignature = useRef('');
  /** 字幕偏移是否已读盘：读盘完成后要重算一次 payload，否则重启后偏移不生效 */
  const [offsetsReady, setOffsetsReady] = useState(false);

  useEffect(() => {
    let alive = true;
    void loadLyricOffsetsOnce().then(() => { if (alive) setOffsetsReady(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const off = window.electronAPI?.onOverlayVisibility?.((visible) => {
      setOverlayOn(visible);
      if (visible) {
        setEverOpened(true);
        // 重新打开时强制补一帧，避免内容与上次相同而被签名去重跳过
        lastSignature.current = '';
      }
    });
    return () => off?.();
  }, []);

  const lyrics = useLyrics(everOpened ? currentTrack : null);

  const payload = useMemo(
    () => buildOverlayLyricsPayload({
      lines: lyrics.status === 'synced' ? lyrics.lines : [],
      currentTime,
      offset: offsetForTrack(currentTrack),
      title: currentTrack?.title ?? '',
      subtitle: currentTrack ? circleNameOf(currentTrack) : '',
      playing: isPlaying,
      theme,
    }),
    [lyrics, currentTime, currentTrack, isPlaying, theme, offsetsReady],
  );

  useEffect(() => {
    if (!overlayOn) return;
    const sig = overlayPayloadSignature(payload);
    if (sig === lastSignature.current) return;
    lastSignature.current = sig;
    void window.electronAPI?.overlayUpdate?.(payload);
  }, [overlayOn, payload]);

  return null;
}
