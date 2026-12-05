import { describe, it, expect } from 'vitest';
import { mimeTypeFor, fileExtOfPath, imageExtFromFormat, MIME_MAP } from '@shared/mime';

describe('fileExtOfPath', () => {
  it('取小写扩展名', () => {
    expect(fileExtOfPath('C:\\music\\01.MP3')).toBe('.mp3');
    expect(fileExtOfPath('/music/cover.WebP')).toBe('.webp');
  });

  it('目录名里的点号不影响扩展名判断', () => {
    expect(fileExtOfPath('C:\\a.b\\no-extension')).toBe('');
    expect(fileExtOfPath('/v1.2/cover.png')).toBe('.png');
    expect(fileExtOfPath('.hidden')).toBe('');
  });
});

describe('mimeTypeFor', () => {
  it('常见音频 / 字幕类型', () => {
    expect(mimeTypeFor('01.mp3')).toBe('audio/mpeg');
    expect(mimeTypeFor('01.M4A')).toBe('audio/mp4');
    expect(mimeTypeFor('sub.vtt')).toBe('text/vtt; charset=utf-8');
  });

  it('封面图片类型（含 webp / avif / heic）', () => {
    expect(mimeTypeFor('cover.jpg')).toBe('image/jpeg');
    expect(mimeTypeFor('cover.webp')).toBe('image/webp');
    expect(mimeTypeFor('cover.gif')).toBe('image/gif');
    expect(mimeTypeFor('cover.bmp')).toBe('image/bmp');
    expect(mimeTypeFor('cover.avif')).toBe('image/avif');
    expect(mimeTypeFor('cover.heic')).toBe('image/heic');
  });

  it('未知扩展名 / 无扩展名回退 octet-stream', () => {
    expect(mimeTypeFor('file.xyz')).toBe('application/octet-stream');
    expect(mimeTypeFor('C:\\a.b\\noext')).toBe('application/octet-stream');
  });

  it('映射表内的值都是合法 MIME 格式', () => {
    for (const value of Object.values(MIME_MAP)) {
      expect(value).toMatch(/^[a-z]+(\/[a-z0-9.+-]+)(;\s?charset=utf-8)?$/i);
    }
  });
});

describe('imageExtFromFormat', () => {
  it('按实际图片格式选择缓存扩展名', () => {
    expect(imageExtFromFormat('image/jpeg')).toBe('.jpg');
    expect(imageExtFromFormat('image/png')).toBe('.png');
    expect(imageExtFromFormat('image/webp')).toBe('.webp');
    expect(imageExtFromFormat('image/avif')).toBe('.avif');
    expect(imageExtFromFormat('PNG')).toBe('.png');
  });

  it('未知 / 缺失格式回退 .jpg', () => {
    expect(imageExtFromFormat(undefined)).toBe('.jpg');
    expect(imageExtFromFormat('application/octet-stream')).toBe('.jpg');
    expect(imageExtFromFormat('image/x-unknown')).toBe('.jpg');
  });

  it('推导出的扩展名能被 mimeTypeFor 映射回图片类型', () => {
    const ext = imageExtFromFormat('image/webp');
    expect(mimeTypeFor(`cover${ext}`)).toBe('image/webp');
  });
});
