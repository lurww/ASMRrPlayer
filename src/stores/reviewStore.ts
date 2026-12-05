// 「我的评价」的 UI 侧 store
// reviewCache 负责存储与网络同步；这里把内存缓存暴露成可订阅的状态，
// 让热门推荐 / 最新收录 / 收藏列表能实时显示「已评价 / 在听 / 听完」等标记。

import { create } from 'zustand';
import {
  loadAllReviews,
  onReviewsChanged,
  syncReviewsFromServer,
  type MyReview,
  type SyncReviewsResult,
} from '../lib/reviewCache';

interface ReviewStore {
  /** key = String(workId) */
  reviews: Record<string, MyReview>;
  ready: boolean;
  /** 从本地缓存加载一次（启动时调用） */
  load: () => Promise<void>;
  /** 主动从 asmr.one 同步并刷新 */
  sync: (preferredEndpoint?: string) => Promise<SyncReviewsResult>;
}

export const useReviewStore = create<ReviewStore>((set) => ({
  reviews: {},
  ready: false,

  async load() {
    const all = await loadAllReviews();
    set({ reviews: all, ready: true });
  },

  async sync(preferredEndpoint) {
    const result = await syncReviewsFromServer(preferredEndpoint);
    const all = await loadAllReviews();
    set({ reviews: all, ready: true });
    return result;
  },
}));

// 本地保存或后台同步完成后，自动把最新快照推给订阅者
onReviewsChanged(() => {
  void loadAllReviews().then((all) => {
    useReviewStore.setState({ reviews: all, ready: true });
  });
});
