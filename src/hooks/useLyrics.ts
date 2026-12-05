import { useEffect, useState } from 'react';
import type { Track } from '@shared/types';
import { parseSubtitle, parseTimedText, stripCueFormat, type LyricLine } from '../lib/lyrics';

export type LyricsState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error'; message: string }
  | { status: 'synced'; lines: LyricLine[]; format: string }
  | { status: 'text'; format: string; text: string };

function isRemotePath(path: string): boolean {
  return /^https?:\/\//i.test(path);
}

/** base64 → UTF-8 文本（字幕多为 UTF-8，且体积远小于 fetchUrl 的 5MB 上限） */
function decodeBase64Text(base64: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

/** 远程字幕正文缓存：切 tab / 重新打开播放页时不重复请求（字幕文件很小，限制 200 条） */
const remoteSubtitleTextCache = new Map<string, string>();
const REMOTE_SUBTITLE_CACHE_MAX = 200;

/** 拉取作品自带的字幕文件（按候选 URL 依次尝试）并解析 */
async function loadRemoteSubtitle(sub: { name: string; urls: string[] }): Promise<LyricsState> {
  const api = window.electronAPI;
  if (!api) return { status: 'error', message: '预加载脚本未就绪' };

  let lastError = '';
  for (const url of sub.urls) {
    try {
      let content = remoteSubtitleTextCache.get(url);
      if (content === undefined) {
        const res = await api.fetchUrl(url);
        if (!res.ok || !res.base64) {
          lastError = res.error ?? `HTTP ${res.status ?? '未知'}`;
          continue;
        }
        content = decodeBase64Text(res.base64);
        if (remoteSubtitleTextCache.size >= REMOTE_SUBTITLE_CACHE_MAX) {
          const oldest = remoteSubtitleTextCache.keys().next().value;
          if (oldest) remoteSubtitleTextCache.delete(oldest);
        }
        remoteSubtitleTextCache.set(url, content);
      }

      const { format, lines } = parseSubtitle(content, sub.name);
      if (lines.length > 0) return { status: 'synced', lines, format };

      const text = stripCueFormat(content);
      if (text) return { status: 'text', format, text };
    } catch (err: any) {
      // 该候选 URL 失败（网络 / 403 / 空内容）→ 试下一个
      lastError = err?.message ?? '网络错误';
    }
  }
  return { status: 'error', message: lastError || '字幕文件加载失败' };
}

/** 把歌词文件内容转成展示状态：能解析出时间轴就同步滚动，否则按纯文本 */
function fromContent(content: string, format: string): LyricsState {
  const lines = parseTimedText(content, format);
  if (lines.length > 0) {
    return { status: 'synced', lines, format: format.toUpperCase() };
  }
  return { status: 'text', format: format.toUpperCase(), text: stripCueFormat(content) };
}

/**
 * 读取当前曲目的歌词：
 * - 本地曲目：先读音频同名歌词/字幕文件，没有则回退作品自带字幕
 * - 在线曲目：直接读作品里的字幕文件（VTT / LRC / SRT / ASS…），解析后同步滚动
 */
export function useLyrics(track: Track | null, reloadKey = 0): LyricsState {
  const [state, setState] = useState<LyricsState>({ status: 'loading' });

  useEffect(() => {
    let alive = true;
    const finish = (next: LyricsState) => { if (alive) setState(next); };
    const api = window.electronAPI;

    if (!track) { setState({ status: 'none' }); return; }
    if (!api) { setState({ status: 'none' }); return; }

    // 在线流：作品自带的字幕文件
    if (isRemotePath(track.path)) {
      if (!track.subtitle) { setState({ status: 'none' }); return; }
      setState({ status: 'loading' });
      void loadRemoteSubtitle(track.subtitle)
        .then(finish)
        .catch((err) => finish({ status: 'error', message: err?.message ?? '字幕加载失败' }));
      return () => { alive = false; };
    }

    setState({ status: 'loading' });
    api.library.getLyrics(track.path)
      .then((res) => {
        // 本地只有 .txt（多数是作品台本）：若作品自带真正的字幕，优先用在线字幕
        // 否则按纯文本显示会把 vtt/lrc 的同步字幕完全屏蔽掉
        if (res && res.format.toLowerCase() === 'txt' && track.subtitle) {
          const fallback = fromContent(res.content, res.format);
          return loadRemoteSubtitle(track.subtitle)
            .then((state) => finish(state.status === 'synced' ? state : fallback))
            .catch(() => finish(fallback));
        }
        if (res) return finish(fromContent(res.content, res.format));
        // 本地没有同名歌词文件（例如只下载了音频）→ 回退到作品自带字幕
        if (track.subtitle) {
          return loadRemoteSubtitle(track.subtitle)
            .then(finish)
            .catch(() => finish({ status: 'error', message: '字幕加载失败' }));
        }
        finish({ status: 'none' });
      })
      .catch(() => {
        if (track.subtitle) {
          void loadRemoteSubtitle(track.subtitle)
            .then(finish)
            .catch(() => finish({ status: 'error', message: '字幕加载失败' }));
        } else {
          finish({ status: 'error', message: '读取本地字幕失败' });
        }
      });

    return () => { alive = false; };
  }, [track?.id, track?.path, track?.subtitle?.name, reloadKey]);

  return state;
}
