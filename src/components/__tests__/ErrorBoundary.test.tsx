import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ErrorBoundary from '../ErrorBoundary';

// 故意抛错的子组件
function ThrowError({ message }: { message: string }) {
  throw new Error(message);
}

describe('ErrorBoundary', () => {
  it('正常 children 正常渲染', () => {
    render(
      <ErrorBoundary>
        <div>正常内容</div>
      </ErrorBoundary>
    );
    expect(screen.getByText('正常内容')).toBeInTheDocument();
  });

  it('子组件抛异常时显示 fallback UI', () => {
    // suppress console.error — ErrorBoundary 会 log 错误, 测试里不希望看到
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ThrowError message="测试错误" />
      </ErrorBoundary>
    );

    expect(screen.getByText(/页面渲染出错了/)).toBeInTheDocument();
    expect(screen.getByText(/测试错误/)).toBeInTheDocument();
    expect(screen.getByText('重试')).toBeInTheDocument();

    consoleSpy.mockRestore();
  });
});
