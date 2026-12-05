import { describe, it, expect } from 'vitest';
import { findResumeIndex, resumeTrackFromEntry } from '../historyResume';
import type { HistoryEntry } from '../../stores/historyStore';
import type { Track } from '@shared/types';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: -1,
    path: 'https://cdn.example.com/Tr1.mp3',
    fileName: 'Tr1.mp3',
    title: '作品',
    duration: 600,
    size: 0,
    format: '',
    playCount: 0,
    addedAt: 1,
    playbackPosition: 0,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    key: 'online:243448',
    kind: 'online',
    title: '作品',
    fileName: 'Tr2.mp3',
    trackPath: 'https://cdn.example.com/Tr2.mp3',
    artist: '声优',
    album: '作品',
    workId: 243448,
    sourceId: 'RJ243448',
    coverUrl: 'https://cdn.example.com/cover.jpg',
    duration: 600,
    position: 123,
    playedAt: 1,
    playCount: 2,
    ...overrides,
  };
}

describe('findResumeIndex', () => {
  const list = [
    makeTrack({ fileName: 'Tr1.mp3', path: 'https://cdn.example.com/Tr1.mp3' }),
    makeTrack({ fileName: 'Tr2.mp3', path: 'https://cdn.example.com/Tr2.mp3' }),
    makeTrack({ fileName: 'Tr3.mp3', path: 'https://cdn.example.com/Tr3.mp3' }),
  ];

  it('按文件名定位，忽略大小写与首尾空格', () => {
    expect(findResumeIndex(list, makeEntry({ fileName: ' tr2.MP3 ' }))).toBe(1);
  });

  it('文件名对不上时回退到历史里的 stream URL', () => {
    expect(findResumeIndex(list, makeEntry({
      fileName: 'renamed.mp3',
      trackPath: 'https://cdn.example.com/Tr3.mp3',
    }))).toBe(2);
  });

  it('都找不到时返回 -1（交给兜底单曲续播）', () => {
    expect(findResumeIndex(list, makeEntry({
      fileName: 'gone.mp3',
      trackPath: 'https://old.example.com/gone.mp3',
    }))).toBe(-1);
  });

  it('空列表返回 -1', () => {
    expect(findResumeIndex([], makeEntry())).toBe(-1);
  });
});

describe('resumeTrackFromEntry', () => {
  it('用历史字段拼出带续播位置的在线曲目', () => {
    const track = resumeTrackFromEntry(makeEntry());

    expect(track).toMatchObject({
      path: 'https://cdn.example.com/Tr2.mp3',
      fileName: 'Tr2.mp3',
      title: '作品',
      sourceWorkId: 243448,
      sourceId: 'RJ243448',
      coverUrl: 'https://cdn.example.com/cover.jpg',
      duration: 600,
      playbackPosition: 123,
    });
    expect(track!.id).toBeLessThan(0);
  });

  it('没有保存 URL 时无法续播', () => {
    expect(resumeTrackFromEntry(makeEntry({ trackPath: undefined }))).toBeNull();
  });
});
