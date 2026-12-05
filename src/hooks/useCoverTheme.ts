// 当前封面 → 主题强调色（应用在根节点的 --primary 上）
import { useEffect } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { useThemeStore } from '../stores/themeStore';
import { resolveTrackCover } from '../lib/trackCover';
import { applyAccentVars, extractCoverAccent } from '../lib/coverColor';

export function useCoverTheme(): void {
  const track = usePlayerStore((s) => s.currentTrack);
  const albums = useLibraryStore((s) => s.albums);
  const enabled = useSettingsStore((s) => s.coverThemeEnabled);
  const theme = useThemeStore((s) => s.theme);

  const coverUrl = enabled ? resolveTrackCover(track, albums) : undefined;

  useEffect(() => {
    // 关掉开关 / 没有封面时立刻恢复主题默认色，不能留着上一首作品的强调色
    if (!coverUrl) {
      applyAccentVars(null);
      return;
    }
    let alive = true;
    void extractCoverAccent(coverUrl, theme === 'dark').then((accent) => {
      // 切歌 / 切主题太快时，旧结果不能覆盖新封面
      if (alive) applyAccentVars(accent);
    });
    return () => { alive = false; };
  }, [coverUrl, theme]);
}
