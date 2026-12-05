# ASMRrPlayer

面向 DLsite 音声作品的 Windows 桌面播放器，基于 Electron + React + TypeScript。

本地曲库、在线发现（asmr.one / jp-asmr / DLsite）、下载入库、效果链播放与收听统计集中在一个窗口里。项目由 Android 版 [EaraAsmrPlayer](https://github.com/eValDoll/EaraAsmrPlayer) 移植并独立维护。

## 功能

**本地库**
- 首次添加文件夹时扫描一次，之后目录监听自动增量刷新（可在设置中关闭），也可手动「重新扫描全部」
- 自动识别 `RJ01234567_标题` 目录结构，回填社团 / 声优 / 封面
- 支持 mp3 / flac / ogg / wav / aac / m4a / opus / wma / aiff / ape / tak
- 专辑视图、搜索、播放列表、切片（AB 段）记录、收藏、手动「标记为已听」（支持整张专辑一键标记，也可再次点击取消）
- 扫描可随时取消，已完成的部分会保留

**下载**
- 在线作品下载入库并自动回填元数据、加入扫描路径
- 断点续传：中断 / 失败 / 取消后重试会从已下载部分继续，服务器不支持 Range 时自动从头重下
- 下载中可「暂停 / 继续」，「取消」会丢弃已下载部分
- 支持「全部暂停 / 全部继续」，已完成 / 失败记录可单条「删除记录」（不删除磁盘文件）

**我的收听**
- 本地曲目与在线作品混合记录，按专辑 / 作品聚合，可展开查看每次收听
- 支持「已收听 / 未收听」筛选（组内曲目全部听完才算已收听），可与「全部 / 本地 / 在线」组合
- 支持搜索与排序（最近播放 / 播放次数 / 完成度 / 标题）；标记 / 取消已听后 6 秒内可撤销
- 专辑 / 作品行可「✓ 标记已听」或「✕ 取消已听」；点击在线记录会打开作品详情并从上次位置续播

**在线发现**
- asmr.one：搜索、热门、最新、标签浏览、作品详情、试听（含视频附赠品）、登录后同步收听进度；「我的收藏」默认显示「想听」进度并按页加载，从作品详情返回会恢复上次的页码与滚动位置
- jp-asmr：关键字搜索 + 章节化 HLS 音源播放
- DLsite：关键字搜索 + 人气 / 最新发售 / 价格排序浏览，0 円作品标「無料」，可在应用内打开作品页

**播放器**
- 播放位置 / 播放列表 / 倍速 / 音量记忆，重启后接着上次的位置继续
- 进度条支持键盘操作（←/→ 5 秒、Shift 30 秒、Home/End）
- 均衡器、混响、虚拟环绕、增益与左右平衡，本地与在线音频共用同一条效果链；不支持跨域的在线音源自动直出
- 频谱 / 波形可视化移入播放栏，支持频谱 / 波形切换
- 悬浮歌词窗（LRC / VTT / SRT / 内嵌歌词），支持字号调节、跟随主题、AI 翻译（DeepSeek）
- 媒体键 / 系统媒体面板、睡眠定时（可到点关机）、托盘常驻

**统计**
- 累计收听时长、活跃天数、近 20 周热力图、近 14 天每日时长
- 社团 / 声优 / 标签三维排行，最常播放作品（按作品聚合）
- 明细超过上限后按天归档，热力图不会因为裁剪而倒退

**数据安全**
- 曲库存在 SQLite（`data/library.db`），设置 / 历史 / 缓存 / 凭据按域拆成 `data/*.json`
- 设置 → 音乐库支持导出 / 导入数据备份（整个 `data` 目录打包成一个 JSON）；导入前自动整份留档为 `data.bak-*`
- 启动时检测 JSON 文件损坏：自动另存 `.corrupt-*` 并以空数据继续

**外观**
- 深色 / 浅色主题
- 封面联动主题色：用当前作品封面提取强调色驱动按钮 / 进度条 / 高亮（可在设置 → 外观关闭）

## 安装

从 `release/` 取任一产物：

| 产物 | 说明 |
|------|------|
| `ASMRrPlayer-Setup-x.y.z.exe` | NSIS 安装包，可选安装目录，创建桌面 / 开始菜单快捷方式 |
| `ASMRrPlayer-Portable-x.y.z.exe` | 便携版，双击直接运行，不解压到固定目录 |

首次启动会创建数据目录 `%APPDATA%\asmrrplayer`（`data/` 下是曲库与配置，封面缓存在 `covers/`）。卸载默认保留该目录，避免误删收听历史。

便携版与安装版共用同一个数据目录，切换版本不会丢数据。

## 开发

```powershell
npm install
npm run dev        # 启动开发环境（先做 typecheck + IPC 契约校验）
npm test           # vitest
npm run typecheck  # tsc（渲染进程 + 主进程）
npm run build      # 构建 dist/ 与 dist-electron/
```

### 打包

```powershell
npm run icon       # 生成 build/icon.ico
npm run pack       # 只出 release/win-unpacked（调试用）
npm run dist       # NSIS 安装包 + 便携版
```

本机无法访问 GitHub 下载 Electron 二进制时，复用已安装的 Electron：

```powershell
npx electron-builder --win "--c.electronDist=node_modules/electron/dist"
```

（PowerShell 下 `--c.electronDist=...` 必须整体加引号，否则会被当成 `-c` 的参数文件。）

## 自动更新

已接入 `electron-updater`（`electron/updater.ts`）：启动 20 秒后静默检查，有新版本后台下载，完成后在顶部提示「重启并安装」；设置 → 关于页可手动检查。

仓库是**私有**的，GitHub Release 资产匿名不可读，因此需要在 **设置 → 关于 → GitHub Token** 里填写一个有 `Contents: Read` 权限的 Fine-grained Token（只读即可）。Token 用系统凭据（DPAPI）加密保存在本机，仅用于请求 GitHub API；也可以用环境变量 `ASMRRPLAYER_GH_TOKEN` / `GH_TOKEN` 临时覆盖。

发版流程：

1. 修改 `package.json` 的 `version`（必须大于用户已安装的版本，否则不会触发更新）；
2. `npm run dist` 生成 `release/ASMRrPlayer-Setup-<version>.exe`、`release/ASMRrPlayer-Portable-<version>.exe`、`release/latest.yml`、`release/*.blockmap`；
3. 在 GitHub 建 Release 并上传 **安装包 + `latest.yml` + `.blockmap`**（`latest.yml` 缺失或与安装包版本不一致都会导致更新检查失败）。

开发模式下不会检查更新（返回 `unsupported`）。

## 项目结构

```
electron/        主进程（窗口 / 托盘 / IPC / 下载 / 存储 / 更新）
shared/          IPC 契约与跨进程纯逻辑
src/             渲染进程（React 页面 / 组件 / 状态 / 音频引擎）
docs/            开发与修补记录
scripts/         IPC 契约校验、图标生成等工具
```

主进程与渲染进程通过 `shared/ipc.ts` 的四层契约通信，`npm run check:ipc` 在每次构建前校验通道一致性。

## 已知限制

- 在线功能依赖第三方站点（asmr.one / japaneseasmr.com / DLsite），站点改版或网络受限时会失效
- jp-asmr 音源是带防盗链的 HLS，部分网络环境下需要代理
- 在线音频效果链依赖 CDN 返回 CORS 头；不满足时会自动退化为直出，每个新域名首次播放会做一次探测
- 下载断点续传依赖服务器支持 Range；不支持的站点会自动从头重下
- AI 字幕生成（本地模型）尚未实现，目前只有 AI 翻译

## 技术栈

Electron 32 + React 18 + TypeScript + Vite 5 + Zustand + Tailwind CSS。

## License

MIT
