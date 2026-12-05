import { describe, it, expect } from 'vitest';
import {
  canCancelDownload,
  canPauseDownload,
  canResumeDownload,
} from '@shared/downloadControls';

describe('下载任务操作可用性', () => {
  it('只有排队中 / 下载中可以暂停', () => {
    expect(canPauseDownload('queued')).toBe(true);
    expect(canPauseDownload('downloading')).toBe(true);
    expect(canPauseDownload('paused')).toBe(false);
    expect(canPauseDownload('completed')).toBe(false);
    expect(canPauseDownload('error')).toBe(false);
    expect(canPauseDownload('cancelled')).toBe(false);
  });

  it('暂停 / 失败 / 取消都可以继续（重试）', () => {
    expect(canResumeDownload('paused')).toBe(true);
    expect(canResumeDownload('error')).toBe(true);
    expect(canResumeDownload('cancelled')).toBe(true);
    expect(canResumeDownload('queued')).toBe(false);
    expect(canResumeDownload('downloading')).toBe(false);
    expect(canResumeDownload('completed')).toBe(false);
  });

  it('进行中（含暂停）都可以取消，已完成不行', () => {
    expect(canCancelDownload('queued')).toBe(true);
    expect(canCancelDownload('downloading')).toBe(true);
    expect(canCancelDownload('paused')).toBe(true);
    expect(canCancelDownload('completed')).toBe(false);
    expect(canCancelDownload('error')).toBe(false);
    expect(canCancelDownload('cancelled')).toBe(false);
  });
});
