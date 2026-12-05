// IPC 契约校验：确保 electron/preload.js 的通道常量表与 shared/ipc.ts 完全一致
// 背景：preload 是原生 CJS，不能直接 import shared/ipc.ts；手抄常量表曾漏项，
// 导致 ipcRenderer.invoke(undefined, ...) 抛 "conversion failure from undefined"。
// 本脚本在 predev / prebuild 自动运行，缺失、多余或值不一致都会让构建失败。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function extractBlock(source, startMarker, file, endMarker) {
  const start = source.indexOf(startMarker);
  if (start < 0) throw new Error(`${file}: 未找到 ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  if (end < 0) throw new Error(`${file}: 未找到结束标记 ${endMarker}`);
  return source.slice(start, end);
}

function parseEntries(block) {
  const out = new Map();
  const re = /(\w+)\s*:\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(block)) !== null) out.set(m[1], m[2]);
  return out;
}

const sharedSrc = read('shared/ipc.ts');
const preloadSrc = read('electron/preload.js');

const shared = parseEntries(extractBlock(sharedSrc, 'export const IPC = {', 'shared/ipc.ts', '} as const;'));
const preload = parseEntries(extractBlock(preloadSrc, 'const IPC = {', 'electron/preload.js', '};'));

const problems = [];

for (const [key, value] of shared) {
  if (!preload.has(key)) problems.push(`preload 缺少通道: ${key} = '${value}'`);
  else if (preload.get(key) !== value) {
    problems.push(`通道值不一致: ${key} — preload='${preload.get(key)}' shared='${value}'`);
  }
}
for (const [key, value] of preload) {
  if (!shared.has(key)) problems.push(`preload 存在多余通道: ${key} = '${value}'`);
}

if (problems.length > 0) {
  console.error('[check-ipc] IPC 契约不一致：');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('[check-ipc] 请同步修改 shared/ipc.ts 与 electron/preload.js');
  process.exit(1);
}

console.log(`[check-ipc] OK — ${shared.size} 个通道与 preload 一致`);
