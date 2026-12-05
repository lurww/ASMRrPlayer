import { describe, it, expect } from 'vitest';
import { withPointA, withPointB, shouldLoopBack, isValidAbLoop, AB_MIN_GAP } from '../abLoop';
import { usePlayerStore } from '../../stores/playerStore';

describe('withPointA', () => {
  it('首次设置只有 A 点', () => {
    expect(withPointA(12.5, null)).toEqual({ a: 12.5, b: null });
  });

  it('保留仍晚于新 A 的 B 点', () => {
    expect(withPointA(5, { a: 10, b: 20 })).toEqual({ a: 5, b: 20 });
  });

  it('新 A 超过旧 B 时丢弃 B 点', () => {
    expect(withPointA(25, { a: 10, b: 20 })).toEqual({ a: 25, b: null });
  });

  it('负时间夹到 0', () => {
    expect(withPointA(-3, null)).toEqual({ a: 0, b: null });
  });
});

describe('withPointB', () => {
  it('没有 A 点时设置 B 不生效', () => {
    expect(withPointB(10, null)).toBeNull();
  });

  it('正常设置 B 点', () => {
    expect(withPointB(30, { a: 10, b: null })).toEqual({ a: 10, b: 30 });
  });

  it('B 早于 A 时抬到最小间隔', () => {
    expect(withPointB(3, { a: 10, b: null })).toEqual({ a: 10, b: 10 + AB_MIN_GAP });
  });
});

describe('shouldLoopBack', () => {
  it('未到 B 点不触发', () => {
    expect(shouldLoopBack(10, { a: 5, b: 20 })).toBe(false);
  });

  it('到达或越过 B 点触发', () => {
    expect(shouldLoopBack(20, { a: 5, b: 20 })).toBe(true);
    expect(shouldLoopBack(21.5, { a: 5, b: 20 })).toBe(true);
  });

  it('容差内提前触发（抵消 timeupdate 采样间隔）', () => {
    expect(shouldLoopBack(20 - 0.04, { a: 5, b: 20 })).toBe(true);
  });

  it('只有 A 点或没有循环时不触发', () => {
    expect(shouldLoopBack(10, { a: 5, b: null })).toBe(false);
    expect(shouldLoopBack(10, null)).toBe(false);
  });
});

describe('isValidAbLoop', () => {
  it('合法记录通过', () => {
    expect(isValidAbLoop({ a: 1, b: 2 })).toBe(true);
  });

  it('a >= b、缺字段、类型错误均拒绝', () => {
    expect(isValidAbLoop({ a: 5, b: 5 })).toBe(false);
    expect(isValidAbLoop({ a: -1, b: 2 })).toBe(false);
    expect(isValidAbLoop({ a: 1 })).toBe(false);
    expect(isValidAbLoop({ a: '1', b: 2 })).toBe(false);
    expect(isValidAbLoop(null)).toBe(false);
    expect(isValidAbLoop(undefined)).toBe(false);
  });
});

describe('playerStore A-B 动作', () => {
  it('用当前位置设置 A / B 点，并可清除', () => {
    usePlayerStore.setState({ currentTrack: null, currentTime: 12, duration: 120, abLoop: null });

    usePlayerStore.getState().setAbPoint('a');
    expect(usePlayerStore.getState().abLoop).toEqual({ a: 12, b: null });

    usePlayerStore.setState({ currentTime: 30 });
    usePlayerStore.getState().setAbPoint('b');
    expect(usePlayerStore.getState().abLoop).toEqual({ a: 12, b: 30 });

    usePlayerStore.getState().clearAbLoop();
    expect(usePlayerStore.getState().abLoop).toBeNull();
  });

  it('没有 A 点时设置 B 点不生效', () => {
    usePlayerStore.setState({ currentTrack: null, currentTime: 10, duration: 120, abLoop: null });
    usePlayerStore.getState().setAbPoint('b');
    expect(usePlayerStore.getState().abLoop).toBeNull();
  });
});
