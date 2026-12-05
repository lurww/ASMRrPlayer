import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BACKUP_FORMAT, buildBackup, collectDataFiles, parseBackup, restoreDataFiles } from '../backup';

let dir = '';

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asmrrplayer-backup-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('备份 / 恢复', () => {
  it('整目录打包后再恢复，内容逐字节一致', () => {
    const dataDir = path.join(dir, 'data');
    fs.mkdirSync(path.join(dataDir, 'cache'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ settings: { volume: 0.3 } }), 'utf8');
    fs.writeFileSync(path.join(dataDir, 'cache', 'extra.json'), '{"a":1}', 'utf8');
    // 二进制内容（含非 UTF-8 字节），必须走 base64
    const binary = Buffer.from([0x00, 0xff, 0x10, 0x7f, 0x00]);
    fs.writeFileSync(path.join(dataDir, 'library.db'), binary);
    // 写盘临时文件不进备份
    fs.writeFileSync(path.join(dataDir, 'settings.json.tmp'), 'ignored', 'utf8');

    const manifest = buildBackup(dataDir);
    expect(manifest.format).toBe(BACKUP_FORMAT);
    expect(Object.keys(manifest.files).sort()).toEqual(['cache/extra.json', 'library.db', 'settings.json']);
    expect(manifest.files['library.db'].encoding).toBe('base64');

    const parsed = parseBackup(JSON.stringify(manifest));

    const restored = path.join(dir, 'restored');
    restoreDataFiles(restored, parsed.files);
    expect(fs.readFileSync(path.join(restored, 'library.db'))).toEqual(binary);
    expect(JSON.parse(fs.readFileSync(path.join(restored, 'settings.json'), 'utf8'))).toEqual({
      settings: { volume: 0.3 },
    });
    expect(fs.existsSync(path.join(restored, 'cache', 'extra.json'))).toBe(true);
  });

  it('目录不存在时返回空清单', () => {
    expect(collectDataFiles(path.join(dir, 'nope'))).toEqual({});
  });

  it('拒绝非备份文件', () => {
    expect(() => parseBackup('not json')).toThrow('不是有效的 JSON');
    expect(() => parseBackup('{"tracks":[]}')).toThrow('不是 ASMRrPlayer 备份');
    expect(() => parseBackup('[]')).toThrow('不是 ASMRrPlayer 备份');
  });

  it('拒绝缺少内容或非法路径的备份', () => {
    expect(() => parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 2 }))).toThrow('缺少数据内容');
    expect(() =>
      parseBackup(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: 2,
          files: { '../evil.json': { encoding: 'utf8', data: '{}' } },
        }),
      ),
    ).toThrow('非法路径');
    expect(() =>
      parseBackup(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: 2,
          files: { 'a.json': { encoding: 'hex', data: '' } },
        }),
      ),
    ).toThrow('格式错误');
  });
});
