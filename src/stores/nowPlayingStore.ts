// 「正在播放」全屏页的开关（与播放状态分离，避免污染 playerStore）
import { create } from 'zustand';

interface NowPlayingState {
  open: boolean;
  openPage: () => void;
  closePage: () => void;
  togglePage: () => void;
}

export const useNowPlayingStore = create<NowPlayingState>((set, get) => ({
  open: false,
  openPage: () => set({ open: true }),
  closePage: () => set({ open: false }),
  togglePage: () => set({ open: !get().open }),
}));
