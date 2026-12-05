import { describe, it, expect, beforeEach, vi } from 'vitest';
import { updateSummary, useUpdateStore } from '../updateStore';

const appMock = window.electronAPI!.app;

beforeEach(() => {
  vi.clearAllMocks();
  useUpdateStore.setState({ status: { state: 'idle' }, dismissed: false });
});

describe('updateSummary', () => {
  it('按状态给出可读文案', () => {
    expect(updateSummary({ state: 'idle' })).toBe('尚未检查更新');
    expect(updateSummary({ state: 'checking', manual: true })).toBe('正在检查更新…');
    expect(updateSummary({ state: 'available', version: '0.2.0' })).toContain('0.2.0');
    expect(updateSummary({ state: 'downloading', version: '0.2.0', percent: 42 }))
      .toContain('42%');
    expect(updateSummary({ state: 'downloaded', version: '0.2.0' })).toContain('已就绪');
    expect(updateSummary({ state: 'latest' })).toBe('已是最新版本');
    expect(updateSummary({ state: 'error', message: '网络连接失败，请检查代理后重试' }))
      .toBe('网络连接失败，请检查代理后重试');
    expect(updateSummary({ state: 'unsupported', message: '开发模式不检查更新' }))
      .toBe('开发模式不检查更新');
  });

  it('超长错误信息会被截断，不直接把原始堆栈甩到界面上', () => {
    const long = `HttpError: ${'x'.repeat(200)}`;
    const text = updateSummary({ state: 'error', message: long });
    expect(text.length).toBeLessThanOrEqual(61);
    expect(text.endsWith('…')).toBe(true);
  });
});

describe('useUpdateStore · 顶部提示的消失 / 复现', () => {
  it('同一版本的下载进度不会把用户关掉的提示重新弹出来', async () => {
    useUpdateStore.setState({
      status: { state: 'available', version: '0.2.0' },
      dismissed: true,
    });
    (appMock.checkUpdate as any).mockResolvedValue({
      state: 'downloading', version: '0.2.0', percent: 30,
    });
    await useUpdateStore.getState().check(false);
    expect(useUpdateStore.getState().status.state).toBe('downloading');
    expect(useUpdateStore.getState().dismissed).toBe(true);
  });

  it('下载完成后重新提示一次', async () => {
    useUpdateStore.setState({
      status: { state: 'downloading', version: '0.2.0', percent: 99 },
      dismissed: true,
    });
    (appMock.checkUpdate as any).mockResolvedValue({ state: 'downloaded', version: '0.2.0' });
    await useUpdateStore.getState().check(false);
    expect(useUpdateStore.getState().dismissed).toBe(false);
  });

  it('换成另一个新版本会重新提示', async () => {
    useUpdateStore.setState({
      status: { state: 'available', version: '0.2.0' },
      dismissed: true,
    });
    (appMock.checkUpdate as any).mockResolvedValue({ state: 'available', version: '0.3.0' });
    await useUpdateStore.getState().check(false);
    expect(useUpdateStore.getState().dismissed).toBe(false);
  });

  it('同一版本的下载进度不会丢掉已获取的更新内容', async () => {
    useUpdateStore.setState({
      status: { state: 'available', version: '0.2.0', releaseNotes: '### 变更\n- 修复 A' },
      dismissed: false,
    });
    (appMock.checkUpdate as any).mockResolvedValue({
      state: 'downloading', version: '0.2.0', percent: 40,
    });
    await useUpdateStore.getState().check(false);
    const status = useUpdateStore.getState().status;
    expect(status.state).toBe('downloading');
    expect(status.releaseNotes).toContain('修复 A');
  });

  it('检查失败时状态落到 error', async () => {
    (appMock.checkUpdate as any).mockRejectedValue(new Error('boom'));
    await useUpdateStore.getState().check(true);
    expect(useUpdateStore.getState().status.state).toBe('error');
  });
});
