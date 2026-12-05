// 把 electron-updater / 网络层抛出的原始错误收敛成一句人话。
// 原始堆栈只进 console，界面只展示这里的短文案，避免把 HttpError / ENOTFOUND 之类直接甩给用户。

export type UpdateErrorHint = 'none' | 'invalid' | 'notfound' | 'network' | 'checksum' | 'disk' | 'unknown';

/** 归纳错误类型（测试与日志排查共用） */
export function classifyUpdateError(raw: string): UpdateErrorHint {
  const text = (raw ?? '').toLowerCase();

  if (/401|403|bad credentials|unauthorized|forbidden|token/.test(text)) return 'invalid';
  if (/404|not found|latest\.yml|cannot find|no published versions/.test(text)) return 'notfound';
  if (/enotfound|econnrefused|econnreset|etimedout|timeout|net::|network|getaddrinfo|socket hang up/.test(text)) return 'network';
  if (/sha512|checksum|integrity|corrupt/.test(text)) return 'checksum';
  if (/eperm|eacces|enospc|ebusy/.test(text)) return 'disk';
  return 'unknown';
}

/**
 * 面向用户的错误说明。
 * hasToken = 当前是否配置了 GitHub Token，用来区分「没配 Token」和「Token 没权限」。
 */
export function describeUpdateError(raw: string, hasToken: boolean): string {
  switch (classifyUpdateError(raw)) {
    case 'invalid':
      return hasToken ? 'GitHub Token 无效或已过期' : '需要配置 GitHub Token';
    case 'notfound':
      // GitHub 对「无权访问的私有仓库」和「不存在的 Release」都回 404，两种情况要分开提示
      return hasToken
        ? 'Token 无权访问该仓库，或仓库还没有正式发布版本'
        : '私有仓库需要配置 GitHub Token';
    case 'network':
      return '网络连接失败，请检查代理后重试';
    case 'checksum':
      return '安装包校验失败，请重新下载';
    case 'disk':
      return '本地写入失败，请检查磁盘空间或权限';
    default:
      return '检查更新失败，请稍后重试';
  }
}
