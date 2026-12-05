import { describe, it, expect } from 'vitest';
import { classifyUpdateError, describeUpdateError } from '@shared/updateErrors';

describe('classifyUpdateError', () => {
  it('识别鉴权 / 权限错误', () => {
    expect(classifyUpdateError('HttpError: 401 Unauthorized')).toBe('invalid');
    expect(classifyUpdateError('HttpError: 403 Forbidden')).toBe('invalid');
    expect(classifyUpdateError('Bad credentials')).toBe('invalid');
  });

  it('识别发布信息缺失', () => {
    expect(classifyUpdateError('HttpError: 404 Not Found')).toBe('notfound');
    expect(classifyUpdateError('Cannot find latest.yml in the latest release artifacts')).toBe('notfound');
  });

  it('识别网络错误', () => {
    expect(classifyUpdateError('getaddrinfo ENOTFOUND api.github.com')).toBe('network');
    expect(classifyUpdateError('net::ERR_PROXY_CONNECTION_FAILED')).toBe('network');
    expect(classifyUpdateError('socket hang up')).toBe('network');
  });

  it('识别校验与磁盘错误', () => {
    expect(classifyUpdateError('sha512 checksum mismatch')).toBe('checksum');
    expect(classifyUpdateError('EACCES: permission denied')).toBe('disk');
  });

  it('其它一律归为未知', () => {
    expect(classifyUpdateError('something odd happened')).toBe('unknown');
    expect(classifyUpdateError('')).toBe('unknown');
  });
});

describe('describeUpdateError', () => {
  it('没配 Token 时优先提示去配置', () => {
    expect(describeUpdateError('HttpError: 404 Not Found', false)).toBe('私有仓库需要配置 GitHub Token');
    expect(describeUpdateError('HttpError: 401 Unauthorized', false)).toBe('需要配置 GitHub Token');
  });

  it('配了 Token 才提示 Token 失效', () => {
    expect(describeUpdateError('HttpError: 401 Unauthorized', true)).toBe('GitHub Token 无效或已过期');
    expect(describeUpdateError('HttpError: 404 Not Found', true)).toContain('无权访问');
  });

  it('网络 / 校验 / 磁盘有各自文案', () => {
    expect(describeUpdateError('ENOTFOUND', true)).toBe('网络连接失败，请检查代理后重试');
    expect(describeUpdateError('sha512 mismatch', true)).toBe('安装包校验失败，请重新下载');
    expect(describeUpdateError('ENOSPC', true)).toBe('本地写入失败，请检查磁盘空间或权限');
  });

  it('未知错误给通用文案，不暴露原始内容', () => {
    const text = describeUpdateError('TypeError: Cannot read properties of undefined', true);
    expect(text).toBe('检查更新失败，请稍后重试');
    expect(text).not.toContain('TypeError');
  });
});
