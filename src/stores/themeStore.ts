// 主题状态 — zustand + electron-store 持久化
import { create } from 'zustand';

type ThemeMode = 'dark' | 'light';

interface ThemeState {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (t: ThemeMode) => void;
  initTheme: () => Promise<void>;
}

function applyThemeClass(theme: ThemeMode) {
  const root = document.documentElement;
  root.classList.remove('dark', 'light');
  root.classList.add(theme);
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: 'dark', // 默认暗色

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    set({ theme: next });
    applyThemeClass(next);
    // 持久化
    if (window.electronAPI) {
      window.electronAPI.store.set('theme', next).catch(() => {});
    }
  },

  setTheme: (t) => {
    set({ theme: t });
    applyThemeClass(t);
    if (window.electronAPI) {
      window.electronAPI.store.set('theme', t).catch(() => {});
    }
  },

  initTheme: async () => {
    // electron-store 里存的优先，否则用系统偏好，最后 fallback dark
    let stored: ThemeMode | undefined;
    if (window.electronAPI) {
      try {
        stored = await window.electronAPI.store.get<ThemeMode>('theme');
      } catch { /* ignore */ }
    }
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
    const theme: ThemeMode = stored || (prefersLight ? 'light' : 'dark');
    set({ theme });
    applyThemeClass(theme);
  }
}));
