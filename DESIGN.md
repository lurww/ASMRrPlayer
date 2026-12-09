---
version: 1.0
name: ASMRrPlayer-design-system
description: "ASMRrPlayer 是 Windows 桌面端 ASMR 播放器，视觉语言为 Material 3 语义色板 + 封面驱动的单一强调色。界面由固定侧边导航、顶部搜索栏、滚动内容区、底部播放栏四段组成，默认暗色、支持亮色，强调色默认从当前作品封面提取。整体气质接近 Spotify 的「内容优先的暗色剧场」：UI 后退到 surface 阶梯里，封面与文字承担主要色彩与情绪，强调色只用于播放控制、当前选中项和关键操作。"

colors:
  # 暗色主题（默认）—— 亮色对应值见「Color Palette」章节
  primary: "#d0bcff"
  on-primary: "#381e72"
  primary-container: "#4f378b"
  on-primary-container: "#eaddff"
  secondary: "#ccc2dc"
  on-secondary: "#332d41"
  secondary-container: "#4a4458"
  on-secondary-container: "#e8def8"
  tertiary: "#efb8c8"
  on-tertiary: "#492532"
  tertiary-container: "#633b48"
  on-tertiary-container: "#ffd8e4"
  error: "#f2b8b5"
  on-error: "#601410"
  error-container: "#8c1d18"
  on-error-container: "#f9dedc"
  success: "#8ed8a8"
  warning: "#f3c969"
  on-surface: "#e6e1e5"
  on-surface-variant: "#cac4d0"
  outline: "#938f99"
  outline-variant: "#49454f"
  surface: "#1c1b1f"
  surface-dim: "#141218"
  surface-bright: "#3b383e"
  surface-container-lowest: "#0f0d13"
  surface-container-low: "#211f26"
  surface-container: "#48454a"
  surface-container-high: "#504d52"
  surface-container-highest: "#5b585e"

colors-light:
  primary: "#6750a4"
  on-primary: "#ffffff"
  primary-container: "#eaddff"
  on-primary-container: "#21005d"
  secondary: "#625b71"
  on-secondary: "#ffffff"
  secondary-container: "#e8def8"
  on-secondary-container: "#1d192b"
  tertiary: "#7d5260"
  on-tertiary: "#ffffff"
  tertiary-container: "#ffd8e4"
  on-tertiary-container: "#31111d"
  error: "#b3261e"
  on-error: "#ffffff"
  error-container: "#f9dedc"
  on-error-container: "#410e0b"
  success: "#1f5c38"
  warning: "#8a6216"
  on-surface: "#1d1b20"
  on-surface-variant: "#49454f"
  outline: "#79747e"
  outline-variant: "#cac4d0"
  surface: "#fef7ff"
  surface-dim: "#ded8e1"
  surface-bright: "#ffffff"
  surface-container-lowest: "#ffffff"
  surface-container-low: "#f3edf7"
  surface-container: "#e9e0f0"
  surface-container-high: "#e3daf0"
  surface-container-highest: "#dcd3e6"

typography:
  page-title:
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.4
    use: 顶栏页面标题
  section-title:
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.4
    use: 卡片标题、专辑行标题、详情页标题
  body:
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    use: 列表主行、按钮、正文
  body-strong:
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
    use: 列表主行强调、当前项
  caption:
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.5
    use: 副标签、说明文字、时间
  micro:
    fontSize: 11px
    fontWeight: 400
    lineHeight: 1.4
    use: 元信息、文件名、辅助操作
  badge:
    fontSize: 10px
    fontWeight: 500
    lineHeight: 1.2
    use: 仅徽章/角标（已听、未听、本地、无料）
  hero-title:
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.3
    use: 正在播放页作品标题（极端情况可到 30px）

rounded:
  sm: 8px
  md: 12px
  lg: 16px
  xl: 28px
  full: 9999px

spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
  xxl: 48px

components:
  app-shell:
    background: "{colors.surface}"
    layout: "sidebar 256px + (topbar 64px + main) + bottom-player"
  sidebar:
    backgroundColor: "{colors.surface-container-low}"
    width: 256px
  nav-item:
    rounded: "{rounded.full}"
    padding: 12px 16px
    height: 48px
  nav-item-active:
    backgroundColor: "{colors.primary-container}"
    textColor: "{colors.on-primary-container}"
  nav-item-default:
    textColor: "{colors.on-surface-variant}"
  topbar:
    backgroundColor: "{colors.surface-container-low}"
    height: 64px
    borderBottom: "1px {colors.outline-variant} / 30%"
  search-field:
    backgroundColor: "{colors.surface-container}"
    rounded: "{rounded.xl}"
    padding: 8px 20px
  search-field-focus:
    backgroundColor: "{colors.surface-container-high}"
  card:
    backgroundColor: "{colors.surface-container}"
    rounded: "{rounded.lg}"
    padding: 24px
  card-compact:
    backgroundColor: "{colors.surface-container}"
    rounded: "{rounded.lg}"
    padding: 16px
  list-row:
    backgroundColor: transparent
    padding: 12px
  list-row-hover:
    backgroundColor: "{colors.surface-container-high}"
  button-filled:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.full}"
    padding: 8px 16px
  button-tonal:
    backgroundColor: "{colors.surface-container}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.full}"
    padding: 8px 16px
  chip:
    backgroundColor: "{colors.surface-container}"
    textColor: "{colors.on-surface-variant}"
    rounded: "{rounded.full}"
    padding: 4px 12px
  badge-listened:
    backgroundColor: "{colors.secondary-container}"
    textColor: "{colors.on-secondary-container}"
    rounded: 4px
    padding: 2px 6px
  bottom-player:
    backgroundColor: "{colors.surface-container}"
    height: 96px
    borderTop: "1px {colors.outline-variant} / 40%"
  bottom-player-visualizer:
    height: 192px
  icon-button:
    width: 40px
    height: 40px
    rounded: "{rounded.full}"
  input:
    backgroundColor: "{colors.surface-container}"
    rounded: "{rounded.md}"
    border: "1px {colors.outline-variant}"
    padding: 10px 16px
  dialog:
    backgroundColor: "{colors.surface-container-high}"
    rounded: "{rounded.lg}"
    shadow: "0 16px 40px rgba(0,0,0,.35)"
---

# ASMRrPlayer 设计规范（DESIGN.md）

> 用途：给 AI 编码代理（或人）改 UI 前的唯一视觉依据。
> 使用方式：改任何界面之前先读本文件；新增颜色、字号、圆角、组件变体时先确认这里有没有对应 token。
> 参考来源：`VoltAgent/awesome-design-md` 中的 Spotify / Linear / ElevenLabs 三份 DESIGN.md，已按桌面播放器场景与现有 Material 3 实现改写，**不包含营销页结构**。

## 0. 硬约束（先看这一节）

1. 技术栈固定：Electron + React + TypeScript + Tailwind；颜色只能来自 `src/index.css` 的 CSS 变量。
2. 必须同时支持 `dark` 与 `light` 两套主题；任何新增颜色都要给出两个值，并同时提供 `--x` 与 `--x-rgb`。
3. Tailwind 颜色必须保持 `rgb(var(--x-rgb) / <alpha-value>)` 写法，否则 `bg-primary/25` 这类透明类不会生成。
4. 界面语言只用中文；不要为「国际化」新增文案层。
5. 这是桌面应用，不是官网：**禁止** hero 区、pricing 卡、footer 链接矩阵、96px section 间距、营销式大标题。
6. 强调色是稀缺资源：一个界面只允许一个强调色。默认强调色来自当前封面（`useCoverTheme` / `coverColor.ts`），只覆盖 `--primary` / `--on-primary` 两组变量，surface 与文字色仍由主题决定。
7. 不要修改 `appId`、`package.json` 的 `name`、用户数据目录，除非另有明确迁移方案。

## 1. Visual Theme & Atmosphere

**一句话气质**：深夜、安静、以封面为舞台的音频剧场。

- **内容优先的暗色**：默认暗色不是「深色皮肤」，而是让 UI 后退。侧边栏与顶栏用 `surface-container-low`，卡片用 `surface-container`，播放栏用 `surface-container` + 顶部描边抬升。层级靠 surface 阶梯，而不是大面积阴影。
- **封面是唯一彩色来源**：作品封面、头像、封面取色是画面里最饱和的部分；UI 自身保持低饱和。
- **克制的紫**：默认强调色是 Material 3 紫（暗色 `#d0bcff` / 亮色 `#6750a4`），但播放时会被封面强调色替换。强调色只出现在：播放/暂停、进度条已播段、当前选中项、焦点环、主按钮。
- **文字靠字重拉层级**：正文 400，主行/当前项 500，标题 600，播放页大标题 700。少用字号堆层级。
- **几何**：导航项与按钮是 full pill，封面与卡片是 16px，输入框/小控件 12px，大容器 28px。**不要混入 6px/10px 这类非规范圆角。**

## 2. Color Palette & Roles

### 语义色（两套主题同义）

| Token | 暗色 | 亮色 | 用途 |
|---|---|---|---|
| `primary` | #d0bcff | #6750a4 | 播放/暂停、进度、选中、焦点、主按钮 |
| `on-primary` | #381e72 | #ffffff | 主色上的文字/图标 |
| `primary-container` | #4f378b | #eaddff | 选中导航项底色、弱强调块 |
| `on-primary-container` | #eaddff | #21005d | 选中导航项文字 |
| `secondary` / `secondary-container` | #ccc2dc / #4a4458 | #625b71 / #e8def8 | 「已听」等状态徽章 |
| `tertiary` / `tertiary-container` | #efb8c8 / #633b48 | #7d5260 / #ffd8e4 | 次要标记（播放列表、切片等） |
| `error` / `error-container` | #f2b8b5 / #8c1d18 | #b3261e / #f9dedc | 错误、删除确认、下载失败 |
| `success` | #8ed8a8 | #1f5c38 | 下载完成、「已登录」等成功状态 |
| `warning` | #f3c969 | #8a6216 | 暂停、星级评分等警告/评分状态 |
| `on-surface` | #e6e1e5 | #1d1b20 | 主文字 |
| `on-surface-variant` | #cac4d0 | #49454f | 次级文字、未选中图标、说明 |
| `outline` | #938f99 | #79747e | 输入框/描边按钮边框 |
| `outline-variant` | #49454f | #cac4d0 | 分隔线（常用 `/30`、`/40`） |

### Surface 阶梯（从低到高）

| Token | 暗色 | 亮色 | 用途 |
|---|---|---|---|
| `surface-container-lowest` | #0f0d13 | #ffffff | 最底层（极少用） |
| `surface` | #1c1b1f | #fef7ff | 应用背景 |
| `surface-container-low` | #211f26 | #f3edf7 | 侧边栏、顶栏 |
| `surface-container` | #48454a | #e9e0f0 | 卡片、输入框、播放栏 |
| `surface-container-high` | #504d52 | #e3daf0 | 悬停态、播放栏抬升、对话框 |
| `surface-container-highest` | #5b585e | #dcd3e6 | 最高层（少用） |
| `surface-bright` | #3b383e | #ffffff | 特殊高亮（少用） |

> 现状提醒：`surface-container` 在暗色下是 #48454a，比 `surface-container-low` 亮很多，这是现有层级的基础，**不要为了「更像 Spotify」把整条阶梯压到 #121212/#181818**——那会同时改掉亮色对照，属于换肤项目，需单独评估。

### 使用规则

- 强调色不用于：页面背景、卡片填充、大段文字、装饰性色块。
- 状态色不混用：成功/完成用 `success`，失败用 `error`，警告/评分用 `warning`；`tertiary` 只用于次要标记，不承担状态语义。
- 半透明只用于分隔线与遮罩：`border-outline-variant/30`、`bg-black/55`（封面角标）。
- 新增颜色前先问：能不能用 `on-surface` + 透明度表达？能就不加新色。

## 3. Typography

- 字体：`"Noto Sans SC", system-ui, sans-serif`（`tailwind.config.cjs` 已配置 `font-sans`）。
- 数字（时长、进度、统计）加 `tabular-nums`，避免跳动。

| 层级 | 字号/字重 | Tailwind | 用途 |
|---|---|---|---|
| Hero 标题 | 24 / 700 | `text-2xl font-bold` | 正在播放页作品名（超长可 `line-clamp-2`） |
| 页面标题 | 18 / 600 | `text-lg font-semibold` | 顶栏标题 |
| 区块标题 | 16 / 600 | `text-base font-semibold` | 卡片标题、专辑行、详情标题 |
| 正文主行 | 14 / 500 | `text-sm font-medium` | 列表主行、当前项 |
| 正文 | 14 / 400 | `text-sm` | 按钮、普通正文 |
| 说明 | 12 / 400 | `text-xs` | 副标签、元信息、空态说明 |
| 微信息 | 11 / 400 | `text-[11px]` | 文件名、时间、辅助操作 |
| 徽章 | 10 / 500 | `text-[10px]` | 仅徽章/角标，**不得用于正文** |

规则：
- 不用 300/800/900 字重；不用全大写英文标题。
- 行高：标题 1.3–1.4，正文 1.5，歌词 1.6–1.8。
- 截断优先 `truncate` + `title` 提示，不用多行省略（除非明确需要 `line-clamp-2`）。
- **收敛目标**：不再新增任意 `text-[Npx]`；11px 只允许用于微信息，10px 只允许用于徽章 / 角标。当前实现只剩这两档（11px 109 处、10px 14 处）。

## 4. Components

### 4.1 应用外壳

```
┌──────────┬──────────────────────────────┐
│ Sidebar  │ TopBar 64px                  │
│ 256px    ├──────────────────────────────┤
│          │ main（p-6，独立滚动）         │
│          │                              │
├──────────┴──────────────────────────────┤
│ BottomPlayer 96px（可视化开启 192px）      │
└─────────────────────────────────────────┘
```

- Sidebar 与 TopBar 同色（`surface-container-low`），顶栏下边 `border-outline-variant/30`。
- `main` 是唯一滚动容器（`overflow-y-auto p-6`），侧边栏与播放栏不随内容滚动。
- 页面切换用 `animate-fade-in`（250ms），不加入场位移。

### 4.2 侧边导航（Sidebar）

- 容器：`w-64 bg-surface-container-low`，logo 区 `p-6`，导航区 `px-3`。
- 导航项：`h-12 px-4 rounded-full gap-4 text-sm font-medium transition-all duration-200`。
- 选中：`bg-primary-container text-on-primary-container font-semibold`。
- 默认：`text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface`。
- 图标 24px，线性 stroke 2；不做图标填充动画。
- 底部固定「主题切换」与版本号；版本号 `text-[11px] text-on-surface-variant/60`。

### 4.3 顶栏（TopBar）

- 高度 64px，左标题、中搜索（`max-w-xl` 居中）、右账号入口。
- 搜索框：`m3-search`（`bg-surface-container`、28px 圆角、`px-5 py-2`），聚焦时 `surface-container-high`，无边框。
- 账号入口：已登录为 pill（`bg-surface-container`），未登录为描边 pill（`border-outline-variant`），悬停才变 `primary`。
- 顶栏不放设置、主题切换（它们在 Sidebar）。

### 4.4 卡片

- 标准卡片：`m3-surface p-6`（16px 圆角、`surface-container`）。
- 紧凑卡片：`p-4`，用于设置页小分组、提示条。
- 默认无边框；需要分隔时才用 `border border-outline-variant/30`。
- 悬停：仅可点击卡片提升背景（`hover:bg-surface-container-high`），不做整体放大；封面卡可用 `group-hover:scale-[1.02]` 且 200ms。
- 阴影只用于浮层：对话框、菜单、toast，以及播放页 / 作品详情的大封面（`shadow-lg shadow-black/10`）；logo、缩略图、按钮、拖拽点不加阴影。

### 4.5 列表与行

- 行高固定：主行 `p-3`，展开行 `p-2`；整行可点击时 `cursor-pointer` 且悬停整行变色。
- 折叠主行显示**作品标题**；展开后每行显示**文件名**；专辑名只作副标签。这条是产品规则，不要按普通音乐 App 改成「显示专辑名」。
- 固定列布局（本地库）：序号 / 封面+标题+文件名 / 社团 / 专辑（`hidden sm:table-cell`）/ 时长（`tabular-nums` 右对齐）/ 操作。
- 封面缩略图 40×40、8px 圆角；列表内不做大图。
- 徽章：`text-[10px] px-1.5 py-0.5 rounded`；已听用 `secondary-container`，未听用 `surface-container`。
- 行内操作按钮 28×28，默认 `text-on-surface-variant`，悬停 `text-on-surface`，不常驻高饱和色。

### 4.6 按钮

| 类型 | 样式 | 用途 |
|---|---|---|
| 主按钮（filled） | `bg-primary text-on-primary rounded-full px-4 py-2 text-sm font-medium hover:brightness-105` | 登录、保存、确认 |
| 次按钮（tonal） | `bg-surface-container text-on-surface hover:bg-surface-container-high` | 取消、次要操作 |
| 描边按钮 | `border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary` | 弱操作、未登录 |
| 文字按钮 | 透明底、`hover:bg-surface-container-high` | 行内「清除」「知道了」 |
| 图标按钮 | `w-10 h-10 rounded-full` 或行内 `w-7 h-7 rounded-md` | 播放控制、关闭、翻页 |
| 播放主按钮 | 圆形，`bg-primary text-on-primary`，直径 56–64px | 底部播放栏唯一最高优先级控件 |

- 所有按钮必须有 `disabled:opacity-50 disabled:cursor-not-allowed`。
- 所有图标按钮必须有 `title`。
- 悬停只改背景/亮度，不改尺寸、不加位移。

### 4.7 输入与表单

- 输入框：`bg-surface-container rounded-lg border border-outline-variant px-4 py-2.5 text-sm focus:border-primary focus:outline-none`。
- 原生 `select/option` 已由 `index.css` 跟随主题，不要覆盖成白底。
- 设置项行：左侧标题+说明，右侧控件；说明统一 `text-xs text-on-surface-variant`。
- 危险操作（退出登录、清除历史）用 `text-error` 或 `bg-error/10 border-error/30`，并给二次确认。

### 4.8 底部播放栏

- 容器：`bg-surface-container border-t border-outline-variant/40`，默认 96px；开启频谱后 192px，频谱占上半部分。
- 左侧封面+标题（`text-sm font-medium`）+ 声优/社团 + 文件名（`text-[11px]`，仅在不同于标题时显示）。
- 中间：进度条 + 时间；进度条高度增加、可拖拽区域大于视觉高度；已播段 `primary`，A/B 标记不抢强调色。
- 右侧：音量、倍速、循环、可视化等图标按钮，悬停才提升对比。
- 错误与效果提示悬浮在播放栏上方（`-top-10/-top-12`），不挤压布局。

### 4.9 空态与加载

- 空态：48–64px emoji/图标 + 一句 `text-on-surface-variant` 说明 + 可选主按钮，整体居中、`p-12`。
- 加载骨架：`bg-surface-container animate-pulse`，不用彩色骨架。
- 错误条：`bg-error-container text-on-error-container`，文案必须可操作（说明原因 + 下一步），不显示堆栈。

## 5. Layout Principles

- 间距分两级：布局间距（页面 / 卡片 / 区块）取 4/8/12/16/24/32/48；微间距（图标与文字、徽章内边距、紧凑控件）取 2/6/10。禁止 20/28/36 等非阶梯值。
- 页面内边距 `24px`；卡片内边距 `24px`（紧凑 `16px`）；列表行 `12px`。
- 卡片之间 `16–24px`；区块之间 `24–32px`。
- 内容区最大宽度不强制限制，但设置页、详情页主体建议 `max-w-5xl` 内，避免超宽窗口下文字行过长。
- 窗口最小尺寸 800×600；默认 1280×800。
- 内容区允许纵向滚动，禁止横向滚动；表格列在窄窗口用 `hidden sm:table-cell` 逐级隐藏。

## 6. Depth & Elevation

| 层级 | 表现 | 用途 |
|---|---|---|
| 0 | `surface` | 应用背景 |
| 1 | `surface-container-low` | 侧边栏、顶栏 |
| 2 | `surface-container` | 卡片、输入框、播放栏 |
| 3 | `surface-container-high` | 悬停、播放栏抬升、对话框 |
| 浮层 | `surface-container-high` + `shadow-lg`（黑色 10%–35%） | 菜单、对话框、悬浮提示 |

- 层级优先用 surface 阶梯 + 1px `outline-variant/30` 分隔。
- 不用彩色阴影，不用大面积玻璃拟态；`backdrop-blur` 只允许出现在播放栏等固定浮层。
- 焦点态：`2px` `primary` 边框或 `focus:border-primary`，不使用浏览器默认蓝框。

## 7. Do's and Don'ts

### Do

- 先决定内容落在哪一级 surface，再选文字色。
- 用封面/作品信息承担「彩色与情绪」，UI 保持低饱和。
- 一个界面只留一个视觉焦点（通常是播放按钮或当前选中项）。
- 时间、进度、统计数字用 `tabular-nums`。
- 新增交互控件时同时给出 default / hover / focus / disabled 四态。
- 可点击的行/卡片优先用 `<button>`；含内部按钮的行用 `tabIndex={0}` + `activateOnKeyDown`（Enter / Space）+ `clickable-row` 类，不要用 `role="button"` 覆盖子树语义。
- 开关使用 `role="switch" aria-checked`；图标按钮必须有 `title` 或 `aria-label`；弹层使用 `role="dialog"` / `aria-modal` 并做焦点陷阱。
- 动态状态用 `role="status"`（更新进度、扫描进度、撤销提示）或 `role="alert"`（播放错误）；菜单支持 Escape 关闭；动画需兼容 `prefers-reduced-motion`。
- 改配色只改 `src/index.css` 的变量，不在组件里写十六进制。

### Don't

- 不要引入第二个强调色（橙、粉、绿、黄）作为装饰。
- 不要用 `text-green-400`、`text-yellow-400` 这类 Tailwind 调色板类做状态色——它们不随主题变化。
- 不要在亮色主题下沿用暗色阴影强度；亮色阴影要更淡。
- 不要用 6px/10px 圆角、不要用 `rounded-2xl` / `rounded-3xl` / 任意值圆角；容器与控件只用 8/12/16/28/full 五档，徽章/chip 用 4px（见第 9 节第 4 条）。
- 不要把营销页结构（hero、pricing、footer、超大留白）搬进应用。
- 不要为了「更像参考站点」整体压暗 surface 阶梯或替换字体包。
- 不要新增第二个滚动容器（`main` 之外再套 `overflow-y-auto`）。

## 8. Responsive Behavior

桌面优先，断点只需处理 3 档：

| 宽度 | 行为 |
|---|---|
| ≥ 1024px | 默认布局；统计页热力图与每日时长并排，排行与最常播放并排 |
| 800–1023px | 统计卡片全部纵向堆叠；表格隐藏专辑列；卡片网格降为 2 列 |
| < 800px | 不允许（窗口最小 800×600）；内部仍保证不横向滚动 |

- 触摸目标 ≥ 40px（图标按钮 40×40，行内小按钮 28×28 仅用于鼠标密集操作）。
- 播放栏在窄窗口下优先保留：播放/暂停、上一首/下一首、进度；音量与倍速可收进菜单（当前未实现则不新增）。
- 悬浮歌词窗最小 280×100，字号 12–32px，独立于主窗口主题变量（通过 `overlay.fontSize` 持久化）。

## 9. Known Gaps / 待收敛项（改 UI 时优先处理）

这些是现有实现与规范不一致的地方，属于「小修」范围，不要顺手大重构：

1. **`surface-container-bright` 不存在（已修复）**：原 8 处已改为 `hover:bg-surface-container-high`（列表行悬停）与 `bg-surface-container-highest`（设置页状态标签）。新代码不要再使用 `surface-container-bright`。
2. **非语义状态色（已修复）**：原 `text-green-400`、`green-500/20 + green-700`、`text-amber-500`、`text-yellow-400` 等调色板色已收敛为 `success` / `warning` 语义色（含下载完成、下载暂停进度条、作品评分、收藏星级、已登录徽章共 7 处）。新增状态色时只使用 `success` / `warning` / `error`。
3. **字号碎片（已收敛）**：全项目任意字号只剩 `text-[11px]`（109 处，微信息）与 `text-[10px]`（14 处，全部为徽章 / 封面角标 / 头像首字母）。不再新增其他 `text-[Npx]`，正文类文字不得使用 10px。
4. **圆角语义（已收敛）**：`tailwind.config.cjs` 覆盖为 `sm=8px、md=12px、lg=16px、xl=28px`，`rounded-2xl`（默认 16px）与 `rounded-3xl`（默认 24px）**禁止使用**；原 6 处 `rounded-2xl` 已改为 `rounded-lg`（像素完全一致）。新代码只写 `rounded-sm / rounded-md / rounded-lg / rounded-xl / rounded-full`；裸 `rounded`（4px）仅用于徽章、内联代码与 chip。
5. **亮色主题绿色徽章（已随第 2 条修复）**：原 `bg-green-500/20 text-green-700` 已改为 `bg-success/10 text-success`，亮色下对比度约 5.4:1、暗色约 4.6:1。
6. **强调色取色失败回退**：封面无饱和色（黑白封面）时 `pickAccent` 返回 null，此时必须回落到主题 `primary`，不要显示「无色」或残留上一首颜色（现有 `applyAccentVars(null)` 已处理，新增逻辑不要绕过）。
7. **`on-primary` 系列类名不生效（已修复）**：原 `tailwind.config.cjs` 只把 `on` 嵌在 `primary` 下，生成的是 `text-primary-on`；现已在颜色表补顶层 `on-primary`、`on-primary-container`、`on-secondary`、`on-secondary-container`、`on-tertiary`、`on-tertiary-container`、`on-error`、`on-error-container` 别名，指向同一组 CSS 变量。新代码统一使用 `text-on-primary` 这类 M3 命名。
8. **裸 `rounded` 非徽章用法（已收敛）**：输入框 3 处改为 `rounded-md`（12px）、小图标按钮 8 处与骨架条 8 处改为 `rounded-sm`（8px）、图片/视频预览 2 处与 A-B 按钮 1 处改为 `rounded-lg` / `rounded-sm`。剩余 31 处裸 `rounded`（4px）全部是徽章、chip、封面角标、内联代码与 A/B 拖拽手柄。
9. **间距阶梯（已收敛）**：20px（`p-5` / `px-5` / `space-y-5` / `pr-5`）与 36px（`pl-9`）共 14 处已归一到 16 / 24 / 32px；2 / 6 / 10px 作为「微间距」纳入规范，仅用于徽章、图标与文字间距和紧凑控件，不再视为离群值。
10. **阴影层级（已收敛）**：侧边栏 logo、封面缩略图、播放主按钮、进度拖拽点、页内主按钮与开关滑块的阴影已移除；阴影现在只出现在对话框、菜单、toast 与大封面。

## 10. Agent Prompt Guide

### 快速 token 速查

```
背景:      bg-surface
侧栏/顶栏:  bg-surface-container-low
卡片/输入:  bg-surface-container
悬停/浮层:  bg-surface-container-high
主文字:     text-on-surface
次文字:     text-on-surface-variant
强调:       primary / on-primary / primary-container / on-primary-container
错误:       error / error-container / on-error-container
成功/警告:  success / warning
分隔线:     border-outline-variant/30
圆角:       8 / 12 / 16 / 28 / full
```

### 可直接使用的指令模板

**新增一个列表页**

> 按 DESIGN.md 实现列表页：外层 `p-6`，标题 `text-lg font-semibold`；列表用固定行高 `p-3`，整行悬停 `hover:bg-surface-container-high`；主行 `text-sm font-medium text-on-surface`，副行 `text-[11px] text-on-surface-variant truncate`；状态徽章 `text-[10px] px-1.5 py-0.5 rounded`；空态用居中 emoji + `text-on-surface-variant` 说明。不要引入新颜色，不要加 hero/footer。

**调整播放栏**

> 按 DESIGN.md 第 4.8 节改播放栏：容器 `bg-surface-container border-t border-outline-variant/40`，默认 96px；播放按钮 56px 圆形 `bg-primary text-on-primary`；其余图标按钮只用 `text-on-surface-variant hover:text-on-surface`；进度条只让已播段使用 `primary`。保持亮/暗两套变量不变。

**换配色 / 换肤**

> 只改 `src/index.css` 中 `:root/.dark` 与 `.light` 的变量，并同步 `--x-rgb`；不改组件里的类名。改完检查 `bg-primary/25`、`border-outline-variant/30` 这类透明类是否仍正确渲染。封面强调色逻辑（`coverColor.ts`）只覆盖 `--primary` 与 `--on-primary`，不要扩展到 surface。

**修一个 UI 小问题**

> 先在第 9 节「Known Gaps」里确认是否属于已知问题；修完只动相关组件，不顺手改字号/圆角/配色体系；补一条对应测试（若涉及逻辑），并跑 `npm run typecheck`。

### 改完自检

- [ ] 亮色与暗色都看过，无「暗色样式漏到亮色」。
- [ ] 没有新增十六进制颜色或 Tailwind 调色板色（green/red/yellow/blue）。
- [ ] 文字层级落在第 3 节的 5 档内。
- [ ] 圆角只用 8/12/16/28/full。
- [ ] 交互控件有 hover / focus / disabled 态，图标按钮有 `title`。
- [ ] 可点击行可 Tab 聚焦、Enter / Space 激活；弹层有 dialog 语义与焦点管理。
- [ ] 没有新增滚动容器、没有横向滚动。
- [ ] `npm run typecheck`、`npm run check:ipc`、`npm test` 通过。
