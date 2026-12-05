// 全局播放快捷键（窗口级，不抢占系统快捷键）
// 空格：播放 / 暂停；← / →：快退 / 快进；Alt + ← / →：上一首 / 下一首
import { useEffect } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { useSettingsStore } from '../stores/settingsStore';

const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** 输入框 / 可编辑区域不拦截按键；按钮交给快捷键接管（空格会 preventDefault，避免按钮被重复触发） */
function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return INTERACTIVE_TAGS.has(target.tagName);
}

export function usePlaybackHotkeys(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey) return;
      if (isInteractiveTarget(e.target)) return;

      const player = usePlayerStore.getState();
      // 没有在播内容时不拦截按键：保留方向键滚动等默认行为
      if (!player.currentTrack) return;
      const { skipForwardSeconds, skipBackwardSeconds } = useSettingsStore.getState();

      if (e.key === ' ') {
        if (e.repeat) return;
        e.preventDefault();
        void player.toggle();
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.altKey) void player.prev();
        else player.seekBackward(skipBackwardSeconds);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (e.altKey) void player.next();
        else player.seekForward(skipForwardSeconds);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
