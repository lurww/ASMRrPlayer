import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  useSettingsStore,
  normalizeSettings,
  clampVolume,
  clampRate,
  clampSkipSeconds,
  SETTINGS_KEY,
  DEFAULT_VOLUME,
  DEFAULT_RATE,
  DEFAULT_SKIP_FORWARD,
  DEFAULT_SKIP_BACKWARD,
} from '../../stores/settingsStore';

const storeMock = window.electronAPI.store;

function resetStore() {
  useSettingsStore.setState({ ...normalizeSettings(null), loaded: false });
}

beforeEach(() => {
  vi.clearAllMocks();
  (storeMock.get as any).mockResolvedValue(undefined);
  (storeMock.set as any).mockResolvedValue(true);
  resetStore();
});

describe('clampVolume / clampRate / clampSkipSeconds', () => {
  it('音量限制在 0-1，非法值回退默认', () => {
    expect(clampVolume(0.3)).toBe(0.3);
    expect(clampVolume(1.5)).toBe(1);
    expect(clampVolume(-0.2)).toBe(0);
    expect(clampVolume('0.5')).toBe(DEFAULT_VOLUME);
    expect(clampVolume(Number.NaN)).toBe(DEFAULT_VOLUME);
  });

  it('倍速限制在 0.25-4', () => {
    expect(clampRate(1.25)).toBe(1.25);
    expect(clampRate(10)).toBe(4);
    expect(clampRate(0.1)).toBe(0.25);
    expect(clampRate(undefined)).toBe(DEFAULT_RATE);
  });

  it('跳转秒数取整并限制在 1-60', () => {
    expect(clampSkipSeconds(15, DEFAULT_SKIP_FORWARD)).toBe(15);
    expect(clampSkipSeconds(12.6, DEFAULT_SKIP_FORWARD)).toBe(13);
    expect(clampSkipSeconds(0, DEFAULT_SKIP_FORWARD)).toBe(1);
    expect(clampSkipSeconds(99, DEFAULT_SKIP_FORWARD)).toBe(60);
    expect(clampSkipSeconds('x', DEFAULT_SKIP_BACKWARD)).toBe(DEFAULT_SKIP_BACKWARD);
  });
});

describe('normalizeSettings', () => {
  it('缺失 / 非法结构回退默认值', () => {
    expect(normalizeSettings(null)).toEqual({
      downloadPath: '',
      defaultVolume: DEFAULT_VOLUME,
      defaultRate: DEFAULT_RATE,
      autoResume: true,
      rememberPosition: true,
      skipForwardSeconds: DEFAULT_SKIP_FORWARD,
      skipBackwardSeconds: DEFAULT_SKIP_BACKWARD,
      equalizerEnabled: false,
      equalizerGains: [0, 0, 0, 0, 0],
      reverbEnabled: false,
      reverbLevel: 0.3,
      reverbRoomSize: 0.5,
      surroundEnabled: false,
      surroundWidth: 0.5,
      gainEnabled: false,
      gainDb: 0,
      balance: 0,
      visualizerEnabled: false,
      coverThemeEnabled: true,
      sleepTimerShutdown: false,
      watchLibrary: true,
    });
    expect(normalizeSettings({ downloadPath: 42, defaultVolume: 'x' })).toEqual({
      downloadPath: '',
      defaultVolume: DEFAULT_VOLUME,
      defaultRate: DEFAULT_RATE,
      autoResume: true,
      rememberPosition: true,
      skipForwardSeconds: DEFAULT_SKIP_FORWARD,
      skipBackwardSeconds: DEFAULT_SKIP_BACKWARD,
      equalizerEnabled: false,
      equalizerGains: [0, 0, 0, 0, 0],
      reverbEnabled: false,
      reverbLevel: 0.3,
      reverbRoomSize: 0.5,
      surroundEnabled: false,
      surroundWidth: 0.5,
      gainEnabled: false,
      gainDb: 0,
      balance: 0,
      visualizerEnabled: false,
      coverThemeEnabled: true,
      sleepTimerShutdown: false,
      watchLibrary: true,
    });
  });

  it('保留合法字段并夹取越界值', () => {
    expect(normalizeSettings({ downloadPath: 'D:/audio', defaultVolume: 1.2, defaultRate: 0.1 })).toEqual({
      downloadPath: 'D:/audio',
      defaultVolume: 1,
      defaultRate: 0.25,
      autoResume: true,
      rememberPosition: true,
      skipForwardSeconds: DEFAULT_SKIP_FORWARD,
      skipBackwardSeconds: DEFAULT_SKIP_BACKWARD,
      equalizerEnabled: false,
      equalizerGains: [0, 0, 0, 0, 0],
      reverbEnabled: false,
      reverbLevel: 0.3,
      reverbRoomSize: 0.5,
      surroundEnabled: false,
      surroundWidth: 0.5,
      gainEnabled: false,
      gainDb: 0,
      balance: 0,
      visualizerEnabled: false,
      coverThemeEnabled: true,
      sleepTimerShutdown: false,
      watchLibrary: true,
    });
  });

  it('保留并夹取均衡器设置', () => {
    const s = normalizeSettings({ equalizerEnabled: true, equalizerGains: [20, -30, 3] });
    expect(s.equalizerEnabled).toBe(true);
    expect(s.equalizerGains).toEqual([12, -12, 3, 0, 0]);
  });

  it('保留并夹取混响 / 环绕设置', () => {
    const s = normalizeSettings({
      reverbEnabled: true,
      reverbLevel: 1.5,
      reverbRoomSize: -0.2,
      surroundEnabled: true,
      surroundWidth: 0.75,
    });
    expect(s.reverbEnabled).toBe(true);
    expect(s.reverbLevel).toBe(1);
    expect(s.reverbRoomSize).toBe(0);
    expect(s.surroundEnabled).toBe(true);
    expect(s.surroundWidth).toBe(0.75);
  });

  it('保留并夹取增益 / 平衡设置', () => {
    const s = normalizeSettings({ gainEnabled: true, gainDb: 30, balance: -200 });
    expect(s.gainEnabled).toBe(true);
    expect(s.gainDb).toBe(12);
    expect(s.balance).toBe(-100);
    expect(normalizeSettings({}).gainDb).toBe(0);
    expect(normalizeSettings({}).balance).toBe(0);
  });

  it('睡眠定时关机默认关闭，仅显式 true 才开启', () => {
    expect(normalizeSettings({}).sleepTimerShutdown).toBe(false);
    expect(normalizeSettings({ sleepTimerShutdown: true }).sleepTimerShutdown).toBe(true);
  });

  it('自动恢复 / 记住播放位置默认开启，只有显式 false 才关闭', () => {
    expect(normalizeSettings({}).autoResume).toBe(true);
    expect(normalizeSettings({}).rememberPosition).toBe(true);
    expect(normalizeSettings({ autoResume: false }).autoResume).toBe(false);
    expect(normalizeSettings({ rememberPosition: false }).rememberPosition).toBe(false);
    // 老配置里没有这些键 / 值非法时保持开启
    expect(normalizeSettings({ autoResume: 'x' }).autoResume).toBe(true);
    expect(normalizeSettings({ rememberPosition: 0 }).rememberPosition).toBe(true);
  });

  it('目录监听默认开启，只有显式 false 才关闭', () => {
    expect(normalizeSettings({}).watchLibrary).toBe(true);
    expect(normalizeSettings({ watchLibrary: false }).watchLibrary).toBe(false);
    expect(normalizeSettings({ watchLibrary: 'x' }).watchLibrary).toBe(true);
  });

  it('封面取色主题默认开启，只有显式 false 才关闭', () => {
    expect(normalizeSettings({}).coverThemeEnabled).toBe(true);
    expect(normalizeSettings({ coverThemeEnabled: false }).coverThemeEnabled).toBe(false);
    expect(normalizeSettings({ coverThemeEnabled: 'x' }).coverThemeEnabled).toBe(true);
  });
});

describe('settingsStore.load', () => {
  it('从磁盘读取设置并夹取越界值', async () => {
    (storeMock.get as any).mockResolvedValue({
      downloadPath: 'D:/asmr',
      defaultVolume: 0.45,
      defaultRate: 1.5,
    });
    await useSettingsStore.getState().load();
    const state = useSettingsStore.getState();
    expect(state.downloadPath).toBe('D:/asmr');
    expect(state.defaultVolume).toBe(0.45);
    expect(state.defaultRate).toBe(1.5);
    expect(storeMock.get).toHaveBeenCalledWith(SETTINGS_KEY);
  });

  it('只加载一次', async () => {
    await useSettingsStore.getState().load();
    await useSettingsStore.getState().load();
    expect(storeMock.get).toHaveBeenCalledTimes(1);
  });

  it('读盘失败时保留默认值', async () => {
    (storeMock.get as any).mockRejectedValue(new Error('EPERM'));
    await useSettingsStore.getState().load();
    expect(useSettingsStore.getState().defaultVolume).toBe(DEFAULT_VOLUME);
  });
});

describe('settingsStore.update', () => {
  it('合并写回并保留 settings 里的其它字段', async () => {
    (storeMock.get as any).mockResolvedValue({ scanOnStart: true, downloadPath: '' });
    const ok = await useSettingsStore.getState().update({ defaultVolume: 0.5 });
    expect(ok).toBe(true);
    expect(storeMock.set).toHaveBeenCalledWith(SETTINGS_KEY, {
      scanOnStart: true,
      downloadPath: '',
      defaultVolume: 0.5,
      defaultRate: DEFAULT_RATE,
      autoResume: true,
      rememberPosition: true,
      skipForwardSeconds: DEFAULT_SKIP_FORWARD,
      skipBackwardSeconds: DEFAULT_SKIP_BACKWARD,
      equalizerEnabled: false,
      equalizerGains: [0, 0, 0, 0, 0],
      reverbEnabled: false,
      reverbLevel: 0.3,
      reverbRoomSize: 0.5,
      surroundEnabled: false,
      surroundWidth: 0.5,
      gainEnabled: false,
      gainDb: 0,
      balance: 0,
      visualizerEnabled: false,
      coverThemeEnabled: true,
      sleepTimerShutdown: false,
      watchLibrary: true,
    });
    expect(useSettingsStore.getState().defaultVolume).toBe(0.5);
  });

  it('越界值在写入前被夹取', async () => {
    const ok = await useSettingsStore.getState().update({ defaultVolume: 1.2, defaultRate: 0.1 });
    expect(ok).toBe(true);
    const saved = (storeMock.set as any).mock.calls[0][1];
    expect(saved.defaultVolume).toBe(1);
    expect(saved.defaultRate).toBe(0.25);
  });

  it('写盘失败返回 false 且不更新内存状态', async () => {
    (storeMock.set as any).mockResolvedValue(false);
    const ok = await useSettingsStore.getState().update({ defaultVolume: 0.2 });
    expect(ok).toBe(false);
    expect(useSettingsStore.getState().defaultVolume).toBe(DEFAULT_VOLUME);
  });

  it('updateDebounced 先更新内存，合并后只写盘一次', async () => {
    vi.useFakeTimers();
    try {
      useSettingsStore.getState().updateDebounced({ equalizerGains: [1, 0, 0, 0, 0] });
      useSettingsStore.getState().updateDebounced({ equalizerGains: [2, 0, 0, 0, 0] });
      // 内存（UI / 音频）立即生效，但还没落盘
      expect(useSettingsStore.getState().equalizerGains).toEqual([2, 0, 0, 0, 0]);
      expect(storeMock.set).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(450);
      expect(storeMock.set).toHaveBeenCalledTimes(1);
      const saved = (storeMock.set as any).mock.calls[0][1];
      expect(saved.equalizerGains).toEqual([2, 0, 0, 0, 0]);
    } finally {
      vi.useRealTimers();
    }
  });
});
