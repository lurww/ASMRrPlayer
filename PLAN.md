# ASMRrPlayer 开发路线图

> Electron + React + TypeScript 桌面版 ASMR 播放器，移植自 Android 项目 `eValDoll/EaraAsmrPlayer`
> 本文档为唯一开发基线，所有阶段按序推进

---

## 总览

| Phase | 名称 | 状态 | 预估 |
|-------|------|------|------|
| Phase 0 | 项目骨架 | ✅ 已完成 | 3 天 |
| Phase 1 | 音频引擎 + 本地库扫描 | ✅ 已完成 | 5 天 |
| Phase 2 | UI 还原 + 搜索筛选 | ✅ 已完成 | 4 天 |
| Phase 3 | 在线内容发现 + 下载管理 | 🟡 进行中（asmr.one + DLsite + jp-asmr 搜索 / 详情 / 在线播放已通；评论 / 推荐待做） | 10 天 |
| Phase 3.5 | 稳定性与技术债（新增） | ✅ 已完成（Batch 1–5，见 `docs/PATCH-PLAN.md`） | — |
| Phase 4 | 歌词字幕系统 | ✅ 已完成（解析 / 内嵌 ID3 歌词 / 字号 / 悬浮窗） | 6 天 |
| Phase 5 | 音频效果 + 频谱可视化 | ✅ 已完成（5.1 AudioContext / 5.2 均衡器 · 混响 · 环绕 · 增益平衡 / 5.3 频谱波形） | 7 天 |
| Phase 6 | 高级播放功能 | ✅ 已完成（播放列表 / 队列 / A-B / 切片 / 收藏 / 快捷键 / 跳转时间 / 边界拖拽） | 5 天 |
| Phase 7 | 收听统计 + 睡眠定时器 | ✅ 已完成（统计 / 睡眠定时器 / 托盘 / 媒体键 / 通知 / 定时关机） | 5 天 |
| Phase 8 | AI 字幕 + AI 翻译（可选） | 🟡 翻译已完成；字幕需 onnxruntime-node + 模型（未做） | 10 天 |
| Phase 9 | 打磨 + 打包发布 | 🟡 打包 + 自动更新完成；代码签名 / 引导未做 | 5 天 |

**总预估：约 60 个工作日**

---

## Phase 0 · 项目骨架 ✅

**状态**：已完成（commit `f68ee2e`）

### 交付清单

| 项目 | 说明 |
|------|------|
| 技术栈 | Electron 32 + React 18 + Vite 5 + TypeScript + Tailwind 3 + Zustand |
| 构建链 | `vite.main.config.ts`（ESM main.mjs）+ `vite.config.ts`（CJS preload.js + renderer） |
| 数据模型 | `shared/types.ts` — Track / Album / Settings / Playlist |
| IPC 契约 | 三层同步：`shared/ipc.ts` → `electron/main.ts` → `preload.js` |
| 持久化 | SQLite（`node-sqlite3-wasm`，曲库）+ 按域拆分的 JSON（设置 / 状态 / 缓存 / 凭据） |
| 页面骨架 | Sidebar / TopBar / BottomPlayer / 6 个 Page |

### 踩过的坑（归档）

| 坑 | 根因 | 解法 |
|----|------|------|
| preload 不加载 | `"type":"module"` + vite-plugin-electron 输出 ESM preload 与 sandbox 冲突 | preload 改用原生 CJS (.js)，main 用 ESM (.mjs) |
| main 被 Electron 拒绝 | vite-plugin-electron 输出格式与 package.json "main" 不匹配 | 独立 `vite.main.config.ts` 显式配置 ESM |
| 自定义协议 404 | Electron 强制 URL host 小写化，base64 大小写敏感 | 换 hex 编码（只有 0-9 a-f） |

---

## Phase 1 · 音频引擎 + 本地库 ✅

**状态**：已完成（commit `f68ee2e`）

### 交付清单

| 功能 | 说明 |
|------|------|
| 自定义协议 | `local-media:{hex编码}` → Electron 主进程 fs.readFileSync → 返回文件 buffer + 正确 MIME + Range 支持 |
| 目录扫描 | 递归 walkDir + music-metadata parseFile + 隐藏文件跳过 + 空文件/损坏文件跳过 |
| 封面缓存 | SHA1(path) hash 命名 → `%APPDATA%/asmrrplayer/covers/` |
| AudioEngine | HTML5 Audio 单例 + 事件绑定 + `loadedmetadata` 等待 + 错误处理 |
| 位置记忆 | 每 10s 自动保存 + pause/unload 立即保存 + 重开自动恢复 |
| playerStore | 播放列表 / 随机 / 循环(off/all/one) / 倍速(0.5-2x) / 音量 |
| libraryStore | 扫描进度事件 + 从主进程拉取带 coverUrl 的完整 Album 数据 |
| LibraryPage | 列表式专辑视图（封面+title+album+artist）+ 点击展开曲目 + 点击 ▶ 播放 |
| BottomPlayer | 绑定真实 store 数据 + 专辑封面显示（从 libraryStore.albums 匹配 coverUrl） |

### 构建验证

```
✅ vite build          — renderer 191 KB + preload 1.8 KB
✅ vite.main.config.ts — main.mjs 492 KB + 16 parser chunks
✅ tsc                 — 零错误（renderer + electron）
```

---

## Phase 2 · UI 还原 + 搜索筛选 ✅

**状态**：已完成

已落地：TopBar 全局搜索（`libraryStore.searchQuery`）、本地库专辑 / 曲目视图切换、按标题 / 艺术家 / 最近排序、**本地库「未听 / 已听」标记与筛选（默认未听；文件播完才算已听，专辑需全部播完）**、设置页分类布局（播放 / 扫描 / 在线账号）、Material 3 样式变量。

遗留（不阻塞）：字母索引快速跳转、侧边筛选面板（时长 / 格式）。

### Goal

按原始项目截图精确还原 UI，补齐搜索/筛选/排序交互。

### Milestone 2.1 — 组件样式还原（2 天）

| 任务 | 参考 | 产出 |
|------|------|------|
| Sidebar 图标 + 间距 + 激活态 | `screenshots/本地库-平板适配.png` | Material 3 导航栏规范 |
| TopBar 搜索框 + 主题切换 + 设置入口 | `screenshots/播放主页.png` | 搜索可聚焦、主题切换占位 |
| BottomPlayer 封面 + 进度条 + 控制区 | `screenshots/播放主页-手机横屏适配.png` | 进度条 hover 拖拽、音量条优化 |
| LibraryPage 专辑列表视觉精修 | `screenshots/本地库-平板适配.png` | 行高 88px、封面圆角 8px、展开动画 |
| 空状态 + 扫描状态视觉优化 | — | 骨架屏、扫描动画 |

### Milestone 2.2 — 搜索筛选（1 天）

| 任务 | 产出 |
|------|------|
| 全局搜索框（标题/艺术家/专辑） | TopBar 搜索 → IPC `library:searchTracks` |
| 筛选器（来源、时长、格式） | LibraryPage 侧边筛选面板 |
| 多字段排序（标题/艺术家/时长/添加时间） | 点击表头切换 |
| 字母索引快速跳转（专辑视图） | A-Z 侧边栏 |

### Milestone 2.3 — 设置页 + 主题（1 天）

| 任务 | 产出 |
|------|------|
| 设置页分类布局 | 播放/外观/扫描/下载/高级 |
| 深浅主题切换 | Tailwind dark mode + CSS 变量切换 |
| 播放设置（默认倍速/自动播放下一首/位置记忆开关） | 写入 electron-store settings |
| 扫描设置（默认扫描目录、是否自动扫描新文件） | 同 settings |

### 风险

| 风险 | 应对 |
|------|------|
| Material 3 在 Tailwind 里还原度不够 | 引入 `@material/material-color-utilities` 生成动态色板 |
| 原始项目用了 Compose 的高级动画 | 用 CSS transition + Framer Motion 替代 |

---

## Phase 3 · 在线内容发现 + 下载管理 🟡

**状态**：进行中 —— asmr.one 单来源已跑通（发现 / 详情 / 在线播放 / 账号收藏 / 播放历史 / 下载），DLsite 搜索 + 应用内作品页已接入；jp-asmr（真实域名 japaneseasmr.com）搜索 / 作品详情 / HLS 在线播放已接入（2026-11-09）；asmr.one 评论 / 标签树 / 猜你喜欢待做

### Goal

实现 DLsite / asmr.one / jp-asmr 三大来源的在线发现 + 后台下载。

### Milestone 3.0 — 已交付（asmr.one 单来源 + 播放体系）

| 模块 | 实现 | 关键文件 |
|------|------|----------|
| 网络层 | 统一走 Electron `net.fetch`（继承系统代理/DNS），不用 Node 原生 fetch | `electron/main.ts` |
| 端点 | 4 个镜像（main / asmr-100 / 200 / 300），域名后缀必须 `.com`；设置页可切换 | `electron/api-clients/asmrone.ts` |
| 鉴权 | `POST /api/auth/me`（form-data）登录、登出、登录态查询、token 持久化到 electron-store | 同上 + `SettingsPage` |
| 搜索 | `POST /search`（keyword / order / page），关键字 debounce 搜索；多关键词（空格 / 逗号分隔）支持「与 / 或」，多个 RJ 号按并集展示 | `discoverStore` + `DiscoverPage` + `src/lib/multiSearch.ts` |
| 分类浏览 | 热门 `/recommender/popular`、最新（`order=release`） | `DiscoverPage` |
| 作品详情 | `GET /api/works/{id}`，曲目树（文件夹 + 音频节点）、封面、元数据 | `WorkDetailPage` |
| 在线播放 | `mediaStreamUrl` 直链 + 主进程 CORS 代理（`api:fetchUrl`）绕开渲染进程跨域 | `WorkDetailPage` + `main.ts` |
| 文件预览 | 图片 / 视频 / 文本 / 字幕弹窗预览 + 前后切换 | `WorkDetailPage` |
| 账号收藏 | `GET/PUT /review`：我的评价（rating>0）、我的进度（listened / listening）、标记时间线（time 轴）；支持改评分 / 评论 / 进度 | `FavouritesPanel`（内嵌于「在线发现」） |
| 播放历史 | 本地 + 在线统一记录，按专辑聚合折叠展开，主行显示作品标题、展开显示文件名，含进度 / 播放次数 / 时间 | `historyStore` + `HistoryPage` |
| 位置记忆 | 3 秒自动保存，同步主进程持久化 + 渲染进程内存（`updateTrackLocal`），结束后库内归零、历史标记已听完 | `AudioEngine` |
| 下载 | 主进程下载引擎 + 队列持久化 + DownloadPage 进度 UI | `electron/downloader.ts` + `DownloadPage` |

**踩坑归档**

| 坑 | 根因 | 解法 |
|----|------|------|
| `Error processing argument at index 1, conversion failure from undefined` | `preload.js` 的 IPC 常量表漏了新增 channel，`IPC.API_ASMRONE_MY_WORKS` 为 `undefined`，`ipcRenderer.invoke(undefined, ...)` 触发 native 参数转换失败 | preload 常量表必须与 `shared/ipc.ts` 逐项对齐 |
| 收藏接口探测失败 | 误以为存在独立收藏/点赞 API | asmr.one 全部「我的」数据都来自 `GET /review`，仅支持 `filter=listened / listening` |
| 每次播放都从固定旧位置开始 | 位置只写主进程，渲染进程内存中的 `track.playbackPosition` 从不更新 | `libraryStore.updateTrackLocal` 同步内存 |
| 同一专辑多文件在历史里重复成多条 | 历史按文件记录且列表平铺 | 按专辑聚合成折叠行，展开才列文件 |

### Milestone 3.1 — API 可行性验证（1 天）⚠️ 关键前置

| 任务 | 产出 | 状态 |
|------|------|------|
| 用 curl/浏览器 DevTools 抓取 asmr.one 搜索 API 实际端点 + 返回格式 | `docs/asmrone-api.md` | ✅ 已探测（结论并入本文档 3.0，未单独建 docs） |
| 抓取 DLsite 搜索 + 作品详情页面结构（需要逆向 HTML 解析） | `shared/dlsiteParse.ts` 注释 + 本文档 | ✅ 搜索页已抽样验证（30/30） |
| 验证 jp-asmr 接口（真实域名 `japaneseasmr.com`） | `shared/jpasmr.ts` 注释 | ✅ 已探测：列表 / 曲目树经自建后端 `earaasmr.com` 提供；音源为每部作品一条共享 m3u8，按 `#eara-chapter` 裁剪（编号用 RJ 号，非 UN/UND） |

**风险**：这些 API 可能没有官方文档，可能需要逆向分析或使用第三方封装库。asmr.one 可能有 Cloudflare 防护。

### Milestone 3.2 — API 客户端（3 天）

| 任务 | 产出 | 状态 |
|------|------|------|
| `electron/api-clients/asmrone.ts` — 搜索 / 详情 / 评论 | IPC: `api:asmrOneSearch`, `api:asmrOneGetWork` | ✅ 搜索 / 详情 / 曲目 / 热门 / 最新 / 收藏评价进度 |
| `electron/api-clients/dlsite.ts` — 搜索 / 详情（HTML 解析） | IPC: `api:dlsiteSearch`, `api:dlsiteGetWork` | ✅ 搜索（ASMR 分类 / 30 条 / 3 种排序）+ 单作品信息 + 应用内 WebContentsView 详情 |
| `electron/api-clients/jpasmr.ts` — 搜索 / 曲目树 | IPC: `api:jpasmrSearch`, `api:jpasmrTracks` | ✅ 关键字 / 最新列表 / 按 RJ 号取曲目树，60s 搜索缓存 + 10min 曲目缓存 |
| 请求统一封装：超时、重试、错误处理、请求队列 | `electron/api-clients/_http.ts` | ✅ 已抽离（`shared/httpRetry.ts` + `_http.ts`；asmr.one / DLsite 已接入） |
| 前端封装 hook：`useDiscoverApi()` | 统一数据格式 → Album | ⬜ 暂用 `discoverStore` 直连 IPC |

### Milestone 3.3 — DiscoverPage 真实数据（2 天）

| 任务 | 产出 | 状态 |
|------|------|------|
| 在线作品搜索（关键字 + 多关键词 + 来源筛选） | 搜索结果网格（封面 + 标题 + 艺术家） | ✅ 关键字、多关键词 / 与或 / 多 RJ 号、来源筛选（asmr.one / DLsite） |
| 分类浏览（最新 / 热门 / 标签） | 侧边分类树 | ✅ 最新、热门 / ✅ 标签浏览（当前列表聚合高频标签 → `/works?tag=`，可翻页） |
| 作品详情页（曲目列表 + 封面 + 元数据 + 评论） | 点击专辑进入详情 | ✅ 曲目 / 封面 / 元数据 / 文件预览 / 在线播放 ⬜ 评论 |
| "猜你喜欢"推荐（asmr.one 推荐 API） | 顶部横向滚动条 | ✅ 热门：登录后个性化推荐 / 未登录公开下载榜（`/works?order=dl_count`） |
| 相似作品推荐（专辑详情内） | 底部推荐 | ✅ 基于作品前 2 个标签走公开 `/works?tag=`，去重后展示 8 部（A.63） |

### Milestone 3.4 — 后台下载管理器（4 天）

| 任务 | 产出 | 状态 |
|------|------|------|
| 下载引擎（主进程）— 多线程 + 进度回调 + 暂停/恢复/取消 | `electron/downloader.ts` | ✅ 队列 / 进度回调 / 取消 / 状态（暂停为状态标记，无断点续传） |
| 下载队列持久化 | electron-store `downloads[]` | ✅ |
| DownloadPage UI — 下载列表 + 进度条 + 状态过滤 | 与 playerStore 联动 | ✅ |
| 下载完成自动导入本地库 | 复用 library-scanner.ts 增量扫描 | ✅ 下载后按 RJ 目录增量入库 + 元数据 / 封面回填 |
| 错误恢复（网络中断后重试） | IPC: `download:retry` | ✅ 下载器内置重试 + 失败任务重试入口 |

### 下一阶段优先级（2026-11-08 更新）

> 已交付：~~播放列表持久化 + CRUD~~ ✅（6.2）、~~睡眠定时器（主进程计时 + 自定义时间）~~ ✅（7.2）、~~播放队列 / 专辑级队列 / 正在播放临时列表~~ ✅（6.2 延伸）、~~A-B 循环 / 切片标记 / 边界拖拽~~ ✅（6.1）、~~收藏（单曲 / 专辑 + 筛选）~~ ✅（6.2）、~~快捷键 / 跳转时间~~ ✅（6.3）、~~托盘 / 媒体键 / 通知~~ ✅（7.3）。

1. **Phase 5**：AudioContext 架构改造 → 均衡器 / 混响 / 虚拟环绕 → 频谱可视化（工作量最大，需先做 5.1）。
2. **Phase 3 收尾**：~~DLsite 搜索 / 详情~~ ✅、~~来源筛选~~ ✅、~~jp-asmr 搜索 / 详情 / 在线播放~~ ✅（2026-11-09）；剩余 asmr.one 评论列表 / 标签分类树 / 猜你喜欢（低优先）。
3. **Phase 7 收尾**：~~定时关机~~ ✅、~~真实收听时长~~ ✅。
4. **Batch 5 工程化收尾**：调试日志收口、3.10 小问题清单、补测试、ADR 收尾。
5. **Phase 9**：打包发布与自动更新。

### 依赖

```
Phase 2（UI 框架就绪）→ Phase 3
Phase 3.1（API 验证）→ Phase 3.2/3.3/3.4（必须先知道 API 格式）
```

### 风险

| 风险 | 应对 |
|------|------|
| asmr.one Cloudflare 防护 | 主进程用 `node-fetch` + UA 伪装，必要时用 playwright 绕过 |
| DLsite HTML 结构变化 | 用 CSS selector + 容错解析，关键节点加多个 fallback |
| 下载的文件需要合并到已有专辑 | 复用 library-scanner 的增量扫描 + Track 去重逻辑 |

---

## Phase 3.5 · 稳定性与技术债 ✅（2026-10-30 ~ 10-31）

**状态**：Batch 1 / Batch 2 已完成。每一步的动机、方案与回归记录见 `docs/PATCH-PLAN.md`（附录 A.1–A.26）。

### 已交付

| 类别 | 内容 | 关键 commit |
|---|---|---|
| 安全 / 性能 | `local-media` 白名单 + 流式 Range、关闭 `nodeIntegration`、CSP 收紧、写盘 60s 节流、单实例锁（开发模式跳过） | `e7c729c` |
| 数据闭环 | playCount 递增、token 用 `safeStorage` 加密、评价同步（分页 `/review`，支持想听 / 在听 / 听完 / 重听 / 搁置） | `1e1adf1`、`86bdb88`、`4258b61` |
| 功能补齐 | 作品详情并行拉取、评分 / 进度 / 评论面板、统计页真实数据、播放错误提示 | `1e1adf1`、`acb64fc` |
| 工程化 | typecheck 纳入 build（含 `electron/`）、`noUnusedLocals`、配置目录不可写时顶部警告 | `e7c729c`、`8b30c48` |
| 体验修复 | 详情返回栏固定在布局层、发现页顶部工具栏固定、收藏评分可读性、在线播放信息与封面、播放条三列布局、正在播放独立页（含歌词） | `67cca5a`、`a76ddef`、`3b0d0ad`、`835b9f5`、`15abcd5`、`30434be` |
| 下载链路 | 详情页「下载全部 / 单曲 ⬇」、按 RJ 号分目录、在线页面按磁盘文件标记「已下载」、**已下载曲目优先本地播放**、**下载音频元数据回填（本地 ID3 → DLsite → asmr.one，专辑=社团、封面缓存）**、设置页下载目录（浏览 / 恢复默认）、默认目录兜底（`Music/ASMRrPlayer`）、`.part` 临时文件 + 并发 2 + 重试、完成后自动增量入库、IPC 契约校验进 `predev/prebuild` | 见 `docs/PATCH-PLAN.md` A.27 / A.28 / A.29 |
| 平台能力（2026-11-04） | 下载目录镜像 + 非音频下载 + 同名跳过、本地库主动刷新（含删除清理与补齐字段保留）、我的收藏面板（5 状态 + 全量排序 + 分页 + 分级缓存）、详情页评价精简与标签跳转搜索、字幕歌词系统（在线 + 本地 / LRC·VTT·SRT·ASS / 偏移 / 跟随 / 重试） | 见 `docs/PATCH-PLAN.md` A.34–A.40 |
| 体验收尾（2026-11-05 ~ 11-07） | 复盘修复 3 个 P1（本地 txt 不遮蔽在线字幕、播放页按 `currentTime` 订阅拆分、收藏刷新不阻塞翻页）、MicroDVD/ASS 纯文本兜底、Shift-JIS 字幕兼容、缓存键安全与索引清理、窗口尺寸与位置记忆、「我的收听」失效记录自动清理、曲目行按钮顺序统一 | 见 `docs/PATCH-PLAN.md` A.41–A.43 |
| 播放与搜索增强（2026-11-08） | 睡眠定时器（主进程计时 + 自定义时间）、播放列表 / 临时队列、A-B 循环与切片标记、切片记录页（持久化 + 曲目快照）、ID3/USLT 内嵌歌词、HTTP 重试 / settingsStore / 封面 MIME / 扫描增量、在线发现多关键词搜索（与 / 或、多个 RJ 号并集）、本地库未听 / 已听标记与筛选（默认未听）、收藏（单曲 / 专辑 + 筛选）、播放快捷键与跳转时间、切片边界拖拽、系统托盘 / 媒体键 / 通知 | 见 `docs/PATCH-PLAN.md` A.44–A.53 |
| 音频效果（2026-11-09） | Phase 5.1 AudioContext 效果链、5.2 均衡器 / 混响 / 环绕 / 增益平衡、5.3 频谱 / 波形可视化 | 见 `docs/PATCH-PLAN.md` A.54–A.55 |
| 在线发现收尾（2026-11-09） | DLsite 关键字搜索（ASMR 分类 / 3 种排序 / 页级缓存）、来源筛选（asmr.one / DLsite）、应用内 DLsite 作品页、共享 `DlsiteEmbed`、睡眠定时关机、未登录热门回退公开下载榜 | 见 `docs/PATCH-PLAN.md` A.57–A.58、A.60 |
| 工程化收口（2026-11-09） | `prev` 列表循环、`ErrorBoundary` 按页重置、版本号统一读 `app.getVersion()`、调试日志 `app.isPackaged` 收口、专辑稳定 id、`DownloadTask` 单一定义、`getWithAuth` 超时与重试 | 见 `docs/PATCH-PLAN.md` A.59 |
| AI 翻译（2026-11-09） | DeepSeek 字幕翻译（Key 加密仅主进程、按 30 行分批、解析容错、批级 + 整段缓存、401/402/429 可读错误）、播放页双语对照 | 见 `docs/PATCH-PLAN.md` A.61 |
| 标签浏览（2026-11-09） | 从当前列表聚合高频标签（作品内去重）→ `/works?tag=` 浏览，可翻页 / 下钻，搜索与切换模式自动退出 | 见 `docs/PATCH-PLAN.md` A.62 |
| 相似作品（2026-11-09） | 详情页底部按作品前 2 个标签取同标签作品，去重排除自身，最多 8 部，点击直接切换详情 | 见 `docs/PATCH-PLAN.md` A.63 |

### 仍未完成（按优先级）

1. **Phase 3 收尾（剩余）**：asmr.one 作品评论列表（公开端点未找到，需登录态 / 待探测）；~~标签分类树~~ ✅（A.62）；~~相似作品~~ ✅（A.63）；~~jp-asmr 搜索 / 详情 / 在线播放~~ ✅（A.65）。
2. ~~**Batch 5 工程化**：3.10 小问题清单、补测试、ADR 收尾~~ ✅（2026-11-09，A.59）。
3. **Phase 8（可选）**：~~AI 翻译~~ ✅（A.61，需用户填 DeepSeek API Key）；AI 字幕仍需本地模型 / onnxruntime-node，未做。
4. **Phase 9**：打包发布与自动更新。

---

## Phase 4 · 歌词字幕系统 ✅

**状态**：✅ 已完成（2026-11-08）—— 解析（LRC / VTT / SRT / ASS）、同步滚动、点击跳转、对轴偏移（已持久化）、跟随暂停、失败重试、歌词面板独立订阅、悬浮歌词窗、字号设置、ID3/USLT 内嵌歌词均已落地（`src/lib/lyrics.ts` + `shared/embeddedLyrics.ts` + `NowPlayingPage`）。

### Goal

支持 LRC/VTT/SRT/ASS 的同步歌词 + 悬浮覆盖层。

### Milestone 4.1 — 歌词解析 ✅

| 任务 | 产出 |
|------|------|
| `src/lib/lyrics.ts` — LRC 解析（`[mm:ss.xx]` + 歌词） | `LyricLine[]` ✅ |
| `src/lib/lyrics.ts` — VTT / SRT 解析（cue 时间轴、多行正文、标签清理） | 同上 ✅ |
| `src/lib/lyrics.ts` — ASS / SSA 解析（按 `Format:` 定位 Start / Text） | 同上 ✅ |
| 自动从音频同名字幕加载（含 `01.mp3.vtt` 这种保留音频扩展名的命名） | 主进程 `library:getLyrics` ✅ |
| 在线作品内嵌字幕（asmr.one tracks 树的 `text` 节点） | `buildSubtitleMap` → `Track.subtitle` ✅ |
| iTunes/ID3 内嵌歌词（USLT 帧）提取 | `shared/embeddedLyrics.ts` + `library:getLyrics` ✅（2026-11-08） |

### Milestone 4.2 — 同步滚动显示 ✅（含字号调节与强调效果）

| 任务 | 产出 |
|------|------|
| 歌词组件（当前行高亮 + 上下淡出 + 按距离淡化） | `NowPlayingPage` 歌词面板 ✅ |
| 播放时间 → 歌词行同步（`currentTime` 驱动，无需额外事件） | `activeIndex` ✅ |
| 字号调节（歌词工具条 `A− / A+`） | `player.lyricFontSize` 持久化 ✅ |
| 手动点击歌词跳转到对应时间 | 点击 → `seek(line.time + offset)` ✅ |
| 自动定位当前行 / 手动滚动暂停跟随 / 对轴偏移 / 失败重试 | `NowPlayingPage` ✅（2026-11-04） |
| 歌词面板独立订阅 `currentTime`（拆 `LyricsView`，避免整页重渲染） | `NowPlayingPage` ✅（2026-11-05） |
| 偏移持久化（`player.lyricOffsets`）、本地字幕 Shift-JIS 兼容 | ✅（2026-11-05） |

### Milestone 4.3 — 悬浮歌词覆盖层 ✅（透明置顶小窗，跟随主题）

| 任务 | 产出 |
|------|------|
| Electron `BrowserWindow` 透明置顶窗口 | 无边框、alwaysOnTop、transparent |
| 悬浮窗口与主窗口联动（歌词 / 播放状态 / 主题） | IPC: `overlay:*`；A.86 起由 App 级 `OverlayLyricsSync` 推送，离开播放页不中断 |
| 悬浮窗字号调节（A− / A+） | `overlay.fontSize` 持久化，与播放页歌词字号独立（A.86） |
| 拖拽 + 缩放 + 关闭 | overlay 窗口内实现；位置 / 尺寸持久化（`overlay.bounds`） |

### 依赖

```
Phase 1（AudioEngine timeupdate 事件）→ Phase 4.2
Phase 4.2（歌词组件）→ Phase 4.3（悬浮层复用解析器）
```

---

## Phase 5 · 音频效果 + 频谱可视化 ✅

### Goal

用 Web Audio API 实现均衡器/混响/增益/虚拟环绕 + 双声道频谱。

### Milestone 5.1 — AudioContext 架构改造（2 天）✅ 已完成

| 任务 | 产出 |
|------|------|
| AudioEngine 从 HTML5 Audio 迁移为 AudioContext source | ✅ `MediaElementAudioSourceNode`；本地与在线音频共用 `inputBus` 效果链，无 CORS 的在线音源自动改用未接图的直出元素（A.86） |
| 节点图：SourceNode → BiquadFilter(EQ) → ConvolverNode(Reverb) → GainNode → StereoPannerNode → AnalyserNode → Destination | ✅ Source → EQ×5 → 环绕交叉 → 干湿混响 → masterGain → Analyser → Destination |
| 效果开关 + 参数实时调整 | ✅ 均衡器 / 混响 / 环绕实时生效，连续调参防抖落盘 |
| 预设（流行/摇滚/古典/ASMR/原声） | ✅ 均衡器预设：平直 / ASMR / 人声 / 低音增强 / 高音增强 |

### Milestone 5.2 — 均衡器 + 混响 + 环绕（2 天）✅ 已完成

| 任务 | 产出 |
|------|------|
| 5 段参数均衡器（60Hz / 230Hz / 910Hz / 3.6kHz / 14kHz） | ✅ 每段 ±12dB，预设 + 实时调参 |
| 混响（ConvolverNode + programmatic impulse response） | ✅ 房间大小 / 衰减 / 干湿混合 |
| 增益控制 + 左右声道平衡 | ✅ 输出增益 -12 ~ +12dB + StereoPanner 平衡 |
| 虚拟环绕 | ✅ 左右声道交叉延迟扩宽（未使用 HRTF，避免破坏双耳录音空间感） |

### Milestone 5.3 — 频谱可视化（3 天）✅ 已完成

| 任务 | 产出 |
|------|------|
| AnalyserNode 接入 AudioEngine | ✅ `getAnalyser()`（本地 + 在线音频；直出音源无频谱） |
| Canvas 2D 频谱（双声道条形图 + 镜像） | ✅ 48 段镜像条形图（平滑衰减） |
| 波形视图（时域曲线） | ✅ 频谱 / 波形切换 |
| 可视化组件（播放栏内展开 + 设置页可开关） | ✅ `VisualizerPanel` 占据播放栏顶部 96px，播放栏 `h-24 → h-48`（A.86） |
| 性能优化（requestAnimationFrame + 降采样） | ✅ 复用缓冲区、DPR 适配、后台自动暂停 |

### 依赖

```
Phase 1（AudioEngine 重构）→ Phase 5.1（必须先改架构才能接 Web Audio API）
Phase 5.1（AudioContext 就绪）→ Phase 5.2 / Phase 5.3
```

### 风险

| 风险 | 应对 |
|------|------|
| AudioContext 迁移后位置记忆需重新适配 | seek 方法从 audio.currentTime 改为 source.start(offset) |
| 虚拟环绕在普通耳机上效果不明显 | 说明文案 + 允许用户关闭 |
| Canvas 渲染性能 | 用 OffscreenCanvas + 降采样到 256 点 |

---

## Phase 6 · 高级播放功能 🟡

### Milestone 6.1 — 切片标记 + A-B 循环（2 天）✅ 已完成

| 任务 | 产出 |
|------|------|
| 进度条上标记切片起止点 | A-B 菜单设置 A/B 点，进度条高亮区间 ✅ |
| A-B 循环（在 [A,B] 区间自动循环播放） | AudioEngine 检测 currentTime >= end → seek(start) ✅ |
| 切片预览（只播放切片内内容） | `playSegment` / `playSegmentOf` ✅ |
| 切片持久化 | `player.playSegments` + `player.segmentTracks` 曲目快照 ✅ |
| 切片记录页 | 侧栏「切片记录」：分组展示 / 播放 / 删除 ✅ |
| 拖拽调整切片边界 | ✅ 进度条 A/B 标记可拖动（松手落盘） |

### Milestone 6.2 — 播放列表 + 收藏夹（2 天）✅ 已完成

| 任务 | 产出 |
|------|------|
| 创建/编辑/删除播放列表 | IPC: `playlist:create`, `playlist:update`, `playlist:delete` ✅ |
| PlaylistsPage UI | 列表网格 + 拖拽排序 ✅ |
| 收藏夹（单 Track 级别） | `Track.favorite` + 音轨/展开行星标 + 「★ 收藏」筛选 ✅ |
| 专辑收藏 | 按 `专辑名|艺术家` 持久化 + 专辑行星标 ✅ |

### Milestone 6.3 — 播放增强（1 天）✅ 已完成

| 任务 | 产出 |
|------|------|
| 播放队列管理（查看/重排/清除） | playerStore.queue ✅ |
| 自动播放下一首 + 跨专辑 | 监听 ended 事件 ✅ |
| 跳转到指定时间（输入框） | 点击播放栏时间 → 输入面板（mm:ss / 秒数）✅ |
| 快捷键（空格播放/暂停、方向键快进快退） | 窗口级 `usePlaybackHotkeys`（不抢占系统快捷键）✅ |

---

## Phase 7 · 收听统计 + 睡眠定时器 🟡

### Milestone 7.1 — 收听追踪（2 天）✅ 已完成（实际收听时长 + 按天拆分）

| 任务 | 产出 |
|------|------|
| 每首曲目的 playCount + lastPlayedAt + totalPlayDuration | playCount / lastPlayedAt ✅；`listenedSeconds` 实际墙钟时长 + `dailyListened` 按天累计 ✅ |
| 主进程事件监听（play/pause/ended）→ 更新统计 | 渲染进程 AudioEngine 累计 + historyStore ✅ |
| StatsPage 热力图（按日期聚合收听时长） | 近 5 个月热力图 + 近 14 天柱状，按实际收听日聚合 ✅ |
| 热门专辑排行榜 | 按 playCount 排序 Top 5 ✅ |

### Milestone 7.2 — 睡眠定时器（2 天）✅ 已完成（主进程计时 + 自定义时间 + 定时关机）

| 任务 | 产出 |
|------|------|
| 定时器设置（5/10/15/30/60/自定义分钟） | BottomPlayer 闹钟图标 ✅ |
| 定时触发：暂停 + 淡出 | setInterval + AudioEngine volume ramp down ✅ |
| 定时关机（系统级别） | ✅ 设置项（默认关闭，二次确认），到点后延迟 60 秒关机（`shutdown /a` 可取消） |
| 定时器状态持久化（重启后不恢复，仅当前会话） | 内存态 ✅ |

### Milestone 7.3 — 系统集成（1 天）✅ 已完成

| 任务 | 产出 |
|------|------|
| 系统托盘（右键菜单：播放/暂停/上一首/下一首/退出） | Electron `Tray` + `Menu` ✅ |
| 系统通知（下载完成 / 定时器触发 / 播放错误） | Electron `Notification` ✅ |
| 通知栏媒体控制（Windows 10/11 Global System Media Transport Controls） | `navigator.mediaSession` + 媒体键开关 ✅ |
| 窗口最小化到托盘 | 关闭窗口隐藏到托盘 ✅ |

---

## Phase 8 · AI 字幕生成 + AI 翻译 📋

### 注意：**此阶段为可选模块**，模型较大（~500MB），设计为延迟加载。

### Milestone 8.1 — AI 字幕（5 天）

| 任务 | 产出 |
|------|------|
| 首次使用引导（提示下载 SenseVoice 模型） | 模型下载管理器（主进程） |
| Sherpa Onnx + SenseVoiceSmall 集成 | `electron/ai/sensevoice.ts` + onnxruntime-node |
| 字幕生成任务（选音频 → 生成 → 存储 .srt） | IPC: `ai:generateSubtitle` |
| 任务进度 + 错误恢复 | 任务队列 + 断点续传 |
| 内嵌字幕显示 | 复用 Phase 4 歌词组件 |

**风险**：onnxruntime-node 在 Electron 沙箱里可能无法加载 native binding → 需用 `electron-rebuild` 或预编译版本。

### Milestone 8.2 — AI 翻译（5 天）✅ 已完成（2026-11-09）

| 任务 | 产出 | 状态 |
|------|------|------|
| DeepSeek API 客户端（字幕翻译成中文） | 设置页填入 API Key（safeStorage 加密，仅主进程使用） | ✅ |
| 字幕行级翻译 + 时间戳保留 | 双语字幕显示（原文 + 小一号译文，播放页「译」按钮） | ✅ |
| 批量翻译整个专辑 | 任务队列 | ⬜ 现为「当前曲目整段字幕」按 30 行分批，未做跨曲目队列 |
| 翻译缓存（相同字幕不重复请求） | electron-store 存翻译结果（批级 + 整段，上限 400） | ✅ |

---

## Phase 9 · 打磨 + 打包发布 🟡

### Milestone 9.1 — 视觉打磨 ✅（部分）

| 任务 | 产出 | 状态 |
|------|------|------|
| 响应式窗口布局（800px 最小宽度 → 最大化） | CSS breakpoints；统计页 `lg:` 宽屏并排 | ✅ A.74 |
| 深浅主题一致性 | 主题色透明度类全局可用 | ✅ A.76 |
| 封面自动取色（color-thief 库） | 从封面图片提取主色 → 主题色 | ✅ A.79（自实现量化，无依赖） |
| OLED 防烧屏像素平移（可选） | — | ⬜ 未做 |

### Milestone 9.2 — electron-builder 打包 ✅

| 任务 | 产出 | 状态 |
|------|------|------|
| electron-builder 配置（`package.json` → `build` 字段） | `release/ASMRrPlayer-Setup-0.1.0.exe`（NSIS）+ `release/ASMRrPlayer-Portable-0.1.0.exe` | ✅ A.78 |
| 图标（256x256 PNG + Windows ICO） | `build/icon.ico`（`npm run icon` 生成） | ✅ A.78 |
| 自动更新（GitHub Releases + electron-updater） | `autoUpdater` 模块 | ✅ A.79 / A.80（私有仓库 + Token，v0.1.1 已发布并实测） |
| 代码签名（可选） | Windows 证书 | ⬜ 未做 |

> 打包注意：本机 electron-builder 下载 Electron 二进制会失败，需复用本地已安装的 Electron：
> `npx electron-builder --win "--c.electronDist=node_modules/electron/dist"`（PowerShell 下参数必须整体加引号）。
> PowerShell 7.x 的 `$PSNativeCommandArgumentPassing` 默认行为不变，`npm run dist` 亦可直接跑（走网络正常时）。

### Milestone 9.3 — 发布 ⬜

| 任务 | 产出 | 状态 |
|------|------|------|
| GitHub Releases tag + Changelog | v0.1.4 | ✅（v0.1.1 ~ v0.1.4 已发，含 latest.yml） |
| README 完善 | 截图 + 功能列表 + 安装说明 | ✅ A.79（截图待补） |
| 首次用户引导（设置向导） | 首次启动引导扫描目录 | ⬜ 未做 |

---

## 后续可完善（2026-11-15 功能审视）

> 基于当前代码状态整理，按「数据安全 → 交互 → 在线内容 → 工程」排序。
>
> **2026-11-15 已落地**：数据备份 / 导入导出 + 启动损坏恢复、扫描取消、在线效果不可用提示、专辑「全部已听」、悬浮窗位置校正、在线记录「加入队列」、CORS 探测持久化、进度条键盘操作、Token 来源显示。
> **2026-11-15（第二轮）**：存储拆分 + SQLite 曲库迁移（见 ADR-001）。
> 下表保留仍未完成的部分。

### P0 · 数据安全与稳定性

| 项 | 现状 | 建议 |
|----|------|------|
| 数据备份 / 恢复 | ✅ 已有导出 / 导入与 `.bak` 恢复 | 可再增加自动定时备份（例如每天首次启动） |
| 存储写入 | ✅ 曲库迁移 SQLite（单条更新只写一行）；配置按域拆成 4 个 JSON 文件 | 后续可把 `state.json` 的历史也拆成按天文件，进一步缩小单次写入 |
| 扫描体验 | ✅ 支持取消；mtime + size 标签缓存；扫描路径支持目录监听增量刷新 | 首次全量扫描仍会遍历整棵目录，可加耗时提示 |

### P1 · 交互完善

| 项 | 现状 | 建议 |
|----|------|------|
| 在线效果不可用提示 | ✅ 播放条提示一次 | 可在设置页加常驻状态 |
| 批量标记已听 | ✅ 专辑行「全部已听」 | 作品 / 文件夹维度也可扩展 |
| 悬浮窗记忆 | ✅ 位置校正；字号 / 位置已持久化 | 仍未记住是否打开；透明度 / 字体族未做 |
| 历史续播与队列 | ✅ 在线记录支持「加入队列」 | 续播仍会替换队列，可加「保留队列续播」选项 |
| 扫描路径重叠 | 已按绝对路径去重 | — |

### P2 · 在线内容与下载

| 项 | 现状 | 建议 |
|----|------|------|
| 下载可靠性 | ✅ 断点续传（Range + `.part` 保留，416 / 200 兜底）；暂停 / 继续 / 取消 | 可配置并发、失败退避重试 |
| asmr.one 登录态 | 401 时多为静默失败 | 明确提示重新登录并清理失效 Cookie |
| jp-asmr 防盗链 | HLS 在部分网络需系统代理 | 内置 Referer / 代理设置与自动重试 |
| 在线效果探测缓存 | ✅ 已按 host 持久化 | — |

### P3 · 工程与可维护性

| 项 | 现状 | 建议 |
|----|------|------|
| 主进程拆分 | `electron/main.ts` 2000+ 行 | 按 domain 拆 module（library / download / asmr / overlay / update），handler 只做校验与转发 |
| E2E 覆盖 | 仅有单元测试 | 引入 Playwright Electron，覆盖「扫描 → 播放 → 位置恢复 → 历史续播 → 更新检查」 |
| 键盘可达性 | ✅ 进度条支持 ←/→、Shift、Home / End | 全局快捷键仍不可自定义 |
| 更新诊断 | ✅ Token 来源（本机存储 / 环境变量）已展示 | — |

---

## 技术决策记录（ADR）

### ADR-001：数据存储方案

- **Phase 1-7**：`electron-store` 单文件 `eara-data.json`（数据量 < 500 tracks 时够用）
- **0.1.5 起（现状）**：曲库迁移到 SQLite，配置按域拆分
  - 曲库 / 扫描路径 / 下载队列 → `data/library.db`（`node-sqlite3-wasm`）
  - 设置 / 窗口 / 悬浮窗 / 音乐库元数据 → `data/settings.json`
  - 历史 / 歌单 / 切片 / 上次播放 → `data/state.json`
  - 评价缓存 / 翻译缓存 / CORS 探测 → `data/cache.json`
  - 登录凭据 / API Key / GitHub Token → `data/secure.json`
- **为什么不用 better-sqlite3**：它是原生模块，需要针对 Electron ABI 编译。当前发布环境没有 VS Build Tools，prebuild 又从 github.com 下载（本机 DNS 被污染）。`node-sqlite3-wasm` 是纯 WASM + 自带文件 VFS，零原生依赖，打包只需 `asarUnpack`。
- **实测**（5000 首）：全量重写 81ms、加载 10ms、DB 约 1MB；单条 upsert 由 60s 节流后每 60s 一次、约 3ms。

### ADR-002：自定义协议方案

- **选择**：`local-media:{hex编码的绝对路径}`
- **理由**：Electron 强制 URL host 小写化 → base64 失效；hex 只有 0-9 a-f，小写化不影响

### ADR-003：AudioEngine 架构

- **Phase 1**：HTML5 `<audio>` 单例（简单够用）
- **Phase 5.1（实际落地）**：本地 / 在线各用一个 `MediaElementAudioSourceNode` 汇入同一个 `inputBus` 效果链；在线音源先经主进程 `media:probeCors` 判断 CDN 是否放行跨域，不满足则改走未接图的 `onlineDirectAudio` 直出
- **理由**：MediaElementSource 保留原有 seek / 缓冲 / 位置记忆行为；「先探测再接线」避免了被接管的跨域元素只能静音、无法回退的问题（A.86）

### ADR-004：主进程构建方案

- **选择**：独立 `vite.main.config.ts`（ESM main.mjs）+ `vite.config.ts`（CJS preload.js）
- **理由**：vite-plugin-electron/simple 硬编码 format:"cjs"，与 ESM main 不兼容

### ADR-005：API 客户端位置

- **选择**：API 客户端在主进程实现，通过 IPC 暴露给渲染进程
- **理由**：主进程有完整 Node.js HTTP 能力、UA 伪装、Cookie 持久化；渲染进程 CORS 限制多

---

## 依赖关系图

```
Phase 0（骨架）
  └─→ Phase 1（音频 + 本地库）
        ├─→ Phase 2（UI 还原）
        │     ├─→ Phase 3（在线发现 + 下载）
        │     │     └─→ Phase 8（AI 字幕）
        │     ├─→ Phase 4（歌词字幕）
        │     ├─→ Phase 6（高级播放）
        │     ├─→ Phase 7（统计 + 定时器）
        │     └─→ Phase 9（打磨 + 打包）
        └─→ Phase 5（AudioContext 重构 → 效果 + 可视化）
```

---

## 当前仓库状态

```
分支: master（本地，未推送）

最近提交（2026-10-31）：
  30434be  feat: 正在播放独立页面（作品信息 + 歌词）
  15abcd5  feat: 播放条三列居中布局 + 「正在播放」详情浮层
  835b9f5  feat: 在线作品底部播放条显示作品名/声优/文件名与封面
  a76ddef  feat: 在线发现顶部工具栏固定，仅作品列表滚动
  67cca5a  fix: 返回栏提升到布局层，彻底消除与顶部栏的缝隙
  e7c729c  feat: Phase 3.5 Batch 1 - 媒体协议安全/写放大止血 + 写盘容错 + 登录态同步
  1e1adf1  feat: Batch 2(1/2) - 播放次数/listened 回写 + token 加密 + 详情补全 + 播放错误提示
  acb64fc  feat: Batch 2(2/2) - 作品评价面板 + 统计页真实数据
```

审视结论、补丁批次与 2026-10-30 ~ 10-31 的回归记录见 `docs/PATCH-PLAN.md`（附录 A.1–A.26）。
