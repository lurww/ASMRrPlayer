// 文件扩展名 → MIME 类型（主进程 local-media 协议与封面缓存共用）
// 抽成共享模块：本地封面可能是任意图片格式，浏览器必须拿到正确的 image/* 才会渲染

export const MIME_MAP: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.ogv': 'audio/ogg',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.opus': 'audio/opus',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.wma': 'audio/x-ms-wma',
  '.aiff': 'audio/aiff',
  '.ape': 'audio/ape',
  '.tak': 'audio/tak',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.tiff': 'image/tiff',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
  '.lrc': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.json': 'application/json',
};

/** 只取文件名部分的扩展名（目录里带点号时不会误判） */
export function fileExtOfPath(filePath: string): string {
  const base = filePath.slice(Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\')) + 1);
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(idx).toLowerCase() : '';
}

export function mimeTypeFor(filePath: string): string {
  return MIME_MAP[fileExtOfPath(filePath)] ?? 'application/octet-stream';
}

const IMAGE_EXT_BY_FORMAT: Record<string, string> = {
  jpeg: '.jpg',
  jpg: '.jpg',
  png: '.png',
  webp: '.webp',
  gif: '.gif',
  bmp: '.bmp',
  avif: '.avif',
  heic: '.heic',
  heif: '.heic',
  tiff: '.tiff',
  tif: '.tiff',
};

/**
 * 从 music-metadata 的图片格式（如 `image/png`）推断封面缓存扩展名。
 * 之前一律存成 .jpg，PNG/WebP 封面会被当成 image/jpeg 返回，部分浏览器无法渲染。
 */
export function imageExtFromFormat(format: string | undefined, fallback = '.jpg'): string {
  if (!format) return fallback;
  const subtype = format.toLowerCase().replace(/^image\//, '').split(';')[0].trim();
  return IMAGE_EXT_BY_FORMAT[subtype] ?? fallback;
}
