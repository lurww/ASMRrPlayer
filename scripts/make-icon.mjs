// 生成应用图标 build/icon.ico
//
// 项目里没有设计资源，这里用纯 Node 画一个 256×256 的「唱片」图标：
// 深紫渐变圆盘 + 唱片纹路 + 中心孔，与播放器主题色一致。
// 依赖 zlib 手写最小 PNG 编码，再按 ICO 规范把 PNG 嵌进去（Vista+ 支持 PNG 压缩图标）。
//
// 用法：npm run icon（生成后提交 build/icon.ico 即可）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SIZE = 256;
const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const OUT_FILE = path.join(OUT_DIR, 'icon.ico');

// === 画图 ===
const rgba = Buffer.alloc(SIZE * SIZE * 4);
const cx = SIZE / 2;
const cy = SIZE / 2;

for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    const d = Math.hypot(x - cx + 0.5, y - cy + 0.5);
    if (d >= 120) continue; // 圆外保持透明

    // 竖向渐变：#4f378b → #d0bcff（与 primary 容器色一致）
    const t = y / SIZE;
    let r = Math.round(208 - (208 - 79) * t);
    let g = Math.round(188 - (188 - 55) * t);
    let b = Math.round(255 - (255 - 139) * t);

    // 唱片纹路：每 9px 一条暗带
    if (d > 44 && Math.floor(d / 9) % 2 === 1) {
      r = Math.round(r * 0.82);
      g = Math.round(g * 0.82);
      b = Math.round(b * 0.82);
    }
    // 中心标签 + 轴孔
    if (d <= 44) { r = 28; g = 27; b = 31; }
    if (d <= 12) { r = 208; g = 188; b = 255; }

    // 1px 边缘抗锯齿
    const alpha = d > 119 ? Math.round((120 - d) * 255) : 255;
    const i = (y * SIZE + x) * 4;
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = Math.max(0, Math.min(255, alpha));
  }
}

// === 最小 PNG 编码 ===
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, pixels) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const png = encodePng(SIZE, SIZE, rgba);

// === ICO 容器（单个 256×256 PNG 条目）===
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // 1 = icon
header.writeUInt16LE(1, 4); // count

const entry = Buffer.alloc(16);
entry[0] = 0;                  // width 256 用 0 表示
entry[1] = 0;                  // height 256
entry[2] = 0;                  // 调色板
entry[3] = 0;                  // reserved
entry.writeUInt16LE(1, 4);     // color planes
entry.writeUInt16LE(32, 6);    // bits per pixel
entry.writeUInt32LE(png.length, 8);
entry.writeUInt32LE(header.length + entry.length, 12);

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, Buffer.concat([header, entry, png]));
console.log(`[icon] ${OUT_FILE} (${(fs.statSync(OUT_FILE).size / 1024).toFixed(1)} KB)`);
