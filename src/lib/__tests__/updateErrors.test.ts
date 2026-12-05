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
  it('鉴权 / 频率限制给出可重试提示', () => {
    expect(describeUpdateError('HttpError: 401 Unauthorized')).toContain('访问被拒绝');
    expect(describeUpdateError('HttpError: 403 Forbidden')).toContain('访问被拒绝');
  });

  it('发布信息缺失提示检查 Release 资产', () => {
    expect(describeUpdateError('HttpError: 404 Not Found')).toContain('latest.yml');
  });

  it('网络 / 校验 / 磁盘有各自文案', () => {
    expect(describeUpdateError('ENOTFOUND')).toBe('网络连接失败，请检查代理后重试');
    expect(describeUpdateError('sha512 mismatch')).toBe('安装包校验失败，请重新下载');
    expect(describeUpdateError('ENOSPC')).toBe('本地写入失败，请检查磁盘空间或权限');
  });

  it('未知错误给通用文案，不暴露原始内容', () => {
    const text = describeUpdateError('TypeError: Cannot read properties of undefined');
    expect(text).toBe('检查更新失败，请稍后重试');
    expect(text).not.toContain('TypeError');
  });
});
