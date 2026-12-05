import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import UpdateBar from '../UpdateBar';
import { useUpdateStore } from '../../stores/updateStore';

const appMock = window.electronAPI!.app;

beforeEach(() => {
  vi.clearAllMocks();
  useUpdateStore.setState({ status: { state: 'idle' }, dismissed: false });
});

describe('UpdateBar', () => {
  it('已下载时展示更新内容，可展开并安装', () => {
    useUpdateStore.setState({
      status: {
        state: 'downloaded',
        version: '0.2.0',
        releaseNotes: '### 变更\n- 修复同步问题',
      },
      dismissed: false,
    });

    render(<UpdateBar />);

    expect(screen.getByText(/新版本 0\.2\.0 已就绪/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('查看更新内容'));
    expect(screen.getByText('修复同步问题')).toBeInTheDocument();

    fireEvent.click(screen.getByText(/立即重启更新/));
    expect(appMock.installUpdate).toHaveBeenCalledTimes(1);
  });

  it('关闭后不再显示提示条', () => {
    useUpdateStore.setState({
      status: { state: 'downloaded', version: '0.2.0' },
      dismissed: false,
    });

    render(<UpdateBar />);
    fireEvent.click(screen.getByTitle('稍后再说'));

    expect(useUpdateStore.getState().dismissed).toBe(true);
    expect(screen.queryByText(/立即重启更新/)).not.toBeInTheDocument();
  });

  it('没有更新内容时不显示展开按钮', () => {
    useUpdateStore.setState({
      status: { state: 'downloading', version: '0.2.0', percent: 42 },
      dismissed: false,
    });

    render(<UpdateBar />);

    expect(screen.getByText('正在下载 0.2.0（42%）')).toBeInTheDocument();
    expect(screen.queryByText('查看更新内容')).not.toBeInTheDocument();
  });
});
