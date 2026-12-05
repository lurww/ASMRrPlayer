import { describe, it, expect } from 'vitest';
import { parseTimeInput } from '../timeInput';

describe('parseTimeInput', () => {
  it('纯秒数', () => {
    expect(parseTimeInput('90', 300)).toBe(90);
    expect(parseTimeInput(' 120 ', 300)).toBe(120);
  });

  it('mm:ss 与 h:mm:ss', () => {
    expect(parseTimeInput('1:30', 300)).toBe(90);
    expect(parseTimeInput('01:02:03', 5000)).toBe(3723);
    expect(parseTimeInput('1:30.5', 300)).toBe(90.5);
  });

  it('兼容全角冒号', () => {
    expect(parseTimeInput('1：30', 300)).toBe(90);
  });

  it('超过时长时夹取到末尾', () => {
    expect(parseTimeInput('5:00', 120)).toBe(120);
  });

  it('非法输入返回 null', () => {
    expect(parseTimeInput('', 120)).toBeNull();
    expect(parseTimeInput('   ', 120)).toBeNull();
    expect(parseTimeInput('abc', 120)).toBeNull();
    expect(parseTimeInput('1:75', 120)).toBeNull();
    expect(parseTimeInput('1:2:3:4', 5000)).toBeNull();
    expect(parseTimeInput('-5', 120)).toBeNull();
  });

  it('未知时长（0 / 非法）返回 null', () => {
    expect(parseTimeInput('30', 0)).toBeNull();
    expect(parseTimeInput('30', Number.NaN)).toBeNull();
  });
});
