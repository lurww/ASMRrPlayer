import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { TracksPanel, flattenAudio, buildFolderPathMap, flattenDownloadableFiles, buildSubtitleMap, pickDefaultExpandedFolders, flattenPreviewable } from '../WorkDetailPage';
import type { AsmrOneTrackNode } from '../env.d';

// === 构建测试用的 track 树 ===
function makeAudioNode(title: string, duration = 180): AsmrOneTrackNode {
  return {
    type: 'audio',
    title,
    duration,
    mediaStreamUrl: `https://example.com/${title}.mp3`,
    size: 1024,
  };
}

function makeFolderNode(title: string, children: AsmrOneTrackNode[]): AsmrOneTrackNode {
  return { type: 'folder', title, children };
}

/** 视频附赠品：asmr.one 的视频节点常常只有下载直链，没有 streamUrl */
function makeVideoNode(title: string, opts: Partial<AsmrOneTrackNode> = {}): AsmrOneTrackNode {
  return { type: 'video', title, mediaDownloadUrl: `https://example.com/${title}`, size: 2048, ...opts };
}

// === flattenAudio 纯函数测试 ===
describe('flattenAudio', () => {
  it('空数组 → 返回空', () => {
    expect(flattenAudio([])).toEqual([]);
  });

  it('只有 audio 叶子 → 全部返回', () => {
    const nodes = [makeAudioNode('Tr1'), makeAudioNode('Tr2')];
    const result = flattenAudio(nodes);
    expect(result).toHaveLength(2);
    expect(result[0].node.title).toBe('Tr1');
    expect(result[0].flatIdx).toBe(0);
    expect(result[1].node.title).toBe('Tr2');
    expect(result[1].flatIdx).toBe(1);
  });

  it('folder 嵌套 folder 嵌套 audio → 递归收集所有 audio 叶子', () => {
    const tree = [
      makeFolderNode('CD1', [
        makeAudioNode('Tr1'),
        makeFolderNode('sub', [makeAudioNode('Tr2'), makeAudioNode('Tr3')]),
      ]),
      makeFolderNode('CD2', [makeAudioNode('Tr4')]),
    ];
    const result = flattenAudio(tree);
    expect(result).toHaveLength(4);
    expect(result.map(r => r.node.title)).toEqual(['Tr1', 'Tr2', 'Tr3', 'Tr4']);
    expect(result.map(r => r.flatIdx)).toEqual([0, 1, 2, 3]);
  });

  it('有 stream URL 但 type 不是 audio 的叶子节点也算可播放', () => {
    const leafWithUrl: AsmrOneTrackNode = {
      type: 'unknown',
      title: 'test.mp3',
      mediaStreamUrl: 'https://example.com/test.mp3',
    };
    const result = flattenAudio([leafWithUrl]);
    expect(result).toHaveLength(1);
    expect(result[0].node.title).toBe('test.mp3');
  });

  it('纯 folder（没有任何 audio）→ 返回空', () => {
    const tree = [makeFolderNode('empty', [])];
    const result = flattenAudio(tree);
    expect(result).toEqual([]);
  });

  it('字幕 / 文本 / 图片叶子即使带 stream URL 也不进播放列表', () => {
    const nodes: AsmrOneTrackNode[] = [
      { type: 'subtitle', title: 'track.srt', mediaStreamUrl: 'https://example.com/a.srt' },
      { type: 'text', title: 'readme.txt', mediaStreamUrl: 'https://example.com/b.txt' },
      { type: 'image', title: 'cover.jpg', mediaStreamUrl: 'https://example.com/c.jpg' },
      makeAudioNode('Tr1'),
    ];
    const result = flattenAudio(nodes);
    expect(result).toHaveLength(1);
    expect(result[0].node.title).toBe('Tr1');
    expect(result[0].flatIdx).toBe(0);
  });
});

describe('buildFolderPathMap', () => {
  it('叶子节点记录完整目录链（根在最前），根目录文件为空数组', () => {
    const tree = [
      makeFolderNode('CD1', [
        makeAudioNode('Tr1'),
        makeFolderNode('Scene01', [makeAudioNode('Tr2')]),
      ]),
      makeAudioNode('Top'),
    ];
    const map = buildFolderPathMap(tree);
    expect(map.get(tree[0].children![0])).toEqual(['CD1']);
    expect(map.get(tree[0].children![1].children![0])).toEqual(['CD1', 'Scene01']);
    expect(map.get(tree[1])).toEqual([]);
  });
});

describe('flattenDownloadableFiles', () => {
  it('音频与非音频文件都参与下载，但跳过没有 mediaDownloadUrl 的节点', () => {
    const tree = [
      makeFolderNode('CD1', [
        { ...makeAudioNode('Tr1'), mediaDownloadUrl: 'https://example.com/Tr1.mp3' },
        { type: 'image', title: 'cover.jpg', mediaDownloadUrl: 'https://example.com/cover.jpg' },
        { type: 'subtitle', title: 'track.srt', mediaDownloadUrl: 'https://example.com/track.srt' },
        { type: 'text', title: 'no-url.txt' },
      ]),
    ];
    const result = flattenDownloadableFiles(tree);
    expect(result.map(n => n.title)).toEqual(['Tr1', 'cover.jpg', 'track.srt']);
  });
});

// === buildSubtitleMap：音频 → 作品内字幕匹配 ===
describe('buildSubtitleMap', () => {
  const makeSub = (title: string, url = `https://example.com/${title}`): AsmrOneTrackNode => ({
    type: 'subtitle',
    title,
    mediaDownloadUrl: url,
  });

  it('同目录文件名相同的字幕优先匹配', () => {
    const tr1 = makeAudioNode('Tr1.mp3');
    const tr2 = makeAudioNode('Tr2.mp3');
    const tree = [
      makeFolderNode('CD1', [tr1, makeSub('Tr1.vtt'), tr2, makeSub('Tr2.lrc')]),
    ];
    const map = buildSubtitleMap(tree);
    expect(map.get(tr1)?.name).toBe('Tr1.vtt');
    expect(map.get(tr2)?.name).toBe('Tr2.lrc');
  });

  it('同目录只有唯一字幕时，分配给该目录所有音轨', () => {
    const tr1 = makeAudioNode('1.mp3');
    const tr2 = makeAudioNode('2.mp3');
    const tree = [makeFolderNode('CD1', [tr1, tr2, makeSub('subtitle.srt')])];
    const map = buildSubtitleMap(tree);
    expect(map.get(tr1)?.name).toBe('subtitle.srt');
    expect(map.get(tr2)?.name).toBe('subtitle.srt');
  });

  it('子目录没有字幕时继承父目录字幕', () => {
    const inner = makeAudioNode('track.mp3');
    const tree = [
      makeFolderNode('Root', [makeSub('work.vtt'), makeFolderNode('Disc', [inner])]),
    ];
    const map = buildSubtitleMap(tree);
    expect(map.get(inner)?.name).toBe('work.vtt');
  });

  it('没有字幕 / 字幕缺 URL / 非音频节点 → 不产生映射', () => {
    const audio = makeAudioNode('Tr1.mp3');
    const tree = [
      makeFolderNode('CD1', [
        audio,
        { type: 'subtitle', title: 'no-url.vtt' },
        { type: 'image', title: 'cover.jpg', mediaDownloadUrl: 'https://example.com/cover.jpg' },
      ]),
    ];
    const map = buildSubtitleMap(tree);
    expect(map.has(audio)).toBe(false);
    expect(map.size).toBe(0);
  });

  it('字幕保留音频扩展名（Tr1.mp3.vtt）时仍能同名匹配', () => {
    const tr1 = makeAudioNode('Tr1.唱段.mp3');
    const tr2 = makeAudioNode('Tr2.唱段.mp3');
    const tree = [
      makeFolderNode('CD1', [
        tr1, makeSub('Tr1.唱段.mp3.vtt'),
        tr2, makeSub('Tr2.唱段.mp3.vtt'),
      ]),
    ];
    const map = buildSubtitleMap(tree);
    expect(map.get(tr1)?.name).toBe('Tr1.唱段.mp3.vtt');
    expect(map.get(tr2)?.name).toBe('Tr2.唱段.mp3.vtt');
  });

  it('字幕节点同时带 stream / download URL 时按 stream 优先保留候选', () => {
    const audio = makeAudioNode('Tr1.mp3');
    const subNode: AsmrOneTrackNode = {
      type: 'text', // asmr.one 的字幕节点实际 type 是 text
      title: 'Tr1.mp3.vtt',
      mediaStreamUrl: 'https://api.asmr.one/stream/1',
      mediaDownloadUrl: 'https://raw.cdn/download/1',
    };
    const map = buildSubtitleMap([makeFolderNode('CD1', [audio, subNode])]);
    expect(map.get(audio)?.urls).toEqual([
      'https://api.asmr.one/stream/1',
      'https://raw.cdn/download/1',
    ]);
  });

  it('扩展名不受大小写影响', () => {
    const audio = makeAudioNode('Track.MP3');
    const tree = [makeFolderNode('CD1', [audio, makeSub('track.VTT')])];
    expect(buildSubtitleMap(tree).get(audio)?.name).toBe('track.VTT');
  });
});

// === 默认展开目录：区分主内容与附赠品 ===
describe('pickDefaultExpandedFolders', () => {
  it('只展开主内容目录，附赠品目录保持折叠', () => {
    const main = makeFolderNode('本編', [makeAudioNode('01.mp3'), makeAudioNode('02.mp3')]);
    const bonus = makeFolderNode('特典画像', [makeAudioNode('bonus.mp3')]);
    const set = pickDefaultExpandedFolders([main, bonus]);
    expect(set.has(main)).toBe(true);
    expect(set.has(bonus)).toBe(false);
  });

  it('MP3 与 WAV 并存时优先展开 MP3', () => {
    const mp3 = makeFolderNode('MP3版', [makeAudioNode('01.mp3'), makeAudioNode('02.mp3')]);
    const wav = makeFolderNode('WAV版', [makeAudioNode('01.wav'), makeAudioNode('02.wav')]);
    const set = pickDefaultExpandedFolders([wav, mp3]);
    expect(set.has(mp3)).toBe(true);
    expect(set.has(wav)).toBe(false);
  });

  it('目录名无版本标识时按 mp3 文件数量选择', () => {
    const voiceMp3 = makeFolderNode('音声', [makeAudioNode('01.mp3'), makeAudioNode('02.mp3')]);
    const lossless = makeFolderNode('高音质', [makeAudioNode('01.wav'), makeAudioNode('02.wav')]);
    const set = pickDefaultExpandedFolders([lossless, voiceMp3]);
    expect(set.has(voiceMp3)).toBe(true);
    expect(set.has(lossless)).toBe(false);
  });

  it('展开主目录时带入内部子目录，但跳过附赠品子目录', () => {
    const sub = makeFolderNode('Disc1', [makeAudioNode('01.mp3')]);
    const innerBonus = makeFolderNode('特典', [makeAudioNode('x.mp3')]);
    const main = makeFolderNode('本編', [sub, innerBonus]);
    const set = pickDefaultExpandedFolders([main]);
    expect(set.has(main)).toBe(true);
    expect(set.has(sub)).toBe(true);
    expect(set.has(innerBonus)).toBe(false);
  });

  it('根层直接是音频（没有目录）→ 不需要展开', () => {
    expect(pickDefaultExpandedFolders([makeAudioNode('01.mp3')]).size).toBe(0);
  });

  it('全是附赠品目录时退化为展开音频最多的那个', () => {
    const a = makeFolderNode('特典1', [makeAudioNode('01.mp3')]);
    const b = makeFolderNode('特典2', [makeAudioNode('01.mp3'), makeAudioNode('02.mp3')]);
    const set = pickDefaultExpandedFolders([a, b]);
    expect(set.has(b)).toBe(true);
    expect(set.has(a)).toBe(false);
  });

  it('纯视频作品按视频数量展开主目录', () => {
    const one = makeFolderNode('Disc1', [makeVideoNode('a.mp4')]);
    const two = makeFolderNode('Disc2', [makeVideoNode('b.mp4'), makeVideoNode('c.mp4')]);
    const set = pickDefaultExpandedFolders([one, two]);
    expect(set.has(two)).toBe(true);
    expect(set.has(one)).toBe(false);
  });

  it('名称含「動画」的目录按附赠品处理（即便音频更多）', () => {
    const main = makeFolderNode('本編', [makeAudioNode('01.mp3')]);
    const movie = makeFolderNode('動画', [makeAudioNode('a.mp3'), makeAudioNode('b.mp3')]);
    const set = pickDefaultExpandedFolders([main, movie]);
    expect(set.has(main)).toBe(true);
    expect(set.has(movie)).toBe(false);
  });
});

describe('视频附赠品预览', () => {
  it('flattenPreviewable 收录只有 mediaDownloadUrl 的视频节点', () => {
    const tree = [makeFolderNode('動画', [makeVideoNode('movie.mp4')])];
    const list = flattenPreviewable(tree);
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('movie.mp4');
  });

  it('flattenPreviewable 排除音频与不支持预览的文件', () => {
    const tree = [
      makeAudioNode('01.mp3'),
      makeVideoNode('movie.mp4'),
      { type: 'archive', title: 'bonus.zip', mediaDownloadUrl: 'https://example.com/a.zip' },
    ];
    const list = flattenPreviewable(tree);
    expect(list.map((n) => n.title)).toEqual(['movie.mp4']);
  });

  it('视频节点不会混进音频播放列表', () => {
    expect(flattenAudio([makeVideoNode('movie.mp4')])).toHaveLength(0);
  });

  it('点击视频行打开预览弹窗并渲染 video 元素', () => {
    const tree = [makeVideoNode('movie.mp4')];
    const { container } = render(
      <TracksPanel
        loading={false}
        error={null}
        tracks={tree}
        playingIdx={null}
        onPlayAll={vi.fn()}
        onPlayTrack={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText('movie.mp4'));
    const video = container.querySelector('video');
    expect(video).toBeTruthy();
    expect(video?.getAttribute('src')).toBe('https://example.com/movie.mp4');
  });

  it('没有 type 的 mp4 叶子按后缀识别为视频', () => {
    const tree = [{ title: 'bonus.mp4', mediaDownloadUrl: 'https://example.com/bonus.mp4' } as AsmrOneTrackNode];
    expect(flattenPreviewable(tree)).toHaveLength(1);
  });
});

// === TracksPanel 组件测试 ===
describe('TracksPanel', () => {
  const defaultProps = {
    loading: false,
    error: null as string | null,
    tracks: [] as AsmrOneTrackNode[],
    playingIdx: null as number | null,
    onPlayAll: vi.fn(),
    onPlayTrack: vi.fn(),
  };

  it('loading=true 显示骨架屏', () => {
    const { container } = render(<TracksPanel {...defaultProps} loading={true} tracks={[]} />);
    const pulses = container.querySelectorAll('.animate-pulse');
    expect(pulses.length).toBeGreaterThanOrEqual(2);
  });

  it('error 不为空时显示错误信息', () => {
    render(<TracksPanel {...defaultProps} error="网络错误" />);
    expect(screen.getByText(/网络错误/)).toBeInTheDocument();
  });

  it('tracks 为空且无 loading 无 error → 显示"暂无试听曲目"', () => {
    render(<TracksPanel {...defaultProps} tracks={[]} loading={false} error={null} />);
    expect(screen.getByText(/暂无试听曲目/)).toBeInTheDocument();
  });

  // ⚠️ 关键测试: 模拟 loading → loaded 状态变化
  // 之前因为 useMemo 放在条件 return 之后导致 Hooks 数量变化崩溃
  // 现在 useMemo 在所有条件 return 之前 → 每次渲染 Hooks 数量一致
  it('Hooks 顺序一致性: 多次 rerender 不崩溃', () => {
    const tree = [makeFolderNode('CD1', [makeAudioNode('Track 1'), makeAudioNode('Track 2')])];

    // 第一次: loading=true → useState + useMemo + 提前 return (骨架屏)
    const { rerender } = render(
      <TracksPanel {...defaultProps} loading={true} tracks={[]} />
    );
    expect(document.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

    // 第二次: loading=false + 有 tracks → useState + useMemo + 正常 return
    // Hooks 数量不变, 不应该抛异常
    rerender(
      <TracksPanel {...defaultProps} loading={false} tracks={tree} />
    );
    expect(screen.getByText(/🎵 2 首音频/)).toBeInTheDocument();

    // 第三次: 回到 loading + 空 tracks → 再回来
    rerender(<TracksPanel {...defaultProps} loading={true} tracks={[]} />);
    expect(document.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);

    // 第四次: error 状态
    rerender(<TracksPanel {...defaultProps} loading={false} tracks={[]} error="出错了" />);
    expect(screen.getByText(/出错了/)).toBeInTheDocument();
  });

  it('空 tracks → 有 tracks: Hooks 顺序一致', () => {
    const tree = [makeAudioNode('Single Track')];

    // 第一次: tracks=[], loading=false → 空状态 return
    const { rerender } = render(
      <TracksPanel {...defaultProps} tracks={[]} loading={false} />
    );
    expect(screen.getByText(/暂无试听曲目/)).toBeInTheDocument();

    // 第二次: tracks 有数据 → 正常渲染 → Hooks 数量不变
    rerender(<TracksPanel {...defaultProps} tracks={tree} loading={false} />);
    // 现在有 1 首 audio (1 个 folder, 包含 1 个 audio)
    expect(screen.getByText(/🎵 1 首音频/)).toBeInTheDocument();
  });
});
