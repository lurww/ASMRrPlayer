import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { ProgressBar } from '../BottomPlayer';

/** jsdom 不实现 Pointer Events 的捕获 API，这里补最小实现 */
beforeEach(() => {
  const proto = HTMLElement.prototype as any;
  proto.setPointerCapture = vi.fn();
  proto.hasPointerCapture = vi.fn(() => false);
  proto.releasePointerCapture = vi.fn();
});

/** 用 MouseEvent 构造 pointer 事件：jsdom 没有 PointerEvent，clientX 仍可用 */
function firePointer(el: Element, type: 'pointerdown' | 'pointermove' | 'pointerup', clientX: number) {
  fireEvent(el, new MouseEvent(type, { bubbles: true, clientX, button: 0 }));
}

function renderBar(onSeek = vi.fn()) {
  const utils = render(
    <ProgressBar duration={100} currentTime={25} onSeek={onSeek} abLoop={null} onSetPointAt={vi.fn()} />,
  );
  const bar = utils.getByRole('slider');
  // 轨道宽度固定 200px，左边界 0：clientX / 200 即播放比例
  bar.getBoundingClientRect = () => ({
    x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 24, width: 200, height: 24,
    toJSON: () => ({}),
  }) as DOMRect;
  return { bar, onSeek };
}

describe('ProgressBar 交互', () => {
  it('按当前进度暴露无障碍属性', () => {
    const { bar } = renderBar();
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '25');
  });

  it('点击进度条任意位置即可跳转（点击区域加高后仍按整条轨道换算）', () => {
    const { bar, onSeek } = renderBar();

    firePointer(bar, 'pointerdown', 50);
    firePointer(bar, 'pointerup', 50);

    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(25);
  });

  it('拖拽过程中只预览、松手才 seek（避免拖动时反复落盘）', () => {
    const { bar, onSeek } = renderBar();

    firePointer(bar, 'pointerdown', 20);
    firePointer(bar, 'pointermove', 120);
    // 拖动中：显示预览位置，但还没有真正 seek
    expect(bar).toHaveAttribute('aria-valuenow', '60');
    expect(onSeek).not.toHaveBeenCalled();

    firePointer(bar, 'pointerup', 120);
    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith(60);
    // 松手后回到真实播放进度
    expect(bar).toHaveAttribute('aria-valuenow', '25');
  });

  it('超出轨道两侧时比例被夹到 0 / 1', () => {
    const { bar, onSeek } = renderBar();

    firePointer(bar, 'pointerdown', -40);
    firePointer(bar, 'pointerup', -40);
    expect(onSeek).toHaveBeenLastCalledWith(0);

    firePointer(bar, 'pointerdown', 260);
    firePointer(bar, 'pointerup', 260);
    expect(onSeek).toHaveBeenLastCalledWith(100);
  });

  it('键盘 ←/→ 快退快进 5 秒，Shift 为 30 秒', () => {
    const { bar, onSeek } = renderBar();

    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    expect(onSeek).toHaveBeenLastCalledWith(30);
    fireEvent.keyDown(bar, { key: 'ArrowLeft' });
    expect(onSeek).toHaveBeenLastCalledWith(20);
    fireEvent.keyDown(bar, { key: 'ArrowLeft', shiftKey: true });
    expect(onSeek).toHaveBeenLastCalledWith(0);
  });

  it('Home / End 跳到开头 / 结尾', () => {
    const { bar, onSeek } = renderBar();

    fireEvent.keyDown(bar, { key: 'End' });
    expect(onSeek).toHaveBeenLastCalledWith(100);
    fireEvent.keyDown(bar, { key: 'Home' });
    expect(onSeek).toHaveBeenLastCalledWith(0);
  });

  it('时长为 0（未加载）时不响应点击', () => {
    const onSeek = vi.fn();
    const utils = render(
      <ProgressBar duration={0} currentTime={0} onSeek={onSeek} abLoop={null} onSetPointAt={vi.fn()} />,
    );
    const bar = utils.getByRole('slider');
    bar.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 24, width: 200, height: 24,
      toJSON: () => ({}),
    }) as DOMRect;

    firePointer(bar, 'pointerdown', 100);
    firePointer(bar, 'pointerup', 100);

    expect(onSeek).not.toHaveBeenCalled();
  });
});
