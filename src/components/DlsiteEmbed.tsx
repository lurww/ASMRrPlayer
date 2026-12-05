// 应用内 DLsite 页面容器（原生 WebContentsView）
// 主进程创建原生子视图，这里只负责「占位 + 把位置/大小同步过去」。
// 不用 <webview>：渲染进程的 CSP 没有 frame-src，<webview> 走嵌入式 frame 路径会被拦成空白页。
//
// 使用方：正在播放页的 DLsite 详情 tab、在线发现的 DLsite 作品详情。
import { useEffect, useRef } from 'react';

export default function DlsiteEmbed({ url, reloadToken }: { url: string; reloadToken?: number }) {
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || !window.electronAPI) return;

    const rectOf = () => {
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    };

    void window.electronAPI.dlsite.embedOpen({ url, rect: rectOf() });

    // 布局变化 / 窗口缩放 / 外层滚动时都要重新贴合原生视图
    let raf = 0;
    const sync = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        void window.electronAPI?.dlsite.embedBounds(rectOf());
      });
    };

    const ro = new ResizeObserver(sync);
    ro.observe(el);
    window.addEventListener('resize', sync);
    window.addEventListener('scroll', sync, true);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync, true);
      if (raf) cancelAnimationFrame(raf);
      void window.electronAPI?.dlsite.embedClose();
    };
  }, [url]);

  // 刷新：不重建视图，直接让主进程重新加载
  useEffect(() => {
    const el = boxRef.current;
    if (!reloadToken || !el || !window.electronAPI) return;
    const r = el.getBoundingClientRect();
    void window.electronAPI.dlsite.embedOpen({
      url,
      rect: {
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
      reload: true,
    });
  }, [reloadToken, url]);

  return <div ref={boxRef} className="flex-1 min-h-0" />;
}
