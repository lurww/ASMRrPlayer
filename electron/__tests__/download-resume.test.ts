import { describe, it, expect } from 'vitest';
import {
  parseContentRange,
  parseUnsatisfiedRangeTotal,
  partPathFor,
  planDownloadResume,
} from '../download-resume';

describe('partPathFor', () => {
  it('在目标文件后追加 .part', () => {
    expect(partPathFor('C:/dl/a.mp3')).toBe('C:/dl/a.mp3.part');
  });
});

describe('parseContentRange', () => {
  it('解析起止与总大小', () => {
    expect(parseContentRange('bytes 100-199/1000')).toEqual({ start: 100, end: 199, total: 1000 });
  });

  it('总大小未知时 total 为 null', () => {
    expect(parseContentRange('bytes 0-9/*')).toEqual({ start: 0, end: 9, total: null });
  });

  it('非法 / 缺失返回 null', () => {
    expect(parseContentRange(null)).toBeNull();
    expect(parseContentRange('bytes 100-')).toBeNull();
    expect(parseContentRange('whatever')).toBeNull();
  });
});

describe('parseUnsatisfiedRangeTotal', () => {
  it('解析 416 的总大小', () => {
    expect(parseUnsatisfiedRangeTotal('bytes */1000')).toBe(1000);
  });

  it('其它格式返回 null', () => {
    expect(parseUnsatisfiedRangeTotal(null)).toBeNull();
    expect(parseUnsatisfiedRangeTotal('bytes 0-9/1000')).toBeNull();
    expect(parseUnsatisfiedRangeTotal('bytes */*')).toBeNull();
  });
});

describe('planDownloadResume', () => {
  it('首次下载（无 .part，200）从头写', () => {
    const plan = planDownloadResume({ partSize: 0, status: 200, contentRange: null, contentLength: 500 });
    expect(plan).toEqual({ append: false, start: 0, total: 500, mismatch: false });
  });

  it('有 .part 且服务器返回 206 时追加', () => {
    const plan = planDownloadResume({
      partSize: 300,
      status: 206,
      contentRange: 'bytes 300-499/500',
      contentLength: 200,
    });
    expect(plan).toEqual({ append: true, start: 300, total: 500, mismatch: false });
  });

  it('206 但区间起点与 .part 不一致 → 标记 mismatch', () => {
    const plan = planDownloadResume({
      partSize: 300,
      status: 206,
      contentRange: 'bytes 100-499/500',
      contentLength: 400,
    });
    expect(plan.mismatch).toBe(true);
    expect(plan.append).toBe(false);
    expect(plan.total).toBe(500);
  });

  it('服务器忽略 Range（有 .part 仍返回 200）→ 从头重写', () => {
    const plan = planDownloadResume({ partSize: 300, status: 200, contentRange: null, contentLength: 500 });
    expect(plan).toEqual({ append: false, start: 0, total: 500, mismatch: false });
  });

  it('206 且总大小未知时用本地大小 + content-length 推算', () => {
    const plan = planDownloadResume({
      partSize: 300,
      status: 206,
      contentRange: 'bytes 300-499/*',
      contentLength: 200,
    });
    expect(plan.total).toBe(500);
  });

  it('没有 content-length 时总大小为 null', () => {
    const plan = planDownloadResume({ partSize: 0, status: 200, contentRange: null, contentLength: 0 });
    expect(plan.total).toBeNull();
  });
});
