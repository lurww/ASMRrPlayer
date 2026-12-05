import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JsonFile, readJsonObjectSafe } from '../json-file';

let dir = '';

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asmrrplayer-jsonfile-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('JsonFile', () => {
  it('立即写模式下写入磁盘并能重新读取', () => {
    const file = path.join(dir, 'a.json');
    const jf = new JsonFile(file, { debounceMs: 0 });
    jf.set('k', { v: 1 });

    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ k: { v: 1 } });
    expect(new JsonFile(file).get('k')).toEqual({ v: 1 });
  });

  it('节流期间合并多次修改，flushSync 后只落最终值', () => {
    const file = path.join(dir, 'b.json');
    const jf = new JsonFile(file, { debounceMs: 20 });
    jf.set('a', 1);
    jf.set('a', 2);
    jf.delete('a');
    jf.set('b', 3);

    expect(fs.existsSync(file)).toBe(false);
    jf.flushSync();
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ b: 3 });
  });

  it('损坏文件留档为 .corrupt-* 并按空数据继续', () => {
    const file = path.join(dir, 'c.json');
    fs.writeFileSync(file, '{ not json', 'utf8');

    expect(readJsonObjectSafe(file)).toBeNull();
    expect(fs.readdirSync(dir).some((n) => n.startsWith('c.json.corrupt-'))).toBe(true);

    const jf = new JsonFile(file, { debounceMs: 0 });
    expect(jf.keys()).toEqual([]);
    jf.set('x', 1);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ x: 1 });
  });

  it('写盘失败只回调一次且不抛异常', () => {
    // 父路径是文件 → mkdir 必然失败，模拟只读 / 非法目录
    const blocker = path.join(dir, 'blocker');
    fs.writeFileSync(blocker, 'x', 'utf8');
    const errors: string[] = [];
    const jf = new JsonFile(path.join(blocker, 'sub', 'd.json'), {
      debounceMs: 0,
      onWriteError: (_err, filePath) => errors.push(filePath),
    });

    expect(() => jf.set('a', 1)).not.toThrow();
    jf.set('b', 2);
    expect(errors).toHaveLength(1);
  });

  it('从写失败恢复后会回调 onWriteOk', () => {
    const blocker = path.join(dir, 'blocked');
    fs.writeFileSync(blocker, 'x', 'utf8');
    const target = path.join(blocker, 'sub', 'f.json');
    const ok: string[] = [];
    const jf = new JsonFile(target, { debounceMs: 0, onWriteOk: (p) => ok.push(p) });

    jf.set('a', 1);
    expect(ok).toHaveLength(0);

    fs.rmSync(blocker, { force: true });
    jf.set('a', 2);
    expect(ok).toEqual([target]);
    expect(JSON.parse(fs.readFileSync(target, 'utf8'))).toEqual({ a: 2 });
  });

  it('reload 后重新从磁盘读取', () => {
    const file = path.join(dir, 'e.json');
    const jf = new JsonFile(file, { debounceMs: 0 });
    jf.set('k', 'old');
    fs.writeFileSync(file, JSON.stringify({ k: 'new' }), 'utf8');

    expect(jf.get('k')).toBe('old');
    jf.reload();
    expect(jf.get('k')).toBe('new');
  });
});
