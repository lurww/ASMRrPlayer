import { describe, expect, it, vi } from 'vitest';
import type { KeyboardEvent } from 'react';
import { activateOnKeyDown } from '../a11y';

function makeEvent(key: string): KeyboardEvent<HTMLElement> {
  return { key, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLElement>;
}

describe('activateOnKeyDown', () => {
  it('Enter 触发激活并阻止默认行为', () => {
    const activate = vi.fn();
    const e = makeEvent('Enter');
    activateOnKeyDown(activate)(e);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('Space 触发激活', () => {
    const activate = vi.fn();
    const e = makeEvent(' ');
    activateOnKeyDown(activate)(e);
    expect(activate).toHaveBeenCalledTimes(1);
    expect(e.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('其他按键不触发', () => {
    const activate = vi.fn();
    const e = makeEvent('ArrowDown');
    activateOnKeyDown(activate)(e);
    expect(activate).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });
});
