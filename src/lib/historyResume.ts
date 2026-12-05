// 「我的收听」在线记录续播：历史只按作品维度存一条，需要回到作品曲目树里定位上次的文件。
import type { Track } from '@shared/types';
import type { HistoryEntry } from '../stores/historyStore';

const normalizeFileName = (name?: string) => (name ?? '').trim().toLowerCase();

/** 在按作品重建的曲目列表里定位历史记录对应的那首：优先文件名，其次当时的 stream URL */
export function findResumeIndex(list: Track[], e: HistoryEntry): number {
  const file = normalizeFileName(e.fileName);
  if (file) {
    const byFile = list.findIndex((t) => normalizeFileName(t.fileName) === file);
    if (byFile >= 0) return byFile;
  }
  if (e.trackPath) {
    const byPath = list.findIndex((t) => t.path === e.trackPath);
    if (byPath >= 0) return byPath;
  }
  return -1;
}

/** 兜底：曲目树里找不到时，直接用历史记录里保存的 URL 拼一首可续播的 Track */
export function resumeTrackFromEntry(e: HistoryEntry): Track | null {
  if (!e.trackPath) return null;
  return {
    id: -(e.workId ?? 1),
    path: e.trackPath,
    fileName: e.fileName ?? e.title,
    title: e.title,
    artist: e.artist,
    album: e.album,
    circle: e.circle,
    tags: e.tags,
    coverUrl: e.coverUrl,
    sourceWorkId: e.workId,
    sourceId: e.sourceId,
    duration: e.duration,
    size: 0,
    format: '',
    playCount: 0,
    addedAt: Date.now(),
    playbackPosition: e.position,
  };
}
