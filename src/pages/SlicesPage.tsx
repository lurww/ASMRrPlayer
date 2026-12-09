// 切片记录页：按曲目展示所有持久化存储的切片（来自播放栏 A-B 菜单「存为切片」）
// 数据源为 electron-store：player.playSegments + player.segmentTracks（曲目快照）
import { useEffect, useMemo, useState } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { useLibraryStore } from '../stores/libraryStore';
import { trackKeyOf } from '../stores/playlistStore';
import type { Track } from '@shared/types';
import type { PlaySegment } from '../lib/playSegments';

function fmtTime(seconds: number): string {
  if (!isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function fmtDate(ts: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleDateString();
  } catch {
    return '';
  }
}

interface SegmentGroup {
  key: string;
  track: Track | null;
  title: string;
  subtitle: string;
  segments: PlaySegment[];
}

/** 从键里取出文件名：online:<workId>:<fileName> */
function fileNameFromKey(key: string): string {
  const parts = key.split(':');
  return parts.length >= 3 ? parts.slice(2).join(':') : key;
}

/** 解析切片所属曲目：优先快照 → 本地库 → 当前队列 */
function resolveTrack(
  key: string,
  snapshots: Record<string, Track>,
  libraryTracks: Track[],
  queue: Track[],
): Track | null {
  const snapshot = snapshots[key];
  if (snapshot) return snapshot;

  if (key.startsWith('local:')) {
    const id = Number(key.slice('local:'.length));
    return libraryTracks.find((t) => t.id === id) ?? null;
  }

  return queue.find((t) => trackKeyOf(t) === key) ?? null;
}

export default function SlicesPage() {
  const segmentsByKey = usePlayerStore((s) => s.segmentsByKey);
  const segmentTracks = usePlayerStore((s) => s.segmentTracks);
  const queue = usePlayerStore((s) => s.playlist);
  const loadSegments = usePlayerStore((s) => s.loadSegments);
  const playSegmentOf = usePlayerStore((s) => s.playSegmentOf);
  const removeSegmentByKey = usePlayerStore((s) => s.removeSegmentByKey);
  const renameSegmentByKey = usePlayerStore((s) => s.renameSegmentByKey);

  const libraryTracks = useLibraryStore((s) => s.tracks);
  const loadLibrary = useLibraryStore((s) => s.loadFromStorage);

  const [query, setQuery] = useState('');
  /** 正在重命名的切片（key + segmentId） */
  const [editing, setEditing] = useState<{ key: string; id: string; value: string } | null>(null);

  // 进入本页时重新读盘：切片可能在播放栏被增删
  useEffect(() => { void loadSegments(); }, [loadSegments]);
  useEffect(() => {
    if (useLibraryStore.getState().tracks.length === 0) void loadLibrary();
  }, [loadLibrary]);

  const groups = useMemo<SegmentGroup[]>(() => {
    const result: SegmentGroup[] = [];
    for (const [key, segments] of Object.entries(segmentsByKey)) {
      if (segments.length === 0) continue;
      const track = resolveTrack(key, segmentTracks, libraryTracks, queue);
      result.push({
        key,
        track,
        title: track ? (track.fileName || track.title) : fileNameFromKey(key),
        subtitle: track
          ? [track.title !== track.fileName ? track.title : '', track.artist, track.sourceId]
              .filter(Boolean)
              .join(' · ')
          : '曲目信息未记录，暂时无法播放',
        segments,
      });
    }
    // 最近保存的曲目排在前面
    const latestOf = (g: SegmentGroup) => Math.max(...g.segments.map((s) => s.createdAt || 0));
    return result.sort((a, b) => latestOf(b) - latestOf(a));
  }, [segmentsByKey, segmentTracks, libraryTracks, queue]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => {
      const hay = [g.title, g.subtitle, ...g.segments.map((s) => s.name)];
      return hay.some((v) => (v ?? '').toLowerCase().includes(q));
    });
  }, [groups, query]);

  const total = Object.values(segmentsByKey).reduce((n, list) => n + list.length, 0);

  const commitRename = () => {
    if (!editing) return;
    renameSegmentByKey(editing.key, editing.id, editing.value);
    setEditing(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-on-surface">切片记录</h2>
        <p className="text-xs text-on-surface-variant mt-1">
          播放栏 A-B 菜单里「存为切片」的常听片段，按曲目持久化保存，重启后仍保留
        </p>
      </div>

      {total > 0 && (
        <div className="relative max-w-sm">
          <svg
            width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant/70 pointer-events-none"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索曲目 / 切片名称"
            className="w-full pl-8 pr-8 py-2 rounded-full bg-surface-container text-sm text-on-surface placeholder:text-on-surface-variant/70 outline-none focus:ring-1 focus:ring-primary/40"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-on-surface-variant hover:text-on-surface transition-colors"
              title="清除搜索"
            >
              ✕
            </button>
          )}
        </div>
      )}

      {total === 0 ? (
        <div className="m3-surface p-12 text-center">
          <p className="text-on-surface-variant">还没有保存的切片</p>
          <p className="text-xs text-on-surface-variant mt-2">
            设置好 A 点与 B 点后，在播放栏的 A-B 菜单里点「＋ 存为切片」
          </p>
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="m3-surface p-12 text-center">
          <p className="text-on-surface-variant">没有匹配「{query.trim()}」的切片</p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="mt-3 text-sm px-4 py-1.5 rounded-full bg-surface-container-high text-on-surface-variant hover:bg-primary hover:text-on-primary transition-colors"
          >
            清除搜索
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredGroups.map((g) => {
            const playable = !!g.track;
            return (
              <div key={g.key} className="m3-card p-4">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-on-surface truncate" title={g.title}>
                      {g.title}
                    </p>
                    {g.subtitle && (
                      <p className="text-[11px] text-on-surface-variant truncate mt-0.5" title={g.subtitle}>
                        {g.subtitle}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] text-on-surface-variant flex-shrink-0">
                    {g.segments.length} 个切片
                  </span>
                </div>

                <div className="mt-2 space-y-0.5">
                  {g.segments.map((seg) => {
                    const isEditing = !!editing && editing.key === g.key && editing.id === seg.id;
                    return (
                      <div
                        key={seg.id}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-container-high transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => { if (g.track) void playSegmentOf(g.track, seg.id); }}
                          disabled={!playable || isEditing}
                          className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[11px] disabled:cursor-not-allowed ${
                            playable ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container text-on-surface-variant'
                          }`}
                          title={playable ? '从这个切片开始播放（并循环该区间）' : '曲目信息缺失，无法播放'}
                        >
                          ▶
                        </button>

                        {isEditing ? (
                          <input
                            autoFocus
                            value={editing.value}
                            onChange={(e) => setEditing(prev => (prev ? { ...prev, value: e.target.value } : prev))}
                            onBlur={commitRename}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
                              else if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
                            }}
                            className="flex-1 min-w-0 bg-surface-container rounded-md px-2 py-1 text-xs text-on-surface outline-none ring-1 ring-primary/50"
                            placeholder="切片名称"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => { if (g.track) void playSegmentOf(g.track, seg.id); }}
                            disabled={!playable}
                            className="flex-1 min-w-0 text-left disabled:cursor-not-allowed"
                            title={playable ? '从这个切片开始播放（并循环该区间）' : '曲目信息缺失，无法播放'}
                          >
                            <span className="text-xs text-on-surface truncate">{seg.name}</span>
                          </button>
                        )}

                        <span className="text-[11px] text-on-surface-variant tabular-nums flex-shrink-0">
                          {fmtTime(seg.start)}–{fmtTime(seg.end)}
                        </span>
                        {fmtDate(seg.createdAt) && (
                          <span className="text-[11px] text-on-surface-variant/70 flex-shrink-0">
                            {fmtDate(seg.createdAt)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditing({ key: g.key, id: seg.id, value: seg.name })}
                          className="w-6 h-6 rounded-sm text-[11px] text-on-surface-variant hover:text-on-surface transition-colors flex-shrink-0"
                          title="重命名切片"
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSegmentByKey(g.key, seg.id)}
                          className="w-6 h-6 rounded-sm text-[11px] text-on-surface-variant hover:text-error transition-colors flex-shrink-0"
                          title="删除这个切片"
                        >
                          ✕
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
