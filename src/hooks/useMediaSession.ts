// 系统媒体控制（Windows SMTC）：把当前曲目与播放状态同步到 mediaSession，
// 让系统媒体键 / 媒体面板的播放、暂停、上一首、下一首可用。
import { useEffect } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { resolveTrackCover } from '../lib/trackCover';

const ACTIONS = [
  'play', 'pause', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'stop',
] as const;

export function useMediaSession(): void {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const albums = useLibraryStore((s) => s.albums);

  // 曲目 / 封面变化 → 更新系统媒体面板信息
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    if (!currentTrack) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
      return;
    }
    const cover = resolveTrackCover(currentTrack, albums);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title || currentTrack.fileName,
      artist: currentTrack.artist || '',
      album: currentTrack.album || '',
      artwork: cover ? [{ src: cover }] : [],
    });
  }, [currentTrack, albums]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  }, [isPlaying]);

  // 系统媒体键 / 媒体面板按钮 → 统一走 playerStore
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const player = () => usePlayerStore.getState();
    const settings = () => useSettingsStore.getState();

    navigator.mediaSession.setActionHandler('play', () => { void player().play(); });
    navigator.mediaSession.setActionHandler('pause', () => player().pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => { void player().prev(); });
    navigator.mediaSession.setActionHandler('nexttrack', () => { void player().next(); });
    navigator.mediaSession.setActionHandler('seekbackward', () => player().seekBackward(settings().skipBackwardSeconds));
    navigator.mediaSession.setActionHandler('seekforward', () => player().seekForward(settings().skipForwardSeconds));
    navigator.mediaSession.setActionHandler('stop', () => player().pause());

    return () => {
      for (const action of ACTIONS) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch { /* 部分动作不支持 */ }
      }
    };
  }, []);
}
