import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AudioEngine } from '../AudioEngine';
import { usePlayerStore } from '../../stores/playerStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { resetOnlineMediaProbeCache } from '../../lib/mediaCors';
import type { Track } from '@shared/types';

function track(overrides: Partial<Track> = {}): Track {
  return {
    id: 1,
    path: 'C:/music/a.mp3',
    fileName: 'a.mp3',
    title: 'a',
    duration: 120,
    size: 1,
    format: 'mp3',
    playCount: 0,
    addedAt: 1,
    playbackPosition: 0,
    ...overrides,
  };
}

const connect = vi.fn();
const disconnect = vi.fn();
let createMediaElementSource: ReturnType<typeof vi.fn>;
let createGain: ReturnType<typeof vi.fn>;
let createAnalyser: ReturnType<typeof vi.fn>;
let createBiquadFilter: ReturnType<typeof vi.fn>;
let createConvolver: ReturnType<typeof vi.fn>;
let createBuffer: ReturnType<typeof vi.fn>;
let createDelay: ReturnType<typeof vi.fn>;
let createChannelSplitter: ReturnType<typeof vi.fn>;
let createChannelMerger: ReturnType<typeof vi.fn>;
let createStereoPanner: ReturnType<typeof vi.fn>;
let eqFilters: Array<{
  type: string;
  frequency: { value: number };
  Q: { value: number };
  gain: { value: number };
  connect: typeof connect;
}>;

class FakeAudioContext {
  state = 'running';
  sampleRate = 48000;
  destination = {};
  constructor() { /* no-op */ }
  createMediaElementSource = (...args: unknown[]) => {
    createMediaElementSource(...args);
    return { connect };
  };
  createGain = () => {
    createGain();
    return { connect, disconnect, gain: { value: 0 } };
  };
  createAnalyser = () => {
    createAnalyser();
    return { connect, fftSize: 0, smoothingTimeConstant: 0 };
  };
  createBiquadFilter = () => {
    createBiquadFilter();
    const node = { type: '', frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 }, connect };
    eqFilters.push(node);
    return node;
  };
  createConvolver = () => {
    createConvolver();
    return { connect, buffer: null };
  };
  createBuffer = (channels: number, length: number, rate: number) => {
    createBuffer(channels, length, rate);
    return {
      getChannelData: () => new Float32Array(length),
    };
  };
  createDelay = () => {
    createDelay();
    return { connect, delayTime: { value: 0 } };
  };
  createChannelSplitter = () => {
    createChannelSplitter();
    return { connect, channelCount: 0, channelCountMode: '', channelInterpretation: '' };
  };
  createChannelMerger = () => {
    createChannelMerger();
    return { connect };
  };
  createStereoPanner = () => {
    createStereoPanner();
    return { connect, pan: { value: 0 } };
  };
  resume = vi.fn(async () => {});
}

beforeEach(() => {
  vi.clearAllMocks();
  // 播放行为相关设置回到默认（记住播放位置开启）
  useSettingsStore.setState({ autoResume: true, rememberPosition: true });
  createMediaElementSource = vi.fn();
  createGain = vi.fn();
  createAnalyser = vi.fn();
  createBiquadFilter = vi.fn();
  createConvolver = vi.fn();
  createBuffer = vi.fn();
  createDelay = vi.fn();
  createChannelSplitter = vi.fn();
  createChannelMerger = vi.fn();
  createStereoPanner = vi.fn();
  eqFilters = [];
  resetOnlineMediaProbeCache();
  vi.mocked(window.electronAPI.media.probeCors).mockReset().mockResolvedValue(true);
  (window as any).AudioContext = FakeAudioContext;

  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', {
    configurable: true, get: () => 1,
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'duration', {
    configurable: true, get: () => 120,
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
    configurable: true,
    get(this: any) { return this.__ct ?? 0; },
    set(this: any, v: number) { this.__ct = v; },
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'paused', {
    configurable: true, get(this: any) { return !this.__playing; },
  });
});

describe('AudioEngine · 本地音频接入 AudioContext', () => {
  it('本地曲目创建效果链并路由到本地元素', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track());

    // 本地 + 在线两个 source 都汇入共享效果链
    expect(createMediaElementSource).toHaveBeenCalledTimes(2);
    expect(createGain).toHaveBeenCalledTimes(9); // inputBus + direct×2 + cross×2 + dry + wet + master + effectGain
    expect(createAnalyser).toHaveBeenCalledTimes(1);
    expect(engine.getAudioContext()).toBeInstanceOf(FakeAudioContext);
    expect(engine.getAnalyser()).not.toBeNull();
    expect((engine as any).active).toBe((engine as any).localAudio);
    expect((engine as any).localAudio.src).toContain('local-media://');
  });

  it('音量在接入效果链后由 masterGain 控制', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track());

    engine.setVolume(0.3);
    expect(engine.volume).toBe(0.3);
    expect((engine as any).masterGain.gain.value).toBe(0.3);
    expect((engine as any).localAudio.volume).toBe(1);
  });

  it('倍速同时应用在所有播放元素上', () => {
    const engine = new AudioEngine();
    engine.setRate(2);
    expect(engine.rate).toBe(2);
    expect((engine as any).localAudio.playbackRate).toBe(2);
    expect((engine as any).onlineAudio.playbackRate).toBe(2);
    expect((engine as any).onlineDirectAudio.playbackRate).toBe(2);
  });

  it('创建 5 段均衡器并写入固定频率', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track());

    expect(createBiquadFilter).toHaveBeenCalledTimes(5);
    expect(eqFilters.map((f) => f.type)).toEqual(['peaking', 'peaking', 'peaking', 'peaking', 'peaking']);
    expect(eqFilters.map((f) => f.frequency.value)).toEqual([60, 230, 910, 3600, 14000]);
  });

  it('启用后应用增益，关闭时旁路，再开启恢复', async () => {
    const engine = new AudioEngine();
    engine.setEqualizerEnabled(true);
    engine.setEqualizerGains([3, -2, 0, 4, 6]);
    await engine.playTrack(track());
    expect(eqFilters.map((f) => f.gain.value)).toEqual([3, -2, 0, 4, 6]);

    engine.setEqualizerEnabled(false);
    expect(eqFilters.map((f) => f.gain.value)).toEqual([0, 0, 0, 0, 0]);

    engine.setEqualizerEnabled(true);
    expect(eqFilters.map((f) => f.gain.value)).toEqual([3, -2, 0, 4, 6]);
  });
});

describe('AudioEngine · 混响与虚拟环绕', () => {
  it('建图时创建卷积 / 延迟 / 声道拆分节点', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track());

    expect(createConvolver).toHaveBeenCalledTimes(1);
    expect(createDelay).toHaveBeenCalledTimes(2);
    expect(createChannelSplitter).toHaveBeenCalledTimes(1);
    expect(createChannelMerger).toHaveBeenCalledTimes(1);
    expect(createBuffer).toHaveBeenCalledTimes(1); // 初始混响脉冲
    expect((engine as any).convolver).not.toBeNull();
    expect((engine as any).crossLR).not.toBeNull();
    expect((engine as any).crossRL).not.toBeNull();
  });

  it('混响开启时应用干湿增益，关闭后旁路', async () => {
    const engine = new AudioEngine();
    engine.setReverbEnabled(true);
    engine.setReverbLevel(0.4);
    await engine.playTrack(track());

    expect((engine as any).wetGain.gain.value).toBeCloseTo(0.4);
    expect((engine as any).dryGain.gain.value).toBeCloseTo(0.8);

    engine.setReverbEnabled(false);
    expect((engine as any).wetGain.gain.value).toBe(0);
    expect((engine as any).dryGain.gain.value).toBe(1);
  });

  it('房间大小变化时延迟重建脉冲响应', async () => {
    vi.useFakeTimers();
    try {
      const engine = new AudioEngine();
      await engine.playTrack(track());
      expect(createBuffer).toHaveBeenCalledTimes(1);

      engine.setReverbRoomSize(1);
      expect(createBuffer).toHaveBeenCalledTimes(1); // 防抖：拖动中不重建
      vi.advanceTimersByTime(350);
      expect(createBuffer).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('环绕强度映射到左右交叉增益', async () => {
    const engine = new AudioEngine();
    engine.setSurroundEnabled(true);
    engine.setSurroundWidth(0.5);
    await engine.playTrack(track());
    expect((engine as any).crossLR.gain.value).toBeCloseTo(0.2);
    expect((engine as any).crossRL.gain.value).toBeCloseTo(0.2);

    engine.setSurroundWidth(1);
    expect((engine as any).crossLR.gain.value).toBeCloseTo(0.4);

    engine.setSurroundEnabled(false);
    expect((engine as any).crossLR.gain.value).toBe(0);
    expect((engine as any).crossRL.gain.value).toBe(0);
  });
});

describe('AudioEngine · 输出增益与左右平衡', () => {
  it('建图时创建增益与声像节点', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track());

    expect(createStereoPanner).toHaveBeenCalledTimes(1);
    expect((engine as any).effectGain).not.toBeNull();
    expect((engine as any).panner).not.toBeNull();
  });

  it('增益按 dB 换算，关闭后回到 1', async () => {
    const engine = new AudioEngine();
    engine.setGainEnabled(true);
    engine.setGainDb(6);
    await engine.playTrack(track());

    expect((engine as any).effectGain.gain.value).toBeCloseTo(Math.pow(10, 6 / 20), 5);
    engine.setGainEnabled(false);
    expect((engine as any).effectGain.gain.value).toBe(1);
  });

  it('左右平衡映射到 pan 并夹取范围', async () => {
    const engine = new AudioEngine();
    engine.setBalance(50);
    await engine.playTrack(track());

    expect((engine as any).panner.pan.value).toBeCloseTo(0.5);
    engine.setBalance(150);
    expect((engine as any).panner.pan.value).toBe(1);
    engine.setBalance(-150);
    expect((engine as any).panner.pan.value).toBe(-1);
  });
});

describe('AudioEngine · 在线音频接入效果链', () => {
  it('CORS 探测通过的在线曲目接入共享效果链', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track({ id: 9, path: 'https://example.com/a.mp3' }));

    expect(window.electronAPI.media.probeCors).toHaveBeenCalledWith('https://example.com/a.mp3');
    expect(createMediaElementSource).toHaveBeenCalledTimes(2);
    expect(engine.getAudioContext()).toBeInstanceOf(FakeAudioContext);
    expect(engine.getAnalyser()).not.toBeNull();
    expect((engine as any).active).toBe((engine as any).onlineAudio);
    expect((engine as any).onlineAudio.src).toContain('https://example.com');
    // 接图后音量交给 masterGain，元素本身固定 1
    expect((engine as any).onlineAudio.volume).toBe(1);
  });

  it('不支持跨域的音源静默直出到独立元素', async () => {
    vi.mocked(window.electronAPI.media.probeCors).mockResolvedValue(false);
    const engine = new AudioEngine();
    await engine.playTrack(track({ id: 9, path: 'https://no-cors.example.com/a.mp3' }));

    expect(engine.getAudioContext()).toBeNull();
    expect(createMediaElementSource).not.toHaveBeenCalled();
    expect((engine as any).active).toBe((engine as any).onlineDirectAudio);
    expect((engine as any).onlineDirectAudio.src).toContain('https://no-cors.example.com');
    // 直出元素由自身 volume 控制
    expect((engine as any).onlineDirectAudio.volume).toBeCloseTo(engine.volume);
  });

  it('同一 host 的探测结果会被复用', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track({ id: 9, path: 'https://example.com/a.mp3' }));
    await engine.playTrack(track({ id: 10, path: 'https://example.com/b.mp3' }));

    expect(window.electronAPI.media.probeCors).toHaveBeenCalledTimes(1);
  });

  it('在线接入效果链后音量由 masterGain 控制', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track({ id: 9, path: 'https://example.com/a.mp3' }));

    engine.setVolume(0.25);

    expect((engine as any).masterGain.gain.value).toBeCloseTo(0.25);
    expect((engine as any).onlineAudio.volume).toBe(1);
    expect((engine as any).onlineDirectAudio.volume).toBeCloseTo(0.25);
  });

  it('从本地切到在线时暂停本地元素并切换 active', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track());
    const localPause = vi.spyOn((engine as any).localAudio, 'pause');

    await engine.playTrack(track({ id: 9, path: 'https://example.com/a.mp3' }));

    expect(localPause).toHaveBeenCalled();
    expect((engine as any).active).toBe((engine as any).onlineAudio);
  });

  it('从在线切到不支持跨域的音源时使用直出元素', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track({ id: 9, path: 'https://example.com/a.mp3' }));
    vi.mocked(window.electronAPI.media.probeCors).mockResolvedValue(false);

    await engine.playTrack(track({ id: 10, path: 'https://no-cors.example.com/b.mp3' }));

    expect((engine as any).active).toBe((engine as any).onlineDirectAudio);
  });
});

describe('AudioEngine · 记住播放位置设置', () => {
  it('默认按曲目上次位置恢复', async () => {
    useSettingsStore.setState({ rememberPosition: true });
    const engine = new AudioEngine();
    await engine.playTrack(track({ playbackPosition: 30, duration: 120 }));

    expect((engine as any).localAudio.currentTime).toBeCloseTo(30, 1);
  });

  it('关闭「记住播放位置」后每次都从头开始', async () => {
    useSettingsStore.setState({ rememberPosition: false });
    const engine = new AudioEngine();
    await engine.playTrack(track({ playbackPosition: 30, duration: 120 }));

    expect((engine as any).localAudio.currentTime).toBe(0);
  });

  it('显式传入的 seekTo 不受该设置影响（切片 / 恢复位置仍生效）', async () => {
    useSettingsStore.setState({ rememberPosition: false });
    const engine = new AudioEngine();
    await engine.playTrack(track({ playbackPosition: 30, duration: 120 }), 55);

    expect((engine as any).localAudio.currentTime).toBeCloseTo(55, 1);
  });
});

describe('AudioEngine · 播放控制回归', () => {
  it('seek / seekForward / seekBackward 作用于 active 元素', async () => {
    const engine = new AudioEngine();
    await engine.playTrack(track());

    engine.seek(30);
    expect(engine.currentTime).toBe(30);
    engine.seekForward(15);
    expect(engine.currentTime).toBe(45);
    engine.seekBackward(10);
    expect(engine.currentTime).toBe(35);
  });

  it('setVolume 兼容 0-1 之外的值', () => {
    const engine = new AudioEngine();
    engine.setVolume(1.5);
    expect(engine.volume).toBe(1);
    engine.setVolume(-1);
    expect(engine.volume).toBe(0);
    usePlayerStore.setState({ volume: 0.5, rate: 1 });
  });
});
