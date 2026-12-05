// 播放列表页面：真实歌单的创建 / 重命名 / 删除 / 曲目管理 / 播放
import { useEffect, useState } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { usePlaylistStore, trackKeyOf } from '../stores/playlistStore';
import type { Playlist } from '../stores/playlistStore';

function fmtDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString();
  } catch {
    return '';
  }
}

export default function PlaylistsPage() {
  const playlists = usePlaylistStore((s) => s.playlists);
  const loaded = usePlaylistStore((s) => s.loaded);
  const load = usePlaylistStore((s) => s.load);
  const create = usePlaylistStore((s) => s.create);
  const rename = usePlaylistStore((s) => s.rename);
  const remove = usePlaylistStore((s) => s.remove);
  const addTracks = usePlaylistStore((s) => s.addTracks);
  const removeTrack = usePlaylistStore((s) => s.removeTrack);
  const moveTrack = usePlaylistStore((s) => s.moveTrack);
  const playAll = usePlaylistStore((s) => s.playAll);

  const queue = usePlayerStore((s) => s.playlist);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playAt = usePlayerStore((s) => s.playAt);
  const clearQueue = usePlayerStore((s) => s.clearQueue);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** 是否在查看「正在播放」临时队列 */
  const [queueView, setQueueView] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const selected: Playlist | undefined = selectedId
    ? playlists.find((p) => p.id === selectedId)
    : undefined;

  // 进入详情时把名称草稿同步为当前名称
  useEffect(() => {
    setNameDraft(selected?.name ?? '');
    setConfirmDelete(false);
  }, [selected?.id, selected?.name]);

  const handleCreate = () => {
    const id = create();
    setSelectedId(id);
  };

  /** 把当前播放队列整体存成一个新列表 */
  const handleSaveQueue = () => {
    if (queue.length === 0) return;
    const id = create(`播放队列 ${fmtDate(Date.now())}`);
    const added = addTracks(id, queue);
    setQueueView(false);
    setSelectedId(id);
    setToast(`已保存 ${added} 首曲目`);
  };

  if (!loaded) {
    return <div className="text-sm text-on-surface-variant py-10">加载播放列表…</div>;
  }

  // ============ 正在播放队列（临时列表） ============
  if (queueView) {
    const nowName = currentTrack?.fileName || currentTrack?.title || '';
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            onClick={() => setQueueView(false)}
            className="text-sm text-on-surface-variant hover:text-primary transition-colors"
          >
            ← 返回列表
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={handleSaveQueue}
              disabled={queue.length === 0}
              className="m3-button disabled:opacity-40 disabled:cursor-not-allowed"
            >
              存为播放列表
            </button>
            <button
              onClick={() => { clearQueue(); setQueueView(false); setToast('队列已清空'); }}
              className="px-3 h-9 rounded-full text-xs text-error hover:bg-surface-container-high transition-colors"
            >
              清空队列
            </button>
          </div>
        </div>

        <div>
          <h2 className="text-xl font-bold text-on-surface">正在播放</h2>
          <p className="text-xs text-on-surface-variant mt-1">
            临时队列 · 共 {queue.length} 首{nowName ? ` · 当前 ${nowName}` : ''}；播放新的专辑会替换它
          </p>
        </div>

        {queue.length === 0 ? (
          <div className="m3-surface p-12 text-center">
            <p className="text-on-surface-variant">队列是空的</p>
            <p className="text-xs text-on-surface-variant mt-2">
              从本地库或在线作品里播放一首后，这里会显示临时队列
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-outline-variant/40 overflow-hidden divide-y divide-outline-variant/30">
            {queue.map((t, i) => {
              const isCurrent = i === currentIndex;
              return (
                <button
                  key={`${trackKeyOf(t)}-${i}`}
                  type="button"
                  onClick={() => { void playAt(i); }}
                  className={`w-full flex items-center gap-3 px-3 py-2 text-left transition-colors ${
                    isCurrent ? 'bg-surface-container-high' : 'hover:bg-surface-container/60'
                  }`}
                >
                  <span className={`w-7 text-right text-[11px] tabular-nums ${isCurrent ? 'text-primary' : 'text-on-surface-variant'}`}>
                    {isCurrent && isPlaying ? '▶' : i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-sm truncate ${isCurrent ? 'text-primary font-medium' : 'text-on-surface'}`}
                      title={t.fileName || t.title}
                    >
                      {t.fileName || t.title}
                    </p>
                    <p className="text-[11px] text-on-surface-variant truncate">
                      {t.title !== t.fileName ? t.title : (t.artist || '')}
                    </p>
                  </div>
                  {isCurrent && <span className="text-[10px] text-primary flex-shrink-0">当前</span>}
                </button>
              );
            })}
          </div>
        )}
        {toast && <p className="text-xs text-primary">{toast}</p>}
      </div>
    );
  }

  // ============ 详情视图 ============
  if (selected) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            onClick={() => setSelectedId(null)}
            className="text-sm text-on-surface-variant hover:text-primary transition-colors flex items-center gap-1"
          >
            ← 返回列表
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={() => { void playAll(selected.id); }}
              disabled={selected.tracks.length === 0}
              className="m3-button m3-button-filled disabled:opacity-50 disabled:cursor-not-allowed"
            >
              ▶ 播放全部
            </button>
            {confirmDelete ? (
              <>
                <button
                  onClick={() => { remove(selected.id); setSelectedId(null); setToast('列表已删除'); }}
                  className="px-3 h-9 rounded-full text-xs bg-error text-on-error"
                >
                  确认删除
                </button>
                <button
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 h-9 rounded-full text-xs text-on-surface-variant hover:bg-surface-container-high"
                >
                  取消
                </button>
              </>
            ) : (
              <button
                onClick={() => setConfirmDelete(true)}
                className="px-3 h-9 rounded-full text-xs text-error hover:bg-surface-container-high transition-colors"
              >
                删除列表
              </button>
            )}
          </div>
        </div>

        {/* 名称编辑 */}
        <div className="flex items-center gap-2">
          <input
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') rename(selected.id, nameDraft); }}
            maxLength={60}
            className="flex-1 max-w-md bg-surface-container rounded-lg px-3 py-2 text-lg font-semibold text-on-surface border border-outline-variant focus:border-primary focus:outline-none"
            placeholder="列表名称"
          />
          <button
            onClick={() => { rename(selected.id, nameDraft); setToast('名称已更新'); }}
            disabled={!nameDraft.trim() || nameDraft.trim() === selected.name}
            className="px-3 py-2 rounded-lg text-xs bg-surface-container text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            保存名称
          </button>
          <span className="text-xs text-on-surface-variant">
            {selected.tracks.length} 首 · 更新于 {fmtDate(selected.updatedAt)}
          </span>
        </div>

        {selected.tracks.length === 0 ? (
          <div className="m3-surface p-12 text-center">
            <p className="text-on-surface-variant">这个列表还没有曲目</p>
            <p className="text-xs text-on-surface-variant mt-2">
              在播放队列准备好后，用「把当前队列存为列表」批量添加，或在作品曲目行点「加入列表」
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-outline-variant/40 overflow-hidden divide-y divide-outline-variant/30">
            {selected.tracks.map((t, i) => {
              const key = trackKeyOf(t);
              return (
                <div key={`${key}-${i}`} className="flex items-center gap-3 px-3 py-2 hover:bg-surface-container/60">
                  <span className="w-7 text-right text-[11px] text-on-surface-variant tabular-nums">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-on-surface truncate" title={t.fileName || t.title}>
                      {t.fileName || t.title}
                    </p>
                    <p className="text-[11px] text-on-surface-variant truncate" title={t.title}>
                      {t.title !== t.fileName ? t.title : (t.artist || '')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => moveTrack(selected.id, i, i - 1)}
                      disabled={i === 0}
                      className="w-7 h-7 rounded-md text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      title="上移"
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => moveTrack(selected.id, i, i + 1)}
                      disabled={i === selected.tracks.length - 1}
                      className="w-7 h-7 rounded-md text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                      title="下移"
                    >
                      ↓
                    </button>
                    <button
                      onClick={() => removeTrack(selected.id, key)}
                      className="w-7 h-7 rounded-md text-on-surface-variant hover:bg-surface-container-high hover:text-error transition-colors"
                      title="从列表移除"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {toast && <p className="text-xs text-primary">{toast}</p>}
      </div>
    );
  }

  // ============ 列表视图 ============
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-xl font-bold text-on-surface">播放列表</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={handleSaveQueue}
            disabled={queue.length === 0}
            title="把当前播放队列保存成一个新列表"
            className="m3-button disabled:opacity-40 disabled:cursor-not-allowed"
          >
            把当前队列存为列表{queue.length > 0 ? ` (${queue.length})` : ''}
          </button>
          <button onClick={handleCreate} className="m3-button m3-button-filled flex items-center gap-2">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            新建列表
          </button>
        </div>
      </div>

      {/* 正在播放：临时队列入口（播放过曲目后出现） */}
      {queue.length > 0 && (
        <button
          onClick={() => setQueueView(true)}
          className="w-full m3-card p-4 flex items-center gap-3 text-left hover:bg-surface-container-high transition-colors"
        >
          <div className="w-10 h-10 rounded-full bg-primary-container flex items-center justify-center text-on-primary-container flex-shrink-0">
            {isPlaying ? '▶' : '⏸'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-on-surface">正在播放队列</p>
            <p className="text-xs text-on-surface-variant truncate">
              {(currentTrack?.fileName || currentTrack?.title) ?? ''} · 共 {queue.length} 首
            </p>
          </div>
          <span className="text-xs text-on-surface-variant flex-shrink-0">查看 ›</span>
        </button>
      )}

      {playlists.length === 0 ? (
        <div className="m3-surface p-12 text-center">
          <p className="text-on-surface-variant">暂无自定义播放列表</p>
          <p className="text-xs text-on-surface-variant mt-2">
            点「新建列表」创建，或先把想听的曲目组进播放队列再一键保存
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {playlists.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelectedId(p.id)}
              className="m3-card p-4 text-left hover:scale-[1.02] transition-transform"
            >
              <div className="aspect-square rounded-lg bg-gradient-to-br from-primary-container to-secondary-container mb-3 flex items-center justify-center">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-on-primary-container/60">
                  <path d="M9 18V5l12-2v13" />
                  <circle cx="6" cy="18" r="3" />
                  <circle cx="18" cy="16" r="3" />
                </svg>
              </div>
              <h4 className="text-sm font-medium text-on-surface truncate" title={p.name}>{p.name}</h4>
              <p className="text-xs text-on-surface-variant">
                {p.tracks.length} 首 · {fmtDate(p.updatedAt)}
              </p>
            </button>
          ))}
        </div>
      )}
      {toast && <p className="text-xs text-primary">{toast}</p>}
    </div>
  );
}
