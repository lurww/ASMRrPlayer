// 断点续传的决策逻辑（纯函数，便于单测）。
// 下载器拿到「本地 .part 大小 + 服务器响应」后，用这里算出该追加还是从头写。
export interface ResumePlan {
  /** true = 追加写入已有 .part；false = 截断重写 */
  append: boolean;
  /** 本次写入前已有的字节数（进度条基数） */
  start: number;
  /** 文件总大小，未知为 null */
  total: number | null;
  /** 服务器返回的区间与本地 .part 不匹配（不能盲追，调用方应删掉 .part 重来） */
  mismatch: boolean;
}

export function partPathFor(destPath: string): string {
  return `${destPath}.part`;
}

/** 解析 `Content-Range: bytes 100-199/1000` */
export function parseContentRange(
  header: string | null,
): { start: number; end: number; total: number | null } | null {
  if (!header) return null;
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim());
  if (!m) return null;
  return {
    start: Number(m[1]),
    end: Number(m[2]),
    total: m[3] === '*' ? null : Number(m[3]),
  };
}

/** 解析 416 响应里的 `Content-Range: bytes * /1000`（总大小） */
export function parseUnsatisfiedRangeTotal(header: string | null): number | null {
  if (!header) return null;
  const m = /^bytes\s+\*\/(\d+)$/i.exec(header.trim());
  return m ? Number(m[1]) : null;
}

export function planDownloadResume(input: {
  partSize: number;
  status: number;
  contentRange: string | null;
  contentLength: number;
}): ResumePlan {
  const { partSize, status, contentRange, contentLength } = input;

  if (status === 206) {
    const range = parseContentRange(contentRange);
    // 服务器给的起点必须正好接着本地 .part，否则续传会写坏文件
    if (partSize > 0 && range && range.start !== partSize) {
      return { append: false, start: 0, total: range.total, mismatch: true };
    }
    const append = partSize > 0;
    const total = range?.total ?? (contentLength > 0 ? (append ? partSize : 0) + contentLength : null);
    return { append, start: append ? partSize : 0, total, mismatch: false };
  }

  // 200 = 服务器忽略了 Range（很多静态站不支持）→ 从头写
  return { append: false, start: 0, total: contentLength > 0 ? contentLength : null, mismatch: false };
}
