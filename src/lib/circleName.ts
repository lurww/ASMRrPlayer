// 社团名解析 —— 播放页与收听统计共用一套规则
//
// 在线作品用 circle；本地下载的曲目没有 circle 时，专辑名就是社团名
// （主进程 applyWorkMetaToTracks 把社团写进 album）。
// 扫描 / 补齐前的占位值不能算社团，否则会把作品名、RJ 号当成社团展示。

export interface CircleNameSource {
  circle?: string;
  album?: string;
  title?: string;
}

const UNKNOWN_ALBUM = '未知专辑';

export function circleNameOf(src: CircleNameSource): string {
  const circle = (src.circle ?? '').trim();
  if (circle) return circle;

  const album = (src.album ?? '').trim();
  if (!album || album === UNKNOWN_ALBUM) return '';
  if (album === (src.title ?? '').trim()) return '';
  if (/^RJ\d{4,}/i.test(album)) return '';
  return album;
}
