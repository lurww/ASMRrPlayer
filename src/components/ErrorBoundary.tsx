import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { children: ReactNode; }
interface State { hasError: boolean; error: Error | null; }

/**
 * React 渲染错误捕获 — 防止组件崩溃导致整个应用白屏。
 * 当子组件抛出异常时, 渲染一个友好的错误面板, 并允许用户点击"重试"恢复。
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 把错误转到 Electron 主进程 console — 方便开发时定位
    console.error('[ErrorBoundary] 捕获到渲染异常:', error);
    console.error('[ErrorBoundary] 组件栈:', info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  private handleReload = () => {
    location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-full flex items-center justify-center bg-surface p-8">
          <div className="max-w-md w-full m3-surface rounded-2xl p-8 text-center space-y-4">
            <div className="text-4xl">😵</div>
            <h2 className="text-lg font-semibold text-on-surface">页面渲染出错了</h2>
            <p className="text-sm text-on-surface-variant break-all">
              {this.state.error?.message ?? '未知错误'}
            </p>
            <div className="flex gap-3 justify-center pt-2">
              <button
                onClick={this.handleRetry}
                className="px-4 py-2 rounded-full bg-primary text-on-primary font-medium hover:brightness-105 transition-colors"
              >
                重试
              </button>
              <button
                onClick={this.handleReload}
                className="px-4 py-2 rounded-full bg-surface-container text-on-surface-variant hover:bg-surface-container-high transition-colors"
              >
                刷新整个应用
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
