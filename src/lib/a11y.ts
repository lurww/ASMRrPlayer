import type { KeyboardEvent } from 'react';

/**
 * 让可点击的非按钮元素（行、卡片）支持 Enter / Space 激活，
 * 行为与鼠标点击保持一致。配合 tabIndex={0} 使用。
 */
export function activateOnKeyDown(activate: () => void) {
  return (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activate();
    }
  };
}
