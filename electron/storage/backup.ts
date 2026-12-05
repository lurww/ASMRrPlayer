// 备份 / 恢复：把整个 data 目录打包成一个 JSON 文件。
//
// 一份备份同时包含：
//   - library.db（SQLite 曲库，base64）
//   - settings.json / state.json / cache.json / secure.json
//
// 不包含 covers/ 与音频文件：封面可重新下载，音频本来就在用户自己的目录里。
import fs from 'node:fs';
import path from 'node:path';

export const BACKUP_FORMAT = 'asmrrplayer-backup';
export const BACKUP_VERSION = 2;

export interface BackupFile {
  encoding: 'utf8' | 'base64';
  data: string;
}

export interface BackupManifest {
  format: string;
  version: number;
  createdAt: string;
  files: Record<string, BackupFile>;
}

/** 二进制文件按 base64 存，其它按文本存（方便人工查看备份内容） */
const BINARY_EXT = new Set(['.db', '.db-wal', '.db-shm']);

export function collectDataFiles(dataDir: string): Record<string, BackupFile> {
  const out: Record<string, BackupFile> = {};
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      // 写盘过程中的临时文件不进备份
      if (entry.name.endsWith('.tmp')) continue;
      const rel = path.relative(dataDir, full).split(path.sep).join('/');
      try {
        const buf = fs.readFileSync(full);
        out[rel] = BINARY_EXT.has(path.extname(entry.name).toLowerCase())
          ? { encoding: 'base64', data: buf.toString('base64') }
          : { encoding: 'utf8', data: buf.toString('utf8') };
      } catch {
        /* 单个文件读失败不影响整体备份 */
      }
    }
  };
  walk(dataDir);
  return out;
}

export function buildBackup(dataDir: string): BackupManifest {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    files: collectDataFiles(dataDir),
  };
}

/** 解析并校验备份文件；不是 ASMRrPlayer 备份时抛错（调用方据此判断是否为旧格式） */
export function parseBackup(raw: string): BackupManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('不是有效的 JSON 文件');
  }
  const obj = parsed as Partial<BackupManifest> | null;
  if (!obj || typeof obj !== 'object' || obj.format !== BACKUP_FORMAT) {
    throw new Error('不是 ASMRrPlayer 备份文件');
  }
  const files = obj.files;
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    throw new Error('备份文件缺少数据内容');
  }
  for (const [rel, file] of Object.entries(files)) {
    const badPath = rel.startsWith('/') || rel.startsWith('\\') || rel.split('/').includes('..');
    if (badPath) throw new Error(`备份包含非法路径: ${rel}`);
    if (!file || (file.encoding !== 'utf8' && file.encoding !== 'base64') || typeof file.data !== 'string') {
      throw new Error(`备份条目格式错误: ${rel}`);
    }
  }
  return {
    format: BACKUP_FORMAT,
    version: typeof obj.version === 'number' ? obj.version : 1,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : '',
    files,
  };
}

/** 把备份内容写回 data 目录（调用前需先关闭 SQLite） */
export function restoreDataFiles(dataDir: string, files: Record<string, BackupFile>): void {
  for (const [rel, file] of Object.entries(files)) {
    const target = path.join(dataDir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const buf = file.encoding === 'base64' ? Buffer.from(file.data, 'base64') : Buffer.from(file.data, 'utf8');
    fs.writeFileSync(target, buf);
  }
}
