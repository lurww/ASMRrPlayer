// 音频引擎：HTML5 Audio + Web Audio 效果链
//
// Phase 5.1：本地音频通过 MediaElementAudioSourceNode 接入 AudioContext
// （source → masterGain → analyser → destination），为后续均衡器 / 混响 / 频谱铺路。
// 在线音频（asmr.one 直链 / jp-asmr 的 MSE）同样接入这条共享效果链；
// 无法跨域的音源改用未接图的 onlineDirectAudio 直出（MediaElementSource 一旦接管就无法回退）。
// 三个元素共享同一套事件与播放控制，active 指向当前正在使用的那个。
import type { Track } from '@shared/types';
import type Hls from 'hls.js';
import { isHlsStreamUrl, parseJpAsmrChapterUrl, type JpAsmrChapter } from '@shared/jpasmr';
import { usePlayerStore } from '../stores/playerStore';
import { useHistoryStore, historyKeyForTrack } from '../stores/historyStore';
import { useLibraryStore } from '../stores/libraryStore';
import { useSettingsStore } from '../stores/settingsStore';
import { EQ_BANDS, normalizeEqualizerGains } from '../lib/equalizer';
import { canRouteOnlineMedia } from '../lib/mediaCors';

export interface AudioEngineCallbacks {
  onTimeUpdate?: (currentTime: number) => void;
  onDurationChange?: (duration: number) => void;
  onPlay?: () => void;
  onPause?: () => void;
  onEnded?: () => void;
  onError?: (error: MediaError | null) => void;
  onRateChange?: (rate: number) => void;
  onVolumeChange?: (volume: number) => void;
  /** 在线音源无法接入效果链（无 CORS / 建图失败），已自动直出 */
  onEffectsUnavailable?: (url: string) => void;
}

function clampVolume(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function clampRate(v: number): number {
  return Math.max(0.25, Math.min(4, Number.isFinite(v) ? v : 1));
}

function clampUnit(v: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
}

function clampDb(v: number): number {
  const n = Number.isFinite(v) ? v : 0;
  return Math.round(Math.max(-12, Math.min(12, n)) * 10) / 10;
}

function clampBalance(v: number): number {
  const n = Number.isFinite(v) ? v : 0;
  return Math.round(Math.max(-100, Math.min(100, n)));
}

export class AudioEngine {
  /** 本地音频元素（接入 Web Audio 效果链） */
  private localAudio: HTMLAudioElement;
  /** 在线音频元素（可接入效果链；不支持跨域时不会被使用） */
  private onlineAudio: HTMLAudioElement;
  /** 在线音频的直出兜底元素：全程不接图，保证无 CORS 的音源仍能播放 */
  private onlineDirectAudio: HTMLAudioElement;
  /** 当前实际使用的元素 */
  private active: HTMLAudioElement;

  private callbacks: AudioEngineCallbacks = {};
  private positionSaveTimer: ReturnType<typeof setInterval> | null = null;
  private currentTrackId: number | null = null;

  // === jp-asmr：一部作品共用一条 m3u8，按 #eara-chapter 片段裁剪 ===
  private hls: Hls | null = null;
  private chapter: JpAsmrChapter | null = null;
  /** 章节已播到 endMs（只触发一次「播完」逻辑） */
  private chapterEnded = false;
  /** 章节边界处主动 pause() 引发的 pause 事件：不要重复保存位置 / 通知 UI */
  private suppressPauseSave = false;

  // === Web Audio 节点（本地 / 在线共用一条效果链）===
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private onlineSourceNode: MediaElementAudioSourceNode | null = null;
  /** 两个 source 节点汇入这里，再进入 EQ → 环绕 → 混响 → 增益 → 平衡 → analyser */
  private inputBus: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private volumeValue = 0.8;
  private rateValue = 1;
  /** 本地音频经 Web Audio 播放失败时，永久回退到元素直出（保证可播放） */
  private webAudioFailed = false;
  /** 累计实际收听时长：上次 tick 时间 / 尚未写入历史的毫秒数 */
  private lastTickAt = 0;
  private listenedPendingMs = 0;

  // === 5 段均衡器（本地 + 在线）===
  private eqFilters: BiquadFilterNode[] = [];
  private eqEnabled = false;
  private eqGains: number[] = normalizeEqualizerGains(null);

  // === 混响（干湿并行）===
  private convolver: ConvolverNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private reverbEnabled = false;
  private reverbLevel = 0.3;
  private reverbRoomSize = 0.5;
  /** 房间大小拖动时延迟重建脉冲，避免每帧生成几秒长的缓冲区 */
  private impulseRebuildTimer: ReturnType<typeof setTimeout> | null = null;

  // === 虚拟环绕（左右交叉延迟扩宽）===
  private crossLR: GainNode | null = null; // 左声道串到右声道
  private crossRL: GainNode | null = null; // 右声道串到左声道
  private surroundEnabled = false;
  private surroundWidth = 0.5;

  // === 输出增益 + 左右平衡 ===
  private effectGain: GainNode | null = null;
  private panner: StereoPannerNode | null = null;
  private gainEnabled = false;
  private gainDb = 0;
  private balance = 0; // -100 ~ +100

  constructor() {
    this.localAudio = new Audio();
    this.localAudio.preload = 'metadata';
    // 接入 MediaElementAudioSourceNode 要求 CORS 干净的媒体资源：
    // 主进程 local-media: 已返回 Access-Control-Allow-Origin: *
    this.localAudio.crossOrigin = 'anonymous';
    this.onlineAudio = new Audio();
    this.onlineAudio.preload = 'metadata';
    // 接图要求媒体响应带 CORS 头；不满足的音源会改走下面的直出元素，而不是被静音
    this.onlineAudio.crossOrigin = 'anonymous';
    this.onlineDirectAudio = new Audio();
    this.onlineDirectAudio.preload = 'metadata';
    this.active = this.localAudio;

    this.bindEvents();
  }

  /** 给所有播放元素绑定事件，但只处理当前 active 元素的事件 */
  private bindEvents() {
    const bind = (el: HTMLAudioElement) => {
      const ifActive = (fn: () => void) => () => {
        if (el !== this.active) return;
        fn();
      };

      el.addEventListener('timeupdate', ifActive(() => {
        this.accumulateListening(el);
        this.callbacks.onTimeUpdate?.(this.relativeTime(el));
        this.checkChapterEnd(el);
      }));

      el.addEventListener('durationchange', ifActive(() => {
        this.callbacks.onDurationChange?.(this.relativeDuration(el));
      }));

      el.addEventListener('play', ifActive(() => {
        this.resumeContext();
        this.lastTickAt = Date.now();
        this.callbacks.onPlay?.();
        this.startPositionAutoSave();
      }));

      el.addEventListener('pause', ifActive(() => {
        // 先结算暂停前的最后一小段时间，再保存位置
        this.accumulateListening(el, true);
        this.lastTickAt = 0;
        if (this.suppressPauseSave) {
          // 章节播到 endMs 时是我们自己 pause 的，位置 / 状态交给 onEnded 处理
          this.suppressPauseSave = false;
          return;
        }
        this.callbacks.onPause?.();
        this.savePositionNow();
        this.stopPositionAutoSave();
      }));

      el.addEventListener('ended', ifActive(() => this.handlePlaybackEnded(el)));

      el.addEventListener('error', ifActive(() => {
        this.callbacks.onError?.(el.error);
      }));

      el.addEventListener('ratechange', ifActive(() => {
        this.callbacks.onRateChange?.(el.playbackRate);
      }));
    };

    bind(this.localAudio);
    bind(this.onlineAudio);
    bind(this.onlineDirectAudio);

    // 窗口关闭/隐藏时保存位置
    window.addEventListener('beforeunload', () => this.savePositionNow());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.savePositionNow();
    });

    // 浏览器要求用户手势后才能恢复 AudioContext；任何点击 / 按键都尝试恢复一次
    const resume = () => this.resumeContext();
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
  }

  setCallbacks(cbs: AudioEngineCallbacks) {
    this.callbacks = { ...this.callbacks, ...cbs };
  }

  // === jp-asmr 章节时间换算 ===
  // 元素播放的是整部作品（例如 8160s），对上层只暴露章节内的相对时间。

  private relativeTime(el: HTMLAudioElement): number {
    if (!this.chapter) return el.currentTime || 0;
    return Math.max(0, (el.currentTime || 0) - this.chapter.startMs / 1000);
  }

  private relativeDuration(el: HTMLAudioElement): number {
    if (!this.chapter) return el.duration || 0;
    const endSec = this.chapter.endMs != null ? this.chapter.endMs / 1000 : (el.duration || 0);
    const total = endSec - this.chapter.startMs / 1000;
    return Number.isFinite(total) && total > 0 ? total : 0;
  }

  /** 章节播放到 endMs 时模拟一次 ended（最后一章 endMs 为空，交给原生 ended） */
  private checkChapterEnd(el: HTMLAudioElement) {
    if (!this.chapter || this.chapter.endMs == null || this.chapterEnded) return;
    if ((el.currentTime || 0) * 1000 < this.chapter.endMs - 50) return;
    this.chapterEnded = true;
    this.suppressPauseSave = true;
    try { el.pause(); } catch { /* 忽略 */ }
    this.handlePlaybackEnded(el);
  }

  private handlePlaybackEnded(el: HTMLAudioElement) {
    if (this.chapter) this.chapterEnded = true;
    // 先记录结束时的曲目，再触发 onEnded（它会自动切下一首）
    const cur = usePlayerStore.getState().currentTrack;
    const total = this.relativeDuration(el);
    this.accumulateListening(el, true);
    this.lastTickAt = 0;
    this.callbacks.onEnded?.();
    // 注意：onEnded 内部会调用 savePlayComplete 把库内位置重置为 0，
    // 这里不能再调用 savePositionNow，否则会把位置又写回结尾值。
    // 只把播放历史标记为「已听完」。
    if (cur && total > 0) {
      useHistoryStore.getState().updatePosition(
        historyKeyForTrack(cur),
        total,
        total,
        this.takePendingListeningSeconds(),
      );
    } else {
      this.listenedPendingMs = 0;
    }
    this.stopPositionAutoSave();
  }

  /** 销毁 hls.js（切到本地音频 / 换曲 / 关闭时调用） */
  private destroyHls() {
    if (!this.hls) return;
    const hls = this.hls;
    this.hls = null;
    try { hls.destroy(); } catch { /* 已销毁则忽略 */ }
  }

  // === Web Audio 效果链 ===

  /** 创建 / 恢复 AudioContext（只对本地音频生效） */
  private ensureGraph(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as {
        webkitAudioContext?: typeof AudioContext;
      }).webkitAudioContext;
      if (!Ctor) return;

      let ctx: AudioContext;
      try {
        ctx = new Ctor();
      } catch (err: any) {
        console.error('[AudioEngine] AudioContext 创建失败:', err?.message ?? err);
        return;
      }
      this.ctx = ctx;

      // 接入 Web Audio；失败时保持 HTML5 元素直出，不留半成品图
      try {
        this.sourceNode = ctx.createMediaElementSource(this.localAudio);
      } catch (err: any) {
        console.error('[AudioEngine] 无法接入 Web Audio，继续使用元素直出:', err?.message ?? err);
        this.ctx = null;
        this.sourceNode = null;
        return;
      }

      // 核心节点：先保证 masterGain → analyser → destination 一定有输出
      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.volumeValue;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.8;

      // 本地 / 在线两个 source 汇入同一总线，后面共用一条效果链
      this.inputBus = ctx.createGain();
      this.sourceNode.connect(this.inputBus);
      try {
        this.onlineSourceNode = ctx.createMediaElementSource(this.onlineAudio);
        this.onlineSourceNode.connect(this.inputBus);
        this.onlineAudio.volume = 1;
      } catch (err: any) {
        // 在线元素接图失败：它仍可直出（是否使用由 loadAndPlay 的元素选择决定）
        console.warn('[AudioEngine] 在线音频接入 Web Audio 失败，将保持直出:', err?.message ?? err);
        this.onlineSourceNode = null;
      }

      let stage: AudioNode = this.inputBus;

      // === 5 段参数均衡器（可选，失败则跳过）===
      try {
        this.eqFilters = EQ_BANDS.map((band) => {
          const filter = ctx.createBiquadFilter();
          filter.type = 'peaking';
          filter.frequency.value = band.freq;
          filter.Q.value = 0.7;
          filter.gain.value = 0;
          return filter;
        });
        let tail: AudioNode = stage;
        for (const filter of this.eqFilters) {
          tail.connect(filter);
          tail = filter;
        }
        stage = tail;
      } catch (err: any) {
        console.warn('[AudioEngine] 均衡器初始化失败，已跳过:', err?.message ?? err);
        this.eqFilters = [];
      }

      // === 虚拟环绕（可选）：左右声道各分一路短延迟交叉混入对侧 ===
      try {
        const splitter = ctx.createChannelSplitter(2);
        const merger = ctx.createChannelMerger(2);

        const delayLR = ctx.createDelay(0.05);
        const delayRL = ctx.createDelay(0.05);
        delayLR.delayTime.value = 0.006;
        delayRL.delayTime.value = 0.006;

        const directL = ctx.createGain();
        const directR = ctx.createGain();
        this.crossLR = ctx.createGain();
        this.crossRL = ctx.createGain();

        stage.connect(splitter);
        // 直达声：保持左右声道
        splitter.connect(directL, 0, 0);
        directL.connect(merger, 0, 0);
        splitter.connect(directR, 1, 0);
        directR.connect(merger, 0, 1);
        // 交叉声：左右互串（Haas 延迟）
        splitter.connect(delayLR, 0, 0);
        delayLR.connect(this.crossLR);
        this.crossLR.connect(merger, 0, 1);
        splitter.connect(delayRL, 1, 0);
        delayRL.connect(this.crossRL);
        this.crossRL.connect(merger, 0, 0);

        stage = merger;
      } catch (err: any) {
        console.warn('[AudioEngine] 虚拟环绕初始化失败，已跳过:', err?.message ?? err);
      }

      // === 混响（可选）：干声 + 卷积湿声并行汇入 masterGain ===
      try {
        this.convolver = ctx.createConvolver();
        this.convolver.buffer = this.buildImpulse(ctx, this.reverbRoomSize);
        this.dryGain = ctx.createGain();
        this.wetGain = ctx.createGain();

        stage.connect(this.dryGain);
        this.dryGain.connect(this.masterGain);
        stage.connect(this.convolver);
        this.convolver.connect(this.wetGain);
        this.wetGain.connect(this.masterGain);
      } catch (err: any) {
        console.warn('[AudioEngine] 混响初始化失败，已跳过:', err?.message ?? err);
        // 兜底：确保仍有直达声
        try { stage.connect(this.masterGain); } catch { /* 已连接则忽略 */ }
      }

      this.masterGain.connect(this.analyser);
      this.analyser.connect(ctx.destination);

      // === 输出增益 + 左右平衡（可选）===
      try {
        this.effectGain = ctx.createGain();
        this.panner = ctx.createStereoPanner();
        this.effectGain.connect(this.panner);
        this.panner.connect(this.analyser);
        // 全部建好后再替换直达连接，避免半成品链路导致断音
        this.masterGain.disconnect(this.analyser);
        this.masterGain.connect(this.effectGain);
      } catch (err: any) {
        console.warn('[AudioEngine] 增益/平衡初始化失败，已跳过:', err?.message ?? err);
        this.effectGain = null;
        this.panner = null;
        try { this.masterGain.connect(this.analyser); } catch { /* 已连接则忽略 */ }
      }

      this.applyEqualizer();
      this.applySurround();
      this.applyReverb();
      this.applyGain();
      this.applyBalance();
      // 接入效果链后，音量统一由 masterGain 控制，元素本身固定 1 避免二次衰减
      this.localAudio.volume = 1;
      console.log('[AudioEngine] 音频效果链已就绪（本地 + 在线）');
    }
    this.resumeContext();
  }

  private resumeContext(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => { /* 等待下一次用户手势 */ });
    }
  }

  /** 频谱分析节点（本地与在线音频共享；未接入效果链的直出音源无法取到频谱） */
  getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  // === 均衡器 ===

  /** 启用 / 关闭均衡器（关闭时所有频段回到 0dB，即旁路） */
  setEqualizerEnabled(enabled: boolean): void {
    this.eqEnabled = enabled;
    this.applyEqualizer();
  }

  /** 设置 5 段增益（dB）；设置页 / 预设都走这里 */
  setEqualizerGains(gains: number[]): void {
    this.eqGains = normalizeEqualizerGains(gains);
    this.applyEqualizer();
  }

  private applyEqualizer(): void {
    this.eqFilters.forEach((filter, index) => {
      filter.gain.value = this.eqEnabled ? this.eqGains[index] : 0;
    });
  }

  // === 混响 ===

  setReverbEnabled(enabled: boolean): void {
    this.reverbEnabled = enabled;
    this.applyReverb();
  }

  /** 干湿混合 0-1（越大湿声越强） */
  setReverbLevel(level: number): void {
    this.reverbLevel = clampUnit(level);
    this.applyReverb();
  }

  /** 房间大小 0-1：影响卷积脉冲的长度与衰减 */
  setReverbRoomSize(size: number): void {
    const next = clampUnit(size);
    // 设置同步会在任何 settings 变化时被调用；值没变就不要反复重建脉冲（代价较高）
    if (Math.abs(next - this.reverbRoomSize) < 0.001) return;
    this.reverbRoomSize = next;
    if (!this.ctx || !this.convolver) return;
    if (this.impulseRebuildTimer) clearTimeout(this.impulseRebuildTimer);
    this.impulseRebuildTimer = setTimeout(() => {
      this.impulseRebuildTimer = null;
      if (this.ctx && this.convolver) {
        this.convolver.buffer = this.buildImpulse(this.ctx, this.reverbRoomSize);
      }
    }, 300);
  }

  private applyReverb(): void {
    const dry = this.reverbEnabled ? 1 - this.reverbLevel * 0.5 : 1;
    const wet = this.reverbEnabled ? this.reverbLevel : 0;
    if (this.dryGain) this.dryGain.gain.value = dry;
    if (this.wetGain) this.wetGain.gain.value = wet;
  }

  /** 程序化生成混响脉冲：指数衰减的随机噪声（双声道） */
  private buildImpulse(ctx: AudioContext, roomSize: number): AudioBuffer {
    const seconds = 0.5 + clampUnit(roomSize) * 2.5;
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i += 1) {
        const t = i / length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2 + roomSize * 3);
      }
    }
    return buffer;
  }

  // === 虚拟环绕 ===

  setSurroundEnabled(enabled: boolean): void {
    this.surroundEnabled = enabled;
    this.applySurround();
  }

  /** 环绕强度 0-1：交叉声增益 */
  setSurroundWidth(width: number): void {
    this.surroundWidth = clampUnit(width);
    this.applySurround();
  }

  private applySurround(): void {
    const cross = this.surroundEnabled ? this.surroundWidth * 0.4 : 0;
    if (this.crossLR) this.crossLR.gain.value = cross;
    if (this.crossRL) this.crossRL.gain.value = cross;
  }

  // === 输出增益 + 左右平衡 ===

  setGainEnabled(enabled: boolean): void {
    this.gainEnabled = enabled;
    this.applyGain();
  }

  /** 增益 dB（-12 ~ +12） */
  setGainDb(db: number): void {
    this.gainDb = clampDb(db);
    this.applyGain();
  }

  /** 左右平衡 -100（全左）~ +100（全右） */
  setBalance(balance: number): void {
    this.balance = clampBalance(balance);
    this.applyBalance();
  }

  private applyGain(): void {
    if (!this.effectGain) return;
    this.effectGain.gain.value = this.gainEnabled ? Math.pow(10, this.gainDb / 20) : 1;
  }

  private applyBalance(): void {
    if (!this.panner) return;
    this.panner.pan.value = Math.max(-1, Math.min(1, this.balance / 100));
  }

  // === 元素切换 ===

  /** 切换到指定元素，并清理上一个元素的资源 */
  private activate(next: HTMLAudioElement): void {
    if (this.active === next) return;
    const prev = this.active;
    // 离开在线元素前先释放 hls.js，否则它仍会往被清空的元素里灌数据
    if (prev === this.onlineAudio) this.destroyHls();
    prev.pause();
    prev.removeAttribute('src');
    prev.load();
    this.active = next;
    this.applyAudioSettings();
  }

  /** 该元素当前是否经过 Web Audio 效果链 */
  private isGraphRouted(el: HTMLAudioElement): boolean {
    if (!this.ctx) return false;
    if (el === this.localAudio) return this.sourceNode != null;
    if (el === this.onlineAudio) return this.onlineSourceNode != null;
    return false;
  }

  /** 把当前音量 / 倍速应用到 active 元素（接入效果链后音量交给 masterGain） */
  private applyAudioSettings(): void {
    const { volume, rate } = usePlayerStore.getState();
    this.volumeValue = clampVolume(volume);
    this.rateValue = clampRate(rate);
    this.active.playbackRate = this.rateValue;
    if (this.isGraphRouted(this.active)) {
      this.active.volume = 1;
      if (this.masterGain) this.masterGain.gain.value = this.volumeValue;
    } else {
      this.active.volume = this.volumeValue;
    }
  }

  // === 核心播放方法 ===

  /** 设置曲目并开始播放（或恢复） */
  async playTrack(track: Track, seekTo?: number) {
    // 如果是同一曲目且已加载，只恢复
    if (this.currentTrackId === track.id && !this.isPlaying) {
      if (!/^https?:\/\//i.test(track.path) && !this.webAudioFailed) this.ensureGraph();
      try { await this.play(); } catch (e) { console.error('恢复播放失败:', e); }
      return;
    }

    const isOnline = /^https?:\/\//i.test(track.path);
    let url: string;

    if (isOnline) {
      url = track.path;
    } else {
      // 本地音频: 走 local-media:// 协议
      if (!window.electronAPI) {
        console.error('electronAPI 不可用');
        this.callbacks.onError?.(null);
        return;
      }
      const localUrl = await window.electronAPI.library.getAudioUrl(track.path);
      if (!localUrl) {
        // 文件被移动/删除，或不在媒体白名单里 —— 要让用户看见，而不是「点了没反应」
        console.error('无法获取音频 URL:', track.path);
        this.callbacks.onError?.(null);
        return;
      }
      url = localUrl;
    }

    const useGraph = !isOnline && !this.webAudioFailed;
    try {
      await this.loadAndPlay(track, url, isOnline, seekTo);
    } catch (e) {
      // 本地 Web Audio 链路（CORS / 解码 / 建图）失败时回退到元素直出，保证还能听
      if (!isOnline && useGraph && !(e instanceof DOMException && e.name === 'NotAllowedError')) {
        console.warn('[AudioEngine] Web Audio 播放失败，回退到直出:', e);
        this.webAudioFailed = true;
        try {
          await this.loadAndPlay(track, url, false, seekTo);
          return;
        } catch (retryErr) {
          console.error('音频播放失败（直出重试）:', retryErr);
          this.callbacks.onError?.(this.active.error);
          return;
        }
      }
      console.error('音频播放失败:', e);
      this.callbacks.onError?.(this.active.error);
    }
  }

  /** 加载并播放一条音频；失败时抛出，让调用方决定是否回退 */
  private async loadAndPlay(
    track: Track,
    url: string,
    isOnline: boolean,
    seekTo?: number,
  ): Promise<void> {
    // jp-asmr：streamUrl 带 #eara-chapter 片段（或直接是 .m3u8），走 hls.js + 章节裁剪
    const chapter = parseJpAsmrChapterUrl(url)
      ?? (isHlsStreamUrl(url) ? { m3u8Url: url.split('#')[0], startMs: 0, endMs: null } : null);
    this.chapter = chapter;
    this.chapterEnded = false;

    // 选择播放元素：能接效果链就用接图元素，否则用未接图的直出元素（保证仍能播放）
    let routed = false;
    if (isOnline) {
      const isHls = chapter != null;
      // MSE（hls.js）本身同源；直链先确认 CDN 允许跨域，避免接图后静音
      const allowed = isHls || await canRouteOnlineMedia(url);
      if (allowed) this.ensureGraph();
      routed = allowed && this.isGraphRouted(this.onlineAudio);
      this.activate(isHls || routed ? this.onlineAudio : this.onlineDirectAudio);
      // 直出意味着均衡器 / 频谱不生效：让 UI 给一次性提示，避免用户以为功能坏了
      if (!routed && !isHls) this.callbacks.onEffectsUnavailable?.(url);
    } else {
      if (!this.webAudioFailed) this.ensureGraph();
      routed = this.isGraphRouted(this.localAudio);
      this.activate(this.localAudio);
    }
    this.currentTrackId = track.id;

    if (chapter) {
      await this.startHlsPlayback(track, chapter, seekTo);
      return;
    }

    // 上一次播放是 HLS（同一个在线元素）：先销毁 hls.js 再走普通 src
    this.destroyHls();

    this.active.src = url;
    this.applyAudioSettings();

    // 优先恢复播放位置：
    // 本地曲目以 libraryStore 内存中的最新位置为准（playlist 里可能是旧副本）
    let resumePos = track.playbackPosition ?? 0;
    let resumeDuration = track.duration ?? 0;
    if (track.id > 0) {
      const fresh = useLibraryStore.getState().tracks.find(t => t.id === track.id);
      if (fresh) {
        resumePos = fresh.playbackPosition ?? resumePos;
        resumeDuration = fresh.duration || resumeDuration;
      }
    }
    // 设置里关掉「记住播放位置」：每次都从头播放（显式传入的 seekTo 仍然生效）
    if (!useSettingsStore.getState().rememberPosition) resumePos = 0;
    const targetSeek = seekTo ?? (resumePos > 0 && resumePos < resumeDuration - 3 ? resumePos : 0);

    // 等 metadata 加载完再 play（避免某些浏览器在 src 设置后立即 play 失败）
    if (this.active.readyState < 1) {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('metadata timeout')), 10000);
        const success = () => { clearTimeout(timeout); resolve(); };
        const fail = () => { clearTimeout(timeout); reject(new Error('load error')); };
        this.active.addEventListener('loadedmetadata', success, { once: true });
        this.active.addEventListener('error', fail, { once: true });
      });
    }

    if (targetSeek > 0 && this.active.duration > 0) {
      this.active.currentTime = Math.min(targetSeek, this.active.duration - 0.5);
    }

    if (routed) this.resumeContext();
    await this.active.play();
  }

  /**
   * jp-asmr 章节播放：
   * 一部作品只有一条 m3u8，曲目靠 #eara-chapter=<startMs>,<endMs> 裁剪。
   * 用 hls.js 挂到 onlineAudio，通过 startPosition 直接定位到章节起点，
   * 并在 timeupdate 里把相对时间上报给上层。
   */
  private async startHlsPlayback(
    track: Track,
    chapter: JpAsmrChapter,
    seekTo?: number,
  ): Promise<void> {
    // 同一在线元素可能还挂着一个 hls 实例，必须先销毁
    this.destroyHls();
    this.chapter = chapter;
    this.chapterEnded = false;

    const chapterDuration = chapter.endMs != null ? (chapter.endMs - chapter.startMs) / 1000 : 0;
    // 恢复位置：本地曲目以 libraryStore 最新位置为准；另外章节末尾 3s 内直接从头开始
    let resumePos = track.playbackPosition ?? 0;
    if (track.id > 0) {
      const fresh = useLibraryStore.getState().tracks.find(t => t.id === track.id);
      if (fresh) resumePos = fresh.playbackPosition ?? resumePos;
    }
    // 设置里关掉「记住播放位置」：每次都从章节开头播放（显式传入的 seekTo 仍然生效）
    if (!useSettingsStore.getState().rememberPosition) resumePos = 0;
    const targetSeek = seekTo ?? (
      chapterDuration > 0 && resumePos > 0 && resumePos < chapterDuration - 3 ? resumePos : 0
    );
    const startPosition = chapter.startMs / 1000 + targetSeek;

    // 按需动态加载 light 构建（够用且体积更小）；类型用顶部的 import type
    const mod = await import('hls.js/light');
    const HlsCtor = mod.default;
    if (!HlsCtor?.isSupported?.()) {
      throw new Error('当前环境不支持 HLS 播放');
    }

    await new Promise<void>((resolve, reject) => {
      const hls = new HlsCtor({
        startPosition,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        enableWorker: true,
        lowLatencyMode: false,
      });
      this.hls = hls;

      let settled = false;
      const finish = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          try { hls.destroy(); } catch { /* 忽略 */ }
          if (this.hls === hls) this.hls = null;
          reject(err);
        } else {
          resolve();
        }
      };
      const timer = setTimeout(() => finish(new Error('HLS 播放列表加载超时')), 20_000);

      hls.on(HlsCtor.Events.ERROR, (_event, data) => {
        if (!data?.fatal) return;
        // 解码类错误先尝试恢复一次，其余直接失败（通常是 Referer / CORS 被拦）
        if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
          try { hls.recoverMediaError(); return; } catch { /* 落到 fail */ }
        }
        finish(new Error(data.details ? `HLS 错误：${data.details}` : 'HLS 加载失败'));
      });

      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => finish());
      hls.loadSource(chapter.m3u8Url);
      hls.attachMedia(this.onlineAudio);
    });

    // 加载期间用户切了别的曲目：不要再操作这个元素
    if (this.chapter !== chapter || this.hls == null) return;

    // 等元素拿到时长，再校一次起点（hls.js 的 startPosition 可能吸附到分片边界）
    if (this.onlineAudio.readyState < 1) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 10_000);
        const done = () => { clearTimeout(timer); resolve(); };
        this.onlineAudio.addEventListener('loadedmetadata', done, { once: true });
        this.onlineAudio.addEventListener('error', done, { once: true });
      });
    }
    if (this.chapter !== chapter) return;
    if (this.onlineAudio.duration > 0 && Math.abs(this.onlineAudio.currentTime - startPosition) > 1) {
      this.onlineAudio.currentTime = Math.min(startPosition, this.onlineAudio.duration - 0.5);
    }

    this.applyAudioSettings();
    this.resumeContext();
    await this.onlineAudio.play();
  }

  async play() {
    if (this.active === this.localAudio) this.ensureGraph();
    else if (this.active === this.onlineAudio && this.onlineSourceNode) this.resumeContext();
    // 章节已在 endMs 处被模拟结束：手动继续播放时从头开始，而不是卡在结尾
    if (this.chapter && this.chapterEnded) {
      this.chapterEnded = false;
      this.active.currentTime = this.chapter.startMs / 1000;
    }
    return this.active.play();
  }

  pause() {
    this.active.pause();
  }

  toggle() {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  seek(seconds: number) {
    if (this.chapter) {
      // 章节播放：入参是章节内相对秒数，落到元素上要加章节起点
      const duration = this.relativeDuration(this.active);
      const target = Math.max(0, Math.min(seconds, duration > 0 ? duration - 0.5 : seconds));
      this.chapterEnded = false;
      this.active.currentTime = this.chapter.startMs / 1000 + target;
    } else {
      const duration = this.active.duration;
      const target = Math.max(0, Math.min(seconds, Number.isFinite(duration) ? duration : seconds));
      this.active.currentTime = target;
    }
    // seek 是离散操作，立即落一次位置：避免拖完进度条后立刻退出时回退到 10s 前的旧位置
    this.savePositionNow();
  }

  seekForward(seconds: number = 15) {
    this.seek(this.currentTime + seconds);
  }

  seekBackward(seconds: number = 10) {
    this.seek(this.currentTime - seconds);
  }

  setVolume(vol: number) {
    this.volumeValue = clampVolume(vol);
    // 接入效果链的元素由 masterGain 控制音量；直出元素仍用自身 volume
    this.localAudio.volume = this.isGraphRouted(this.localAudio) ? 1 : this.volumeValue;
    this.onlineAudio.volume = this.isGraphRouted(this.onlineAudio) ? 1 : this.volumeValue;
    this.onlineDirectAudio.volume = this.volumeValue;
    if (this.masterGain) this.masterGain.gain.value = this.volumeValue;
    this.callbacks.onVolumeChange?.(this.volumeValue);
  }

  setRate(rate: number) {
    this.rateValue = clampRate(rate);
    this.localAudio.playbackRate = this.rateValue;
    this.onlineAudio.playbackRate = this.rateValue;
    this.onlineDirectAudio.playbackRate = this.rateValue;
  }

  // === 状态 ===
  get isPlaying() { return !this.active.paused && !this.active.ended; }
  get currentTime() { return this.relativeTime(this.active); }
  get duration() { return this.relativeDuration(this.active); }
  get volume() { return this.volumeValue; }
  get rate() { return this.rateValue; }
  get currentTrackId_() { return this.currentTrackId; }

  // === 收听时长累计 ===

  /** 用墙钟时间累计实际收听时长；超过 2.5s 的空档视为休眠 / 后台挂起，不计入 */
  private accumulateListening(el: HTMLAudioElement, force = false): void {
    const now = Date.now();
    if (!this.lastTickAt) { this.lastTickAt = now; return; }
    const delta = now - this.lastTickAt;
    this.lastTickAt = now;
    if (!force && (el.paused || el.ended)) return;
    if (delta > 0 && delta < 2500) this.listenedPendingMs += delta;
  }

  private takePendingListeningSeconds(): number {
    const seconds = this.listenedPendingMs / 1000;
    this.listenedPendingMs = 0;
    return Math.round(seconds * 10) / 10;
  }

  // === 位置自动保存 ===
  private startPositionAutoSave() {
    this.stopPositionAutoSave();
    // 10 秒一次：UI 进度条由 timeupdate 驱动，不依赖这里。
    // 主进程对落盘做了 60s 节流，频繁上报只会增加 IPC 次数，没有收益。
    this.positionSaveTimer = setInterval(() => this.savePositionNow(), 10_000);
  }

  private stopPositionAutoSave() {
    if (this.positionSaveTimer) {
      clearInterval(this.positionSaveTimer);
      this.positionSaveTimer = null;
    }
  }

  /** 立即保存当前播放位置到主进程 */
  savePositionNow() {
    if (!this.currentTrackId || !window.electronAPI) return;
    const pos = Math.round(this.relativeTime(this.active));
    const duration = this.relativeDuration(this.active) || undefined;
    const listenedSeconds = this.takePendingListeningSeconds();

    // 1) 持久化到主进程
    window.electronAPI.library.updateTrack(this.currentTrackId, {
      playbackPosition: pos,
      lastPlayedAt: Date.now(),
    });

    // 2) 同步渲染进程内存，否则下次播放仍从扫描时的旧位置恢复
    if (this.currentTrackId > 0) {
      useLibraryStore.getState().updateTrackLocal(this.currentTrackId, {
        playbackPosition: pos,
        lastPlayedAt: Date.now(),
      });
    }

    // 3) 同步播放历史（本地 + 在线统一），驱动「我的收听」进度条
    const cur = usePlayerStore.getState().currentTrack;
    if (cur) {
      useHistoryStore.getState().updatePosition(historyKeyForTrack(cur), pos, duration, listenedSeconds);
    }
  }

  /** 播放结束时调用：播放次数 +1、位置归零（仅本地曲目；在线作品的状态由用户手动标记） */
  savePlayComplete() {
    const cur = usePlayerStore.getState().currentTrack;
    if (!cur) return;

    const now = Date.now();
    // 以 libraryStore 里的最新值为基准，否则 currentTrack 是播放列表快照，同一会话内连播会一直写回同一个数
    const fresh = cur.id > 0
      ? useLibraryStore.getState().tracks.find(t => t.id === cur.id)
      : undefined;
    const nextPlayCount = (fresh?.playCount ?? cur.playCount ?? 0) + 1;

    // 本地曲目：主进程持久化 + 渲染进程内存同步（否则本次会话里播放次数/位置不会变）
    if (cur.id > 0 && window.electronAPI) {
      window.electronAPI.library.updateTrack(cur.id, {
        playbackPosition: 0,
        lastPlayedAt: now,
        playCount: nextPlayCount,
      });
      useLibraryStore.getState().updateTrackLocal(cur.id, {
        playbackPosition: 0,
        lastPlayedAt: now,
        playCount: nextPlayCount,
      });
    }

    // 注意：这里不再自动把在线作品标成「在听 / 听完」。
    // 试听一个音轨并不等于整部作品听完，状态统一由用户在作品详情页手动选择。
  }
}

// 单例导出
export const audioEngine = new AudioEngine();
