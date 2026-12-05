# ASMRrPlayer 代码审视与修补方案（对照 PLAN.md）

> 审阅基线：`commit f047d6b`（工作区干净）+ `PLAN.md`（2026-10-29 16:10 版本）
> 审阅范围：`electron/`、`shared/`、`src/` 全部源码，`vite*.config.ts`、`tsconfig*.json`、`package.json`、`index.html`、测试与构建产物
> 自动化验证：`npx tsc -b` ✅ 通过；`npx tsc -p tsconfig.node.json --noEmit` ✅ 通过；`npx vitest run` 在当前沙箱内因 esbuild 子进程 `EPERM` 无法启动（非代码问题，需在普通终端跑）

---

## 0. 当前状态总览（2026-11-08 更新）

> 本文档初版（2026-10-29）是「审阅 + 修补建议」。Batch 1 / Batch 2 已全部落地，之后的每次改动都以附录 A.x 记录。**新读者先看本节，再看 §5 批次与附录 A。**

### 已完成

| 批次 | 内容 | commit |
|---|---|---|
| Batch 1 | P0-1 媒体协议白名单 + 流式 Range、P0-2 nodeIntegration / CSP、P0-3 写盘节流、P0-7 typecheck 进构建、P0-8 单实例锁（开发模式跳过），以及写盘容错 + 登录态同步 | `e7c729c` |
| Batch 2 | P0-4 playCount + listened 回写、P0-9 token `safeStorage` 加密、3.2 登录态广播、3.3 详情接口、3.4 评分/进度/评论面板、3.5 统计页真实数据、3.8 播放错误提示 | `1e1adf1`、`acb64fc` |
| 追加需求 | 评价自动同步（分页 `/review`、5 种状态）、热门/最新列表「已评价」标记、取消播放自动标状态、详情返回栏与发现页工具栏固定、收藏评分可读性、在线播放信息与封面、播放条三列布局、正在播放独立页（含歌词） | `86bdb88` … `30434be`（逐条见 A.11–A.26） |
| 追加需求 2 | 下载链路增强（目录镜像 / 非音频 / 进度环 / 同名跳过）、本地库刷新、我的收藏面板（5 状态 + 全量排序 + 分页 + 缓存）、详情页评价精简与标签跳转搜索、字幕歌词系统（在线 + 本地 / 4 种格式 / 偏移 / 跟随 / 重试）、搜索默认按发售日期 | 见 A.34–A.40 |
| 追加需求 3 | 复盘修复（本地 txt 不再遮蔽在线字幕、播放页按订阅拆分、收藏刷新不阻塞翻页）、P2 收尾（MicroDVD/ASS 纯文本、Shift-JIS 兼容、缓存键安全、角标布局、播放列表 memo）、体验项（搜索保留旧结果、仅音频下载、标签展开、偏移持久化）、窗口状态记忆、「我的收听」失效记录自动清理、曲目行按钮顺序统一 | 见 A.41–A.43 |
| 追加需求 4 | 睡眠定时器（主进程计时 + 自定义分钟）、播放列表持久化与 CRUD、播放队列（专辑级自动构建 / 面板调序 / 加入队列）、正在播放临时列表视图 | `4627e52`，见 A.44–A.45 |
| 追加需求 5 | 悬浮歌词窗（透明置顶 / 主题跟随 / 首帧秒显）、歌词字号设置、歌词强调与虚化、在线作品目录默认只展开主内容 | `50677d0` 之后，见 A.46–A.47 |
| 追加需求 6 | 在线发现多关键词搜索（空格 / 逗号分隔、与 / 或、多个 RJ 号并集）、本地库「未听 / 已听」标记与筛选（默认未听） | 见 A.51–A.52 |
| 追加需求 7 | Phase 5.1 AudioContext 迁移 + 5.2 均衡器 / 混响 / 虚拟环绕 / 增益平衡、播放无声修复、调参卡顿优化 | 见 A.54 |
| 追加需求 8 | Phase 5.3 频谱 / 波形可视化（播放栏面板 + 设置开关） | 见 A.55 |
| 追加需求 9 | Phase 7.1 真实收听时长统计（按天拆分）、Phase 7.2 定时关机 | 见 A.56–A.57 |

### 仍待办（按优先级）

1. **Batch 3 下载链路打通** ✅ 已完成（2026-10-31，见 A.27）：P0-5 下载入口、P0-6 IPC 契约校验、3.9 下载器健壮性 + 完成自动入库。
2. **Batch 4 功能补齐** ✅ 已完成（2026-11-08）：播放列表 CRUD（A.45）、settingsStore / 扫描增量 / 封面 MIME（A.50）。
3. **Batch 5 工程化**：`_http.ts` ✅（A.50）；剩余 3.10 小问题清单、补测试、ADR 收尾。
4. **Phase 4** ✅ 全部完成：VTT / SRT / ASS 同步、自动定位 / 偏移 / 跟随 / 重试、悬浮歌词窗、字号设置、ID3/USLT 内嵌歌词（A.49）。
5. **下一阶段**：Phase 6 收尾 ✅（快捷键 / 跳转时间 / 切片边界拖拽 / 收藏，见 A.53）；Phase 7 系统集成 ✅（托盘 / 媒体键 / 通知，见 A.53）；Phase 5.1 / 5.2（均衡器 / 混响 / 环绕）✅（A.54），剩余增益 + 左右平衡、5.3 频谱、Phase 7 定时关机与统计口径、Phase 3 收尾。

### 已知环境问题（非代码缺陷）

- **配置目录不可写**：在带文件沙箱的终端里启动时，`%APPDATA%` 只读，历史 / 设置 / 评价都不会保存（顶部会常驻红色警告，见 `8b30c48`）。解决办法：普通 Windows 终端运行，或设置 `ASMRRPLAYER_USER_DATA_DIR`。
- **在线接口受 VPN / 代理影响**：asmr.one 不可达时表现为「登录失效 / 推荐为空」，先检查代理。

---

## 0.1 结论先行（初版 · 2026-10-29）

PLAN.md 的整体路线图与代码结构基本吻合，Phase 0/1 的交付是真实的。但 **Phase 2 的「设置页」和 Phase 3 的「下载、评价、统计」存在「界面在、链路断」的情况**：按钮渲染出来了，但没有任何 `onClick` 或下层调用，PLAN 却标了 ✅。同时有 3 个 P0 级工程问题（本地媒体协议任意读盘 + 全量读内存、播放中每 3 秒全库 JSON 落盘、IPC 契约已经漂移）会在数据量或使用时长上来之后集中爆发。

修补建议按 5 个批次推进（见 §5），**Batch 1 必须先做**：它是安全与数据正确性的底座，且改动集中在 `electron/main.ts` / `AudioEngine.ts` 两个文件，回归面小。

---

## 1. PLAN.md 声明 vs 代码实际

| PLAN 声明 | 代码实际 | 证据 |
|---|---|---|
| Phase 2 「设置页分类布局」已落地 | 只有布局。主题、音量、跳转秒数、封面取色、强调色、扫描路径、下载目录、AI 模型、API Key **全部是本地 `useState` 或死按钮**，不写 `electron-store`，重启即丢 | `SettingsPage.tsx:277-336`（主题只 set 局部 state，未调 `themeStore`）、`:348`、`:357`、`:374`、`:462`、`:477` |
| Phase 3.4 下载引擎 ✅ | IPC `download:start` **在渲染进程从未被调用过**；`WorkDetailPage` 的「下载」按钮无 `onClick`；曲目行只有「播放/预览」两个按钮 | `WorkDetailPage.tsx:219-224`；全仓 grep `download.start` 无渲染层调用；`TrackNodeRow:567-591` |
| Phase 3.0 「播放历史 / 自动标记」已跑通 | 历史本地记录 ✅；但 `markProgress` 全仓无调用 → 播放结束不会 `PUT /review` 标 `listened`，也没有「正在收听」回写 | `electron/preload.js:94` 暴露了接口；`src/` 无调用点 |
| Phase 3.0 「作品详情 GET /api/works/{id}」 | 详情页只消费搜索结果卡片的字段，**从不调用 `getWork`**；`description / release / rating / sample_count` 因此永远为空 | `WorkDetailPage.tsx:135-137`、`:807-810`；`getWork` 仅 `HistoryPage.tsx:106` 用到 |
| Phase 1 构建验证「tsc 零错误（renderer + electron）」 | `tsc -b` 走 `tsconfig.json`，`include` 只有 `["src","shared"]`，**electron 根本不在检查范围**；`tsconfig.node.json` 存在但 `references: []` 没被引用 | `package.json:11`、`tsconfig.json:25-27`、`tsconfig.node.json:18` |
| Phase 2 「遗留（不阻塞）」 | 实际遗留比 PLAN 写得多：播放列表页、统计页是**硬编码假数据**，且统计页每次渲染重新 `Math.random()` | `PlaylistsPage.tsx:31-43`、`StatsPage.tsx:4-17,63-73` |
| ADR-001 数据量 < 500 tracks 用 JSON 足够 | 全量 JSON 每 3 秒重写一次（见 P0-3），500 首也扛不住长期播放 | `AudioEngine.ts:205` → `main.ts:232-240` |

> 另：PLAN 状态表 `Phase 3` 一行有一个乱码字符 `�`（第 15 行），建议顺手修掉。

---

## 2. P0 · 安全 / 数据 / 性能（建议本周内修完）

### P0-1 `local-media:` 协议 = 任意文件读取 + 每次 seek 全量读盘（✅ 已修 · Batch 1）

**现状**

```ts
// electron/main.ts:44-61  decodeMediaUrl 只做 hex→路径，无任何范围校验
// electron/main.ts:492-535
const buffer = fs.readFileSync(filePath);          // 511：Range 分支把整个文件读进内存再切片
...
const data = fs.readFileSync(filePath);            // 526：无 Range 时同样全量读
```

**影响**

1. 渲染进程只要 `fetch('local-media:' + hex('C:\\Windows\\...'))` 就能读任意文件；配合 `nodeIntegration: true`（P0-2），一个 XSS 就等于本机任意文件读取 + 潜在 RCE。
2. 一个 800 MB 的 FLAC，每次 seek 都会触发一次 `readFileSync` 全量读 + `subarray` 拷贝。拖动进度条 = 连续数次几百 MB 的同步 IO，主进程阻塞、界面卡死、内存峰值高。

**修补方案**

```ts
// electron/main.ts
import { Readable } from 'node:stream';

// 1) 白名单：库内曲目 + 封面目录（含 Windows 大小写不敏感）
const allowedFiles = new Set<string>();      // 扫描/加载/更新时同步维护
const allowedRoots: string[] = [];           // covers 目录等
function isAllowed(p: string): boolean {
  const resolved = path.resolve(p).toLowerCase();
  if (allowedFiles.has(resolved)) return true;
  return allowedRoots.some(root => {
    const r = path.resolve(root).toLowerCase();
    return resolved === r || resolved.startsWith(r + path.sep);
  });
}

// 2) 流式 + 标准 Range 解析（支持 bytes=0- / bytes=-N / 非法范围 416）
const MIME: Record<string, string> = { /* 现有 MIME_MAP，补 .webm .txt .srt .lrc .json */ };

function parseRange(range: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m) return null;
  let start: number, end: number;
  if (m[1] === '' && m[2] !== '') {            // bytes=-500  末尾
    const len = Number(m[2]);
    start = Math.max(0, size - len);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isFinite(start) || start >= size || end < start) return null;
  return { start, end };
}

protocol.handle('local-media', async (request) => {
  const filePath = decodeMediaUrl(request.url);
  if (!filePath || !isAllowed(filePath)) return new Response('Forbidden', { status: 403 });

  const stat = await fs.promises.stat(filePath);
  const type = MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  const range = request.headers.get('range');

  if (range) {
    const r = parseRange(range, stat.size);
    if (!r) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    const stream = fs.createReadStream(filePath, { start: r.start, end: r.end });
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Length': String(r.end - r.start + 1),
        'Content-Range': `bytes ${r.start}-${r.end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
      },
    });
  }

  const stream = fs.createReadStream(filePath);
  return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
    status: 200,
    headers: { 'Content-Type': type, 'Content-Length': String(stat.size), 'Accept-Ranges': 'bytes' },
  });
});
```

同时：

- `LIBRARY_GET_AUDIO_URL`（`main.ts:243-246`）也要走 `isAllowed`，不要只 `existsSync`。
- 白名单在 4 处维护：启动加载 `allTracks`、扫描合并后、`updateTrack`、下载完成导入后。建议封装 `rebuildAllowedFiles()` 统一调用。
- 顺手删掉 `console.log('[local-media] request:', ...)`（每次请求/每次 seek 都打一条，既刷屏又泄露路径）。

**工作量**：0.5 天

---

### P0-2 `nodeIntegration: true` + 宽松 CSP（✅ 已修 · Batch 1）

**现状**：`main.ts:100-106`

```ts
webPreferences: { contextIsolation: true, nodeIntegration: true, sandbox: false, webSecurity: true }
```

`index.html:6` 的 CSP 把 `'unsafe-inline' 'unsafe-eval'` 放进了 `default-src`，且 `script-src` 未单独限制。

**影响**：渲染进程可直接 `require('child_process')`。一旦有 XSS（在线封面 URL、作品标题、评论内容都是外部字符串且会进 DOM），就是本地 RCE。

**修补方案**

1. `nodeIntegration: false`（渲染层代码目前只通过 `window.electronAPI`，无 `require`；`grep` 已确认 `src/` 内无 `require(`）。
2. CSP 收紧为：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: local-media: https:; media-src 'self' blob: local-media: https:; connect-src 'self' https: local-media:; font-src 'self' data: https:;`
3. ⚠️ 改完必须实测三件事：本地封面（`local-media:` 图片）、本地音频、在线封面（`https:`）。`local-media` 已注册 `bypassCSP: true`，但资源侧 CSP 仍按 `img-src` 判定，因此上面显式列了 `local-media:`。若某些环境仍被拦，保留 `bypassCSP` 并在 `img-src/media-src` 多加 `local-media:` 而不是放宽 `default-src`。

**工作量**：0.25 天（含实测）

---

### P0-3 播放中每 3 秒重写整个曲目库（写放大）（✅ 已修 · Batch 1）

**现状**

```
AudioEngine.ts:202-206   setInterval(savePositionNow, 3000)
AudioEngine.ts:216-240   savePositionNow → IPC library:updateTrack
main.ts:232-241          updateTrack → electronStore.set('tracks', allTracks)   // 全量序列化 + 落盘
historyStore.ts:115-128  updatePosition → persist(next)                        // 又一份全量 JSON
```

`electron-store` 的写入是同步原子写（临时文件 + rename）。1000 首曲目的 JSON 约 1–3 MB，播放时每 3 秒写 2 次 ≈ 每小时 2.4–7 GB 的写入量，主进程还会被 `JSON.stringify` 阻塞。这是 SSD 寿命和长播卡顿的隐患。

**修补方案（两层）**

1. **内存合并 + 延迟落盘**（主进程）：把 `updateTrack` 改成「改内存 + 标脏」，5–10 秒 debounce 一次写盘，退出前强制 flush。

```ts
let tracksDirty = false;
let flushTimer: NodeJS.Timeout | null = null;
function markTracksDirty() {
  tracksDirty = true;
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; flushTracks(); }, 8000);
}
function flushTracks() {
  if (!tracksDirty || !electronStore) return;
  tracksDirty = false;
  electronStore.set('tracks', allTracks);
}
app.on('before-quit', () => { if (flushTimer) clearTimeout(flushTimer); flushTracks(); });
```

2. **渲染层降频 + 关键点必写**：`savePositionNow` 的 3 秒定时器改为 10 秒（UI 进度条不依赖它，`timeupdate` 已经每秒驱动 store）；`pause` / `seek` / `ended` / `beforeunload` / 切歌时立即写一次。历史 store 的 `PERSIST_DELAY` 从 800ms 提到 3000ms。

3. 进阶（可留到 Phase 7）：把播放位置从 `tracks` 里拆成独立 `playback: Record<trackId, {pos, at, count}>`，只写小对象；读取时合并。收益最大，但改动面稍大，建议 Batch 1 先用 1+2。

**工作量**：0.5 天

---

### P0-4 `Track.playCount` 永不递增，`listened` 永不回写

**现状**：`playCount` 只在扫描时置 0（`library-scanner.ts:121`）、合并时保留旧值（`main.ts:175`），`savePlayComplete()` 只写 `playbackPosition: 0`（`AudioEngine.ts:243-249`）。全仓无自增代码，`markProgress` 无调用。

**影响**：PLAN Phase 7 的「热门专辑/播放次数」永远为 0；在线作品不会自动标 `listened`，`FavouritesPanel` 的「我的进度」只能靠用户手动（而目前也没有手动入口）。这是**数据一旦错过就补不回来**的问题——越晚修，历史数据越缺失。

**修补方案**

```ts
// AudioEngine.ts
savePlayComplete() {
  const cur = usePlayerStore.getState().currentTrack;
  if (!cur) return;

  // 1) 本地：位置归零 + 播放次数 +1（内存 + 主进程双写）
  if (cur.id > 0 && window.electronAPI) {
    const nextCount = (cur.playCount ?? 0) + 1;
    window.electronAPI.library.updateTrack(cur.id, {
      playbackPosition: 0, lastPlayedAt: Date.now(), playCount: nextCount,
    });
    useLibraryStore.getState().updateTrackLocal(cur.id, {
      playbackPosition: 0, lastPlayedAt: Date.now(), playCount: nextCount,
    });
  }

  // 2) 在线：作品整体听完才回写 listened（节流，失败静默）
  if (cur.sourceWorkId && window.electronAPI) {
    void window.electronAPI.asmrOne.markProgress({
      workId: cur.sourceWorkId, progress: 'listened',
    }).catch(() => {});
  }
}
```

配套：在 `playerStore.playAt` 里对在线曲目首次播放时 `markProgress({ progress: 'listening' })`（可用 `historyStore` 里该 work 是否已 `listened` 做去重，避免每次点都请求）。

**工作量**：0.5 天

---

### P0-5 下载链路整条不可达（PLAN 标 ✅ 但用户点不到）

**现状**

- `WorkDetailPage.tsx:219-224` 「下载」按钮没有 `onClick`。
- `DownloadPage` 的空状态文案说「曲目旁可发起下载」，但 `TrackNodeRow` 只有播放/预览按钮（`:567-591`）。
- `download:start` 需要 `destDir`，而 `settings.downloadPath` 从来没被读取（`SettingsPage.tsx:352-359` 的「下载目录」是死按钮）。`main.ts:383-392` 没有默认目录兜底。
- 下载完成后不导入本地库（PLAN 也标了 ⬜），用户只能自己去文件夹里找。

**修补方案（最小可用链路）**

1. 主进程增加默认目录解析：`settings.downloadPath || path.join(app.getPath('music'), 'ASMRrPlayer')`，`startDownload` 内部 `mkdir -p`。
2. `WorkDetailPage` 接入：

```tsx
const [dlBusy, setDlBusy] = useState(false);
const handleDownloadAll = async () => {
  const leaves = flattenAudio(activeTracks).filter(({ node }) => node.mediaDownloadUrl);
  setDlBusy(true);
  try {
    for (const [i, { node }] of leaves.entries()) {
      await window.electronAPI.download.start({
        url: node.mediaDownloadUrl!,
        title: `${w.title} - ${String(i + 1).padStart(2, '0')} ${(node.title ?? node.fileName ?? '').trim()}`,
        destDir: downloadPath,          // 从 settingsStore 读
        suggestedExt: '.mp3',
      });
    }
  } finally { setDlBusy(false); }
};
```

3. `TrackNodeRow` 的 `isAudio` 且 `node.mediaDownloadUrl` 时多渲染一个 ⬇ 按钮（`e.stopPropagation()`）。
4. 下载完成后主进程 `scanFolderForAudio(dirname(destPath))` 增量入库，并向渲染进程推 `scan:complete`，让库列表即时出现新专辑（PLAN Milestone 3.4「下载完成自动导入」）。

**工作量**：1 天（含 P0-6 的下载器健壮性见 §3.9）

---

### P0-6 IPC 契约已漂移（PLAN 自己踩过的坑又出现了）

**现状**

- `shared/ipc.ts` 里**没有** `api:asmrOneEndpoints` / `api:asmrOnePopular` / `api:asmrOneNew` 三个通道，但 `main.ts:319/325/337` 注册了、`preload.js:87/91/92` 硬编码了字符串。
- `preload.js:6-37` 手抄了一份 `IPC` 常量表。PLAN 的「踩坑归档」第 1 条就是漏抄导致 `invoke(undefined)` 崩溃——现在只是恰好没漏，靠人肉纪律。

**修补方案**

- 把 `shared/ipc.ts` 补上三个通道（`API_ASMRONE_ENDPOINTS` / `API_ASMRONE_POPULAR` / `API_ASMRONE_NEW`），`main.ts` 与 `preload.js` 改用常量。
- 根治：加 `scripts/gen-ipc.mjs`，从 `shared/ipc.ts` 生成 `electron/ipc-channels.cjs`（纯 CommonJS 对象），`preload.js` 直接 `require('./ipc-channels.cjs')`；`predev` / `prebuild` 自动跑。再配一个单测（或 `--check` 模式）断言生成物与源文件一致，彻底消除手抄。
- 可选：`env.d.ts` 里的 `ElectronAPI` 与 `preload.js` 的 `api` 也做一次「形状对齐」测试（用 `tsc` 已经能覆盖一半）。

**工作量**：0.5 天

---

### P0-7 主进程不在类型检查范围内（✅ 已修 · Batch 1）

**现状**：`package.json:11` 是 `tsc -b`，`tsconfig.json` 的 `include` 只有 `src` 与 `shared`；`tsconfig.node.json` 虽然 `include: ["electron/**/*.ts"]`，但没有任何 project reference 指向它。

**影响**：`electron/` 下改坏类型，`npm run build` 依然绿。PLAN 的「tsc 零错误（renderer + electron）」不成立。

**修补方案**

```jsonc
// package.json
"typecheck": "tsc -p tsconfig.json --noEmit && tsc -p tsconfig.node.json --noEmit",
"dev": "npm run typecheck && vite build --config vite.main.config.ts && vite",
"build": "npm run typecheck && vite build --config vite.main.config.ts && vite build"
```

（`tsconfig.node.json` 建议加 `"noUnusedLocals": true`，能立刻发现 `asmrone.ts:569 withAuthHeader`、`asmrone.ts:231 workToAlbumLike`、`:352 markWorkProgress` 这些死代码。）

**工作量**：0.1 天

---

### P0-8 单实例锁（✅ 已修 · Batch 1）/ P0-9 token 明文（待 Batch 2）

- **单实例**：目前双开两个实例会并发写同一个 `eara-data.json`，`electron-store` 的原子写只能防半个文件，防不了后写覆盖前写（播放位置、下载队列、历史都会丢）。加：

```ts
// 生产模式强制单实例；开发模式跳过（见下方「实现说明」）
const isDev = Boolean(VITE_DEV_SERVER_URL);
const gotSingleInstanceLock = isDev || app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) { app.quit(); } else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
}
```

> **实现说明（2026-10-30 修正）**：第一版无条件调用锁，结果 `npm run dev` 直接结束、窗口不出现。原因是 `vite-plugin-electron` 重启 Electron 时，旧进程还没完全退出，新进程 `requestSingleInstanceLock()` 拿到 `false` → `app.quit()` 静默退出；而插件的 `child.once('exit', process.exit)` 会把整个 vite 也带退（终端只留下 `taskkill` 的「没有找到进程」）。现已改为**开发模式跳过单实例锁**，生产模式保留；同时在 `%TEMP%\asmrrplayer-startup.log` 记录启动阶段，便于下次定位。

- **token 明文**：`asmrOne.auth` 以明文 JSON 存在 `%APPDATA%/asmrrplayer/eara-data.json`。改用 Electron `safeStorage`：

```ts
function saveAuth(auth: AsmrOneAuth | null) {
  if (!auth) return electronStore!.delete('asmrOne.auth');
  const blob = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(JSON.stringify(auth)).toString('base64')
    : null;
  blob ? electronStore!.set('asmrOne.auth.enc', blob)
       : electronStore!.set('asmrOne.auth', auth);   // 降级
}
```

设置页文案「token 已安全保存在本地」（`SettingsPage.tsx:207`）在改之前是不准确的，建议同步改成「保存在本机配置目录（已加密）」。

**工作量**：0.3 天

---

## 3. P1 · 功能补齐（让已渲染的界面真正工作）

### 3.1 设置系统整体未接线 → 新建 `settingsStore`

`shared/types.ts:118-198` 定义了完整的 `Settings` + `DEFAULT_SETTINGS`，但**从未被引用**。当前散落三处配置源：`themeStore`（key `theme`）、`asmrOne.endpoint`、scanPaths（主进程 `scanPaths` key，与 `settings.scanPaths` 重复）。

建议：

```ts
// src/stores/settingsStore.ts（新文件）
interface SettingsStore {
  settings: Settings;
  loaded: boolean;
  load: () => Promise<void>;
  update: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  patchPlayback: (p: Partial<Settings['playback']>) => void;
}
const KEY = 'settings';
// load: store.get(KEY) 与 DEFAULT_SETTINGS 深合并 → 兼容老版本缺失字段
// update: set 后 debounce 500ms store.set(KEY, next)
```

接线清单（改一处见效一处）：

| 设置项 | 接线点 | 现状 |
|---|---|---|
| `playback.defaultVolume/defaultRate` | `App` 启动后 `playerStore.setVolume/setRate`；`setVolume` 时回写设置 | 每次启动都回到 0.8 / 1.0 |
| `playback.skipForward/BackwardSeconds` | `playerStore.seekForward/Backward` 默认参数改读设置 | 硬编码 15/10 |
| `playback.rememberPosition` | `AudioEngine.playTrack` 的 `restorePos` 与 `savePositionNow` 加开关 | 无开关 |
| `theme` + `accentColor` | 统一走 `themeStore.setTheme`；`AppearanceSettings` 绑 store | 局部 state，不生效 |
| `useCoverColorTheme` | Phase 9 再做，先存值 + 灰显「即将支持」 | 死开关 |
| `downloadPath` | `downloader.startDownload` 默认目录 + 设置页「浏览」按钮 | 空 |
| `scanPaths` | 主进程启动按 `autoScanOnStart` 扫描；设置页可增删 | 只存不扫 |
| `lyrics.*` / `audioEffects.*` / `subtitle.*` | 对应 Phase 4/5/8，先只存值 | 死控件 |

改造后 `SettingsPage` 从「摆设」变成真实配置中心，Phase 4/5/7/8 也有落点，避免以后每期再发明一个配置 key。

**工作量**：1 天

### 3.2 登录/登出后全局状态不更新（✅ 已修）

`SettingsPage.tsx:142-150` 登录成功只 `setAuth` 局部 state；`DiscoverPage.tsx:53-57` 监听的 `asmrOne:authChanged` **全仓没有任何地方 dispatch**。结果：登录后 TopBar 仍显示「登录」，Discover「热门推荐」仍锁着，必须重启才生效。

**方案（推荐）**：把 login/logout 收进 `discoverStore`：`login()/logout()` 内部调用 IPC → `set({ auth })` → 若 `mode === 'popular'` 自动 `loadPage()`。`SettingsPage` 只调 store，删掉局部 auth state。这样只保留一个真源，不依赖 DOM 自定义事件。

**工作量**：0.3 天

### 3.3 作品详情页不拉详情接口（✅ 已修）

`WorkDetailPage` 直接用列表卡片对象，导致「描述」永远「暂无作品描述」、「评分/发布/试听/文件数」全是 `—`，`InfoPanel` 大半是空。PLAN 3.0 明确 `GET /api/works/{id}` 已实现，只是没接。

**方案**：`loadWorkDetails` 里并行 `getTracks` + `getWork`，把详情合并进 `activeWork`（字段以详情为准）；页面加 `activeDetailsLoading` 骨架。同时修 `asmrone.ts:199-214`：`getWorkDetails` 现在 `catch { return null }` 会把网络错误伪装成「作品不存在」，应改为抛出 → 主进程返回 `ok:false`，前端展示可重试的错误。

**工作量**：0.5 天

### 3.4 收藏 / 评分 / 评论 / 进度没有入口（✅ 已修）

`WorkDetailPage.tsx:212-224` 的「收藏」按钮是死的；`updateReview` 已实现（rating / reviewText / progress 全支持）但只被 `markProgress` 间接用到，而 `markProgress` 无人调用。`FavouritesPanel` 的三个 tab 都在读数据，但应用内没有任何写入口（空状态文案还写着「在作品详情页给喜欢的作品打星吧」）。

**方案**：详情页 Hero 区补一个 5 星组件 + 进度按钮（「标记在听 / 标记听完 / 清除」）+ 评论输入，全部走 `asmrOne.markProgress`，成功后 `refreshAuth`/本地乐观更新；写失败给出 Toast。这样 Phase 3 的「评价体系」闭环，`FavouritesPanel` 才有意义。

**工作量**：1 天

### 3.5 统计页与播放列表页是假数据（统计 ✅ 已修 / 播放列表 ⬜ 待做）

- `StatsPage.tsx:10` 与 `:64` 用 `Math.random()` 生成热力图和柱状图 —— 每次重渲染都变，看起来像故障。
- `PlaylistsPage.tsx:31-43` 渲染 `[1,2,3]` 三张假列表，同时又显示「暂无自定义播放列表」。

**方案（统计）**：数据源已经在 `historyStore.entries` 里（`duration / position / playedAt / playCount`）。建议给 `HistoryEntry` 加 `listenedSeconds`，在 `updatePosition` 里按「本次 position − 上次 position 的正增量」累加（暂停/切歌/结束时各记一次），统计页据此算：总时长、今日/近 7 天、热力图（按 `playedAt` 聚合）、Top 作品（按 `playCount`）。**在实现之前，先把页面改成诚实的空状态**（「统计功能开发中」），不要展示随机数据。

**方案（播放列表）**：用现有 `store:get/set` 就能落地，不必新增 IPC：`playlists[]` + `playlistItems[]`（或 `playlists: { id, name, trackIds[] }`）。UI：新建/重命名/删除、拖拽排序、曲目行右键「加入播放列表」。收藏夹先做 `Track.favorite`（`shared/types.ts` 目前没有这个字段，PLAN 6.2 提到了，需要补字段 + `updateTrack` 已能承载）。

**工作量**：统计 1 天 + 播放列表 1.5 天（可拆两批）

### 3.6 本地库扫描的三个数据问题

1. **`addedAt` 每次重扫被重置**：`main.ts:167-179` 用新扫描结果整体覆盖旧记录，只保留了 `id/playCount/playbackPosition/lastPlayedAt`，`addedAt` 被改成 `Date.now()` → 「最近添加」排序失真、`Album.addedAt` 跟着变。修法：合并时保留 `addedAt`（以及 `coverPath`、`lyricsPath` 等不因重扫而变的字段）。
2. **全量重解析**：每次「添加文件夹」都会把所有文件 `parseFile` 一遍，几千首时扫描耗时数分钟。修法：按 `path → { size, mtimeMs }` 缓存已解析结果（存在 `scanCache` key），`size` 与 `mtime` 未变则跳过 `parseFile`，只更新 `lastSeenAt`；同时把「已不存在的文件」从库中清理（现在只能靠整目录重扫间接删）。
3. **不可播放格式静默入 库**：`AUDIO_EXTENSIONS` 含 `wma / ape / tak / aiff`，但 Chromium 解不了 `ape/tak/wma`。现在这些文件会被扫进库，点击播放后 `AudioEngine` 报错但没有 UI 反馈（见 3.8）。修法二选一：扫描时用 `canPlayType` 能力表标注 `unsupported` 并灰显；或播放失败时提示并从可播放列表移出。

**工作量**：1 天

### 3.7 封面缓存用了错误的扩展名

`library-scanner.ts:95` 固定写 `.jpg`，但 `metadata.common.picture[0].format` 可能是 `image/png`/`image/webp`。写进去的是 PNG 字节、`MIME_MAP` 按 `.jpg` 返回 `image/jpeg`。Chromium 多数情况能嗅探出来，但属于「靠运气」的 bug。

**修法**：按 `picture.format` 映射扩展名（`image/png → .png`，`image/webp → .webp`，默认 `.jpg`）；文件名 hash 里带上 mime，避免同一曲目换了封面仍命中旧缓存。顺带清理「曲目已删除但封面文件仍在」的孤儿缓存（启动时扫一次 covers 目录，与库内 `coverPath` 做差集）。

**工作量**：0.3 天

### 3.8 音频错误完全静默（✅ 已修）

`playerStore._init`（`playerStore.ts:57-68`）没有设置 `onError`。`AudioEngine.playTrack`（`:154-157`）只 `console.error` + 调一个不存在的回调。在线 CDN URL 过期、本地文件被删、不支持的编码，用户看到的是「点了没反应」。

**方案**：`playerStore` 补 `onError` → `set({ error: message })` + BottomPlayer 顶部一条可关闭的错误条；在线流 404/403 时自动 `next()`（最多连续 2 次，避免整列表失效时狂跳）；本地文件不存在时提示「文件已被移动或删除」并提供「从库中移除」。

**工作量**：0.5 天

### 3.9 下载器健壮性（PLAN 3.4 已承认「无断点续传」）

`electron/downloader.ts` 现存问题：

| 问题 | 位置 | 影响 | 修法 |
|---|---|---|---|
| 无背压 | `:171` `file.write(value)` 不看返回值 | 大文件下载时内存无限增长（`res.body` 读得比写得快） | `pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp))` |
| 失败/取消留残文件 | `:192-203` 只改状态 | 目录里堆半截文件 | 写 `destPath + '.part'`，成功后 `rename`；取消/失败 `unlink` |
| 无并发上限 | `:129` 每个任务立即 `runDownload` | 一次点「下载全部」会并发几十个连接 | 信号量（默认 2）+ 队列调度 `queued → downloading` |
| `paused` 是假状态 | `:43-46` 重启后置 `paused` | 无法恢复，也没有「继续」按钮 | 要么实现 Range 续传（读 `.part` 大小发 `Range`），要么把状态改成 `error: '已中断，请重新下载'` 并在 UI 提供「重试」 |
| `new URL(url)` 无保护 | `:115` | 非法 URL 直接抛异常 | try/catch → 可控错误信息 |
| 扩展名可能无点 | `:115-116` | `aac` → 文件名 `xxaac` | `suggestedExt.startsWith('.') ? : '.' +` |

另外补两个低成本但有感知的收益：`shell.showItemInFolder(destPath)`（下载完成弹「打开所在文件夹」）、失败任务「重试」按钮（复用 `download:start`）。

**工作量**：1 天

### 3.10 小问题清单（可随手清）

| 位置 | 问题 | 修法 |
|---|---|---|
| `BottomPlayer.tsx:107` | 「上一首」图标 path 非法（`M6 6h2v12H6zm3.5 6 8.5 6.5v11z` 缺分隔符，渲染成怪异图形） | 换成标准 `M6 6h2v12H6zM18 6v12l-8.5-6z` |
| `playerStore.ts:133-139` | `prev()` 在首曲不循环，`next()` 在 `repeat: all` 会循环 | `prev` 补 `repeat === 'all'` 时绕到末尾 |
| `App.tsx:99-101` | `ErrorBoundary` 状态不会随切页重置，一处崩溃后所有页面都显示错误面板 | `<ErrorBoundary key={activeSection}>` |
| `Sidebar.tsx:144` vs `AboutPage` vs `package.json` | 版本号三处不一致（v0.2.0 / 0.1.0 / 0.1.0） | 统一用 `app.getVersion()` |
| `index.html:9` | `text-surface-light` 类不存在 | 删掉 |
| `main.ts:98` | `titleBarStyle: 'hiddenInset'` 是 macOS 专用，Windows 上无效 | 删掉，保留 `frame: true` |
| `main.ts:57-58` 等 | 大量调试 `console.log`（API、local-media、renderer console 全量转发） | 用 `if (!app.isPackaged)` 包裹，避免生产日志噪音 |
| `main.ts:137-145` | 文件选择过滤器缺 `ape/tak/aiff` | 与 `AUDIO_EXTENSIONS` 对齐 |
| `libraryStore.refreshAlbums` | 定义了但从未调用，与主进程 `getAllAlbums` 逻辑**重复两份** | 删掉前端实现，统一由主进程聚合 |
| `libraryStore.scanFolder` | 无 `try/catch`，IPC reject 时 `isScanning` 永远 true | `finally { set({ isScanning: false }) }` |
| `LibraryPage.tsx:39-47` | 筛选条件 `a.trackCount > 0 && ...` 运算符优先级易读错 | 加括号 |
| `LibraryPage.tsx` 专辑 `key={album.id}` | `getAllAlbums` 每次调用按遍历顺序重新编号，id 不稳定 → 展开状态/React key 抖动 | 主进程用 `title|artist` 的稳定 hash 作 id |
| `main.ts:216-217` | `a.tracks.find(...)` 连调两次 | 抽变量 |
| `asmrone.ts:199-214` | `getWorkDetails` 吞掉所有错误 | 区分 404 与网络错误 |
| `asmrone.ts:359-391` | `getWithAuth` 无超时，网络挂起时永远 pending | 统一走 `_http.ts`（见 §4） |
| `asmrone.ts:125-171` 等 5 处 | 端点轮询/重试逻辑复制粘贴了 5 份 | 抽 `requestWithFallback()` 一个函数 |
| `downloader.ts:13-24` vs `shared/types.ts:78-90` vs `env.d.ts:94-105` | `DownloadTask` 三份定义（字段都不同：`status/progress` vs `state/received`） | 只留一份（建议 `shared/types.ts`），其余 `import type` |

---

## 4. P2 · 与 PLAN 对齐的 Phase 3 收尾

1. **抽 `electron/api-clients/_http.ts`**（PLAN 3.2 已列入 ⬜）：统一 `timeout / retry(2, 仅网络错误) / 端点 fallback / UA / JSON 解析 / 错误分类`。改完之后 `asmrone.ts` 里 5 份端点轮询会收敛成 1 份，也是后续 DLsite / jp-asmr 客户端的公共底座。
2. **补齐 `docs/*-api.md`**：PLAN 3.1 的 asmr.one 结论已并入正文，DLsite 与 jp-asmr 还是 ⬜。建议在写客户端前先落文档（抓取样本 + 字段映射 + 失效策略），避免又出现「接口在但没人调」。
3. **`useDiscoverApi()`（PLAN 3.2）**：现在 `discoverStore` 直接拼 IPC，`workToAlbumLike` 是死代码。统一到 hook/适配层后，来源筛选、标签分类树（3.3 ⬜）才有落点。
4. **标签分类树 / 相似作品 / 评论列表**（3.3 ⬜）：数据都在 asmr.one 现有端点里，属于纯前端工作量。

---

## 5. 建议批次与验收

| 批次 | 内容 | 预估 | 验收标准 |
|---|---|---|---|
| **Batch 1（止血）** ✅ 已完成（`e7c729c`） | P0-1 协议白名单+流式、P0-2 nodeIntegration/CSP、P0-3 写放大、P0-7 typecheck、P0-8 单实例 | 1.5–2 天 | 大 FLAC（>500MB）拖动进度条无卡顿、内存平稳；`local-media:` 访问库外路径返回 403；播放 10 分钟 `eara-data.json` 写入次数 < 20；`npm run build` 会检查 electron |
| **Batch 2（数据闭环）** ✅ 已完成（`1e1adf1`、`acb64fc`） | P0-4 playCount/listened、P0-9 token 加密、3.2 登录态、3.3 详情接口、3.4 评分/进度 UI、3.8 音频错误 | 2 天 | 播完一首后库内 `playCount` +1 且重启仍在；详情页描述/评分有值；登录后无需重启即可看热门；CDN 404 有提示并自动跳下一首 |
| **Batch 3（下载打通）** ✅ 已完成（2026-10-31，A.27） | P0-5 下载入口 + P0-6 IPC 契约校验、3.9 下载器健壮性 + 完成入库 | 2 天 | 详情页能下整张作品；取消后无 `.part` 残留；同时下 10 个任务只有 2 个并发；下载完成 5 秒内出现在本地库 |
| **Batch 4（功能补齐）** ⬜ 待做 | 3.1 settingsStore、3.5 播放列表（统计页已完成）、3.6 扫描增量、3.7 封面 MIME | 3–4 天 | 重启后音量/倍速/跳转秒数/主题保持；播放列表可增删改并持久化；重扫 1000 首 < 10 秒 |
| **Batch 5（工程化+文档）** | 3.10 小问题、`_http.ts`、PLAN/ADR 同步、补测试（store / parser / protocol 纯函数） | 2 天 | `npm run typecheck && npm test` 全绿；PLAN 状态与代码一致 |

> 总计约 **10–12 天**，不改变 PLAN 的阶段顺序，等于在 Phase 3 与 Phase 4 之间插入一个「Phase 3.5 稳定性与技术债」批次。
>
> **进度（2026-10-31）**：Batch 1 / Batch 2 已完成并提交；追加需求（评价自动同步、列表「已评价」标记、取消自动标状态、返回栏/工具栏固定、播放条信息与封面、正在播放独立页 + 歌词）也已完成，明细见附录 A.11–A.26。Batch 3–5 待做。

---

## 6. PLAN.md 需要同步修订的具体内容

> **2026-10-31 更新**：以下 1–8 项已在 `PLAN.md` 落实（新增「Phase 3.5」小节、更新状态表、修正仓库状态）。本节保留作为当时的修订清单记录。

1. 第 15 行 `Phase 3` 状态里的乱码 `�` → `🟡`。
2. 第 70-76 行「构建验证：✅ tsc 零错误（renderer + electron）」→ 改为「renderer 通过；electron 需显式 `tsc -p tsconfig.node.json`（当前未接入 build）」。
3. 第 84 行 Phase 2「已落地：…设置页分类布局」→ 补一句「设置项尚未接线，见 Phase 3.5」。
4. 第 197 行 下载引擎 ✅ → `🟡（引擎可运行，但 UI 未接入；无断点续传）`。
5. 第 200-201 行保持 ⬜，但把「下载完成后自动导入」提到 Phase 3.5 的 Batch 3。
6. 新增「Phase 3.5 · 稳定性与技术债修补」小节，直接引用本文档 §2/§5。
7. ADR 追加两条：**ADR-006 单实例 + 写盘节流策略**、**ADR-007 本地媒体协议白名单 + 流式响应**（这两条以后不会再反复讨论）。
8. 第 5 行「本文档为唯一开发基线」→ 建议补「技术债与修补记录见 `docs/PATCH-PLAN.md`」，避免基线文档继续承担 issue tracker 的职责。

---

## 7. 需运行时确认 / 本轮未验证

1. **CSP 收紧后 `local-media:` 是否被拦**：`protocol.registerSchemesAsPrivileged` 里已有 `bypassCSP: true`，但资源侧 CSP 仍按 `img-src/media-src` 判定。改完必须实测封面与本地音频。
2. **在线 CDN（`mediaStreamUrl`）是否有 Referer/UA 限制**：目前 `<audio>` 直接加载，未经过主进程。若出现 403，需要像 `fetchUrl` 一样加代理（那会引出「音频代理要不要支持 Range」的设计题）。
3. **`electron-store` v12 的实现细节**：确认它是同步原子写（决定 P0-3 的 debounce 阈值），以及 `encryptionKey` 与 `safeStorage` 的组合是否可用。
4. **`vitest` 在本沙箱无法运行**（esbuild spawn `EPERM`），测试结论需在普通终端跑一次 `npm test` 复核；另外现有测试的 `setup.ts` 里 `library.scanFolder` mock 返回 `{ tracks, newCount }`，与真实签名 `Track[]` 不一致，属于测试自身待修。
5. **APE/TAK/WMA 在目标机器上的实际可解码性**：Chromium 版本相关，建议用 `canPlayType` 实测后决定是「索引但标注不支持」还是「扫描阶段直接跳过」。

---

## 附录 A：Batch 1 落地记录（2026-10-29）

### A.1 改动清单

| 文件 | 改动 |
|---|---|
| [`electron/main.ts`](../electron/main.ts) | 单实例锁（**仅生产模式**，开发模式跳过，见 A.5）+ `second-instance` 聚焦；`%TEMP%\asmrrplayer-startup.log` 启动诊断；媒体白名单（库内音轨 + 封面目录，大小写不敏感）；`local-media:` 流式 200/206 + 标准 Range 解析 + 416/403/404；`nodeIntegration: false`；删除 Windows 无效的 `titleBarStyle`；`setWindowOpenHandler` + `will-navigate` 把站外链接交给系统浏览器；MIME 表补 webm/mp4/txt/lrc/srt/vtt/json；曲目落盘 60s 节流 + 退出前 flush；扫描后立即落盘并刷新白名单；`LIBRARY_GET_AUDIO_URL` 增加白名单校验；删除每次请求的调试日志 |
| [`index.html`](../index.html) | CSP 去掉 `unsafe-eval` 与 `default-src` 里的 `https:`；script/style/img/media/connect 分别收紧；删除 body 上不存在的 `text-surface-light` |
| [`src/audio/AudioEngine.ts`](../src/audio/AudioEngine.ts) | 位置心跳 3s → 10s；`seek()` 立即落一次位置 |
| [`src/stores/historyStore.ts`](../src/stores/historyStore.ts) | 持久化 debounce 800ms → 3000ms |
| [`package.json`](../package.json) | 新增 `typecheck`；`dev` / `build` 先跑 typecheck；`build` 不再用 `tsc -b`（它不含 electron） |
| [`tsconfig.node.json`](../tsconfig.node.json) | 开启 `noUnusedLocals` / `noUnusedParameters` |
| [`electron/api-clients/asmrone.ts`](../electron/api-clients/asmrone.ts) | 删除死代码 `withAuthHeader` |
| [`electron/downloader.ts`](../electron/downloader.ts) | 删除未使用变量 `chunkSize` |

### A.2 验证结果

- `npm run typecheck` ✅（renderer + electron 均通过）
- `npm run build:main` ❌ 无法在当前沙箱执行：esbuild 启动子进程报 `spawn EPERM`（环境限制，与代码无关）。请在普通终端执行。
- Electron GUI 未启动（同环境限制），运行时行为待人工验证。

### A.3 人工验证清单（普通终端）

1. `npm run dev` → 本地库封面、本地音频可播放；拖动进度条可 seek，无卡顿。
2. DevTools 里构造库外路径的 `local-media:` URL 并 `fetch` → 应返回 403。
3. 在线封面 / 在线试听仍正常（验证 CSP 没有误伤 https 资源）。
4. 播放 10 分钟后看 `%APPDATA%/asmrrplayer/eara-data.json` 的修改时间：应 ≤ 10 次更新（60s 节流）。
5. 双击第二个实例：不应出现第二个窗口，第一个窗口被聚焦。

### A.4 Batch 1 未包含（按计划留给后续批次）

- 扫描合并时保留 `addedAt`、并发扫描保护（3.6 → Batch 4）
- `download:start` 入口与下载器健壮性（P0-5 / P0-6、3.9 → Batch 3）
- `playCount` / `listened` 回写（P0-4 → Batch 2）
- token `safeStorage` 加密（P0-9 → Batch 2）
- 调试日志按 `app.isPackaged` 收口（3.10 → Batch 5）

### A.5 回归记录：单实例锁导致 `npm run dev` 静默退出（2026-10-30）

**现象**：`npm run dev` 打印完 preload 构建后直接结束，最后一行是 `taskkill` 的「没有找到进程 "14348"」，窗口不出现。

**定位过程**：

1. `dist-electron/main.mjs` 与 `main-*.mjs` 都是最新构建，说明不是编译问题。
2. `%APPDATA%\asmrrplayer` 下**当天没有任何文件被写入**（GPU 缓存 / Local Storage / Network 的时间戳还停在 10/29），说明 Electron 在 Chromium 初始化之前就退出了。
3. 能在这个阶段「静默退出」的代码只有 `requestSingleInstanceLock()` 失败后的 `app.quit()`（异常会打印堆栈，而终端没有）。
4. `vite-plugin-electron` 的 `startup()` 是 `child.once('exit', process.exit)`：Electron 退出会连带 vite 退出；收尾时 `treeKillSync(pid)` 去杀一个已经退出的进程，就产生了那行 `taskkill` 报错。

**根因**：`vite-plugin-electron` 重启 Electron 时（`onstart → reload()` 走 `startup()`），`await startup.exit()` 里的 `taskkill` 是异步生效的，紧跟着 spawn 的新进程可能仍看到旧进程的单实例锁 → 拿到 `false` → 静默退出 → 整个 dev 流程被带退。

**修复**：`const gotSingleInstanceLock = isDev || app.requestSingleInstanceLock();`——开发模式跳过锁，生产模式保留；锁失败时打印明确错误并写 `startup.log`。同时新增 `%TEMP%\asmrrplayer-startup.log`（`main module loaded` / `lock acquired` / `whenReady` / `window created`），下次再出现启动问题可直接看它停在哪一步。

### A.6 回归记录：`EPERM` 写 `eara-data.json`（2026-10-30）

**现象**：启动后弹出 Electron 模态框「A JavaScript error occurred in the main process」：

```
Error: EPERM: operation not permitted, open
'C:\Users\LuRWw\AppData\Roaming\asmrrplayer\eara-data.json.tmp-329415873197f78...'
    at openSync (node:fs:573:18)
    ... at Timeout._onTimeout
```

**定位**：

1. 栈来自 60s 落盘节流的定时器（`scheduleTracksFlush → flushTracks → electron-store.set → atomically`）。
2. 当天 `%APPDATA%\asmrrplayer` 下**没有任何文件被写入**（GPU 缓存、Local Storage 时间戳仍停在 10/29）。
3. 在同一环境用 Node 子进程向同一目录写文件，得到**完全相同**的错误：
   `EPERM: operation not permitted, open 'C:\Users\LuRWw\AppData\Roaming\asmrrplayer\__probe.txt'`。
4. 结论：当前终端带文件沙箱（工作区可写、用户目录只读），Electron 继承了该限制——**不是应用逻辑错误**。

**防御性修复**：

| 改动 | 位置 |
|---|---|
| 所有 `electron-store` 写入统一走 `safeStoreSet()`：失败只记一次日志、保留 dirty 标记下次重试，不再抛出 | [main.ts:163](../electron/main.ts#L163) |
| 注册 `uncaughtException` / `unhandledRejection`：记录日志而不是弹模态框 | [main.ts:72](../electron/main.ts#L72) |
| 启动时对 `userData` 做写权限自检，失败时给出明确中文提示 | [main.ts:701](../electron/main.ts#L701) |
| 新增 `ASMRRPLAYER_USER_DATA_DIR` 环境变量：把配置目录指到可写位置（便携 / 沙箱场景） | [main.ts:35](../electron/main.ts#L35) |

**验证**：`npm run typecheck` ✅。受限终端里的预期行为变为「控制台警告 + 应用继续运行（不持久化）」，普通终端下应正常持久化。

### A.7 回归记录：登录状态失效 / 无法访问在线内容（2026-10-30）

**现象**：更新后 TopBar 显示未登录，在线发现提示需要登录。

**排查**：

1. `%APPDATA%\asmrrplayer\eara-data.json` 仍是 10/29 的版本（未被重写），`asmrOne.auth` 与 token 都在（`username=luass`）—— 数据没有被清空。
2. 结合 A.6 的写盘失败，判断是两处叠加：
   - 写盘失败时，`login` 返回 success 但 token 没有落盘；旧实现 `getCurrentAuth()` 每次回读磁盘 → 后续所有需要鉴权的请求仍然「没有登录」。
   - 登录成功只写进了 `SettingsPage` 的局部 state，`discoverStore.auth` 没有更新 → TopBar / 发现页仍按未登录渲染。

**修复**：

| 改动 | 位置 |
|---|---|
| 主进程 auth 改为**内存真源**：启动读一次磁盘，登录/登出只更新内存并尽力落盘（写盘失败不影响本次会话） | [asmrone.ts:476](../electron/api-clients/asmrone.ts#L476) |
| 登录 / 登出收进 `discoverStore`（`login()` / `logout()`），成功后 `set({ auth })`，全 UI 立即刷新 | [discoverStore.ts:96](../src/stores/discoverStore.ts#L96) |
| `SettingsPage` 删除局部 auth state，直接用 store | [SettingsPage.tsx:111](../src/pages/SettingsPage.tsx#L111) |
| 启动即 `refreshAuth()`，不再依赖先进「在线发现」页 | [App.tsx:70](../src/App.tsx#L70) |

**验证**：`npm run typecheck` ✅。受限终端里登录只在本次会话有效（写不了盘），要持久登录必须在普通终端运行，或用 `ASMRRPLAYER_USER_DATA_DIR` 指到可写目录。

### A.8 结论修正与回退决定（2026-10-31）

**结论修正**：A.7 的「登录状态失效 / 无法访问在线内容」确认为 **VPN / 代理问题**（asmr.one 不可达），不是应用逻辑缺陷；A.6 的 `EPERM` 也确认是**终端文件沙箱**导致，普通终端下正常。

**回退决定**：

| 改动 | 决定 | 理由 |
|---|---|---|
| 全局 `uncaughtException` / `unhandledRejection` 拦截 | 已回退 | 会吞掉所有未捕获异常、掩盖真正的启动/逻辑错误；原始场景（写盘失败）已在 `safeStoreSet()` 就地处理 |
| `safeStoreSet()` / `STORE_DELETE` 的 try-catch | 保留 | 只读目录 / 杀软占用 / 磁盘满不应让主进程崩溃；与网络无关 |
| 启动写权限自检 | 保留 | 一次探测 + 明确提示，避免延迟报错 |
| `ASMRRPLAYER_USER_DATA_DIR` | 保留 | 便携模式 / 受限环境逃生口，默认不启用 |
| 主进程 auth 内存真源 | 保留 | 真正修掉「写盘失败 → 登录成功但鉴权请求读不到 token」；也省掉每次请求读盘 |
| `discoverStore.login/logout` + SettingsPage 改用 store | 保留 | 修掉真实 UI bug：登录后 TopBar / 热门推荐不刷新（原计划 Batch 2 的 3.2） |
| App 启动 `refreshAuth()` | 保留 | 否则不进「在线发现」页时 TopBar 一直显示未登录 |
| 单实例锁 dev 跳过 | 保留 | 与 VPN 无关；解决 `vite-plugin-electron` 重启竞态导致 `npm run dev` 被带退 |

**当前状态**：`npm run typecheck` 通过；所有改动未提交，可按需整体回退。

### A.9 Batch 2 进展（2026-10-31）

**已完成（1/2）**：

| 项 | 改动 | 位置 |
|---|---|---|
| P0-4 playCount | 播放结束以 `libraryStore` 最新值为基准 +1（避免播放列表快照导致连播都写同一个数），主进程 + 渲染内存双写，位置归零 | [AudioEngine.ts:247](../src/audio/AudioEngine.ts#L247) |
| P0-4 listened / listening | 在线作品首次播放标 `listening`、整部播完标 `listened`，每部作品本会话只请求一次；未登录静默失败 | [AudioEngine.ts:270](../src/audio/AudioEngine.ts#L270)、[playerStore.ts:75](../src/stores/playerStore.ts#L75) |
| P0-9 token 加密 | `safeStorage`（Windows DPAPI）加密为 `asmrOne.auth.enc`，旧明文自动迁移；系统不支持加密时降级明文并告警 | [main.ts:182](../electron/main.ts#L182) |
| 3.3 作品详情 | `loadWorkDetails` 并行拉 `getWork` + `getTracks` 并合并详情（描述/评分/发售日不再为空）；`getWorkDetails` 区分 404 与网络错误 | [discoverStore.ts:347](../src/stores/discoverStore.ts#L347)、[asmrone.ts:199](../electron/api-clients/asmrone.ts#L199) |
| 3.8 播放错误可见 | `playerStore` 新增 `error` / `dismissError`，`MediaError` 映射为中文提示，BottomPlayer 顶部悬浮错误条；本地文件缺失/不在白名单也会提示 | [playerStore.ts:64](../src/stores/playerStore.ts#L64)、[BottomPlayer.tsx:28](../src/components/BottomPlayer.tsx#L28) |

**待做（2/2）**：3.4 评分/进度/评论 UI、3.5 统计页真数据、播放列表 CRUD、3.6 扫描增量、3.7 封面 MIME。

### A.10 Batch 2 完成（2026-10-31）

**3.4 评分 / 进度 / 评论 UI**：

- 作品详情页左栏新增「我的评价」面板：5 星评分、`在听` / `听完` 可切换（再点一次清除）、评论编辑与保存；全部写回 `markProgress` → `PUT /review`。
- 新增本地缓存 `myReviews`（[reviewCache.ts](../src/lib/reviewCache.ts)）：用于回显已打的分/进度/评论，避免为了回显去翻 `/review` 分页；服务端仍是最终真源。
- 移除详情页两个死按钮（收藏 / 下载）——下载入口留到 Batch 3 真正接通时再加回，避免再次出现「按钮在、链路断」。
- `markProgress` 的类型放宽为 `progress?: 'listening' | 'listened' | null`，支持清除进度。

**3.5 统计页真数据**：

- [StatsPage.tsx](../src/pages/StatsPage.tsx) 全部改为基于 `historyStore` 计算：累计收听时长、播放次数、活跃天数、最常播放、近 20 周热力图、近 14 天每日时长、Top 5 最常播放，彻底移除 `Math.random()`。
- 增加加载骨架与空状态；底部注明「时长按每首曲目的收听进度估算，最多保留 500 条历史」。

**验证**：`npm run typecheck` 通过（renderer + electron）。

### A.11 评价同步（2026-10-31）

**问题**：本机缓存只记录「本应用里打过的分」，在网页端评价过的作品打开详情时不会回显。

**实现**（[reviewCache.ts](../src/lib/reviewCache.ts)）：

- `syncReviewsFromServer()`：分页拉取 `GET /review`（每页 20 条，最多 20 页 / 400 部），把 `userRating / progress / review_text / updated_at` 映射进 `myReviews`，一次性合并落盘。
  - 并发调用复用同一个请求（`_inflight`），不会重复翻页。
  - 最近 2 分钟内本地改过的条目跳过，避免把刚写完的评分覆盖回旧值。
- `ensureReviewsSynced()`：5 分钟节流版本，供「打开未缓存作品」时按需触发，避免每开一个作品就翻一遍 `/review`。

**触发点**：

| 场景 | 行为 |
|---|---|
| 应用启动（已登录） | 后台同步一次 |
| 登录成功后 | 立即同步一次 |
| 打开尚未缓存的作品详情 | 若距上次同步 > 5 分钟则同步，完成后自动回填星级/进度/评论 |
| 详情页「我的评价」面板右上角「同步」 | 强制同步并回填当前作品 |
| 设置 → 在线账号 → 「同步我的评价」 | 强制同步，显示「已同步 N 条评价」 |

**验证**：`npm run typecheck` 通过。已知限制：只做增量合并，不做删除——如果某作品在网页端被清空评价，本地缓存仍会保留旧值，直到该作品被重新同步为其他值。

### A.12 评价同步修复 + 五种收听状态（2026-10-31）

**问题 1：自动同步没有生效**

排查到的原因与修复：

| 原因 | 修复 |
|---|---|
| 缓存完全依赖 `electron-store` 读写：写盘失败（受限终端）时同步结果只“写”进失败的磁盘，再读仍是空 | 缓存改为**内存优先**：`ensureCache()` 只读一次磁盘，之后读写走内存 Map，`persist()` 尽力落盘；写盘失败不影响本次会话 |
| 启动时 VPN / 代理可能还没就绪，同步失败只 `console.warn` | 启动自动同步失败按 10s / 30s 重试两次 |
| 失败/结果在界面上完全不可见 | 同步结果（时间/条数/错误）写入 `myReviewsMeta`，设置 → 在线账号 显示「上次同步：… · N 条」或「上次同步失败：…」；详情页自动同步失败且已登录时显示原因 |
| 服务端字段名可能变化 | `toMyReview` 兼容 `id/work_id`、`userRating/user_rating`、`review_text/reviewText`、`updated_at/updatedAt` |

**问题 2：需要 想听 / 在听 / 听完 / 重听 / 搁置**

- `progress` 不再限定为两个值：缓存保存服务端**原始字符串**，显示时由 `progressLabel()` 映射为 想听 / 在听 / 听完 / 重听 / 搁置 / 抛弃，未知值原样显示。
- 详情页评价面板改为 5 个状态 chip，再点当前状态可清除。
- 写回时优先使用同步过程中**实际观察到的服务端原始值**（`progressValueForLabel`），避免猜测的枚举与服务端不一致；未观察到的状态回落到内置默认值。

**限制**：如果服务端对某个状态的写入值有更严格的枚举，点该状态会显示服务端返回的错误（读取不受影响）。
### A.13 作品编号 / 评分字段修正（2026-10-31）

- **问题**：详情页把 `source_id` 直接拼上 `RJ`，而 asmr.one 有些作品返回的 `source_id` 本身已带 RJ（如 `RJ01722913`），于是显示成 `RJRJ01722913`。
- **修复**：新增 `formatRjCode()`（[format.ts](../src/lib/format.ts)）：已带 RJ 前缀则不再重复，同时兼容数字型 source_id。详情页徽章与「详细信息 → 来源 ID」都走它。
- **顺带**：评分字段兼容 `rate_average_2dp` / `rate_average`（详情接口不总是返回 `rating`），此前详情页「评分」显示 `—`；现在「评分」和评价面板的「平均」都用 `averageRating()`。
### A.14 我的收藏角标重叠（2026-10-31）

- **问题**：「我的收藏 → 我的评价」网格里，评分角标（`top-1 right-1`）与 `WorkCard` 的时长角标（`top-2 right-2`）叠在同一个角。
- **修复**：评分角标移到左上角（`top-1 left-1`），右上角保留时长；时间线 tab 的悬停角标在右下角，互不影响。
### A.15 收藏评分角标可读性（2026-10-31）

- **问题**：评分角标用 `bg-primary/90 + text-white` 叠在封面上，遇到浅色封面（或主题变量变化）时背景接近透明、白字看不清。
- **方案**：不再在封面上叠角标，改为把评分放到卡片信息区（标题/作者下方）——5 颗星 + 数字，颜色用主题的 `on-surface` / `amber-500`，与封面配色无关，也不会和时长角标重叠。
- 时间线 tab 的悬停角标同时加深为 `bg-black/75`。
### A.16 热门推荐 / 最新收录显示「我的评价」标记（2026-10-31）

- 新增 [reviewStore.ts](../src/stores/reviewStore.ts)：把 `reviewCache` 的内存缓存暴露成可订阅状态；本地保存或后台同步完成后自动推送最新快照，列表无需手动刷新。
- `WorkCard` 新增可选 `showReview`：当该作品有评分或收听状态时，在标题/作者下方显示 `★ 4 · 听完` 一类的标记；没有评价则不占位，用于区分「听过 / 没听过」。
- 热门推荐、最新收录（以及搜索结果）启用该标记；收藏页继续使用各自的星级行与悬停角标，避免重复。
- App 启动时先加载本地缓存，标记无需等待网络同步即可显示。
### A.17 取消播放时自动标记状态（2026-10-31）

- **问题**：打开在线作品试听会自动标成「在听」；单个音轨播完还会自动标「听完」。对多音轨作品来说，试听一首并不等于整部听完，而且会覆盖用户在网页端自己设的状态。
- **修复**：移除 `playerStore.playTrack / playAt` 里的 `markProgress('listening')`，以及 `AudioEngine.savePlayComplete` 里的 `markProgress('listened')`。现在只有作品详情页里由用户点击星级 / 状态时才写回 asmr.one。
- 播放历史、播放次数、位置记忆不受影响（仍自动记录）。
### A.18 详情页返回按钮固定在顶部（2026-10-31）

- **问题**：作品详情页很长，返回按钮只在页面最上方，滚到曲目/描述区后要一路滚回去才能返回。
- **修复**：把返回按钮所在行改成 `sticky top-0`（[WorkDetailPage.tsx](../src/pages/WorkDetailPage.tsx)），用 `-mx-6 -mt-6` 抵消 `<main>` 的 `p-6` 让背景与下边框铺满整行；栏内补上作品 RJ 号与标题（`md` 以上显示），滚远时也能知道当前在看哪个作品。
### A.19 修复返回栏与顶部栏之间的缝隙（2026-10-31）

- **原因**：`<main>` 有 `p-6`，页面根节点从内容区（padding 之内）开始；`position: sticky` 的包含块是父级内容盒，所以即使给返回栏加 `-mt-6`，它也只能贴到父级顶部，和滚动容器顶部之间留出 24px 的缝。
- **修复**：把 `-mt-6` 移到详情页根节点上，让包含块从滚动容器顶部开始，返回栏 `top-0` 即可贴住顶部栏；返回栏背景改为 `bg-surface-container-low`（与顶部栏一致），看起来像第二条工具栏。
### A.20 返回栏改为布局层（2026-10-31）

- **问题**：A.18/A.19 两次用 `sticky` 实现，仍会与顶部栏之间留出缝隙——sticky 的位置受滚动容器与包含块约束，在 `<main>` 的 `p-6` 内部很难精确贴顶。
- **方案**：把返回栏抽成 [WorkDetailTopBar.tsx](../src/components/WorkDetailTopBar.tsx)，渲染在 **App 布局**里（TopBar 与 `<main>` 之间），不参与页面滚动。它是布局中的正常一行，与顶部栏零缝隙，滚到详情页任何位置都始终可见。
- 详情页移除 sticky 栏与 `-mt-6`，恢复普通内边距。
### A.21 在线发现顶部工具栏固定（2026-10-31）

- **需求**：服务器切换、热门/最新/收藏 tabs、热搜词、搜索排序固定不动，只让作品列表滚动。
- **实现**：[DiscoverPage.tsx](../src/pages/DiscoverPage.tsx) 根节点改为 `flex h-full flex-col`，顶部工具栏 `flex-shrink-0`，列表区 `flex-1 min-h-0 overflow-y-auto`。页面正好占满 `<main>` 的内容高度，`<main>` 本身不再产生滚动，滚动条只出现在列表区。
- 「我的收藏」模式只固定「服务器 + 模式 tabs」两行（热搜词和搜索排序在该模式本来就不显示）。
### A.22 配置目录不可写时常驻提示（2026-10-31）

- **现象**：反馈「在线收听记录重启后消失」。
- **排查**：`%APPDATA%\asmrrplayer\eara-data.json` 自 10/29 起就没有再被写入，`myReviews` / `myReviewsMeta` 也不存在——说明进程整体无法写配置目录（受限终端），并不是在线历史被单独清除；界面上看到的本地历史是 10/29 的旧数据。
- **改动**：主进程维护 `storageWritable`（启动探测 + 每次写盘结果都会更新），新增 IPC `app:getStorageStatus`；App 顶部在不可写时显示常驻警告，说明「本次会话的收听历史 / 设置 / 评价都不会保存」以及解决办法（普通终端或 `ASMRRPLAYER_USER_DATA_DIR`）。
### A.23 在线作品底部播放信息与封面（2026-10-31）

- **问题**：在线作品播放时，底部播放条第一行显示的是音轨文件名，且封面是通用图标。
- **修复**（[WorkDetailPage.tsx](../src/pages/WorkDetailPage.tsx) 的 `buildOnlineTracks`）：
  - `title` = 作品名（原先误用了音轨名）
  - `artist` = 声优（多个用逗号连接，没有则回落到社团名）
  - `fileName` = 真实文件名（节点 `fileName` 优先，其次标题）
  - `coverUrl` = 作品封面
- [BottomPlayer.tsx](../src/components/BottomPlayer.tsx) 封面改为优先取 `currentTrack.coverUrl`（在线作品），本地曲目再回落到库内专辑封面；图片加载失败时隐藏而不是显示破图。
- 连带收益：播放历史里的在线条目现在也会记录封面（`record()` 存的是 `track.coverUrl`）。
### A.24 底部播放条适配长标题（2026-10-31）

- **问题**：ASMR 作品标题普遍很长，播放条左侧固定 288px 且单行截断，「作品名」几乎看不出内容；「上一首」图标的 SVG path 也有误（渲染成奇怪形状）。
- **改动**（[BottomPlayer.tsx](../src/components/BottomPlayer.tsx)）：
  - 信息区宽度改为 `clamp(260px, 28vw, 440px)` 自适应；标题最多两行（`line-clamp-2`），声优、文件名各一行，三者都带完整内容的悬浮提示。
  - 修复「上一首」图标：改为标准的「竖条 + 左三角」两个 path。
- **说明**：播放控件仍居中于「剩余空间」，宽屏下会比窗口正中略偏右；若需要绝对居中，需改成三列等高布局，留作后续优化。
### A.25 播放条三列等宽布局 + 「正在播放」详情浮层（2026-10-31）

- **布局**：footer 内容改为 `grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]`——左右各 `1fr`、中间固定 `clamp(320px,38vw,600px)`，播放键因此严格居中；左侧信息随窗口自适应，宽屏下能完整显示长标题（仍保留两行上限）。
- **交互**：点击左侧信息区打开「正在播放」浮层（点击外部 / Esc / 切歌自动关闭）：
  - 大封面 + 完整标题（不截断）+ 声优 + 角标（在线作品 / 本地曲目、RJ、社团）
  - 明细表：当前文件 / 所属作品 / 声优 / 社团 / 格式 / 时长 / 进度
  - 在线作品带「查看作品详情 ↗」，直接从播放条跳到该作品详情页
- `Track` 新增可选 `circle`（在线作品社团），`buildOnlineTracks` 填充；本地曲目没有该字段，浮层中自动隐藏对应行。
### A.26 「正在播放」独立页面（2026-10-31）

- **反馈**：播放条浮层不好看，希望像传统播放器一样点开进入新页面。
- **页面**（[NowPlayingPage.tsx](../src/pages/NowPlayingPage.tsx)）：左侧封面 / 完整标题 / 声优 / 标签（在线·本地、RJ、社团）/ 明细（文件、作品、格式码率采样率）/ 进度条 / 上一首·播放·下一首 / 倍速；右侧歌词，当前行高亮并自动滚动、点击某行跳转。
- **歌词**：新增 IPC `library:getLyrics`（只允许库内音轨，按文件名大小写不敏感匹配同目录同名 `.lrc/.vtt/.srt/.txt`）；LRC 解析为时间轴，其它格式去掉时间轴后按纯文本显示；在线作品暂无歌词，留待后续接作品内字幕文件。
- **导航**：新增 [nowPlayingStore](../src/stores/nowPlayingStore.ts)；点击播放条信息区打开/关闭；Esc、返回按钮、切换侧边栏都会关闭；关闭后回到原页面；在线作品页内可「查看作品详情 ↗」。
- 移除底部播放条里的浮层实现。

### A.27 Batch 3 下载链路打通（2026-10-31）

- **P0-6 IPC 契约收口**
  - `shared/ipc.ts` 补 `API_ASMRONE_ENDPOINTS / POPULAR / NEW`、`DOWNLOAD_RETRY / SHOW_IN_FOLDER`；`main.ts` 三处 asmrOne handler 与 `preload.js` 全部改用常量。
  - 新增 `scripts/check-ipc.mjs`，并在 `predev` / `prebuild` 自动运行：比对 preload 的常量表与 `shared/ipc.ts`，缺失、多余、值不一致都直接构建失败。文档原方案是「生成 cjs 再 require」，改为校验脚本，避免 vite 打包 preload 时相对 `require` 的构建风险；防漂移效果相同。
- **P0-5 下载入口**
  - 主进程 `resolveDownloadDir`：请求值 → `settings.downloadPath` → `<音乐目录>/ASMRrPlayer`，`startDownload` 内部 `mkdir -p`。
  - 设置页「下载目录」接线（`LibrarySettings`）：`dialog.selectFolder` → 合并写 `settings.downloadPath`（保留其它字段）、显示当前路径、可「恢复默认」；`store.set` 返回 false（配置目录不可写）时给出明确提示。完整的 `settingsStore` 仍属 Batch 4（3.1）。
  - 详情页 `TracksPanel`：头部「⬇ 下载全部 / ⬇ N 可下载」，每个 audio 叶子行增加 ⬇ 按钮（`stopPropagation`），提示条 4 秒后消失；文件名 `${作品名} - ${序号} ${文件名}`。
  - **按 RJ 号分目录**：渲染端传 `subDir = RJ 号`，主进程清洗后落到 `<下载根目录>/RJxxxx/`；下载完成扫描的也是该子目录，本地库按作品聚合。
  - **已下载判断以磁盘为准**：新增 `download:listWorkFiles` 读取 `<下载根目录>/RJxxxx/` 下的文件名，按「磁盘文件名去扩展名后包含曲目文件名」匹配。已存在的行显示 `✓ 已下载` 且 ⬇ 按钮消失；「下载全部」自动跳过已存在曲目（按钮变成「⬇ 下载缺失 (N)」，全部存在时显示「✓ 已全部下载」）；下载完成事件后 800ms 自动重新读目录。
- **3.9 下载器健壮性**
  - `pipeline(Readable.fromWeb, 计数 Transform, writeStream)` 实现背压（替代不看返回值的 `file.write`）。
  - 先写 `<dest>.part`，成功后 `rename`；失败/取消 `unlink`。
  - 并发上限 2（`queued → downloading`），其余排队。
  - `new URL` + 协议白名单校验；扩展名补点并限制长度。
  - 启动时把上次未完成任务标为 `error: 上次下载被中断，请重试`（无断点续传，如实告知）；`retryDownload` 复用原 `destPath` 重新入队。
- **完成后自动入库**：下载完成回调把目录加入 `scanPaths` → `scanAndMergeFolder` → 推送 `scan:complete`，本地库即时出现新专辑。
- **DownloadsPage**：失败/取消「↻ 重试」、完成「📂 打开文件夹」、排队中也可取消。
- **验证**：`npm run typecheck` 通过；`check:ipc` 37 个通道一致；`vitest` 12/12；`npm run dev` 启动正常、下载管理器初始化成功（配置目录 EPERM 属已知环境问题 A.6）。
- **待人工验证**：真实作品下载整张、取消后目录无 `.part` 残留、10 个任务仅 2 并发、完成后本地库出现新专辑。

### A.28 在线内容优先本地播放（2026-10-31）

- **匹配**：新增 `buildLocalByStem()`（[WorkDetailPage.tsx](../src/pages/WorkDetailPage.tsx)）——把本地曲目里「路径位于 `<下载目录>/<RJ 号>/` 或带相同 `sourceId`」的条目按文件名 stem（去扩展名、小写）索引。
- **播放**：`buildOnlineTracks(nodes, work, localByStem)` 命中时返回本地 Track（保留本地 id，位置记忆会写回本地曲目），展示字段仍以作品为准（标题 / 声优 / 封面 / 序号）。`path` 为本地路径，`AudioEngine` 自动转 `local-media://`；未命中才用在线直链。因此「下载过 → 本地播放，没下载 → 在线播放」。
- **UI**：曲目行三态 —— `✓ 本地`（已入库、播放用本地）、`✓ 已下载`（仅在磁盘、尚未入库）、`⬇` 下载按钮；头部统计改为 `💾 本地 X/Y · ⬇ 待下载 N`。
- **历史一致性**：`historyKeyForTrack` 改为 `sourceWorkId` 优先，已下载作品的播放仍归「在线作品」维度，不会因为用本地文件播放而分裂成本地条目。
- **歌词**：`NowPlayingPage` 的歌词读取从「有 sourceWorkId 就跳过」改为「path 是 http 才跳过」，本地播放的已下载曲目可读取同目录同名歌词。
- **验证**：`npm run typecheck` 通过、`vitest` 12/12。人工验证：下载一张作品 → 回到详情页曲目行应显示「✓ 本地」；播放后底部播放条可断网继续（证明走的是本地文件）。

### A.29 下载音频的元数据回填 / 本地库显示统一（2026-10-31）

- **问题**：asmr.one 下载下来的音频流没有内嵌标签，扫描入库后 `title=文件名`、`album=未知专辑`，与本地已有（带完整 ID3）的条目显示不一致。
- **文件名解析兜底**（[library-scanner.ts](../electron/library-scanner.ts)）：识别下载命名 `<作品名> - <序号> <曲目名>[.ext]`，无内嵌标签时 `title=曲目名`、`album=作品名`、`trackNumber=序号`；兼容历史 bug 产生的双扩展名（`xx.mp3.mp3`）。目录名为 `RJxxxx` 时写入 `sourceId`，供「在线优先本地」与后续补齐使用。
- **下载携带作品元数据**：`download:start` 新增 `workMeta { title, artist, sourceId }`（来自当前 asmr.one 作品），随任务持久化；下载完成入库后 `applyWorkMetaToDir()` 回填 —— `album` 仅在为空或是 RJ 占位时覆盖（不冲掉文件名解析出的作品名），`artist` 仅补空值。
- **DLsite 补齐**（[dlsite.ts](../electron/api-clients/dlsite.ts)）：按 RJ 号请求 `https://www.dlsite.com/{maniax|girls|soft}/work/=/product_id/RJxxxx.html`，解析 `<title>` 的「作品名 [社团]」与 `og:image`；进程内缓存（含未命中），失败返回 `null` 不影响主流程。下载完成后若目录内仍有缺信息曲目 → 调 DLsite 补齐；启动 2 秒后对历史 `sourceId` 目录做一次补齐（最多 20 个，串行）。
- **修复双扩展名**：`downloader.startDownload` 若标题已带同一扩展名则先去掉再追加，避免 `xx.mp3.mp3`。
- **启动回填**（`backfillLibraryMeta()`）：应用启动只从 electron-store 读取曲目、**不会重新扫描目录**，所以旧入库数据不会自动更新。现在启动时用文件名解析结果原地回填旧曲目（`title` / `album` / `trackNumber` / RJ 目录的 `sourceId`），纯内存操作、秒级完成；随后再由 DLsite 补齐缺失的社团信息。实测日志：`已回填 9 处下载曲目的作品信息`。
- **验证**：`typecheck` 通过、`check:ipc` 38 通道一致、`vitest` 12/12、`npm run dev` 启动正常。
- **待人工验证**：重启（或重新扫描）后旧下载条目应显示「作品名 / 曲目名」而非「未知专辑 / 文件名」；新下载完成 5 秒内本地库直接显示作品名；RJ 目录曲目带 `sourceId`。
- **限制**：若某 RJ 号在 DLsite 已下架或编号被复用，DLsite 返回的作品可能与实际不符 —— 因此下载路径始终**优先使用 asmr.one 的元数据**，DLsite 仅填缺失字段。

#### A.29.1 与本地库既有条目的显示对齐（2026-10-31）

- **问题**：回填后 `title` 被设成「曲目名」，而本地库既有文件（ID3 完整）的 `title` 是**作品名**；专辑行取 `tracks[0].title` 展示，于是下载条目在专辑行显示成曲目名，与其它条目不一致。
- **修正**：`title` 统一为**作品名**（扫描 / 启动回填 / 下载完成回填三处一致），曲目区分继续靠 `fileName`（展开列表展示）。本地库专辑行因此与既有条目同构。
- **文件名展示清理**（`formatFileName`，[format.ts](../src/lib/format.ts)）：展示层去掉历史 bug 造成的 `xx.mp3.mp3` 与重名后缀 `xx.mp3 (1).mp3`（磁盘文件名不动）。
- **无 RJ 号的历史下载**：新增 `enrichDownloadsFromAsmrOne()` —— 用作品名在 asmr.one 精确匹配搜索，命中后取详情补声优 / `sourceId` / 作品名；最多 10 个、串行、失败忽略。仅对 `<下载根目录>` 下无 `sourceId` 的条目执行。
- **验证**：启动日志 `已回填 4 处下载曲目的作品信息`；`typecheck` / `vitest` 12/12 通过。
- **已知限制**：根目录旧文件的文件名若不含可解析的作品名，或 asmr.one 已下架该作品，声优仍为空；重复下载产生的同名文件（`(1)`）需要手动删除。

#### A.29.2 专辑 = 社团、封面补齐、元数据优先级（2026-10-31）

- **专辑字段语义**：`album` 改为**社团名**（与本地库既有条目一致，如 `テグラユウキ` / `伊ヶ崎綾香の庭`），`title` 为作品名，`artist` 为声优；曲目区分仍靠 `fileName`。
- **优先级**：本地文件元数据（ID3）→ DLsite → asmr.one。已有值一律不覆盖；`album` 只在空值或占位值（等于作品名 / RJ 号）时被补齐；`artist` / `coverPath` 仅补空。
- **DLsite 解析增强**：`<title>` 失败时回退 `og:title`，过滤年龄确认页（标题只有站名），清理首尾括号空白，并输出 `[dlsite] RJxxx → 作品名 / 社团` 日志，便于定位「部分获取异常」。实测：`[dlsite] RJ01722913 → 貴方のおちんぽで予算が決まる生徒会 / 伊ヶ崎綾香の庭`。
- **封面补齐**：新增 `cacheRemoteCover(url)` —— 把 DLsite `og:image` / asmr.one `mainCoverUrl` 缓存到 `userData/covers`（hash 命名、8MB 上限、已存在则复用），写入 `Track.coverPath` 后本地库专辑封面自动生效。
- **统一补齐入口**：`enrichDirMeta(dir, title, sourceId)` = DLsite（社团/作品名/封面）→ 仍缺则 asmr.one（声优/社团/封面）；启动 2 秒后对 `<下载根目录>` 内最多 20 个目录串行补齐，下载完成时对当前目录即时补齐。
- **验证**：`typecheck` 通过、`vitest` 12/12、启动日志出现 `[dlsite] ...` 解析结果。
- **说明**：封面向 `userData/covers` 写入需要可写配置目录 —— 沙盒终端下会静默失败（EPERM），普通终端正常。

### A.30 扫描路径管理（2026-10-31）

- **问题**：设置页「扫描路径」只有占位文案与死按钮，只能从本地库页添加，无法查看 / 删除 / 重扫。
- **新增 IPC**：`library:removeScanPath`（[shared/ipc.ts](../shared/ipc.ts) / [main.ts](../electron/main.ts) / [preload.js](../electron/preload.js) / [env.d.ts](../src/env.d.ts) 四层同步）。主进程删除路径后：
  - 从 `scanPaths` 移除并持久化
  - 移除 `allTracks` 中位于该目录下的曲目（**磁盘音频文件不删除**）
  - 若有曲目被移除 → `rebuildAllowedFiles` + 写盘 + 推送 `scan:complete`，本地库即时刷新
- **设置页**（`LibrarySettings`）：读取 `libraryStore.scanPaths` 渲染列表，每行显示完整路径 + 「已入库 N 首」；提供「重新扫描」（`scanFolder` 增量合并）与「移除」（确认对话框，提示不会删除文件）；「+ 添加文件夹」走 `dialog.selectFolder` → `scanFolder`（自动持久化路径），重复目录给出提示；扫描中显示进度并禁用按钮。
- **验证**：`check:ipc` 39 个通道一致、`typecheck` 通过、`vitest` 12/12。
- **补充（同日）**：删除路径时，若曲目仍被其它保留路径覆盖（如删掉父目录 `Music`，但 `Music/ASMRrPlayer` 仍在），曲目会保留，避免误删子目录内容。

### A.31 本地库按 RJ 号统一元数据（2026-10-31）

- **RJ 号来源扩展**：`rjCodeFromPath` 不再只看目录名，改为「目录名 → 文件名」两段匹配（`RJ\d{4,}`），覆盖本地库的两种命名（`Music/RJ01036995/`、`[RJ01036995] .mp3`、`RJ308946PART1.mp3`）。
- **补齐范围扩展到全库**：`enrichLibraryMetaFromSources()` 不再限制在下载根目录，对所有带 RJ 号的目录生效；上限 30 个目录、串行执行，日志 `元数据补齐完成：处理 N 个目录`。
- **优先级严格执行**：`applyWorkMetaToDir(..., strict=true)` 用于全库补齐 —— `title` / `album` 只在占位值（空、等于文件名、等于 RJ）时补，`artist` / `coverPath` 只补空值；本地 ID3 已有的一律不动。下载目录沿用宽松模式（下载文件本就没有标签）。
- **DLsite 解析增强**：社团在标题缺失时回退 `maker_name` / 社团主页链接；新增声优解析（作品页 `author` 链接）→ `artist`；仍缺时再由 asmr.one 兜底。
- **验证**：`typecheck` 通过、`vitest` 12/12；启动日志 `[dlsite] RJxxxxx → 作品名 / 社团`、`元数据补齐完成：处理 5 个目录`。

### A.32 终端日志乱码（2026-10-31）

- **现象**：Windows 终端里 `[ASMRrPlayer] 已加载…` 显示成 `宸插姞杞?` 这类乱码；`[dlsite] RJ308946 鈫?銆?0%OFF...`（`→ 【50%OFF】...` 被按 GBK 误解码）。
- **根因**：CMD/PowerShell 默认代码页是 GBK（936），Node 按 UTF-8 写出，终端按 GBK 解码。
- **处理**：
  1. 关键启动 / 诊断日志改为英文：`loaded N tracks`、`media allowlist`、`Chromium session proxy`、`backfilled metadata`、`metadata enrichment done`、`download manager initialized`、`asmr.one login ok/restored`、`[dlsite] ... not found`，以及 `userData is NOT writable` 告警 —— 即使终端仍不支持中文也能读。
  2. **修正方案（2026-11-01）**：`chcp 65001` 放进 `package.json` 的 `predev` / `prebuild`（`chcp 65001 && npm run check:ipc`）。
- **第一版方案为什么无效（已废弃）**：最初在主进程里 `execSync('chcp 65001')`。但 Electron 是 GUI 子系统程序，它的 stdout 是 npm/cmd 建立的**管道**而非控制台；`execSync` 的子进程会拿到一个**新建的隐藏控制台**，chcp 只改了那个隐藏控制台的代码页，可见终端的解码行为完全不变。用户实测复现（`鈫?銆?0%OFF銆?` 依旧是 UTF-8 按 GBK 误解码）后废弃。
- **为什么移到 package.json 才有效**：npm 的 scripts 由附着在可见终端上的 cmd.exe 执行，`chcp 65001` 改变的是这个共享控制台的代码页（conhost 会话级属性），对后续 vite / electron 的 UTF-8 输出持续生效。
- **说明**：应用 UI 是 Chromium，恒按 UTF-8 渲染，完全不受此问题影响 —— 乱码仅是终端显示问题，数据层（本地库标题/社团/封面）已确认正确。

### A.33 专辑名（社团）补齐修复（2026-10-31）

- **问题 1：album 已是「作品名」时不触发补齐**。之前 `needsEnrich` 只看字段是否为空，而占位值（等于作品名 / 文件名 / RJ 号）不算缺，导致这些条目永远显示作品名当专辑。
  - 新增 `albumIsPlaceholder(t)`；`tracksNeedEnrich` 与 `applyWorkMetaToTracks` 都用它判断，命中时替换为 DLsite / asmr.one 的社团名。
- **问题 2：同一目录平铺多个作品时只补到其中一个**。补齐单位从「目录」改为「RJ 号分组」（`enrichLibraryMetaFromSources` 按 `sourceId` 分组，最多 30 组），同时顺手把路径/文件名里的 RJ 写回 `sourceId`。
- **问题 3：DLsite 标题被错误截断**。解析时曾剥掉作品名首尾的 `【】`，把 `【50%OFF】部活…` 变成 `50%OFF】部活…`；改为只 trim。
- **实测日志**：
  ```
  [dlsite] RJ308946 → 【50%OFF】部活ハーレムフォーリー … / 調教少女
  [dlsite] RJ309016 → 【50%OFF】メ○ガキしゃせー☆かんり … / パースペクティブ少女幻奏
  [ASMRrPlayer] metadata enrichment done: 5 RJ group(s)
  ```
- **验证**：`typecheck` 通过、`vitest` 12/12。

### A.34 下载链路增强：目录镜像 / 非音频 / 进度环 / 同名跳过（2026-11-02）

- **目录结构镜像**：下载路径改为 `<下载根>/<RJ号>/<在线目录链>/<原文件名>`。`TracksPanel` 用 `buildFolderPathMap(nodes)` 得到每个叶子在作品树里的祖先目录名数组，随任务下发 `folderPath`；主进程据此逐级 `mkdir`。最上层仍是 RJ 目录，与在线作品结构一致。
- **非音频文件可下载**：新增 `flattenDownloadableFiles(nodes)`（收集所有带 `mediaDownloadUrl` 的叶子），图片 / 字幕 / 文本与音频一样有下载按钮和批量下载；播放列表仍只收音频（`isAudioLeaf`）。
- **行内圆环进度 + 防重复点击**：`activeDownloads`（node → {received,total}）+ `taskNodeRef`（taskId → node）驱动 SVG 圆环；`total` 未知时显示旋转态；进入详情页用 `download.list()` 按标题恢复进行中状态；已下载中的节点忽略再次点击。
- **保持在线文件名**：`downloadTitleFor` 不再拼「作品名 - 序号」，直接用 `fileName ?? title ?? name`；`normalizeExt` 顺序改为 显式扩展名 → 文件名 → URL → `.mp3`。
- **同名跳过**：下载前若目标文件已存在，直接返回 `skipped: true`，不再生成 `xxx (1).mp3`；删除 `uniquePath` 逻辑。
- **清除历史后 UI 重置**：下载页清除完成后广播 `downloads:refresh`，详情页据此刷新「已下载」标记。

### A.35 本地库主动刷新（2026-11-02）

- **问题**：删除本地文件后库不更新；`scanAndMergeFolder` 只增不删；刷新后 DLsite / asmr.one 补齐的专辑名与封面被扫描结果覆盖。
- **新增 `library:refresh`**：重扫全部已配置路径 → 用 `fs.existsSync` 剔除已不存在的曲目 → 异步跑 `enrichLibraryMetaFromSources()` 补齐元数据。
- **触发入口**：侧栏点「本地库」广播 `nav:library`（重复点击也触发刷新）；LibraryPage 挂载时自动刷新，并提供手动「刷新」按钮（`isScanning` 转圈）。
- **补齐字段保留**：扫描合并时，`album / circle / artist / coverPath / title` 若旧值为有效值、新值为占位值（等于文件名 / RJ / 「未知专辑」）则沿用旧值；`coverPath` 需文件存在。
- **全局上屏**：`App` 监听 `scan:complete`，完成后刷新 `tracks + albums`，封面与补齐信息无需重进页面。
- **验证**：删除文件后点刷新，曲目立即消失；补齐后的专辑名与封面在刷新后保持不变。

### A.36 「我的收藏」面板（2026-11-03）

- **数据源**：asmr.one `GET /review`。实测 `filter` 取值 `marked / listening / listened / replay / postponed`（想听 / 在听 / 听过 / 重听 / 搁置），与网页端一致；UI 提供 5 个状态筛选（`reviewCache.ts` 的 `PROGRESS_OPTIONS` 同步修正，写回用 `replay / postponed`）。
- **布局**：`[我的评价 | 我的进度]` 两个 tab，右侧同一水平线是「排序」下拉 + 正序/倒序按钮。
- **排序必须本地做**：`/review` 传入非默认 `order`（`rating` 等）时，四个端点全部返回 HTTP 500 `{"error":"查询过程中出错"}`（终端日志 `[asmrOne] GET … → HTTP 500`）。因此请求只带 `filter + page`，排序全量在本地进行。
- **全量排序 + 分页渲染**：首屏先渲染第 1 页，后台 8 并发续拉剩余页并逐批上屏；排序作用于全部已加载数据，渲染仍按页（上一页 / 第 x / y 页 / 下一页），与网页端的分页体验一致。
- **「评价」排序语义**：按用户自己的 `userRating`（不是 DLsite 的 `rate_average_2dp`），字段缺失时按 `rate_average_2dp → rating` 兜底。
- **缓存**：会话内存 `Map<filter, works>` + 磁盘 `asmrOne.reviewCache.<用户名>.<filter>`（24h TTL），账号间隔离。

### A.37 收藏列表缓存更新方案（2026-11-04）

- **问题**：原先 24h 一刀切 TTL，详情页写回评分 / 进度后收藏页最长陈旧 24 小时。
- **分级新鲜度**（`reviewListFreshness`）：
  - `fresh`（< 10 分钟）：直接用缓存，不发请求
  - `stale`（10 分钟 ~ 7 天）：先渲染缓存，后台静默重拉；失败只记日志，不用错误页盖掉旧数据
  - `expired`（> 7 天）/ 无缓存：骨架屏全量加载；磁盘读到 expired 顺手删除，防止无限膨胀
- **写回失效联动**：`saveMyReview` 成功后调用 `patchReviewListWork` —— 在所有列表缓存里就地修补该作品的 `userRating / progress / updated_at`（界面立即正确），再把全部列表标 stale 并通知面板静默重拉（跨状态组移动只能靠重拉保证一致）。
- **同步失效**：`syncReviewsFromServer` 成功后调用 `markAllReviewListsStale`。
- **手动刷新**：面板头部「⟳ 刷新」按钮无视新鲜度强制重拉，并显示「更新于 x 分钟前」。
- **磁盘键索引**：`asmrOne.reviewCacheKeys` 记录所有 user×filter 键，失效时可遍历。
- **UI 简化**：评价区从左侧栏移到右栏元信息之后，横向一行（星级 / 5 个状态胶囊 / 评论入口 / 同步图标），去掉卡片底色；评论框按需展开。
- **测试**：`src/lib/__tests__/reviewCache.test.ts` 19 项（覆盖分级 TTL、磁盘过期清理、就地修补、失效通知、`saveMyReview` 联动）。

### A.38 详情页标签跳转搜索 + 评价区精简（2026-11-04）

- **标签可点**：声优 / 社团 / 标签由无行为的 `<span>` 改为 `<button>`，点击调用 `searchByKeyword`：`closeWorkDetails()` → `setKeyword(名字)`，回到「在线发现」并自动搜索。
- **避免空态闪烁**：`setKeyword` 有关键词时立即把 `isLoading` 置 true；此前列表已清空但请求还在 500ms 防抖里，会先闪一下「没有找到匹配」。
- **评价区布局**：见 A.37「UI 简化」。

### A.39 字幕歌词系统（2026-11-04）

- **格式解析**（`src/lib/lyrics.ts`）：LRC 沿用；新增 `parseCueSubtitles`（VTT / SRT，支持 `00:01.000` 无小时时间轴、逗号毫秒、多行正文、`<i>/<v 声>` 标签）、`parseAss`（按 `Format:` 行动态定位 Start / Text，去 `{\i1}` 样式、`\N` 换行）；`parseTimedText` 统一分发，`parseSubtitle` 按扩展名返回大写格式名。
- **在线字幕匹配**：asmr.one 的字幕节点 `type` 实际是 `text`，命名形如 `音频名.mp3.vtt`（保留音频扩展名）。因此 `subtitleStemOf` 去两次扩展名后与音频 stem 比对；匹配顺序为 同目录同名 → 同目录唯一 → 父目录继承。`buildSubtitleMap` 把命中的 `{name, urls}` 挂到 `Track.subtitle`。
- **在线 URL 候选**：字幕节点同时有 `mediaStreamUrl`（api.asmr.one 流，已验证返回标准 WEBVTT）与 `mediaDownloadUrl`（raw CDN）。按 `mediaStreamUrl` 优先逐个尝试；`api:fetchUrl` 补上与下载器一致的 UA，避免素材 CDN 对空 UA 返回 403。
- **本地字幕匹配**（主进程 `library:getLyrics`）：先试 `01.lrc`（去音频扩展名），再试 `01.mp3.lrc`（保留音频扩展名，即下载后的真实命名）；支持 `.lrc/.vtt/.srt/.ass/.ssa/.sub/.txt`；目录内只有一个字幕文件时作为作品级字幕兜底（`.txt` 不参与兜底，避免把台本当歌词）。去掉了「曲目必须已入库」的强校验，改为「文件存在 + 是音频扩展名」，下载后立即播放也能读到字幕。
- **显示**：容器上下 `mask-image` 淡出；当前行 16px 主色 + 左侧 3px 竖条 + 主色渐变背景 + 文字光晕；其余行 14px 并按与当前行距离分级淡化；行高固定 `leading-6` 避免切换时抖动。主题色是 CSS 变量（hex），半透明效果用内联 `color-mix()`（`/opacity` 修饰符对 `var(--x)` 不生效）。
- **定位与跟随**：`useLayoutEffect` 驱动 —— 首次进入 / 切回歌词 tab 直接跳到当前行（`behavior: 'auto'`），播放推进才平滑滚动；用户 `wheel / touchmove / pointerdown` 后暂停跟随，3 秒无操作自动恢复，并显示「↓ 回到当前」按钮。
- **对轴偏移**：`−0.5 / −0.1 / [当前值] / +0.1 / +0.5`，正数 = 字幕延后显示，范围 ±5s；按 `作品 id + 文件名` 在会话内记忆（在线曲目的临时负 id 不参与）。
- **失败重试**：`LyricsState` 区分 `none`（作品无字幕）与 `error`（有字幕但拉取失败），后者显示原因 + 「重试」按钮；远程字幕正文加会话级缓存（上限 200 条）。
- **测试**：`src/lib/__tests__/lyrics.test.ts` 13 项（扩展名、LRC、VTT/SRT、ASS、格式分发）；`buildSubtitleMap` 7 项（同名优先、唯一兜底、父目录继承、`Tr1.mp3.vtt` 回归、URL 候选顺序、大小写）。

### A.40 搜索默认排序（2026-11-04）

- `discoverStore.order` 默认值由 `dl_count`（下载量）改为 `release`（最新发售），搜索结果默认按发售日期降序；用户手动切换后本次会话保留。

### 本批次验证

- `npm run typecheck` ✅、`npm run build` ✅、`npm run check:ipc` 44 个通道一致
- `npm test` **54/54**（`lyrics.test.ts` 13、`reviewCache.test.ts` 19、`WorkDetailPage.test.tsx` 20、`ErrorBoundary.test.tsx` 2）

### A.41 复盘修复：字幕优先级 / 播放页渲染 / 收藏翻页（2026-11-05）

复盘时发现并修复 3 个 P1 级问题：

- **本地 `.txt` 台本遮蔽在线字幕**：本地同名匹配把 `.txt` 排在候选里，而播放页又「本地有就直接用」。下载了音频 + 台本的作品，在线明明有 `.vtt` 却显示纯文本台本，同步滚动消失。
  - `useLyrics` 增加判断：本地命中 `.txt` 且 `track.subtitle` 存在时，优先在线字幕；在线拿不到时间轴才回退台本。
- **正在播放页整页重渲染**：页面用 `usePlayerStore()` 全量解构，`currentTime` 每帧变化都会重渲染封面、元信息、DLsite 面板容器与整个歌词列表。
  - 页面改为只订阅 `currentTrack`；歌词区拆成 `LyricsView` 组件（[NowPlayingPage.tsx](../src/pages/NowPlayingPage.tsx)），在组件内部订阅 `currentTime / seek`，承载加载、偏移、跟随、滚动、重试。
  - 右侧 tab 行的格式状态并入歌词工具条，避免重复展示。
- **收藏后台刷新阻塞翻页**：`goPage` 用全局 `loading` 拦截，stale 后台重拉期间上一页/下一页被锁住。
  - 新增 `refreshing` 状态，静默重拉/强制刷新只影响顶部按钮，翻页只看页码边界。

### A.42 P2 修复与体验收尾（2026-11-05）

- **MicroDVD（`.sub`）**：时间轴是帧号，没有帧率无法换算成秒。`parseTimedText` 不再按 cue 解析，交给纯文本兜底。
- **`stripCueFormat` 增强**：过滤 ASS/SSA 的 `[Script Info]` / `[Events]` 段头与 `Format/Style/ScriptType` 等结构行；`Dialogue:` 行提取正文而不是整行丢弃；去掉 MicroDVD `{start}{end}` 帧号前缀。
- **本地字幕编码**：`getLyrics` 先按 UTF-8 解码，出现替换字符（U+FFFD）时用 `TextDecoder('shift_jis')` 重试，日系作品的 CP932 字幕不再乱码。
- **收藏缓存键安全**：用户名做 `encodeURIComponent` 并把 `.` 转 `%2E`，避免 electron-store 按 dot 路径解析串键；过期缓存删除时同步从 `asmrOne.reviewCacheKeys` 索引摘除。
- **收藏进度角标**：从封面上的绝对定位角标改为卡片下方一行「圆点 + 状态」，与评分 tab 的星级行对齐，不再压住标题。
- **在线播放列表 memo**：`buildOnlineTracks`（含字幕匹配）改为 `useMemo`，点「全部播放 / 单曲」不再重建整棵树；同一次停留内曲目 id 保持稳定。
- **搜索输入保留旧结果**：`setKeyword` 不再清空 `works`，输入过程中旧列表保留到新响应回来，仅保留 `isLoading` 防止空态闪烁。
- **批量下载拆分**：「⬇ 仅音频 (N)」与「⬇ 全部 (M)」两个入口（只有音频缺失时仍是一个按钮），避免把台本 / 封面一并拉下来。
- **标签展开**：超过 12 个显示 `+N`，可展开全部 / 收起。
- **字幕偏移持久化**：`player.lyricOffsets` 写入 electron-store，重启后按曲目继续生效。

### A.43 平台细节（2026-11-07）

- **窗口尺寸 / 位置记忆**：`windowState` 保存 `getNormalBounds()` + `maximized`；`resize / move` 400ms 防抖落盘，`close` 再补一次。启动时尺寸限制在 `[800×600, 主屏工作区]`，位置仅在仍落在某个显示器可见范围内时使用，避免副屏拔掉后窗口跑到屏幕外。
- **「我的收听」自动清理失效记录**：新增 IPC `library:filterExistingPaths`（四层同步，通道数 45）。
  - `historyStore.pruneMissingFiles()` 只检查 `kind === 'local'` 且有 `trackPath` 的条目，求差集后移除并直接写盘；检查请求失败时不做删除。
  - 进入页面（历史加载完成）自动执行，清理后在顶部显示「已自动清理 N 条…」。
- **曲目行按钮顺序统一**：非音频的「预览」移到「下载」左侧，两类文件都是「播放/预览 → 下载」，下载固定最右。

### 本批次验证（2026-11-07）

- `npm run check:ipc` ✅ 45 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **58/58**（新增 `stripCueFormat` 的 ASS / MicroDVD / VTT 用例、`.sub` 不同步解析用例）

---

### A.44 睡眠定时器：主进程计时 + 自定义时间（2026-11-08）

用户报「睡眠定时器没有生效」。根因是原实现完全依赖渲染进程 `setInterval`：窗口最小化/后台时 Chromium 会把定时器节流到 1 分钟粒度甚至冻结，到点逻辑不执行。

- **改为按主进程计时**：新增 `player:sleepTimerSet`（invoke）+ 事件 `sleepTimer:fade` / `sleepTimer:end`（通道数 **46**）。主进程 `setTimeout` 在到点前 20 秒发渐弱、到点发停止；渲染层 interval 降级为「刷新剩余时间 + 计算渐弱音量」，主进程不可用时保留本地兜底。
- **自定义时间**：🌙 菜单新增「自定义…」，输入分钟数 `0.1 ~ 600`，支持小数（0.1 = 6 秒，便于验证）；回车或「确定」生效。
- 渐弱阶段用户手动暂停时保持原音量（不再继续降低）；取消/重设时恢复到定时前的音量。
- 「播完当前曲目」结束后补 `isPlaying: false`（原先界面会一直显示播放中）。

### A.45 播放列表持久化、播放队列与专辑级播放（2026-11-08）

- **`playlistStore`（新）**：`Playlist { id, name, tracks, createdAt, updatedAt }` 整份存 `eara-data.json` 的 `playlists` 键（800ms 防抖，复用现有 store 通道，**不新增 IPC**）。去重键：本地 `local:<id>`、在线 `online:<作品id>:<文件名>`（规避在线临时负 id 每次构建都变）。
- **`PlaylistsPage` 重写**：列表/详情两视图，支持新建、重命名、两步确认删除、上移/下移/移除曲目、整张播放、「把当前队列存为列表」。
- **`AddToPlaylistButton`（新）**：详情页与本地库的「＋」入口；`iconOnly` 形态用于表格行；菜单改 `fixed` 定位，避免被 `overflow-hidden` 裁剪；首项为「▶ 加入正在播放队列」。
- **播放队列（临时）**：`playerStore` 新增 `addToQueue / moveQueueItem / removeQueueItem / clearQueue`，移动与删除均做 `currentIndex` 补偿，保证当前曲目不被"移走"。
- **专辑级队列**：本地库点单曲时自动取**该曲目所属专辑**的全部曲目（从点击那首开始）；在线作品沿用 `buildOnlineTracks` 的整作品队列。
- **播放栏队列面板**：曲目数角标 + 面板内跳播、`↑/↓` 调序、`✕` 移除、清空，外部点击关闭。
- **正在播放临时列表**：播放列表页顶部入口 + 队列视图（当前曲目高亮、存为歌单、清空）。
- **已知限制**：队列保存的是在线媒体 URL 快照，签名过期后该曲目会播放失败；后续可在播放失败时按 `sourceWorkId` 重新拉取 tracks 刷新地址。

### 本批次验证（2026-11-08）

- `npm run check:ipc` ✅ 46 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **74/74**（新增 `playerQueue` 7 项、`playlistStore` 9 项）

---

### A.46 歌词：字号设置 + 悬浮歌词窗（2026-11-08）

- **字号设置**：歌词工具条 `A−` / `A+`，范围 12–24px，默认 15；当前行自动 +4px 且加粗；偏好持久化到 `player.lyricFontSize`。主面板只做透明度分级（相邻 0.78 / 2–3 行 0.55 / 更远 0.38），不虚化。
- **悬浮歌词窗**：新增多入口 `lyrics-overlay.html` + `src/overlay/`（vite `rollupOptions.input` 双入口，产物含 `dist/lyrics-overlay.html`）。
  - 透明无边框置顶窗口（`screen-saver` 层级），可拖拽/缩放，位置存 `overlay.bounds`；`ready-to-show` 与 `did-finish-load` 双兜底显示。
  - 显示曲目 / 社团 / 当前行前后 3 行 + 播放状态；非当前行按距离虚化（0.5px / 1px）。
  - **首帧秒显**：主进程缓存 `overlayLastPayload`，页面 `did-finish-load` 补发；新增 `overlay:request` 让页面挂载后主动拉取，避免"打开后空白很久"（根因是打开瞬间推送早于页面监听）。
  - **主题跟随**：payload 带 `theme`，悬浮窗切换 `html.dark/light`，背景/边框/阴影与文字色全部走 `index.css` 变量。
- IPC 新增 `overlay:open / close / update / request` 与事件 `overlay:data / visibility`（通道数 **50**）。

### A.47 在线目录默认只展开主内容（2026-11-08）

- 原来 `TrackNodeRow` 默认 `expanded: true`，打开作品会铺满整棵目录树。
- 新增 `pickDefaultExpandedFolders(tracks)`：先按名称排除附赠品目录（特典 / おまけ / 画像 / 壁紙 / 台本 / 脚本 / pdf / readme / sample…），再对含音频的顶层目录打分（名称含 mp3 ≫ 子树 mp3 数 × 100 > 音频总数），只展开得分最高的那一个及其内部子目录（内部附赠品子目录仍折叠）。
- 兜底：全部被判定为附赠时展开音频最多的目录；根层直接是音频则不展开任何目录。
- 新增 6 项单测覆盖上述分支。

### 本批次验证（2026-11-08 · 悬浮窗 / 字号 / 目录展开）

- `npm run check:ipc` ✅ 50 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅（含 `dist/lyrics-overlay.html` 双入口）
- `npm test` **95/95**（新增 `pickDefaultExpandedFolders` 6 项）

---

### A.48 切片标记 + 切片记录页（2026-11-08）

- **切片纯逻辑**（`src/lib/playSegments.ts`）：范围规整（负起点夹 0、过短终点抬到最小长度 0.3s）、命名补空缺（「切片 N」）、0.05s 内重复不新增、`sanitizeSegments` 过滤坏数据并按起点排序。
- **playerStore**：`segments`、`addSegmentFromAbLoop` / `removeSegment` / `playSegment`，按曲目持久化到 `player.playSegments`；`playAt` 同时恢复 A-B 与切片。
- **播放栏**：A-B 菜单新增「＋ 存为切片」与切片列表（点击播放 / 删除），菜单支持滚动。
- **切片记录页**（侧栏新增「切片记录」，`SlicesPage`）：按曲目分组展示所有持久化切片，支持从切片开始播放（`playSegmentOf`，必要时先切歌）与删除（`removeSegmentByKey`）；新增 `player.segmentTracks` 曲目快照，重启后仍可展示与播放，旧数据在播放时自动补齐；无快照时本地曲目从本地库、在线曲目从当前队列解析。
- 播放列表页不再展示切片（避免重复入口）。
- **测试**：`src/lib/__tests__/playSegments.test.ts` 21 项（纯逻辑 + store 集成 + 快照读写 + 跨曲目删除）。

### A.49 ID3/USLT 内嵌歌词（2026-11-08）

- `shared/embeddedLyrics.ts`：兼容 music-metadata 旧版 `string[]` 与新版 `{ text, language }[]`；多条时优先 LRC 时间轴；清理 NUL 填充 / CRLF。
- `library:getLyrics` 匹配顺序改为：同名时间轴字幕 → 目录内唯一字幕 → 音频内嵌歌词 → 同名 `.txt`（台本最后兜底）；内嵌歌词解析结果按「路径 + mtime + size」缓存（上限 200）。
- 渲染层 `format` 为 `lrc` / `txt`：LRC 走同步滚动，纯文本按原样式展示。

### A.50 工程化：HTTP 重试 / settingsStore / 封面 MIME / 扫描增量（2026-11-08）

- **HTTP 重试**：`shared/httpRetry.ts`（`shouldRetryStatus` / `retryDelayMs` / `fetchWithRetry`）+ `electron/api-clients/_http.ts`（绑定 `net.fetch`）。仅 408 / 429 / 5xx 重试，指数退避 500ms 起、上限 4s，默认 3 次；404 / 401 / 403 立即返回。已接入 asmr.one 端点轮询与 DLsite 抓取（2 次）。
- **settingsStore**（`src/stores/settingsStore.ts`）：`downloadPath / defaultVolume / defaultRate`，音量夹取 0–1、倍速 0.25–4；`update` 与磁盘现有 `settings` 合并写回；启动加载后经 `playerStore.setVolume / setRate` 同步 AudioEngine。设置页「默认音量」滑杆与「默认倍速」按钮已接线。
- **封面 MIME**：新增 `shared/mime.ts`（`MIME_MAP` / `mimeTypeFor` / `imageExtFromFormat`），补 `avif / heic`；扫描提取封面时扩展名跟随实际图片格式，PNG / WebP 封面不再被当成 `image/jpeg`。
- **扫描增量**：`shared/scanCache.ts`（mtime + size 命中、封面文件存在校验）；`library-scanner` 增加进程级解析缓存（上限 4000），未变化文件跳过 `parseFile`。
- **测试**：`httpRetry.test.ts` 11、`settingsStore.test.ts` 10、`mime.test.ts` 9、`scanCache.test.ts` 6。

### 本批次验证（2026-11-08 · 切片 / 内嵌歌词 / 工程化）

- `npm run check:ipc` ✅ 50 个通道一致（未新增 IPC，复用 store / library 通道）
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **159/159**

---

### A.51 在线发现：子页面搜索修复 + 多关键词搜索（2026-11-08）

- **搜索在作品详情页失效**：`DiscoverPage` 在 `activeWork` 非空时直接渲染详情页，TopBar 输入只改 `keyword` 不退出详情，看起来「搜索没反应」。`discoverStore.setKeyword` 现在先 `closeWorkDetails()` 再触发 500ms 防抖搜索。
- **多关键词**（`src/lib/multiSearch.ts`）：按空格 / 中英文逗号 / 顿号 / 分号 / 换行拆分，忽略大小写去重，上限 32 个词。
  - **或**：每个关键词各查一页，并集去重，`totalCount` 为各词总数之和；翻页时按页合并去重。
  - **与（纯文本）**：拼成空格查询交给后端 AND（asmr.one 的 FTS 支持多语言标签匹配）。
  - **与（含 RJ / BJ / VJ）**：作品号逐个精确查询，再按其余关键词校验标题 / 社团 / 声优 / 标签（含 i18n 名）；多个不同作品号取交集（通常为空，界面会提示切到「或」）。
- **UI**：`discoverStore` 新增 `searchMode` / `setSearchMode`；`_searchNow` 与 `loadPage` 统一走 `searchWithTerms`。DiscoverPage 搜索工具条加「与 / 或」分段按钮、关键词数量提示；TopBar 在在线发现页的占位符提示多关键词用法。
- **测试**：`src/lib/__tests__/multiSearch.test.ts` 20 项（拆分去重、作品号识别、并集 / 交集、部分失败、翻页、作品字段校验）。

### A.52 本地库：未听 / 已听状态与筛选（2026-11-08）

- **状态规则**（`src/lib/listenState.ts`）：`playCount > 0` 才算已听——`playCount` 仅在 `ended`（播放到末尾）时 +1，暂停 / 拖动进度 / 只听一部分都保持未听，新扫描曲目默认 0；`collectListenedAlbums` 要求专辑内**所有**曲目都已听，专辑才变为已听。
- **展示**：专辑行显示「已听 / 未听」徽标；音轨视图与专辑展开的曲目行显示单文件状态。
- **筛选**：操作栏新增「全部 / 未听 / 已听」；专辑视图按专辑状态筛选，音轨视图按单文件状态筛选；进入本地库默认选中「未听」，空结果给出提示并支持一键「显示全部作品」。
- **测试**：`src/lib/__tests__/listenState.test.ts` 8 项（部分播放不算已听、全部播完专辑才已听、多专辑互不影响、空库）。

### 本批次验证（2026-11-08 · 搜索 / 收听状态）

- `npm run check:ipc` ✅ 50 个通道一致（未新增 IPC）
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **187/187**

---

### A.53 Phase 6/7 收尾：收藏 / 系统集成 / 播放快捷键（2026-11-08）

- **收藏**：`Track.favorite` 复用 `library:updateTrack` 持久化；专辑收藏按 `专辑名|艺术家` 存 electron-store（`favoriteAlbums`，`src/lib/favorites.ts`），不依赖主进程重建 Album。本地库音轨视图、专辑展开行、专辑行都加了星标按钮；操作栏新增「★ 收藏」筛选，与「全部 / 未听 / 已听」组合生效。
- **播放快捷键**：`usePlaybackHotkeys`（App 挂载）——空格播放/暂停、←/→ 按设置秒数快退/快进、Alt+←/→ 上一首/下一首；输入框 / 下拉框 / 可编辑区域不拦截，无播放内容时让位给页面默认行为。
- **跳转时间**：播放栏当前时间可点击，弹出输入面板（`mm:ss` / `h:mm:ss` / 秒数），Enter 确认、Esc 取消、超出时长夹到末尾；解析逻辑 `src/lib/timeInput.ts`。
- **系统集成**：`Tray` 托盘（显示窗口 / 播放暂停 / 上一首 / 下一首 / 退出），关闭窗口隐藏到托盘继续后台播放；托盘命令经新增事件 `tray:command` 转给渲染进程。`useMediaSession` 同步当前曲目到 Windows SMTC，系统媒体键 / 媒体面板可控制播放。通知：下载完成（主进程）、睡眠定时器触发、播放错误（渲染进程，10s 限频）。
- **切片边界拖拽**：进度条 A/B 标记可左右拖动，拖动中只更新内存、松手才落盘（`setAbPointAt(..., persist=false)`）。
- **文档修正**：本文件 §0「仍待办」与 `PLAN.md` Phase 3.4 的过期状态（下载自动入库 / 错误恢复、settingsStore / 扫描增量 / 封面 MIME、Phase 4）已同步。
- **测试**：`src/lib/__tests__/favorites.test.ts` 3 项（收藏键与切换）。

### 本批次验证（2026-11-08 · 收藏 / 系统集成）

- `npm run check:ipc` ✅ 50 个通道一致（新增的是 `tray:command` 事件，不计入 IPC 通道）
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **197/197**

---

### A.54 Phase 5.1 / 5.2：AudioContext 迁移 + 均衡器 / 混响 / 环绕（2026-11-09）

- **AudioContext 迁移（5.1）**：本地音频用 `MediaElementAudioSourceNode` 接入效果链：`source → EQ×5 → 环绕交叉 → 干湿混响 → masterGain → analyser → destination`。在线音频保留独立 `<audio>` 元素直出（跨域媒体接入 Web Audio 会静音）；`local-media:` 响应补 `Access-Control-Allow-Origin: *`，本地元素使用 `crossOrigin="anonymous"`。
- **播放无声修复**：建图时给 `ChannelSplitterNode` 赋值固定属性（`channelCountMode` / `channelInterpretation`）会抛异常，原实现又在 `createMediaElementSource` 之后才捕获并把 ctx 置空 → 元素挂到死图永久静音。现在分阶段建图（核心链路优先、效果器各自 try/catch），并增加「Web Audio 失败 → 元素直出」自动回退。
- **均衡器（5.2）**：5 段 peaking（60Hz / 230Hz / 910Hz / 3.6kHz / 14kHz，±12dB），预设（平直 / ASMR / 人声 / 低音增强 / 高音增强），设置页竖向滑杆 + 实时生效。
- **混响（5.2）**：`ConvolverNode` + 程序化双声道脉冲（房间大小 0.5~3s），干湿混合；房间大小变化延迟 300ms 重建脉冲。
- **虚拟环绕（5.2）**：`ChannelSplitter → 6ms 交叉延迟 → ChannelMerger` 的 Haas 扩宽，强度 0–100% 映射交叉增益；关闭时完全旁路。
- **输出增益 + 左右平衡（5.2）**：效果链末端 `effectGain → StereoPanner`；增益 ±12dB 按 `10^(dB/20)` 换算，平衡 -100 ~ +100 映射 `pan` -1 ~ +1；设置页滑杆实时生效。
- **调参卡顿优化**：滑杆连续操作改用 `settingsStore.updateDebounced`（内存 / 音频立即更新，400ms 合并落盘），避免每个事件触发 electron-store 全量写盘。
- **测试**：`equalizer.test.ts` 7 项、`AudioEngine.test.ts` 16 项（建图、EQ、混响、环绕、增益 / 平衡、在线不建图、seek 回归）、settingsStore 防抖与增益夹取。

### 本批次验证（2026-11-09 · Phase 5.1 / 5.2）

- `npm run check:ipc` ✅ 50 个通道一致（未新增 IPC）
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **224/224**

---

### A.55 Phase 5.3：频谱 / 波形可视化（2026-11-09）

- **组件**：`src/components/VisualizerPanel.tsx`，读取 `audioEngine.getAnalyser()`：
  - 频谱模式：48 段镜像条形图（以中线为轴上下对称），带平滑衰减；
  - 波形模式：时域曲线；
  - Canvas 按 `devicePixelRatio` 缩放，缓冲区复用（不每帧分配），`requestAnimationFrame` 驱动，面板卸载即取消。
- **入口**：播放栏进度条右侧新增可视化按钮；面板从播放栏上方弹出，右上角可关闭。
- **设置**：`settingsStore.visualizerEnabled` 持久化，设置页「频谱可视化」开关与播放栏按钮 / 面板关闭共用同一状态。
- **范围**：仅本地音频（在线音频未接入 Web Audio，面板提示「在线播放暂不支持可视化」）。

### 本批次验证（2026-11-09 · Phase 5.3）

- `npm run check:ipc` ✅ 50 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **224/224**

---

### A.56 Phase 7.1：真实收听时长统计（2026-11-09）

- **累计口径**：AudioEngine 用墙钟时间在 `timeupdate` 中累计播放时长（间隔超过 2.5s 视为休眠 / 后台挂起，不计入）；暂停 / 结束 / 切歌 / 隐藏窗口时结算并写入历史。
- **历史字段**：`HistoryEntry.listenedSeconds`（累计秒数）+ `dailyListened`（`YYYY-MM-DD → 秒`）；`record` 重新播放时保留累计值。
- **统计页**：总时长 / 每日柱状 / 热力图改用实际累计时长与 `dailyListened` 聚合；旧记录无新字段时按最后进度估算兜底。
- **测试**：`historyTime.test.ts` 3 项（累计、按天拆分、record 不丢累计）。

### 本批次验证（2026-11-09 · Phase 7.1）

- `npm run check:ipc` ✅ 50 个通道一致（未新增 IPC）
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **227/227**

---

### A.57 Phase 7.2：睡眠定时结束后关机（2026-11-09）

- **设置**：`sleepTimerShutdown`（默认 `false`）；设置页「睡眠定时器」开关，开启时二次确认。
- **触发**：`_sleepEnd` 暂停播放后，若开启则调用 `app:shutdownSystem`；主进程执行 `shutdown /s /t 60`，延迟 60 秒关机（`shutdown /a` 可取消），并发送系统通知说明。
- **IPC**：新增 `app:shutdownSystem`（仅 Windows），通道数 50 → 51，`check:ipc` 已同步。
- **测试**：settingsStore 新增「定时关机默认关闭 / 显式开启」用例。

### 本批次验证（2026-11-09 · Phase 7.2）

- `npm run check:ipc` ✅ **51** 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **228/228**

---

### A.58 Phase 3 收尾：DLsite 在线搜索 + 来源筛选（2026-11-09）

- **解析层**：新增 `shared/dlsiteParse.ts`（纯函数，主进程 / 渲染进程共用）。按 `data-list_item_product_id` 切分搜索结果条目，解析 RJ 号、标题、社团、声优、240×240 封面、价格、销量、评价数、作品类型；无结果或结构变化返回空数组，不抛错。
- **抓取层**：`electron/api-clients/dlsite.ts` 新增 `searchWorks(keyword, page, order)`：
  - 只搜「ボイス・ASMR」分类（`work_type/SOU`），每页 30 条；
  - 排序 `trend / release_date / price`；
  - 60 秒页级缓存，翻页 / 切换排序不重复抓取。
- **IPC**：新增 `api:dlsiteSearch`，通道数 51 → 52，三层同步（shared / preload / env.d.ts / main）。
- **在线发现 UI**：
  - 顶部新增「来源: asmr.one | DLsite」切换；DLsite 模式下隐藏 asmr.one 的服务器与热门 / 最新 / 收藏 tabs；
  - 搜索词直接走 DLsite 站内搜索（按整串提交，不做与 / 或拆词），排序提供人气 / 最新发售 / 价格从低到高；
  - 结果卡片展示封面、RJ 号、社团、价格与销量；点击进入应用内嵌 DLsite 作品页（`WebContentsView`），返回栏同步显示 DLsite 来源标记与「在浏览器打开」。
- **复用**：把 `NowPlayingPage` 里的 `DlsiteEmbed` 抽成 `src/components/DlsiteEmbed.tsx`，正在播放页与在线发现共用同一套位置同步 / 刷新 / 关闭逻辑。
- **测试**：`dlsiteParse.test.ts` 3 项（完整字段、HTML 实体与 0 值、空 / 异常结构）。

### 本批次验证（2026-11-09 · Phase 3 收尾 / DLsite）

- 真实页面抽样：`耳舐め` 搜索解析 30/30 条，标题 / 社团 / 封面 / 价格 / 销量 / 评价数均正确
- `npm run check:ipc` ✅ **52** 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **231/231**

---

### A.59 Batch 5：3.10 小问题清单收口（2026-11-09）

- **播放**：`playerStore.prev()` 在 `repeat === 'all'` 时与 `next()` 对称绕到队列末尾（之前首曲按上一首无反应）。
- **稳定性**：`App` 的 `ErrorBoundary` 加 `key`（页面 / 正在播放切换时重置），一处崩溃不再让后续页面全部停在错误面板。
- **版本号**：侧栏与「关于」改为读取 `app.getVersion()`，删除硬编码的 v0.2.0 / 0.1.0（与 package.json 统一）。
- **日志收口**：`electron/main.ts` 新增 `debugLog()`（`app.isPackaged` 时静默），全部诊断 `console.log` 改用该函数；错误仍走 `console.error`。
- **本地库**：`scanFolder` 的 `finally` 兜底重置 `isScanning`（IPC reject 时不再永远显示扫描中）；删除未使用且与主进程重复的 `libraryStore.refreshAlbums`。
- **专辑 id**：`getAllAlbums` 的 id 改为「专辑名|艺术家」的 FNV-1a 32 位哈希，曲目增删不再导致展开状态 / React key 抖动；顺带消除重复的 `tracks.find` 调用。
- **类型去重**：`DownloadTask / DownloadState / DownloadWorkMeta` 只保留 `shared/types.ts` 一份，`electron/downloader.ts` 直接 import，`src/env.d.ts` 转出给渲染进程。
- **网络**：`asmrone.getWithAuth` 补 15 秒 AbortController 超时并接入 `netFetchWithRetry`，与 `tryFetchWithFallback` 一致。
- **可读性**：`LibraryPage` 搜索过滤的 `&&` 条件加括号；已复核 3.10 中图标 / 文件过滤器 / `titleBarStyle` / `index.html` 类名等项均已在早期批次修复。

### 本批次验证（2026-11-09 · Batch 5）

- `npm run check:ipc` ✅ **52** 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **231/231**

---

### A.60 asmr.one 热门推荐匿名回退（2026-11-09）

- **端点探测**：`GET /api/works?page=N&order=dl_count` 公开可访问（无需 token），返回全站下载榜；`order=release` 为最新收录。`/recommender/popular` 仍是登录后的个性化推荐。
- **主进程**：`asmrone.getWorksPage()` 走统一端点 fallback；`api:asmrOnePopular` 在无 token 时自动改用公开下载榜，不再直接报「请先登录」。
- **前端**：`bootstrap` 无论是否登录都先加载热门（未登录 = 公开榜）；`热门推荐` tab 去掉登录门槛；分页同样适用。
- **效果**：首次打开在线发现即可看到内容，登录后自动切换为个性化推荐。

### 本批次验证（2026-11-09 · asmr.one 热门回退）

- 端点抽样：`/works?page=1&order=dl_count` → 200，首条 `dl_count=374085`
- `npm run check:ipc` ✅ 52 个通道一致（未新增 IPC）
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **231/231**

---

### A.61 Phase 8.2：AI 字幕翻译（DeepSeek）（2026-11-09）

- **纯逻辑层**：`shared/translate.ts` —— 按 30 行切批（保留原始行号）、严格 JSON 数组提示词、解析容错（Markdown 代码块 / 前后说明文字 / 数量不符补空）、`isTranslationComplete` 校验、译文缓存键（语言 + 文本 FNV-1a 哈希）。
- **主进程**：`electron/ai/translator.ts`
  - API Key 用 `safeStorage`（Windows DPAPI）加密写入 electron-store，**只在主进程使用**，渲染进程仅能拿到「是否已配置 + 尾号」；
  - 调用 `https://api.deepseek.com/chat/completions`（`deepseek-chat`，temperature 0.2，60s 超时）；
  - 网络失败重试 2 次；401 / 402 / 429 直接返回可读错误（Key 无效 / 余额不足 / 频率限制）；
  - 译文按批缓存（上限 400 条，超出清空），重复字幕不再计费；整段命中缓存时零请求。
- **IPC**：新增 `ai:translate`、`ai:setApiKey`、`ai:keyStatus`、`ai:testApiKey`，通道数 52 → 56，三层同步。
- **设置页**：「字幕翻译」新增 AI 翻译区块：状态（已配置 + 尾号）/ 保存 / 测试连接 / 清除，附 Key 存储说明。
- **播放页**：歌词工具条新增「译」按钮 —— 首次点击翻译整段字幕，之后切换显示 / 隐藏；译文以比原文小 2px 的次要样式显示在当前行下方，原文仍是主视觉；切歌或重新加载字幕时自动丢弃旧译文；失败信息显示在歌词区下方。
- **测试**：`translate.test.ts` 11 项（切批、解析、空行规则、完整性、缓存键、提示词）。

### 本批次验证（2026-11-09 · Phase 8.2）

- `npm run check:ipc` ✅ **56** 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **242/242**
- 需要真实 Key 才能端到端验证翻译请求（设置页「测试连接」可直接验证）

---

### A.62 Phase 3 收尾：asmr.one 标签浏览（2026-11-09）

- **端点**：`GET /api/works?tag=<名称>&page=N` 公开可访问（无需 token；抽样 `tag=耳舐め` 返回 62978 件）。
- **客户端**：`asmrone.getWorksByTag()` 走统一端点 fallback；IPC 新增 `api:asmrOneByTag`（57 通道）。
- **前端聚合**：`src/lib/tags.ts` 的 `topTags()` 从当前列表统计「标签出现在多少部作品里」（每部作品内去重），按次数降序 → 名称升序，取前 18 个；为空时不渲染。
- **交互**：在线发现顶部「🏷️ 标签」行，点击即按该标签浏览（标题变为 `# 标签`），支持翻页与继续下钻；输入搜索词或切换热门 / 最新会自动退出标签浏览；已选标签显示为高亮 chip，点击 ✕ 返回原列表。
- **测试**：`tags.test.ts` 4 项（计数排序、作品内去重、limit / 空输入、同次数稳定排序）。

### 本批次验证（2026-11-09 · 标签浏览）

- 端点抽样：`/works?tag=耳舐め&page=1` → 200，`pagination.totalCount=62978`
- `npm run check:ipc` ✅ **57** 个通道一致
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **246/246**

---

### A.63 Phase 3 收尾：作品详情「相似作品」（2026-11-09）

- **背景**：asmr.one 没有公开的「相关作品 / 评论列表」端点（`/work/{id}/rels`、`/work/{id}/comments` 均 404；`/works/{id}/reviews` 需登录且未验证），因此相似作品改用已确认可用的公开标签端点实现。
- **实现**：`WorkDetailPage` 新增 `SimilarWorks` —— 取当前作品前 2 个标签，并行请求 `/works?tag=`，按作品 id 去重（排除自身），最多 8 部；点击卡片直接在该页切换到对应作品详情（复用 `loadWorkDetails`）。
- **降级**：作品没有标签、请求失败或结果为空时整块不渲染，不占位、不报错。
- **性能**：以「标签签名」作为 effect 依赖，详情接口回填导致数组引用变化时不会重复请求。

### 本批次验证（2026-11-09 · 相似作品）

- `npm run check:ipc` ✅ 57 个通道一致（复用 `api:asmrOneByTag`，未新增通道）
- `npm run typecheck` ✅、`npm run build` ✅
- `npm test` **246/246**

---

### A.64 复盘：来源切换清理标签浏览态（2026-11-09）

- **问题**：在 asmr.one 标签浏览状态下切到 DLsite 再切回，`activeTag` 仍保留，标题会显示 `# 标签` 但列表已是 DLsite / 普通列表，状态与界面不一致。
- **修复**：`discoverStore.setSource()` 一并清空 `activeTag`，与关闭详情页同一处理。
- **回归**：`typecheck` ✅、`check:ipc` 57 ✅、`test` 246/246 ✅、`build` ✅。

### A.65 接入 jp-asmr 音源（第三来源，2026-11-09）

**背景**：此前 PLAN 记录「jp-asmr 站点不可达」，实际真实域名是 `japaneseasmr.com`；数据不由站点直出，而是原项目自建后端 `earaasmr.com` 提供。

**数据层**

- `GET /api/jp-asmr/search?q=&limit=&offset=&sort=release` → `{ items[], total, limit, offset, sort }`；条目含 `workId / rj / title / circle / cvs / tagDetails / releaseDate / mainCoverUrl / pageUrl`。
- `GET /api/jp-asmr/tracks?rj=RJxxxxxx` → `{ rj, workId, pageUrl, trackTree[], fetchedAt, lastError }`；`trackTree` 节点 schema 与 asmr.one 完全一致（folder / audio 递归）。
- 编号沿用 RJ 号（没有 UN/UND），映射为 `AsmrOneWorkDetails`：`id=workId`、`source_id=rj`，详情页可直接复用。
- `shared/jpasmr.ts`：`parseJpAsmrChapterUrl`、`jpAsmrItemToWork`、`jpAsmrPageOffset` 纯函数 + 8 条 vitest。
- `electron/api-clients/jpasmr.ts`：搜索 60s 缓存、曲目 10min 缓存；`lastError` 非空且树为空时抛错；后端地址可用 `EARA_JPASMR_API` 覆盖。

**音源与播放**

- 一部作品只有一条共享 m3u8（如 `https://v.weeab0o.xyz/RJxxxx.m3u8`，实测 800+ 个 ~10s 分片），每个曲目的 `streamUrl` 带 `#eara-chapter=startMs,endMs`（最后一章 endMs 为空）。
- `AudioEngine` 检测 `.m3u8` → 动态加载 `hls.js/light` 挂到 `onlineAudio`；`startPosition` 定位章节起点，`timeupdate` 上报章节内相对时间，到 `endMs` 时模拟 ended 自动切下一首；进度保存 / seek / 时长全部换算为章节相对值。
- 用 light 构建而非完整版：完整版 `hls.mjs`（1.5MB）经 esbuild 转换时会走临时文件，在本机触发 `remove ... Access is denied`（杀软占用）；light（0.96MB）低于该阈值，构建稳定，且 TS/AAC 播放功能足够。

**防盗链 / CORS**

- `v.weeab0o.xyz`（m3u8 / ts）、`pic.weeabo0.xyz`（封面）无 Referer 返回 403；m3u8 响应无 ACAO，渲染进程 hls.js 跨源 XHR 会被 CORS 拦。
- 主进程 `session.webRequest` 仅对白名单 host 注入 `Referer: https://japaneseasmr.com/` 与 `Access-Control-Allow-Origin: *`；渲染层与封面 `<img>` 不需要改动。

**UI**

- `DiscoverSource` 新增 `jpasmr`；来源切换按钮 + 搜索 / 最新列表复用 `works` / `pagination` / `page`；关键词按整串提交（后端自行匹配）。
- 作品详情复用 `WorkDetailPage` + `buildOnlineTracks`；jp-asmr 不支持 asmr.one 的 review 写入，评价提交已禁用，相似作品（走 asmr.one 标签端点）也不展示；「原页」链接改到 `japaneseasmr.com/{workId}/`。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 254/254 ✅（新增 8）、`build` ✅（hls.light 独立 chunk 375KB）。

### A.66 修复 jp-asmr 播放被 CSP 拦截（2026-11-10）

**现象**：jp-asmr 曲目点击播放后提示「播放失败：格式不支持，或文件已被移动/删除」，容易误判成音源是 m4a、播放器不认。

**格式核实**（实测，非推测）

- 曲目节点 `type=audio`，`title` 形如 `01_第1章….m4a`，`.m4a` 只是**原始文件名**，同时以 `&file=` 出现在 streamUrl 片段里，仅用于下载命名。
- 真实音源是 **HLS**：`https://v.weeab0o.xyz/RJxxxxx.m3u8` 为 `#EXT-X-PLAYLIST-TYPE:VOD` 媒体播放列表，`#EXTINF≈10s`，分片为 `.ts`；下载首片校验首字节 `47 40 11 10`，`0x47` 即 MPEG-TS 同步字节，音频为 TS 内的 AAC。
- 结论：不需要新增 m4a 解码，hls.js 的 TS/AAC 链路已覆盖。

**根因**：`index.html` 的 CSP 里 `connect-src 'self' ws://localhost:* ws://127.0.0.1:*` 没有放行 `https:`。`media-src` 有 `https:` 只能让 `<audio>` 直连，而 hls.js 是通过 `fetch/XHR` 拉 m3u8 与分片的，请求在 CSP 层就被拦掉 → 播放列表拿不到 → MediaSource 无数据 → 元素报 `MEDIA_ERR_SRC_NOT_SUPPORTED`（code 4）→ 映射成「格式不支持」。

**修复**

- `connect-src` 增加 `https:`（与 `img-src` / `media-src` 已放行的 `https:` 保持一致）。
- 新增 `worker-src 'self' blob:`：hls.js 的解析 worker 由 blob URL 创建，缺省会回退到不含 `blob:` 的 `script-src`。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 254/254 ✅。

### A.67 支持播放 asmr.one 的视频附赠品（2026-11-10）

**问题**：作品目录树里的 `type=video` 附赠品（mp4）点不动或点了没反应，只能像灰色文件一样显示。

**根因**

1. 视频节点在 asmr.one 上常常**只有 `mediaDownloadUrl`，没有 `mediaStreamUrl/streamUrl`**。目录行与「可预览列表」原先都用 `getStreamUrl()` 判断，导致这些节点被判成不可点击（`opacity-60`），进不了预览弹窗。
2. 预览弹窗只按 `type === 'video'` 分支渲染，节点没有 `type`（只有 `bonus.mp4` 这类文件名）时一片空白。
3. 纯视频作品没有任何音频，`pickDefaultExpandedFolders()` 只挑「有音频的目录」，结果一进来所有目录都是折叠的。

**改动**（`src/pages/WorkDetailPage.tsx`）

- 新增 `getPreviewUrl()`：`mediaStreamUrl/streamUrl/mediaUrl/url` → 退到 `mediaDownloadUrl`。目录行可点击判定、`flattenPreviewable`、预览弹窗统一改用它。
- 新增 `previewKindOf()`：先看 `type`，缺失时按后缀兜底（`mp4/m4v/webm` → video，图片/文本同理），支持 `pdf/zip` 等返回 null。
- 预览弹窗：图片/视频/文本全部按 `previewKind` 分发；`<video>` 增加 `playsInline`、`preload="metadata"`、`key={url}`（上一张/下一张切换时强制重载）；未知类型显示「此文件暂不支持在线预览」而不是空白。
- `flattenPreviewable` 只收集可预览类型，上一张/下一张不会停在 zip/pdf 上。
- `pickDefaultExpandedFolders`：无音频作品退化为按可预览文件数量选主目录；`BONUS_DIR_PATTERN` 补充 `動画 / 映像 / movie / video / mp4 / webm / m4v`，视频目录按附赠品保持折叠。
- 目录概览新增 `🎬 n 个视频` 计数。

**格式说明**：视频走 `<video>` 直连（`media-src https:` 已放行），不接 Web Audio，因此不需要 CORS 头；容器仅限 Chromium 能解码的 mp4 / m4v / webm，mkv/avi 等仍会在无预览能力时显示提示。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 261/261 ✅（新增 7）、`build` ✅。

### A.68 统计页配色修复 + 社团 / 声优 / 标签排行（2026-11-10）

**现象**：热力图格子与「每日收听时长」柱子看不见。

**根因**：主题色全部是 CSS 变量（`--primary: #d0bcff`），而 Tailwind v3 只有在颜色被声明为 `rgb(var(--x) / <alpha-value>)` 时才会生成 `bg-primary/20` 这类「颜色 + 透明度」规则。当前 `tailwind.config.cjs` 里是 `primary: 'var(--primary)'`，所以 `bg-primary/20 /40 /60 /70 /80`、`border-outline-variant/30`、`text-on-surface-variant/70` 等类**在产物 CSS 里根本不存在**（已用 `dist/assets/*.css` 反查确认），格子背景退回透明 → 看不见。

**修复（统计页）**：改用「不透明背景色 + 元素 opacity」，`bg-primary opacity-25/40/60/80`、`bg-on-surface opacity-10`（无数据格）、柱子 `bg-primary opacity-75 hover:opacity-100`。这些是 Tailwind 核心工具类，两个主题下都有确定对比度。

**多维排行**：新增「多维排行」卡片，可切换 社团 / 声优 / 标签，按累计收听时长降序展示前 8（附播放次数与相对占比条）。

- `HistoryEntry` 新增 `circle` / `tags`；`Track` 新增 `tags`；`record()` 写入；`buildOnlineTracks` 把作品标签带进曲目。
- 声优从 `artist` 拆分（`,` `、` `/`），并排除 `artist === circle` 的条目——没有声优的作品，`artist` 存的是社团名，不能重复计入声优榜。
- 旧记录没有社团 / 标签：`historyStore.backfillWorkMeta()` 在进入统计页时按 `workId` 调 `api:asmrOneGetWork` 补齐（单次上限 30 条、只跑一次、失败静默）。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 266/266 ✅（新增 5）、`build` ✅（已确认新类进入产物）。

**遗留**：全局还有约 60 处 `颜色/透明度` 写法（`border-outline-variant/30`、`text-on-surface-variant/70` 等）同样不生效，属于同一根因。彻底修法是把 `tailwind.config.cjs` 的颜色改为 `rgb(var(--x-rgb) / <alpha-value>)` 并在 `index.css` 补 RGB 变量；影响面大，留作单独任务。

### A.69 统计排行取数修正：社团走专辑名、本地作品回填标签（2026-11-10）

**问题**：A.68 之后「社团」榜仍然为空，本地库作品也完全没有标签数据。

**原因**

1. 下载入库时主进程把**社团名写在 `album`**（`applyWorkMetaToTracks`：`album = 社团名`，注释明确「album = 社团名」），`circle` 只是顺带补的一份。A.68 只读 `circle`，旧记录就全空了。
2. 在线条目的 `album` 是**作品标题**，不能直接当社团，必须区分来源。
3. 回填只处理 `kind === 'online' && workId`，本地库曲目只有 RJ 号（`sourceId`），被整条跳过。

**修复**

- 抽 `src/lib/circleName.ts`：`circleNameOf()` 统一「circle 优先，本地退到专辑名」的规则，并过滤占位值（空 / `未知专辑` / 等于作品名 / 形如 RJ 号）。播放页原来的同名私有函数删除，改为引用这份实现，两个页面不再各写一套。
- 统计页 `circleOf()`：本地条目走 `circleNameOf`，在线条目只看 `circle`（在线 album 是作品标题）。
- 声优榜排除 `artist === circle` 的条目，现在社团名可能来自 album，比较时也用解析后的社团名。
- `historyStore.backfillWorkMeta()` 支持本地条目：没有 `workId` 时先用 `sourceId`（RJ）调 `api:asmrOneSearch` 换出作品 id，再 `api:asmrOneGetWork` 取 `circle / tags / vas`；单次上限 15 条，本进程内用 `_backfillAttempted` 去重，失败静默。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 274/274 ✅（新增 8）、`build` ✅。

### A.70 修正「最常播放」的标题与封面（2026-11-10）

**现象**：统计页「最常播放」列表里作品名显示成社团名，封面一片空白。

**原因**

1. `titleOf()` 对本地条目返回 `album`，而本地条目的 `album` 正是**社团名**（下载入库约定），于是标题变成了社团。
2. 封面只读 `e.coverUrl`。本地条目没有在线封面（库内只有 `coverPath`），所以永远走空分支。

**修复**（`src/pages/StatsPage.tsx`）

- `titleOf()` 改为 `title → fileName → album` 依次取第一个非空值，不再把社团名当标题。
- 新增 `coverOf()`：在线条目用 `coverUrl`；本地条目按 `album + artist` 在 `libraryStore.albums` 里找专辑封面（专辑 `coverUrl` 由主进程 `encodeMediaUrl(coverPath)` 生成，可直接给 `<img>`）。
- 无封面时显示 🎧 / 💿 占位图标，而不是空白方块。
- 副标题在 `artist` 为空时回退到社团名（不再一律「未知艺术家」）。
- 顺手修掉该行的无效类 `hover:bg-surface-container-bright`（主题里没有该 token）→ `hover:bg-surface-container-high`。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 278/278 ✅（新增 4）、`build` ✅。

### A.71 「最常播放」改为按作品聚合时长（2026-11-10）

**问题**：最常播放里的已听时长明显偏小。

**原统计口径**

1. `AudioEngine.accumulateListening()` 用墙钟时间累加实际播放时长：`timeupdate` 触发时（约 250ms）把与上次 tick 的差值加进 `listenedPendingMs`，单次间隔超过 2.5s（休眠 / 挂起）直接丢弃。
2. 每 10 秒（以及暂停 / 播完 / 窗口隐藏）`savePositionNow()` 把待结算秒数交给 `historyStore.updatePosition()`，累加进条目的 `listenedSeconds`，同时按日期写 `dailyListened`（热力图用）。
3. 统计页 `secondsOf()` 优先读 `listenedSeconds`；旧记录没有该字段时用 `min(position, duration)` 估算。

**根因**：历史记录里**在线作品是作品维度**（key = `online:<workId>`），但**本地下载的作品是曲目维度**（key = `local:<trackId>`）。一部两小时、十几个音轨的作品会被拆成十几条记录，每条只累计自己那十几分钟，于是「最常播放」看起来时长严重偏小。

**修复**（`src/pages/StatsPage.tsx`）

- 新增 `workKeyOf()`：优先 RJ 号（`sourceId`）→ 在线 `workId` → 本地「标题 + 专辑」。
- 新增 `aggregateTopWorks()`：同一作品的多条历史合并 `seconds` 与 `plays` 后再排序取前 5；代表条目优先选带封面的那条，保证标题 / 封面 / 来源信息完整。
- 卡片改为渲染聚合结果（`w.seconds` / `w.plays`），排序仍以播放次数为主、时长为次。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 284/284 ✅（新增 6）、`build` ✅。

### A.72 统计页宽屏排版 + 冠军卡改声优（2026-11-10）

**需求**：概览第四张卡改为「声优」；窗口拉宽后热力图右侧大片留白，需要与每日时长并排；排行 / 最常播放同样并排。

**改动**（`src/pages/StatsPage.tsx`）

- 概览第四张卡：`🏆 最常播放` → `🎙️ 最常听声优`，取 `aggregateRanking(entries, 'va')[0]`，没有声优数据时显示 `—`；`stats` 里不再计算 favorite。
- 热力图 + 每日时长：外层 `grid grid-cols-1 lg:grid-cols-5 gap-4`，热力图 `lg:col-span-3`、每日 `lg:col-span-2`；两张卡 `flex flex-col`，图表区 `flex-1`（每日 `min-h-[160px]`），并排时高度对齐。
- 多维排行 + 最常播放：外层 `grid grid-cols-1 lg:grid-cols-2 gap-4`，窄屏仍上下堆叠。
- 断点选 `lg`（1024px）：侧栏占 240px 左右，内容区约 780px 时即可并排，热力图最小宽度（20 周 × 16px ≈ 320px）放得下。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 284/284 ✅、`build` ✅。

### A.73 DLsite 默认最新发售 + 记住上次播放（2026-11-11）

**DLsite 默认排序**：`discoverStore.dlsiteOrder` 初始值由 `trend`（人气）改为 `release_date`（最新发售），切到 DLsite 来源时首次搜索即按最新发售。

**记住上次播放的作品与位置**

- 新增 `lastPlayback` 快照（`electron-store`，key `lastPlayback`）：`{ track, position, updatedAt }`，存整条 `Track`（含标题 / 封面 / sourceId / 时长），在线与本地通用。
- 写入时机：切歌（`playTrack` / `playAt`，防抖 1.5s）、播放中每 15s（`onTimeUpdate` 节流）、暂停即时、`beforeunload` 兜底；`clearQueue()` 会删除快照。
- 启动恢复：`App` 在 `loadFromStorage()` 完成后调用 `playerStore.restoreLastPlayback()`，只回填播放条（`currentTrack / currentTime / duration`）并置 `isPlaying=false`，**不自动出声**。
- 恢复态用 `pendingRestore` 承载「曲目 + 位置」：首次 `play()` 走 `audioEngine.playTrack(track, position)` 带位置加载；此期间 `seek / seekForward / seekBackward` 只更新待恢复位置，不会操作尚未加载的 `<audio>`。
- 保护逻辑：本地曲目必须在当前库里（文件删除 / 移出扫描目录就不恢复）；上次听到结尾（`position >= duration - 2`）则从 0 开始；恢复时用户已开始播放则不覆盖。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 291/291 ✅（新增 7）、`build` ✅。

### A.74 DLsite 无关键字浏览（人气 / 最新 / 低价）（2026-11-11）

**问题**：DLsite 来源不输入关键字时列表永远为空。

**实测**（2026-11-11，`www.dlsite.com` 可直连）：

- `https://www.dlsite.com/maniax/fsr/=/language/jp/work_type/SOU/order%5B0%5D/trend/per_page/30/page/1`（去掉 keyword 段）返回 200、30 条作品，结构与搜索结果页一致（`data-list_item_product_id` / `work_name` / `work_price_base`），现有 `parseDlsiteSearchHtml` 可直接解析。
- 三种排序均有效：`trend`（人气）、`release_date`（新着）、`price`（低价优先，实测前排为 0 円無料作品）。

**改动**

- `shared/dlsiteParse.ts` 新增 `buildDlsiteSearchUrl()`：关键字为空时省略 `/keyword/xxx` 段；非法页码回退 1；未知排序回退 `trend`。
- `electron/api-clients/dlsite.ts`：`searchWorks()` 不再在空关键字时直接返回空数组，改用上面的 URL 构造器。
- `discoverStore`：
  - `setSource('dlsite')` 无论有无关键字都加载列表；
  - `setDlsiteOrder()` 在浏览模式（无关键字）下也会重新加载；
  - `_searchDlsiteNow()` / `loadPage()` 去掉空关键字早退，浏览模式可翻页。
- `DiscoverPage`：排序条在 DLsite 无关键字时也显示（`hasKeyword || isDlsite`）；标题带当前排序（`🛒 DLsite · 最新发售`）；来源说明与空态文案同步更新。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 295/295 ✅（新增 4）、`build` ✅。

### A.75 DLsite 免费作品显示「無料」（2026-11-11）

**问题**：A.74 的低价榜里免费作品没有价格显示——解析用的 `toNumber()` 把 0 当作「无效值」，与销量 / 评价数共用同一规则。

**实测**：免费作品的节点是 `<span class="work_price_base">0</span>`（不是「無料」文本），所以只要允许 0 即可。

**改动**

- `shared/dlsiteParse.ts`：新增 `toPrice()`，`0` 合法、无节点才返回 `undefined`；`price` 字段注释改为「0 = 免费」。
- `DiscoverPage` 的 DLsite 卡片：`price === 0` 显示「無料」，其余显示 `¥价格`；`undefined` 不显示。
- 销量 / 评价数继续沿用 `toNumber()`（0 视为无有效值），行为不变。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 296/296 ✅（新增 1）、`build` ✅。

### A.76 主题色支持透明度（修复半透明类全局不生效｜2026-11-11）

**问题（A.68 遗留）**：`bg-primary/20`、`border-outline-variant/30`、`text-on-surface-variant/70` 等约 60 处写法全部不生效，产物 CSS 里没有对应规则。

**根因**：Tailwind v3 只有在颜色声明为 `rgb(var(--x) / <alpha-value>)` 时才会生成透明度变体；原先配置是 `primary: 'var(--primary)'`（纯 hex 变量），透明度后缀被直接忽略、类不生成。

**修复**

- `tailwind.config.cjs`：所有主题色改为 `rgb(var(--<name>-rgb) / <alpha-value>)`，覆盖 surface / primary / secondary / tertiary / error / on-surface / outline 全部分支。
- `src/index.css`：两套主题（dark / light）为每个颜色补 `--<name>-rgb: R G B` 三通道变量；**保留原 hex 变量**，因为 `.m3-surface`、滚动条、`select option` 等自定义 CSS 仍直接使用 `var(--x)`。
- `StatsPage` 热力图 / 每日柱状图从「不透明底色 + element opacity」改回标准写法（`bg-primary/25`、`bg-primary/75`），与全站一致。
- 验证：构建产物中出现 `bg-primary/25`、`bg-primary/75`、`border-outline-variant/30`、`divide-outline-variant/30`、`hover:bg-surface-container/60`，CSS 体积 40.8 KB。

**影响**：全站半透明边框 / 背景 / 次级文字恢复真实层级，观感会与修复前不同（此前是退化成默认色或完全透明）。

**回归**：`typecheck` ✅、`test` 303/303 ✅、`build` ✅。

### A.77 收听历史超限归档 + 恢复时刷新在线直链（2026-11-11）

**1. 历史明细超限不再丢统计**

- `MAX_ENTRIES` 500 → 1000。
- 新增 `historyArchive`（electron-store）：`{ daily: Record<'YYYY-MM-DD', 秒> }`；被裁掉的最旧条目在丢弃前把 `dailyListened`（旧记录按 `playedAt` + 进度估算）累加进归档。
- `historyStore.archivedDaily` 暴露给渲染层；`clear()` 同时清空归档。
- 统计页：`buildDailyTotals()` 把归档与现存明细按天相加，热力图 / 每日时长 / 累计时长 / 活跃天数都包含归档；排行与最常播放仍基于现存明细（脚注已更新）。
- 时长换算（`secondsOf` / `forEachListenedDay` / `startOfDay` / `DAY_MS`）抽到 `src/lib/listenStats.ts`，页面与 store 共用，避免两套口径。

**2. 恢复上次播放时刷新在线直链**

- 快照里的在线地址可能过期。`restoreLastPlayback()` 回填播放条后，在后台按来源重新解析：
  - jp-asmr：`path` 带 `#eara-chapter` → `api:jpasmrTracks`（按 RJ）；
  - asmr.one：有 `sourceWorkId` → `api:asmrOneGetTracks`（按作品 id）。
- 匹配曲目：先按文件名（同时比对节点的 `fileName` 与 `title`，因为 jp-asmr 节点只有 title），再按标题。
- 命中则替换 `currentTrack` / `playlist` / `pendingRestore` 里的地址；失败或用户已开始播放则不覆盖，保留旧地址兜底。

**回归**：`typecheck` ✅、`check:ipc` 59 ✅、`test` 303/303 ✅（新增 7）、`build` ✅。

### A.78 Phase 9 打包发布（2026-11-11）

**产物**

- `release/ASMRrPlayer-Setup-0.1.0.exe`（NSIS 安装包，可选安装目录 / 桌面 + 开始菜单快捷方式）
- `release/ASMRrPlayer-Portable-0.1.0.exe`（便携版，单文件自解压）
- `release/win-unpacked/`（免安装目录，调试用）

**配置（`package.json` → `build`）**

- `appId: com.asmrrplayer.pc`、`productName: ASMRrPlayer`、`asar: true`、`compression: maximum`、`directories.output: release`。
- `files` 白名单：`dist/**/*`、`dist-electron/**/*`、`build/tray.png`、`package.json`（`node_modules` 仍会被 electron-builder 自动带入，主进程依赖已 bundle，暂不裁剪以保证运行稳定）。
- `win.target`：`nsis` + `portable`，均 x64；`win.icon: build/icon.ico`。
- `nsis`：非一键安装、按用户安装、允许改目录、保留 AppData。
- 新增脚本：`icon`（生成图标）、`pack`（`--dir` 免安装目录）、`dist`（安装包 + 便携版）。

**图标**

- 新增 `scripts/make-icon.mjs`：零依赖生成 256×256「唱片」图标。手写 PNG chunk（zlib deflate + CRC32）后按 ICO 规范把 PNG 内嵌进 `build/icon.ico`（Vista+ 支持 PNG 压缩的 ICO 条目），避免引入 sharp / png-to-ico 等原生依赖。
- `build/tray.png`（32×32 ARGB）沿用原文件，随 `files` 打进 asar，托盘用 `app.getAppPath()` 定位。

**打包命令（本机离线可用）**

```powershell
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
npx electron-builder --win "--c.electronDist=node_modules/electron/dist"
```

`--c.electronDist` 复用 `node_modules/electron/dist`，绕开 electron-builder 自行下载 Electron 32.3.3 失败的问题；PowerShell 下该参数必须整体加引号，否则会被当成 `-c` 的取值。

**验证**

- asar 内容校验：`\dist\index.html`、`\dist-electron\main.mjs`、`\dist-electron\preload.js`、`\build\tray.png`、`\package.json` 均在包内（`@electron/asar` listPackage）。
- 启动校验：`win-unpacked\ASMRrPlayer.exe` 能拉起主进程 + 渲染进程，控制台输出「已加载 0 首音轨」，页面从 `app.asar/dist/index.html` 正常加载。
- 本机工具沙箱会给 GUI 子进程套上只读限制（`EPERM: mkdir %APPDATA%\...`，未打包的 `electron.exe` 同样如此），因此启动校验用 `ASMRRPLAYER_USER_DATA_DIR` 指向工作区目录完成；真实桌面会话下的托盘 / 安装流程仍需人工点一次确认。
- 单实例锁失败时的提示已覆盖「锁文件无法创建」场景（日志会区分并提示结束残留 `electron.exe`）。

**收尾**

- `.gitignore` 增加 `release/`（安装包体积大且可重建）与 `.asmrrplayer-test-data/`（本地打包调试用 userData）。
- 未做：自动更新（electron-updater + GitHub Releases）、代码签名、封面取色主题。

### A.79 封面联动主题 + 自动更新骨架 + 发布材料（2026-11-11）

**1. 封面联动主题（Milestone 9.1 收尾）**

- 新增 `src/lib/coverColor.ts`：
  - `pickAccent(pixels, dark)`：24×24 采样 → 每通道 16 级分桶 → 按「像素数 × 饱和度² × 中间调权重」打分取最高桶；
    再按主题夹取（深色主题 L 0.72–0.86 / 亮色主题 L 0.32–0.52，饱和度同时限幅），保证强调色不会发黑或发白。
  - 灰度封面（饱和度 < 0.06）直接返回 `null`，保留主题默认色 —— 否则纯黑白封面会被硬造出一个红色调。
  - `accentCssVars()` 只覆盖 `--primary` / `--primary-rgb` / `--on-primary` / `--on-primary-rgb`，surface 与文字色仍由主题决定；
    `on-primary` 按 WCAG 相对亮度选深字或白字。
  - 取色链路：先 `fetch(url)`（`local-media:` 已开 `corsEnabled`，同源直连可用），失败再走主进程 `api:fetchUrl` 代理绕开 CORS
    （DLsite / asmr.one / jp-asmr 的封面 CDN 都没有 CORS 头）。结果按「主题 + URL」缓存 120 条。
- 新增 `src/hooks/useCoverTheme.ts`：跟随 `currentTrack` 的封面（本地曲目用库内专辑封面兜底）与主题切换重新取色；
  切歌过快时用 `alive` 标记丢弃过期结果，避免旧封面颜色盖住新封面。
- `AppSettings.coverThemeEnabled`（默认 `true`），设置 → 外观可关闭。
- 顺带修掉外观页的三处「假控件」：主题模式按钮原来写的是组件内部 `useState`（不切换主题）、封面联动开关是本地 state（不落盘）、
  强调色色板点击无任何效果（已删除）。

**2. 自动更新骨架（Milestone 9.2 收尾）**

- 依赖：`electron-updater@^6`；`vite.main.config.ts` 把它列为 external（CJS 包 + 运行时读取 `app-update.yml`，打包进 bundle 反而容易出问题）。
- 主进程新增 `electron/updater.ts`：
  - `initUpdater()` 绑定 `checking-for-update` / `update-available` / `download-progress` / `update-downloaded` / `update-not-available` / `error`，
    启动 20 秒后静默检查一次（避开首屏与库扫描）；开发模式直接返回 `unsupported`。
  - `checkForUpdates(manual)` 手动检查（设置页），`installUpdate()` 调用 `quitAndInstall`；日志只保留 warn / error。
  - 用 `createRequire` 加载（ESM 主进程里对 CJS 包做 named import 依赖 cjs-module-lexer，require 更稳）。
- IPC 契约新增 2 通道（59 → 61）：`app:checkUpdate` / `app:installUpdate`；新增事件 `update:status`。
- 渲染进程 `src/stores/updateStore.ts`：订阅状态、`check()` / `install()` / `dismiss()`，并用 `updateSummary()` 统一文案。
- UI：`App.tsx` 顶部提示条（有新版 / 下载中 / 下载完成 → 「重启并安装」），设置 → 关于页显示当前状态与「检查更新」按钮。
- `package.json` → `build.publish` 增加 GitHub 源占位（`owner: REPLACE_ME_GITHUB_OWNER`），需换成真实仓库后才会生成可用的 `app-update.yml`。

**3. 发布材料**

- 新增 `README.md`（功能 / 安装 / 开发 / 打包 / 自动更新配置 / 已知限制）与 `CHANGELOG.md`（0.1.0 首版汇总）。

**回归**：`typecheck` ✅、`check:ipc` 61 ✅、`test` 311/311 ✅（新增 8）、`build` ✅。

### A.80 自动更新接入私有仓库（2026-11-11）

**背景**：仓库 `lurww/ASMRrPlayer` 为私有仓库，GitHub 对匿名请求返回 404，`electron-updater` 读不到 Release 的 `latest.yml`，更新检查必然失败。

**做法**

- `package.json`：`build.publish.owner` 填成 `lurww`，并加 `private: true`（生成带私有标记的 `app-update.yml`）；版本升到 `0.1.1`。
- `electron/updater.ts`：新增 Token 存储（`update.githubTokenEnc`，`safeStorage` 加密，密码学不可用时降级明文），优先级 `ASMRRPLAYER_GH_TOKEN` / `GH_TOKEN` 环境变量 > 加密落盘。
  每次检查前若有 Token 则 `autoUpdater.setFeedURL({ provider: 'github', owner, repo, private: true, token })` 覆盖配置，清除 Token 后立即回落到 `app-update.yml`，无需重启。
- IPC 契约 61 → 63：`app:setUpdateToken`（保存 / 清除）、`app:updateTokenStatus`（只回尾号）。渲染进程永远拿不到 Token 本体。
- 设置 → 关于页新增 GitHub Token 输入框与状态徽标；保存后自动触发一次检查。
- `error` 事件里识别 404 / `latest.yml` 缺失，文案补充「私有仓库需填写 GitHub Token」。

**验证**

- Release `v0.1.1` 已发布（`ASMRrPlayer-Setup-0.1.1.exe`、`.blockmap`、`latest.yml`、便携版）；带 token 可通过 API 资产地址下载 `latest.yml`，内容 `version: 0.1.1` 与安装包 sha512 一致。
- 用 electron-updater 跑了一次真实检查（临时探针 app，版本写 0.1.0 + `setFeedURL(private+token)`）：日志 `Found version 0.1.1` → 触发 `update-available`，说明 token / feed / latest.yml 链路可用。
- 注意：受限终端里 Electron 需要 `--user-data-dir` 指向可写目录才能完成 Chromium 初始化，排查时勿误判成应用问题。

**回归**：`typecheck` ✅、`check:ipc` 63 ✅、`test` 316/316 ✅、`build` ✅、`electron-builder` 打包 ✅（产出 `app-update.yml` 含 `private: true`）。

### A.81 「AsmrOne 详情页」改为应用内跳转（2026-11-12）

**问题**：正在播放页左侧的「AsmrOne 详情页」按钮，本地曲目只有 RJ 号、没有 asmr.one 的数值 `workId`，旧逻辑直接 `shell.openExternal('https://www.asmr.one/work/<RJ>')` 把用户甩到浏览器。

**改动**

- 新增 `discoverStore.findWorkByRj(rj)`：用 `formatRjCode()` 规范编号 → 调 asmr.one 搜索 → 优先取 `source_id` 完全匹配的结果；只做查找，不改详情状态（打开时机由调用方决定）。
- `NowPlayingPage`：
  - 有 `sourceWorkId` → `asmrOne.getWork` 拿详情；失败或没有 id 时退回按 RJ 搜索；
  - 成功后切回 `source: 'asmrone'`、关闭正在播放页、`navigate:discover`，再直接 `loadWorkDetails()`；
  - 失败不再静默：留在当前页并在按钮下方显示原因；按钮在请求期间显示「打开中…」。
- 按钮文案去掉 `↗`（不再跳外部浏览器），标题改为「在应用内打开 RJxxxx 的作品详情」。

**第一次点击只到列表页的根因（已修）**

`App.tsx` 在 `activeSection` 变化时无条件 `closeWorkDetails()`。原实现靠 `setTimeout(0)` 抢在副作用之后写详情，
但 `useEffect` 是 paint 之后的被动副作用，可能晚于该宏任务，于是详情刚写入就被清空 —— 表现为第一次点击停在发现首页，
第二次（section 已不再变化）才进详情。`HistoryPage` 的「打开在线作品」是同一套写法，有同样的问题。

修复：`App.tsx` 改为只在**离开**「发现」时清详情（`activeSection !== 'discover'`），
两处调用方删掉 `setTimeout` 时序 hack，直接打开详情。

**回归**：`typecheck` ✅、`check:ipc` 63 ✅、`test` 321/321 ✅（新增 5）、`build` ✅。

### A.82 关于 / 升级面板响应式 + 更新错误文案收敛（2026-11-12）

**1. 关于页不跟随窗口**

- 设置 → 关于的根容器原来是 `space-y-8 max-w-lg`（固定 512px），宽窗口下右侧大片留白、窄窗口下 Token 行容易挤。
- 改为 `w-full space-y-6`，与其他 tab 一致撑满内容区；「自动更新」「GitHub Token」两行加 `flex-wrap`，窗口变窄时自动换行而不是溢出。

**2. 更新提示直接暴露错误代码**

- 原因是 `electron-updater` 的 `err.message` 被原样塞进 `UpdateStatus.message`，界面上出现 `HttpError: 404 …` / `ENOTFOUND` 这类内容。
- 新增 `shared/updateErrors.ts`：`classifyUpdateError()` 把原始错误归为 invalid / notfound / network / checksum / disk / unknown，
  `describeUpdateError(raw, hasToken)` 输出一句可操作的中文（没配 Token 时优先提示去配置）。
- 主进程：`error` 事件与 `checkForUpdates()` 的 catch 都只把原始错误写到 console，界面收到的是上面这句话。
- 渲染进程：`updateSummary()` 文案精简为「发现新版本 x」「正在下载 x（42%）」「新版本 x 已就绪」「已是最新版本」；
  对任何外部传入的长错误兜底截断到 60 字符；IPC 层异常同样走 `describeUpdateError`。
- 设置页错误状态用 `text-error` 显示；顶部提示条仍只在 available / downloading / downloaded 时出现。

**回归**：`typecheck` ✅、`check:ipc` 63 ✅、`test` 331/331 ✅（新增 10）、`build` ✅。

### A.83 发布 v0.1.2（2026-11-12）

- 版本号 `0.1.1 → 0.1.2`（`package.json` / `package-lock.json`），CHANGELOG 补 0.1.2 条目。
- 打包：`npx electron-builder --win --publish never "--c.electronDist=node_modules/electron/dist"`，产出
  `ASMRrPlayer-Setup-0.1.2.exe`（84.4 MB）、`ASMRrPlayer-Portable-0.1.2.exe`（84.2 MB）、`latest.yml`、`.blockmap`。
- Release `v0.1.2` 已建并上传上述 4 个资产；远端 `latest.yml` 为 `version: 0.1.2`，`sha512` 与本地一致。
- 实测：用版本 `0.1.1` 的临时探针 + Token 走 electron-updater，日志 `Found version 0.1.2` → `update-available`；
  打包产物启动正常（主进程 + 渲染进程 + asar 内页面加载）。
- 已知：受限终端下托盘图标 `Shell_NotifyIcon` 会失败（环境限制，真实桌面会话正常）。

### A.84 本地库体验：标记已听 + 进度条易用性 + 按需扫描（2026-11-15）

**1. 标记为已听**

- `libraryStore.markTrackListened(id)`：`playCount` 至少置 1、`playbackPosition` 记为曲目末尾、更新 `lastPlayedAt`；
  经 `library.updateTrack` 持久化并 `updateTrackLocal` 立即刷新列表 / 筛选；同时把 `historyStore` 里该曲目的进度同步到 100%。
- 音轨列表与专辑展开行新增对勾按钮；已听时为不可点的填充态，时长为 0 的曲目只改状态、不写非法位置。

**2. 进度条拖拽**

- 可点击 / 拖拽热区由 16px 提高到 24px，轨道悬停 2px、拖拽 2.5px，拖拽点悬停 14px、拖拽 16px。
- 改用 Pointer Events + `setPointerCapture`，鼠标移出进度条仍可继续拖动；拖动中只做视觉预览，松手才 `seek`，避免每次移动触发位置落盘。
- A/B 标记拖拽热区同步加宽；保留原有配色与明暗主题变量。

**3. 扫描触发改为按需**

- 删除本地库进入时（含侧栏重复点击）的自动 `refreshLibrary()` 及其 `nav:library` 事件。
- 新增 `addLibraryFolder()`：以主进程持久化的 `scanPaths` 为准，首次加入才 `scanFolder`；已加入（含大小写 / 分隔符 / 末尾斜杠差异）只同步路径，不重复扫描。
- 本地库「刷新」= 重扫全部已加入文件夹并清理磁盘缺失文件；设置 → 音乐库新增「重新扫描全部」，单目录「重新扫描」保留。
- 顺带修复 `scanFolder` 丢弃 `addScanPath` 返回值、导致新增后内存里扫描路径数量不更新的问题。

**回归**：`typecheck` ✅、`check:ipc` 63 ✅、`test` 351/351 ✅（新增 20）、`build` ✅。

### A.85 发布 v0.1.3（2026-11-15）

- 版本号 `0.1.2 → 0.1.3`（`package.json` / `package-lock.json`），CHANGELOG 补 0.1.3 条目。
- 打包：`npx electron-builder --win --publish never "--c.electronDist=node_modules/electron/dist"`，
  产出 `ASMRrPlayer-Setup-0.1.3.exe`、`ASMRrPlayer-Portable-0.1.3.exe`、`latest.yml`、`.blockmap` 并上传 Release `v0.1.3`。

### A.86 在线音频效果链 + 悬浮歌词修复 + 频谱布局（2026-11-15）

- **在线音频接入共享 Web Audio**：`ensureGraph()` 新增 `inputBus`，本地 / 在线两个 `MediaElementSource` 汇入同一条效果链；
  asmr.one 直链先经 `media:probeCors` 探测（按 host 缓存），无 ACAO 的音源改走未接图的 `onlineDirectAudio` 静默直出；jp-asmr MSE 同源直接接图。
  音量策略按元素区分：接图元素 `volume=1`、由 `masterGain` 控制；直出元素仍用自身音量。
- **悬浮歌词全局同步**：推送逻辑从播放页 `LyricsView` 抽到 App 级 `OverlayLyricsSync`，离开 / 关闭播放页不再停止滚动；
  主窗口 `backgroundThrottling: false`，最小化或遮挡时继续更新。
  同时抽出共享 `useLyrics` / `lyricOffset`，悬浮窗与播放页使用同一份字幕与偏移。
- **悬浮歌词字号**：悬浮窗顶部新增 A− / A+（12–32px），持久化 `overlay.fontSize`，与播放页字号独立。
- **频谱布局**：开启可视化后播放栏 `h-24 → h-48`，`VisualizerPanel` 从悬浮卡片改为播放栏顶部 96px 区块（含分隔线）。
- **IPC**：新增 `media:probeCors`，通道数 **63 → 64**。

**回归**：`typecheck` ✅、`check:ipc` 64 ✅、`test` 376/376 ✅（新增 21）、`build` ✅；浏览器实测频谱开启前后底栏 96px → 192px 且面板位于底栏内。

### A.87 发布 v0.1.4（2026-11-15）

- 版本号 `0.1.3 → 0.1.4`（`package.json` / `package-lock.json`），CHANGELOG 补 0.1.4 条目。
- 打包 `ASMRrPlayer-Setup-0.1.4.exe`、`ASMRrPlayer-Portable-0.1.4.exe`、`latest.yml`、`.blockmap`，上传 Release `v0.1.4`。

### A.88 「我的收听」在线记录续播（2026-11-15）

- **问题**：在线历史按作品维度只存一条（`online:<workId>`），点击记录只调用 `getWork` + `loadWorkDetails` 打开详情，从未真正播放。
- **修复**（`HistoryPage.handlePlayOnline`）：
  1. 拉取作品详情后进入「发现」详情页（保留原跳转），并 `await loadWorkDetails()` 拿到最新曲目树；
  2. 复用 `WorkDetailPage` 导出的 `buildOnlineTracks()` 重建整张作品的播放列表（streamUrl 为最新，避免使用过期直链）；
  3. 按 `fileName`（忽略大小写 / 首尾空格）或历史里的 stream URL 定位上次播放的曲目，把历史 `position` 写入 `playbackPosition` 后 `setPlaylist(list, idx)`，AudioEngine 自动从该位置续播，且上一首 / 下一首可在作品内切换；
  4. 兜底：作品接口失败（如 jp-asmr 记录）或曲目树中找不到文件时，用历史记录里的 URL 构造单曲 Track 续播。
- 新增 `src/lib/historyResume.ts`（`findResumeIndex` / `resumeTrackFromEntry`），并抽离为纯函数便于测试。
- **测试**：新增 `historyResume.test.ts` 6 例（文件名匹配 / URL 回退 / 找不到 / 空列表 / 无 URL / 续播位置）。

**回归**：`typecheck` ✅、`check:ipc` 64 ✅、`test` 382/382 ✅（新增 6）、`build` ✅。

### A.89 数据安全与交互补强（2026-11-15）

按「功能审视」清单落地第一批高优先级项：

- **数据备份 / 恢复**：新增 `app:exportBackup` / `app:importBackup`；导出前 `flushTracks()`，导入前把当前 `eara-data.json` 另存为 `.bak`，校验 JSON 后原子替换（重启生效）。启动时检测数据文件损坏：另存 `.corrupt-<ts>` 并尝试用 `.bak` 恢复。
- **扫描取消**：`library-scanner` 支持 `AbortSignal`（遍历目录 / 批次边界检查）；新增 `library:cancelScan`，主进程取消后保留已完成结果并照常发 `scan:complete`；设置页扫描进度旁新增「取消」。
- **在线效果提示**：`AudioEngine` 在在线直出（无 CORS）时回调 `onEffectsUnavailable`，`playerStore` 按 host 会话去重后在播放条提示一次。
- **批量标记已听**：`libraryStore.markTracksListened(ids)`，专辑行新增「全部已听」。
- **悬浮窗位置校正**：启动时若保存的 bounds 与任一显示器工作区交集不足 120×80，则回落到主屏底部居中，避免换显示器后窗口跑到屏外。
- **历史加入队列**：在线历史条目新增「+」按钮，用 `resumeTrackFromEntry()` 构造曲目后 `addToQueue()`，不打断当前播放。
- **CORS 探测持久化**：`media.corsHosts`（electron-store）按 host 缓存探测结果，重启后直接复用。
- **进度条键盘**：←/→ 5s、Shift 30s、Home/End；补充 `ProgressBar` 用例。
- **Token 来源**：`updateTokenStatus()` 增加 `source`（env / store / none），关于页展示「本机存储 / 环境变量」。
- IPC 通道 **64 → 67**（`app:exportBackup`、`app:importBackup`、`library:cancelScan`）。

**仍未做（后续）**：存储拆分 / SQLite、目录监听、下载断点续传、jp-asmr 内置代理、`main.ts` 拆分、Playwright E2E、悬浮窗开关记忆与透明度 / 字体族。

**回归**：`typecheck` ✅、`check:ipc` 67 ✅、`test` 386/386 ✅（新增 4）、`build` ✅。

### A.90 存储拆分 + SQLite 曲库迁移（2026-11-15）

**动机**：所有数据（曲库 / 设置 / 历史 / 缓存 / 凭据）都在单个 `eara-data.json` 里（本项目实测已 20MB+）。播放位置每 10s 上报一次、每次 seek 再报一次，即使有 60s 节流，每次落盘都要 `JSON.stringify` 整个曲库并原子重写文件；改一个音量开关同样要重写全库。

**方案**（`electron/storage/`）：

| 文件 | 内容 |
|---|---|
| `data/library.db` | 曲库 `tracks`（一行一轨，`data` 列存原始 JSON）+ `meta`（`scanPaths` / `downloads`） |
| `data/settings.json` | `settings` / `theme` / `windowState` / `overlay.*` / `player.lyricFontSize` / `player.lyricOffsets` / `asmrOne.endpoint` |
| `data/state.json` | `playHistory` / `historyArchive` / `playlists` / `favoriteAlbums` / `lastPlayback` / `player.*`（切片、AB 循环） |
| `data/cache.json` | `myReviews*` / `asmrOne.review*` / `ai.translations` / `media.corsHosts` |
| `data/secure.json` | `asmrOne.authEnc` / `ai.deepseekKeyEnc` / `update.githubTokenEnc`（值仍由 safeStorage 加密） |

- **SQLite 选型**：`node-sqlite3-wasm`（纯 WASM + 文件 VFS）。`better-sqlite3` 需要针对 Electron ABI 编译，本机无 VS Build Tools，prebuild 又依赖 github.com（DNS 被污染），因此选零原生依赖方案；打包只需 `asarUnpack`，`vite.main.config.ts` 里保持 external（`createRequire` 加载）。
- **写入策略**：`markTracksDirty()`（扫描 / 刷新 / 删除路径 → `replaceTracks` 全量重写）与 `markTracksDirtyByIds()`（播放位置 / 收藏 / 元数据补齐 → `upsertTracks` 只写命中行）分离；单条更新仍走 60s 节流，退出前 `flushTracks()` + `kv.flushSync()` + `db.close()`。
- **JSON 写入**：`JsonFile` 惰性加载 + 400ms 合并 + `tmp → rename` 原子替换；损坏文件改名为 `.corrupt-<ts>` 并以空数据继续。
- **迁移**：启动时若存在旧 `eara-data.json`，`migrateLegacyStore()` 把曲库写入 SQLite、其余键按路由写入 4 个 JSON，成功后把旧文件改名 `eara-data.json.migrated-<ts>`（保留回退）。已是新库时不会覆盖现有数据。
- **备份**：`backup.ts` 把整个 `data` 目录打包成 `{ format: "asmrrplayer-backup", files: { 相对路径: { encoding, data } } }`（`.db` 用 base64）；导入前先把当前目录复制为 `data.bak-<ts>`，关库 → 写文件 → 重新开库并刷新内存曲库。旧格式（整个 store 文件）备份仍可导入（`overwrite` 迁移）。
- **其它**：移除 `electron-store` 依赖（其 v12 还要求 Node ≥ 22）；`vitest` 增加 `electron/**/__tests__`（node 环境）。

**实测**（5000 首）：全量重写 81ms、整库加载 10ms、DB 约 1MB；单条 upsert 约 3ms（每 60s 一次）。

**回归**：`typecheck` ✅、`check:ipc` 67 ✅、`test` 435/435 ✅（新增 49）、`build` ✅。

### A.91 目录监听 + 下载断点续传（2026-11-16）

**目录监听**（`electron/library-watch.ts`）

- 用 `fs.watch(root, { recursive: true })` 监听每个扫描路径（Windows 原生 ReadDirectoryChangesW，无新增依赖）；`sync(roots)` 做差量增删。
- 事件只负责上报，主进程合并 **1.5s** 内的连续变化后处理，避免拷贝大目录时频繁扫描。
- 只扫描受影响的目录（事件文件的父目录），一批变更**只落盘一次、只广播一次** `scan:complete`；扫描期间到达的事件会在扫描结束后补一次。
- 同时清理这些目录下已从磁盘删除的曲目（`scanAndMergeFolder` 本身只做新增 / 更新），并刷新 `local-media` 白名单。
- 忽略隐藏文件与 `.part` / `.tmp` / `.crdownload`；新增设置 `watchLibrary`（默认开启，设置 → 音乐库可关，写盘后立即重挂监听）。
- 扫描路径增删、备份导入、下载完成后都会重新同步监听；退出时关闭全部 watcher。

**下载断点续传**（`electron/download-resume.ts` + `electron/downloader.ts`）

- `.part` 不再在失败 / 取消 / 中断时删除，重试时按已有大小发 `Range: bytes=<n>-`。
- 决策矩阵：`206` 且区间起点与 `.part` 一致 → 追加；`206` 但起点不一致 → 丢弃 `.part` 重新请求；`200`（服务器忽略 Range）→ 截断重写；`416` 且 `Content-Range: bytes */总大小` 等于 `.part` 大小 → 视为已下完直接改名收尾，否则丢弃重下。
- 进度以已有字节为基数；启动时恢复的任务会带上 `.part` 已下载大小，并提示「点击重试可继续」。
- 一个字都没写成功时才清理 `.part`；`clearCompleted()` 会顺带删除未完成任务对应的 `.part`。

**测试**：新增 `download-resume.test.ts`（12 例：区间解析 / 206 / 200 / mismatch / 416 / 未知总大小）与 `library-watch.test.ts`（12 例：忽略规则 / 差量同步 / 不存在路径 / 真实 fs.watch 事件），`settingsStore.test.ts` 增加 `watchLibrary` 默认值断言。

**回归**：`typecheck` ✅、`check:ipc` 67 ✅、`test` 460/460 ✅（新增 25）、`build` ✅。

### A.92 下载暂停 / 继续 / 取消（2026-11-17）

**状态机**（`shared/downloadControls.ts`，主进程与渲染进程共用同一套判断）

| 操作 | 允许状态 | 行为 |
|---|---|---|
| 暂停 | `queued` / `downloading` | 移出队列；中止当前请求；保留 `.part`，状态置 `paused` |
| 继续 | `paused` / `error` / `cancelled` | 重新入队，按 `.part` 大小续传（与失败重试共用逻辑） |
| 取消 | `queued` / `downloading` / `paused` | 中止请求并**丢弃已下载部分**，状态置 `cancelled` |

- `DownloadState` 新增 `paused`；`IPC` 新增 `download:pause` / `download:resume`，通道 **67 → 69**。
- 暂停 / 取消都先改状态再 `abort()`，`runDownload` 的 catch 依据状态区分：`paused` 保留 `.part`，`cancelled` 在流关闭后删除 `.part`（避免 Windows 上删除仍被写入的文件）。
- 应用重启后：`downloading` / `queued` 的任务标记为中断（可重试续传）；用户主动暂停的任务保持 `paused`，`.part` 大小回填进进度。
- 下载页：进行中行显示「暂停」+「取消」；暂停行显示「▶ 继续」+「取消」，进度条冻结为琥珀色；失败 / 取消行仍为「↻ 重试」。

**测试**：新增 `downloadControls.test.ts` 3 例（暂停 / 继续 / 取消的可用状态）。

**回归**：`typecheck` ✅、`check:ipc` 69 ✅、`test` 463/463 ✅（新增 3）、`build` ✅。

### A.93 「我的收听」已收听 / 未收听筛选（2026-11-30）

- 「我的收听」按专辑 / 作品聚合，因此筛选按**分组**判断：组内全部条目都听完才算「已收听」，否则算「未收听」。
- 判定口径与页面进度显示统一：`duration > 0 && position / duration >= 0.98`，抽到 `src/lib/historyListened.ts`（`isHistoryEntryListened` / `isHistoryGroupListened` / `matchesListenFilter`），列表行与筛选共用，避免两处阈值不一致。
- 交互：来源筛选（全部 / 本地 / 在线）右侧新增「✓ 已收听」「◐ 未收听」两个可切换筛选，再次点击当前项取消；计数跟随来源筛选变化（选「本地」时统计本地专辑的已听 / 未听数量）。
- 空状态区分「还没有播放记录」与「没有符合当前筛选的记录」，后者提供「清除筛选」按钮。

**测试**：新增 `historyListened.test.ts` 7 例（阈值边界 / 时长未知 / 空分组 / 三种筛选）。

**回归**：`typecheck` ✅、`check:ipc` 69 ✅、`test` 470/470 ✅（新增 7）、`build` ✅。

### A.94 「我的收听」手动标记已听（2026-12-05）

- 专辑 / 作品行新增「✓ 标记已听」按钮：把该组里所有未听完的记录进度直接置为时长（100%），立即反映到「已收听 / 未收听」筛选与行内 `已听完 x/y`。
- 仅当组内存在「时长已知且未听完」的条目时显示；时长未知（duration = 0）的记录无法计算进度，跳过。
- 本地曲目额外调用 `libraryStore.markTracksListened(ids)` 写回本地库（playCount / playbackPosition / lastPlayedAt），保证本地库的「已听」与「我的收听」一致；在线记录只更新本地历史，不改远端进度。
- 纯函数 `markEntriesListened(entries, keys)` 放在 `src/lib/historyListened.ts`：返回新数组与是否变化，无变化时不触发写盘；`historyStore.markListened()` 复用它并走原有 3s 防抖持久化。

**测试**：`historyListened.test.ts` 增加 4 例（只改目标条目 / 不改原数组 / 跳过未知时长 / 已听完与未命中不产生变化），共 11 例。

**回归**：`typecheck` ✅、`check:ipc` 69 ✅、`test` 474/474 ✅（新增 4）、`build` ✅。

### A.95 「我的收听」取消已收听（2026-12-05）

- 已收听（组内全部条目都听完）的专辑 / 作品行新增「✕ 取消已听」：整组记录进度重置为 0，回到「未收听」筛选。
- 本地曲目同步 `libraryStore.unmarkTracksListened(ids)`：`playCount = 0`、`playbackPosition = 0`，本地库的「已听」筛选立即变回未听；在线记录只重置本地历史进度。
- 纯函数 `markEntriesUnlistened(entries, keys)` 与 `markEntriesListened` 对称：只处理「时长已知且进度 > 0」的条目，无变化时不写盘；`historyStore.markUnlistened()` 复用它。
- 按钮与「✓ 标记已听」互斥：未听完显示标记，全部听完显示取消，避免同一行出现两个状态操作。

**测试**：`historyListened.test.ts` 增加 4 例（重置目标 / 不改原数组 / 跳过未知时长与已归零 / 未命中返回原数组），共 15 例。

**回归**：`typecheck` ✅、`check:ipc` 69 ✅、`test` 478/478 ✅（新增 4）、`build` ✅。

### A.96 小功能补强第二批（2026-12-05）

按 2026-12-05 的功能审视清单落地四项：

**1. 本地库已听状态可切换（`LibraryPage`）**
- `MarkListenedButton` 由「已听即禁用」改为切换按钮：已听时点击走 `unmarkTrackListened`（`playCount = 0`、`playbackPosition = 0`，并同步历史进度）；未听时仍标记为已听。
- 专辑行在已听时显示「取消已听」，与「全部已听」互斥。

**2. 「我的收听」搜索 / 排序 / 撤销（`HistoryPage`）**
- 搜索：匹配分组标题 / 艺术家，以及组内任一条目的作品名、文件名、专辑。
- 排序：最近播放（默认）/ 播放次数 / 完成度（低到高）/ 标题；来源与收听筛选的计数改为跟随搜索结果。
- 撤销：标记 / 取消已听后保存历史数组与本地曲目状态快照，底部提示 6 秒内可「撤销」；撤销同时恢复 `historyStore` 与本地库 patch，避免两边状态不一致。
- `historyStore` 新增 `restore(entries)`（直接恢复快照并走原有 3s 防抖持久化）。

**3. 下载：全部暂停 / 继续 + 单条删除**
- 新增 `download:remove`（通道 69 → 70）：进行中的任务先取消（清理 `.part`），已完成 / 失败 / 取消只删记录，磁盘文件不动；`clearCompleted` 的 `.part` 清理逻辑不变。
- 下载页「下载中」标题右侧新增「全部暂停 / 全部继续」（逐条调用已有 pause / resume，不新增批量 IPC）；历史记录行新增「删除记录」按钮，带确认。

**4. 切片记录重命名 + 搜索**
- `playSegments.ts` 新增纯函数 `renameSegment(list, id, name)`（空名无效、名字未变返回原数组）；`playerStore.renameSegmentByKey()` 同步内存 + 持久化，当前曲目时一并更新 `segments`。
- 切片页新增搜索框（曲目 / 切片名），每条切片新增 ✎ 内联重命名（Enter 保存 / Esc 取消 / blur 保存）。

**测试**：`playSegments.test.ts` 增加 4 例重命名；其余为 UI 行为。

**回归**：`typecheck` ✅、`check:ipc` 70 ✅、`test` 482/482 ✅（新增 4）、`build` ✅。

### A.97 「我的收藏」默认想听 + 加载慢 / 报错修复（2026-12-05）

**现象**：发现 → 我的收藏默认停在「我的评价」，进入时会把全部收藏逐页拉完（最多 200 页、并发 8），大账号首屏很慢；同时 `/review` 请求始终携带 `order=updated_at&sort=desc`，部分端点对该参数返回 HTTP 500，表现为加载失败或数据不完整。

**根因**
1. 默认 tab 为「我的评价」，且该 tab 需要按 `userRating` 客户端过滤 → 必须全量分页，代价最大。
2. 进度 tab 同样沿用「全量拉取 + 本地排序」模型，切换每个状态都要翻完全部页。
3. `getMyWorks()` 把 `order` / `sort` 写死进查询串；main 进程又默认补 `order=updated_at`，无法做到「只带 filter + page」。
4. 并行 8 个分页请求容易触发站点限流；任一分页失败被 `.catch(() => null)` 吞掉，导致列表缺页但不报错。

**修复**
- 默认 `tab = 'progress'`、`progressFilter = 'marked'`（想听）；tab 顺序调整为「我的进度 | 我的评价」。
- 进度 tab 改为**服务端分页**：一次只请求当前页，分页/总数直接使用 `pagination`；加入 60s 内存页缓存（切 tab / 返回上一页秒开）与请求序号丢弃过期响应；筛选取消「全部」态，五个状态始终有一个选中，避免总数与页数不一致。
- 排序只作用于当前页（页面上有提示）；「我的评价」因为需要按 `userRating` 过滤，仍保留全量拉取，但仅在显式切到该 tab 时执行，并发降到 4、上限 100 页。
- `asmrone.getMyWorks()` 的 `order` / `sort` 改为可选，未传时不拼接；main 进程不再补默认值，`/review` 请求回到只带 `filter + page`（与 A.27 的实测结论一致）。
- 刷新 / 详情页写回评价后的失效通知都会清空页缓存并按当前视图重拉；错误且有旧数据时只显示一条提示，不遮住列表。

**验证**：`typecheck` ✅、`check:ipc` 70 ✅、`test` 482/482 ✅、`build` ✅。

### A.98 详情返回后恢复上次浏览位置（2026-12-05）

**现象**：在「发现」列表里翻到第 N 页点进作品详情，返回上一级后列表从第一页 / 第一屏重新开始，需要重新翻页找回刚才的位置。

**根因**
1. 详情页由 `DiscoverPage` 条件渲染（`activeWork` 存在时整页替换为 `WorkDetailPage`），列表滚动容器被卸载，滚动位置随之丢失；`works / page / pagination` 虽在 `discoverStore` 里保留，但视觉上回到顶部。
2. 「我的收藏」的 tab / 状态筛选 / 页码 / 排序都是 `FavouritesPanel` 内部 state，面板卸载后全部复位，返回时重新从第 1 页请求。

**修复**
- `DiscoverPage`：为通用列表滚动容器记录 `scrollTop`，返回时在容器重新挂载后用双 `requestAnimationFrame` 恢复。
- `FavouritesPanel`：新增模块级视图快照 `savedView`（tab / 进度筛选 / 排序 / 页码 / 滚动位置），组件状态从快照初始化并持续同步；滚动容器移入面板内部，等当前页数据渲染完成后再恢复 `scrollTop`（避免骨架高度不足被夹到 0）；用户主动切 tab / 筛选 / 排序 / 翻页时清空旧滚动位置并回到顶部。

**验证**：`typecheck` ✅、`check:ipc` 70 ✅、`test` 482/482 ✅、`build` ✅。
