// 封面联动主题：从当前作品封面里提取一个「强调色」覆盖 primary
//
// 取色为什么不用现成库：
// - color-thief / vibrant.js 都是中位切分量化，逻辑不到 100 行，没必要为它引入依赖；
// - 这里的用途比「提取主色」更窄：只需要一个能当 Material 3 primary 用的颜色，
//   必须按主题夹取明度 / 饱和度，否则深色主题下会得到发黑的强调色、亮色主题下会得到发白的强调色。
//
// 跨源问题：
// - 在线封面（DLsite / asmr.one / jp-asmr）不带 CORS 头，直接 fetch 会失败、画布会被污染；
// - 首选主进程的 api:fetchUrl 代理（返回 base64），次选同源 / local-media: 直连。

export interface Accent {
  r: number;
  g: number;
  b: number;
}

interface Hsl {
  h: number; // 0-360
  s: number; // 0-1
  l: number; // 0-1
}

/** 缩到 24×24 足够代表一张封面，取色结果稳定且开销极小 */
const SAMPLE = 24;
/** 取色结果缓存上限（按 主题 + URL），避免来回切歌重复解码 */
const CACHE_LIMIT = 120;

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  else if (max === gn) h = ((bn - rn) / d + 2) * 60;
  else h = ((rn - gn) / d + 4) * 60;
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): Accent {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] =
    hp < 1 ? [c, x, 0] :
    hp < 2 ? [x, c, 0] :
    hp < 3 ? [0, c, x] :
    hp < 4 ? [0, x, c] :
    hp < 5 ? [x, 0, c] :
    [c, 0, x];
  const m = l - c / 2;
  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** WCAG 相对亮度，用来决定 on-primary 用深字还是白字 */
export function relativeLuminance(c: Accent): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

function toHex(c: Accent): string {
  const h = (v: number) => v.toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/**
 * 从 RGBA 像素里挑一个强调色。
 *
 * 打分 = 像素数 × 饱和度权重：大面积的低饱和背景（封面常见的灰白底）不该赢，
 * 小幅高饱和的插画主体才是「作品的气质色」。
 */
export function pickAccent(pixels: Uint8ClampedArray, dark: boolean): Accent | null {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();

  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue; // 透明像素跳过
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const { l } = rgbToHsl(r, g, b);
    if (l < 0.08 || l > 0.95) continue; // 纯黑 / 纯白对主题色没有信息量

    // 每通道 16 级 → 4096 个桶，够粗以免色噪影响，够细以区分不同主色
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const cur = buckets.get(key);
    if (cur) {
      cur.n += 1;
      cur.r += r;
      cur.g += g;
      cur.b += b;
    } else {
      buckets.set(key, { n: 1, r, g, b });
    }
  }

  if (buckets.size === 0) return null;

  let best: { score: number; accent: Accent } | null = null;
  for (const b of buckets.values()) {
    const r = b.r / b.n;
    const g = b.g / b.n;
    const bl = b.b / b.n;
    const { s, l } = rgbToHsl(r, g, bl);
    // 过于接近黑 / 白的平均色再压一次
    const midWeight = 1 - Math.abs(l - 0.5) * 1.6;
    const score = b.n * (0.12 + s) ** 2 * Math.max(0.05, midWeight);
    if (!best || score > best.score) {
      best = { score, accent: { r: Math.round(r), g: Math.round(g), b: Math.round(bl) } };
    }
  }

  if (!best) return null;

  // 按主题夹取：深色主题要「浅而柔」的强调色，亮色主题要「深而实」的强调色
  const hsl = rgbToHsl(best.accent.r, best.accent.g, best.accent.b);
  // 灰度封面（黑白摄影 / 纯文字封面）没有可用的色相，硬造一个只会得到奇怪的红色调
  if (hsl.s < 0.06) return null;

  const range = dark
    ? { sMin: 0.26, sMax: 0.62, lMin: 0.72, lMax: 0.86 }
    : { sMin: 0.34, sMax: 0.72, lMin: 0.32, lMax: 0.52 };

  return hslToRgb(
    hsl.h,
    clamp(hsl.s, range.sMin, range.sMax),
    clamp(hsl.l, range.lMin, range.lMax),
  );
}

/** accent → CSS 变量（primary 只覆盖这一组，surface / 文字色仍由主题决定） */
export function accentCssVars(accent: Accent | null): Record<string, string> {
  if (!accent) return {};
  const onPrimary = relativeLuminance(accent) > 0.45
    ? { r: 32, g: 26, b: 43 }
    : { r: 255, g: 255, b: 255 };
  return {
    '--primary': toHex(accent),
    '--primary-rgb': `${accent.r} ${accent.g} ${accent.b}`,
    '--on-primary': toHex(onPrimary),
    '--on-primary-rgb': `${onPrimary.r} ${onPrimary.g} ${onPrimary.b}`,
  };
}

/** 把 accent 写到根节点；传 null 表示恢复主题默认色 */
export function applyAccentVars(accent: Accent | null): void {
  const style = document.documentElement.style;
  for (const key of ['--primary', '--primary-rgb', '--on-primary', '--on-primary-rgb']) {
    style.removeProperty(key);
  }
  for (const [key, value] of Object.entries(accentCssVars(accent))) {
    style.setProperty(key, value);
  }
}

const accentCache = new Map<string, Accent | null>();

function remember(key: string, value: Accent | null): Accent | null {
  if (accentCache.size >= CACHE_LIMIT) {
    const oldest = accentCache.keys().next().value;
    if (oldest !== undefined) accentCache.delete(oldest);
  }
  accentCache.set(key, value);
  return value;
}

function base64ToBlob(base64: string, type: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: type || 'image/jpeg' });
}

/** 解码封面：先直连（同源 / local-media:），失败再走主进程代理绕开 CORS */
async function decodeCover(url: string): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(url);
    if (res.ok) return await createImageBitmap(await res.blob());
  } catch {
    // 跨源无 CORS 头 / 网络失败 → 落到代理
  }

  if (!/^https?:/i.test(url) || !window.electronAPI?.fetchUrl) return null;
  try {
    const proxied = await window.electronAPI.fetchUrl(url);
    if (!proxied?.ok || !proxied.base64) return null;
    return await createImageBitmap(base64ToBlob(proxied.base64, proxied.contentType ?? ''));
  } catch {
    return null;
  }
}

function createSampleCanvas(): { ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null {
  try {
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(SAMPLE, SAMPLE);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) return { ctx };
    }
    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE;
    canvas.height = SAMPLE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return ctx ? { ctx } : null;
  } catch {
    return null;
  }
}

/**
 * 提取封面强调色；任何一步失败都返回 null（调用方回落到主题默认色）。
 * dark 影响夹取范围，所以同一张封面在深浅主题下分别缓存。
 */
export async function extractCoverAccent(url: string, dark: boolean): Promise<Accent | null> {
  const key = `${dark ? 'dark' : 'light'}|${url}`;
  if (accentCache.has(key)) return accentCache.get(key) ?? null;

  const target = createSampleCanvas();
  if (!target) return remember(key, null);

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await decodeCover(url);
    if (!bitmap) return remember(key, null);
    target.ctx.drawImage(bitmap, 0, 0, SAMPLE, SAMPLE);
    const { data } = target.ctx.getImageData(0, 0, SAMPLE, SAMPLE);
    return remember(key, pickAccent(data, dark));
  } catch {
    // 画布被污染（缺少 CORS 头且代理也不可用）或解码失败
    return remember(key, null);
  } finally {
    bitmap?.close();
  }
}
