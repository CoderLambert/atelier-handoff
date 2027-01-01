# Atelier Workbench — 统一 UI 设计契约（`DESIGN.md`）

> 本文档是 Atelier Workbench 宿主前端视觉、布局几何、基础控件与无障碍交互的**唯一权威事实源**（`frontend/DESIGN.md` 仅作兼容跳转）。构建或重构任意前端视图前必须先阅读本规范；静态门禁由 `scripts/checks/ui.mts`（`npm run check:ui`）强制防回退。

Atelier 工作区面向在同一窗口内管理项目、推进对话、核对执行结果、操作 Git/终端与配置自动化任务的桌面用户。默认面向中、大尺寸桌面（`1280×800`、`1440×900`、`1920×1080`），窄窗口通过抽屉与单栏访问同一能力。

## 一、宿主与插件规范边界

- **宿主工作台（`frontend/src/`）**：严格遵守本规范全部令牌、排版、表面层级、组件原语与静态门禁。所有业务模块优先复用 `frontend/src/components/ui/` 与 `frontend/src/components/` 中的共享原语。
- **插件前端（`examples/plugins/*/src/`）**：
  - 优先复用宿主通过 `sdk.ui.components` 透出的共享组件（如 `Button`、`Input`、`Switch`、`CodeViewer`、`SchemaViewer`、`JsonTreeViewer` 等），并消费挂载在 `[data-plugin-id="..."]` 作用域下的 `--ui-*` 语义令牌。
  - 插件私有控件（如 `api-studio` 的 `StudioSelect`）与插件专属样式前缀（如 `.as-*`）归属各插件自身文档与 `docs/plugin-development.md`，不写入本宿主契约。
  - 静态门禁 `scripts/checks/ui.mts` 同步覆盖 `examples/plugins/*/src/` 的基础原生控件检查（禁止新增裸 `<select>`、裸 `<input type="radio">` 与可见裸 `<input type="file">`）。

## 二、页面模式（Surface Modes）

每个视图或面板应归属一种主模式，使信息密度、排版与装饰克制程度与任务匹配：

- **Operate（操作台）**：侧边栏、Git Workbench、终端、请求调试器、配置表单、Schema/工作流编辑器与弹窗。高信息密度、对齐栅格、可预期键盘快捷键、轻量化 chrome、零装饰噪声。
- **Read（阅读面）**：主会话对话流、文档/Diff 预览、Markdown 说明与结构参考。舒适行宽、自适应居中、清晰排版层级、行内代码徽章与语义提示块。

## 三、设计令牌单轨制（Tokens）

主题色板与基础刻度统一定义在 `frontend/src/styles.css`（支持 **Obsidian Studio**、**Atelier Classic**、**Warm Parchment**、**Nordic Frost**、**Rosé Pine Dawn**、**Midnight Slate** 六套内置主题），通过 `@theme inline` 暴露为 Tailwind 语义类。

### 1. 表面与色彩角色（明暗双主题安全）

- 业务样式仅允许使用 `--ui-*` 变量或对应语义类（`bg-background`、`bg-card`、`bg-muted`、`text-foreground`、`text-muted-foreground`、`border-border` 等），**停止新增** `--fg`、`--muted`、`--surface`、`--accent`、`--border-soft` 等旧别名（由 `check:ui` 的 `legacy-token` 规则拦截）。
- 业务样式表与 TSX 中**禁止硬编码色值**（`#hex`、`rgb()`、`hsl()`、`bg-slate-*` 等），统一由 `check:ui` 的 `color` 规则拦截。
- **Token Fallback 显式豁免**：`frontend/src/components/code/monaco-theme-sync.ts` 负责将运行时计算后的 `--ui-*` CSS 变量同步为 Monaco `defineTheme` 所需的 `#RRGGBB[AA]` 色值，其内部的 `DARK_FALLBACK` / `LIGHT_FALLBACK` 静态回退映射表仅在 CSS 变量不可解析时兜底，**显式豁免**裸十六进制色值禁令（不得将该豁免扩散至业务组件或样式表）。
- **终端 ANSI 色板受控豁免**：`frontend/src/features/terminal/terminal-theme.ts` 内的 xterm 16 色 ANSI 标准色板（`black`/`red`/`green`/`yellow`/`blue`/`magenta`/`cyan`/`white` 及 bright 变体）属于终端仿真协议层色彩常量，**受控豁免**裸十六进制色值禁令；前景色、背景色、光标与选区等宿主表面颜色仍须从运行时 `--ui-*` 主题令牌读取。
- 页面严格遵守三层表面层级：
  1. **导航轨表面**：`--ui-sidebar`（左侧栏、辅助轨）
  2. **画布底表面**：`--ui-background`（主内容底面）
  3. **内容与浮层表面**：`--ui-card` / `--ui-popover`（表单容器、卡片、弹窗、下拉菜单）
- 状态语义色（`info`、`success`、`warning`、`destructive`）均配有 `*-soft` 浅底与 `*-border` 描边；正文与状态文字在明暗两套主题下均须满足 WCAG AA 对比度下限（**≥ 4.5:1**），且状态表达必须同时提供文字或图标。
- **等宽数字**：状态码、耗时、字节数、计数、百分比与时间戳统一应用 `font-variant-numeric: tabular-nums`。

### 2. 字号与排版阶梯（锁定 7 档）

使用系统本机中英文无衬线字体（`--font-body` / `--font-display`）与等宽字体（`--font-mono`）。业务样式仅允许使用以下 7 档字号变量，**禁止裸写 `10.5px`、`11.5px`、`12.5px` 等零散像素字号**（CSS 由 `check:ui` 的 `raw-font-size` 规则拦截；TSX 中 Tailwind 任意像素字号 `text-[...px]` 由 `check:ui` 零容忍拦截）：

| 变量          | 尺寸                 | 适用场景                                                 |
| ------------- | -------------------- | -------------------------------------------------------- |
| `--text-2xs`  | `11px` (`0.6875rem`) | 极紧凑徽标、快捷键提示、状态标签（Decision 1A 正式收编） |
| `--text-xs`   | `12px` (`0.75rem`)   | 元信息、时间戳、副标题、辅助说明、表头                   |
| `--text-sm`   | `13px` (`0.8125rem`) | 密集列表项、侧边栏会话、菜单项、标签页                   |
| `--text-ui`   | `14px` (`0.875rem`)  | 常规按钮、输入框、下拉选择器、表单值                     |
| `--text-base` | `15px` (`0.9375rem`) | 会话正文、文档预览、说明段落                             |
| `--text-xl`   | `20px` (`1.25rem`)   | 区块标题、弹窗主标题                                     |
| `--text-2xl`  | `24px` (`1.5rem`)    | 全页管理视图主标题                                       |

### 3. 控件高度、间距与圆角

- **控件高度（4 档）**：`--ui-size-xs`（28px）、`--ui-size-sm`（32px）、`--ui-size-md`（36px，默认）、`--ui-size-lg`（40px）。同一行内的 `Input`、`Select`、`Button` 必须保持同档高度。
- **间距栅格（4px 基准）**：控件内部 `4 / 8 / 12px`，表单字段间距 `16px`，区块分组间距 `24px`，管理页主容器内边距 `28px 32px`。
- **圆角（4 档）**：`--radius-sm`（6px，小标签与列表项）、`--radius-md`（8px，输入框与按钮）、`--radius-lg`（12px，卡片、弹窗与浮层）、`--radius-pill`（9999px，徽标与滚动条滑块）。
- **阴影（2 档）**：轻量边界使用 `1px solid var(--ui-border)` 与 `--ui-shadow`，所有浮层（Dialog / Popover / DropdownMenu / Select）统一使用 `--ui-shadow-overlay`。

### 4. 焦点态与选中态分层规范

- **表单输入与按钮**：聚焦时采用柔和焦点环（`border-ring` + `ring-[3px] ring-ring/20` 或 `ring-ring/25`），普通元素键盘 `:focus-visible` 由 `styles.css` 全局规则提供轻柔细焦环（`1.5px solid var(--ui-focus-outline)`）。
- **菜单项、下拉选项与列表行**：**严禁画 `2px solid` 实线外框**；悬停/高亮使用 `bg-accent`，当前选中项使用 `bg-selected` 配合主色勾选图标或左侧指示条。
- **门禁约束**：业务 CSS 中**禁止手写 `outline: 2px solid`**，同时**禁止在无替代焦点指示器（同规则或对应 `:focus-visible` / `:focus-within` 中的 `box-shadow`、`border-color`、`outline` 等）的情况下写 `outline: none` / `outline: 0`**（由 `check:ui` 的 `focus-outline` 规则零容忍拦截）。

### 5. 全局滚动条规范

- 滚动条样式仅在 `frontend/src/styles.css` 单点定义（`8px` 细轨、透明轨道、圆角悬浮滑块），业务 CSS 中禁止编写 `::-webkit-scrollbar*`、`scrollbar-color` 或非 `none` 的 `scrollbar-width`（由 `check:ui` 的 `scrollbar` 规则强制拦截）。

## 四、页面骨架、布局几何与防溢出规则

| 页面类型       | 典型页面                                 | 容器最大宽度     | 骨架规范                                                          |
| -------------- | ---------------------------------------- | ---------------- | ----------------------------------------------------------------- |
| **阅读流视图** | 主会话对话流                             | `80ch`（居中）   | 正文限宽，代码块与表格在容器内横向滚动                            |
| **管理配置页** | 自动化任务、扩展、智能体、设置、运行记录 | `1160px`（居中） | 统一使用 `PageHeader` + 统一 `Tabs` + `Field` 表单 + `EmptyState` |
| **全宽工作台** | Git Workbench、内置浏览器、终端          | `100%`           | 顶部工具条固定高度，右侧分栏统一头部与边框分隔                    |

关键几何约束：

- **配对表单行**：使用 CSS Grid（`grid-template-columns: minmax(0, 1fr) <fixed>`）而非在 Flex 行中混用 `width: 100%` 控件与 `flex: 1` 兄弟节点。
- **阅读窗格与抽屉**：文档/详情阅读窗格保持自适应居中（如 `width: 100%; max-width: 960px; margin: 0 auto`），确保在 `1440px–1920px` 打开侧边抽屉时不产生割裂空白。
- **紧凑标签栏与状态条**：标签项与元数据徽章设置 `white-space: nowrap; flex-shrink: 0`，容器设置 `min-width: 0; overflow-x: auto`，避免计数标签（如 `Headers (21)`、`120 B`）折成两行。
- **可编辑表格**：表头行与数据行共享完全一致的 CSS Grid 轨道定义，避免窄列（如勾选列）错位。

### 会话页 V2

主会话默认呈现阅读流。活动栏承载工作区入口，项目侧栏承载会话导航，右侧按需打开执行详情或 Git 等工作区工具。活动栏和项目侧栏使用导航轨表面，消息区使用画布底表面。用户消息靠右，以柔和表面区分，助手消息靠左展开，正文使用 `--text-base`。工具摘要、时间和计数使用次级色及 `--text-xs`，工具输入和输出按需展开。会话正文及输入区采用同一居中阅读宽度，正文保持 `80ch` 阅读尺度。

| 场景       | 常规栏位                                   | 窄栏收纳                                   |
| ---------- | ------------------------------------------ | ------------------------------------------ |
| A 日常     | 活动栏、项目侧栏、居中的消息和输入         | 通过活动栏打开项目侧栏，会话保持单列       |
| B 执行     | A 的阅读流与同高的执行详情标题、任务和文件 | 从会话顶部访问详情，消息内保留活动摘要     |
| C Git 并排 | 项目侧栏、紧凑会话与 Git 工作区            | 优先收纳项目侧栏，Git 通过已有面板入口打开 |

C 复用 `GitPanel` 及其分支与提交、工作树、文件变更与提交详情视图，沿用已选分支、提交和已有工作区动作。B 的任务、文件变更和工具活动来自同一会话运行记录。

#### 垂直预算

- 顶部将会话标题、分支和会话级动作合并为一行。侧栏项目头和右侧面板标题与该行对齐。可用高度 ≤ 850px 时，整个顶部标题区（含窗口内嵌标题）占用 44px，消息区从同一条分隔线下开始。
- 编辑器是会话列底部唯一常驻区域。可用高度 ≤ 850px 时，无附件、引用、错误提示的空闲或单行输入区合计 ≤ 68px，计入边框、内外留白和动作。编辑器随草稿、附件或引用增长，长草稿到达限高后在编辑器内部滚动。上下文和执行进度从顶部访问，底部留给编辑、发送和停止。
- 高度按应用渲染视口的 CSS 像素计算。以单会话、单行静态编辑器为基准，从顶部标题区底边量到输入区顶边，测量可滚动消息视口的可用高度。多行草稿或临时审批等状态单独验收。

| 渲染视口    | 顶部和输入区合计上限 | 消息视口最小高度 |
| ----------- | -------------------- | ---------------- |
| `1280×720`  | `112px`              | `608px`          |
| `1366×768`  | `112px`              | `656px`          |
| `1440×900`  | `172px`              | `728px`          |
| `1920×1080` | `175px`              | `905px`          |

常规视口可将文本和输入动作分成两行。紧凑模式先合并输入动作行，再压缩操作区留白。消息行的 `15px` 正文使用 `1.7–1.8` 行距，消息之间用 `16–24px` 间隔，消息内的摘要和正文用 `4–8px` 间隔。顶部边界使用 `1px` 分隔线，输入容器用 `--radius-lg`，行项用 `--radius-sm`。操作优先用 `28/32px` 两档，正文与全局缩放沿用常规视口尺度。

#### 入口与收纳顺序

| 信息和操作           | 常规位置                               | 横向空间不足时                                   |
| -------------------- | -------------------------------------- | ------------------------------------------------ |
| 会话标题、分支       | 顶部靠左，分支紧邻标题                 | 先截断分支，再收入更多菜单，标题保留可读前缀     |
| 上下文用量、任务     | 顶部操作区，用量和运行详情各有入口     | 去掉说明文字，运行详情保留图标，用量可进更多菜单 |
| 搜索、工作台、Git    | 顶部与活动栏                           | 先收文字，再从更多菜单或现有全局入口访问         |
| 模型、权限           | 输入区动作，紧邻发送                   | 先去掉次级标签，再放入输入区选项                 |
| 记忆、插件、附件等   | 项目入口、对应插件槽位和输入区添加入口 | 同一作用域内放入项目、会话或输入区的更多菜单     |
| 停止、发送、打开菜单 | 输入区主操作及各自工具条末端           | 保留可操作目标及本地化名称                       |

- 容器宽度决定会话标题、输入和执行详情的布局。以 320px、460px 会话容器验证长标题、分支、模型名、输入内容及代码块：常用动作保留稳定位置，次要动作折入可键盘访问的菜单，图标保持本地化名称和提示，长文本在自身范围内截断或滚动。页面与会话容器均无横向溢出。
- 1440px 全窗优先显示项目侧栏和已有工具面板，1280px 全窗并排时先收纳导航或工具的次级信息。460px 会话列先收长分支和次要操作文字，320px 会话列收起其余非主操作。Tab 到达主操作和溢出入口，Enter 打开或执行，方向键浏览菜单，Esc 关闭并返回触发器。
- 侧栏支持项目切换、新建、搜索和会话列表。会话行以标题为主，时间与状态靠外侧对齐，长标题截断后仍能读到状态。当前会话以语义选中色和字重区分，运行中与未读通过不同的图标或状态文字辨识，键盘焦点保留可见焦点环。
- 执行详情按需展开任务、文件变更和最近的工具调用。压缩或关闭面板时可继续在会话内阅读工具摘要并从顶部再次打开详情。会话、侧栏及右侧工具分别滚动，窗口变窄时通过面板入口访问隐藏内容。

#### 主题状态

Atelier Classic 与 Midnight Slate 使用同一语义映射，颜色由各自主题提供。

| 状态         | 令牌和表达                                                              |
| ------------ | ----------------------------------------------------------------------- |
| 阅读和次要字 | `--ui-foreground`、`--ui-muted-foreground`，分隔线 `--ui-border-subtle` |
| 悬停         | `--ui-accent` / `--ui-accent-foreground`                                |
| 当前或选中   | `--ui-selected` / `--ui-selected-foreground`，加字重、指示或选中语义    |
| 焦点         | `--ui-focus-outline` 与原语的 `--ui-ring`，焦点反馈保持行高             |
| 禁用         | 原语禁用语义和次要前景，禁用原因通过周边文字或可访问说明表达            |
| 错误         | `--ui-destructive`、`--ui-destructive-soft`，配错误文字或具名图标       |

用简体中文和英文分别检查标题、状态、选项、提示及溢出菜单，验证缩放和主题切换后仍可操作。

## 五、共享宿主 UI 原语体系（`frontend/src/components/ui/`）

业务模块（`features/`、`app/`）负责布局与业务状态，**不重复实现基础控件外观，禁止回退未样式化原生表单控件**：

- **已有基础原语**：`Button`、`Badge`、`Input`、`Textarea`、`Select`、`Switch`、`Dialog`、`Popover`、`DropdownMenu`。
- **骨架与表单组合原语**：
  - `Tabs` / `TabsList` / `TabsTrigger` / `TabsContent`：提供 `underline`（页内主切换）与 `pill`（紧凑分段切换）两种变体，内置键盘左右/Home/End 导航。
  - `Field` / `FieldLabel` / `FieldDescription` / `FieldError`：统一表单字段标签（`13px / 500`）、辅助说明（`12px` 次级色）与错误提示（`destructive`）。
  - `PageHeader`：统一管理页顶部标题区（可选图标徽章 + 主标题 + 一句话副标题 + 右侧筛选与主操作区）。
  - `EmptyState`：统一空数据状态（图标 + 标题 + 说明 + 可选主操作按钮）。
  - `Separator`：统一水平/垂直细分隔线（`bg-border-subtle`）。
- **原生表单控件门禁（零未样式化 OS 默认控件）**：
  - **下拉与多行文本**：禁止在业务层直接使用 `<select>`、`<textarea>` 与文本类 `<input>`，统一使用共享 `Select`、`Textarea`、`Input`。
  - **互斥单选（2–6 项）**：使用分段切换（`Tabs` pill / `role="radiogroup"` + `role="radio"`），禁止裸 `<input type="radio">`（`check:ui` 零容忍拦截）。
  - **原生按钮显式 `type`**：所有原生 `<button>` 须显式声明 `type="button" | "submit" | "reset"`（`check:ui` 的 `button-type` 规则零容忍拦截）。
  - **文件选择**：使用自定义按钮或 `<label>` 触发隐藏文件输入（`hidden`、`sr-only` 或 `style={{ display: 'none' }}`），禁止渲染可见的裸 `<input type="file">`。
  - **复选框**：宿主禁止裸 `<input type="checkbox">`（`check:ui` 零容忍拦截）；插件存量由 `scripts/checks/plugin-ratchet.json` 的 `rawCheckbox` 只减不增棘轮管控。
  - **数字输入**：隐藏系统原生微调箭头并应用 `tabular-nums`。
- **浮层默认值**：`DropdownMenuContent` 与 `PopoverContent` 统一 `rounded-lg`、`sideOffset={8}`、`collisionPadding={12}`、内缩 `bg-border-subtle` 分隔线与柔和悬停态。
- **图标约定**：统一使用 Lucide 具名图标（常规 `16px`，关键导航 `18px`）；纯装饰图标标 `aria-hidden="true"`，独立图标按钮必须提供本地化 `aria-label`（由 `check:ui` 的 `icon-label` 规则强制拦截）。

### 会话紧凑组合

| 能力       | 已有组件与组合                                        | 消费位置                         |
| ---------- | ----------------------------------------------------- | -------------------------------- |
| 工作工具栏 | 弹性标题、`Button` 的 `xs` / `icon-xs` 档、溢出触发器 | 会话顶部、侧栏顶部、编辑器动作区 |
| 操作分组   | 语义命名的布局容器、`gap` 与 `border-border-subtle`   | 顶部会话动作、编辑器选项         |
| 面板标题   | 标题元素、`Button`、`AppTooltip`                      | 侧栏、会话和执行详情             |
| 紧凑列表   | 既有列表和行，行内标题 `min-w-0 truncate`、全文提示   | 会话列表、文件变更               |
| 工具活动   | 既有工具行与展开控件，时间和图标保持固定宽度          | 消息正文、执行详情               |
| 状态       | 语义 `Badge` 或具名状态图标，计数用等宽数字           | 选中会话、任务进度、工具执行     |
| 用量       | 具名 `Button` 与 `Popover`，详情从已有统计数据渲染    | 会话顶部                         |

主操作按钮为收缩行预留固定宽度。`AppTooltip` 包住实际按钮，标题从单一提示读取全文。动作列表可组合 `DropdownMenuTrigger asChild`、`AppTooltip` 与紧凑按钮，带详情的选项组合 `PopoverTrigger asChild` 与同样的触发按钮。组件默认档继续供已有页面使用。

## 六、动效与交付门禁

- **动效时长**：悬停与按下 `120ms`（`--motion-feedback`），选中与局部过渡 `160ms`（`--motion-fast`），较大反馈 `220ms`（`--motion-base`），统一缓动 `--ease-standard`。系统开启 `@media (prefers-reduced-motion: reduce)` 时立即呈现。
- **提交前验收**：
  1. `npm run check`（含 `check:ui`、`check:i18n`、`tsc`）与 `npm run check:headers -- --base origin/main` 全部通过，`scripts/checks/plugin-ratchet.json` 只减不增。
  2. `npm run format:check`（或改动文件 `npx prettier --check`）与 `npm run build` 通过；涉及插件前端时同步通过 `npm run build:plugins && npm run check:plugins`。
  3. 界面改动在 `1280×800` 与 `1440×900` 视口下核查明/暗主题对比度、真实长内容防溢出与键盘 `:focus-visible` 焦点环。
