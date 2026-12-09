// 「加入播放列表」按钮：弹出已有列表，或新建一个并加入
// 支持 iconOnly（表格行内使用）；菜单用 fixed 定位，避免被表格/滚动容器的 overflow 裁剪。
import { useEffect, useRef, useState } from 'react';
import type { Track } from '@shared/types';
import { usePlaylistStore } from '../stores/playlistStore';
import { usePlayerStore } from '../stores/playerStore';

const MENU_WIDTH = 208; // w-52

type Anchor = { top: number; left: number };

export default function AddToPlaylistButton({
  tracks,
  label = '加入列表',
  className = '',
  iconOnly = false,
}: {
  tracks: Track[];
  label?: string;
  className?: string;
  iconOnly?: boolean;
}) {
  const playlists = usePlaylistStore((s) => s.playlists);
  const loaded = usePlaylistStore((s) => s.loaded);
  const load = usePlaylistStore((s) => s.load);
  const create = usePlaylistStore((s) => s.create);
  const addTracks = usePlaylistStore((s) => s.addTracks);

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<Anchor | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastPos, setToastPos] = useState<Anchor | null>(null);

  useEffect(() => { void load(); }, [load]);

  // 点击外部 / 滚动 / 改变窗口大小时关闭菜单
  useEffect(() => {
    if (!menuPos) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setMenuPos(null);
    };
    const close = () => setMenuPos(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuPos(null); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menuPos]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  if (tracks.length === 0) return null;

  const anchorOf = (): Anchor | null => {
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - MENU_WIDTH - 8));
    return { top: rect.bottom + 4, left };
  };

  const showToast = (msg: string) => {
    const pos = anchorOf();
    if (pos) setToastPos(pos);
    setToast(msg);
  };

  const toggle = () => {
    if (menuPos) { setMenuPos(null); return; }
    const pos = anchorOf();
    if (pos) setMenuPos(pos);
  };

  const addTo = (id: string) => {
    const added = addTracks(id, tracks);
    setMenuPos(null);
    showToast(added > 0 ? `已加入 ${added} 首` : '曲目已在该列表中');
  };

  const createAndAdd = () => {
    const id = create();
    const added = addTracks(id, tracks);
    setMenuPos(null);
    showToast(added > 0 ? `已新建列表并加入 ${added} 首` : '列表已创建');
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className={className}
        title="把曲目加入播放列表"
      >
        {iconOnly ? '＋' : `＋ ${label}`}
      </button>

      {menuPos && (
        <div
          ref={menuRef}
          style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, width: MENU_WIDTH }}
          className="max-h-64 overflow-y-auto rounded-xl bg-surface-container-high border border-outline-variant/60 shadow-2xl p-1.5 z-40"
        >
          {!loaded && <p className="px-2 py-2 text-[11px] text-on-surface-variant">加载列表…</p>}
          {loaded && playlists.length === 0 && (
            <p className="px-2 py-2 text-[11px] text-on-surface-variant">还没有播放列表</p>
          )}

          {/* 临时队列：不落盘，播放新专辑会被替换 */}
          <button
            type="button"
            onClick={() => {
              const added = usePlayerStore.getState().addToQueue(tracks);
              setMenuPos(null);
              showToast(added > 0 ? `已加入播放队列 ${added} 首` : '曲目已在播放队列中');
            }}
            className="w-full px-2 py-1.5 rounded-lg text-left text-xs text-primary hover:bg-surface-bright transition-colors"
          >
            ▶ 加入正在播放队列
          </button>
          <div className="my-1 border-t border-outline-variant/40" />
          {playlists.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => addTo(p.id)}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-xs text-on-surface-variant hover:bg-surface-bright hover:text-on-surface transition-colors"
            >
              <span className="flex-1 truncate">{p.name}</span>
              <span className="text-[11px] tabular-nums">{p.tracks.length}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={createAndAdd}
            className="w-full mt-1 px-2 py-1.5 rounded-lg text-left text-xs text-primary hover:bg-surface-bright transition-colors border-t border-outline-variant/40"
          >
            ＋ 新建列表并加入
          </button>
        </div>
      )}

      {toast && toastPos && (
        <p
          style={{ position: 'fixed', top: toastPos.top, left: toastPos.left }}
          className="text-[11px] text-primary whitespace-nowrap z-40 bg-surface-container-high rounded-md px-2 py-1 shadow-lg"
        >
          {toast}
        </p>
      )}
    </>
  );
}
