# ADR：宿主工作台槽位混用与跨插件编排架构设计

- **日期**：2026-12-20
- **状态**：已定稿（待分阶段实施）
- **关联文档**：`docs/code-explorer-vscode-comparison.md`、`docs/plugin-development.md`
- **涉及模块**：`shared/plugins/types.ts`、`frontend/src/app/plugins/`、`examples/plugins/code-explorer-ide/`、`examples/plugins/git-release-pilot/`、`examples/plugins/task-runner/`

---

## 1. 背景与问题

当前 `Code Explorer IDE` 的文件树通过 `sidebar-section` 插槽寄生在宿主会话侧栏底部，存在三类结构性瓶颈：

1. **空间与动线冲突**：文件树被压缩在会话列表底部约 220px 区域，而源码编辑器与会话流争夺主视口；深度阅读与编辑多文件需要独占全屏的 VS Code 式三区布局。
2. **多插件能力重复建设**：仓库内已有 `community.git-release-pilot`（Live Diff、Commit、Changelog、Release Studio）、内置 `atelier.terminal`（PTY 终端）与 `community.task-runner`（任务运行），但 `code-explorer-ide` 仍重复维护了一套 `GitInspectorSurface`，且无法在同一个工作台内与终端、Git、任务面板混排。
3. **跨插件协作能力受限**：`frontend/src/app/plugins/host-sdk/trusted-loader.ts` 中 `sdk.ui.openSurface` 目前强制绑定当前插件自身的 `plugin.id`，尚不支持安全的跨插件命令调用与共享工作台槽位混排。

---

## 2. 核心架构决策：宿主拥有「工作台壳」，插件只贡献「视图块」

对比两种方案后，明确采用 **宿主统一编排（方案 B）** 而非「插件内嵌插件（方案 A）」：

- **布局权归宿主**：宿主提供标准化的全屏可组合工作台壳（`WorkbenchShell`），统一托管**黄金四区**（左侧栏 / 右侧主编辑区 / 底部面板 / 底部状态栏）、折叠与拖拽调宽/调高、尺寸持久化、无滚动条多标签栏以及左上角「返回对话」导航。
- **内容权归插件**：外部 Tier 2 插件（`code-explorer-ide`、`git-release-pilot`、`task-runner` 等）与内置宿主模块（`atelier.terminal` 等）彼此完全解耦，仅向宿主槽位贡献视图与命令。
- **收益**：
  - 任意启用/禁用插件时，对应 Tab 自动出现或收敛，零白屏、零依赖报错；
  - 主区标签天然支持源码编辑页与 Git Diff / Release 页混排；
  - 内置 PTY 终端零重复代码直接融入底部面板。

---

## 3. 宿主层增量设计（基于现有运行时最小扩展）

### 3.1 扩展标准组合槽位（`shared/plugins/types.ts`）

在现有 `pluginSlotIds`（`composer-toolbar`、`status-bar`、`sidebar-section`、`bottom-drawer`、`terminal-toolbar`、`terminal-sidebar`）中新增 3 个工作台槽位：

| 槽位 ID | 渲染位置 | 典型混排贡献者 | 布局托管特性 |
| :--- | :--- | :--- | :--- |
| `session-topbar` | 会话页右上角顶栏（左邻 `Ctrl+Shift+K`） | 工作台快切入口 `</> 代码工作台 · 3 [Alt+\]` | 紧凑胶囊，零换行，点击直达全屏工作台 |
| `ide-sidebar` | 全屏工作台左侧可折叠/拖拽栏（200–380px） | `code-explorer-ide`（文件树/搜索替换/置顶）、`git-release-pilot`（变更与提交）、后续 `project-memory` | 按 `order` 排序渲染为统一 Tab；支持 `Cmd/Ctrl+B` 折叠 |
| `ide-bottom-panel` | 全屏工作台底部可折叠/拖拽抽屉 | `code-explorer-ide`（问题/引用）、`atelier.terminal`（内置 PTY 终端）、`task-runner`（任务） | 按 `order` 排序渲染为统一 Tab；支持 `Ctrl+\`` 呼出与最大化 |

槽位注册元数据增量字段：
- `icon?: PluginIconName`：用于侧栏/底栏紧凑 Tab 图标展示；
- `keepAlive?: boolean`：**保活开关**。为 `true` 时切换 Tab 采用 `display: none` 隐藏而非卸载 DOM，保证 PTY 终端进程与全局搜索结果不丢失；
- `badge?: () => number | string | null`（可选）：动态角标（如 Git 变更数、LSP 错误数），数字统一使用 `tabular-nums`。

### 3.2 内置模块槽位适配器（`frontend/src/app/plugins/registry.ts`）

利用现有预留的 `builtinPluginAdapters` 桥接宿主内置能力：
- 当 `environment.supportsPtyTerminal === true` 且 `atelier.terminal` 启用时，由宿主自动向 `ide-bottom-panel` 注册内置终端视图（`keepAlive: true`），复用现有终端组件并自动绑定当前 `projectId` / `sessionId`。
- 由此，工作台底部面板天然形成 `问题 | 引用 | 终端 | 任务` 的统一体验，零重复造轮子。

### 3.3 跨插件协作总线与共享主区标签

1. **跨插件命令调用（`sdk.commands.execute`）**：
   - 在 `AtelierHostSDK` 新增 `commands.execute(qualifiedId: string, args?: unknown): Promise<CommandResult>`（如 `community.git-release-pilot:open-diff`）。
   - 宿主负责权限校验与生命周期路由；目标插件未安装或已禁用时确定性返回 `{ ok: false, reason: 'unavailable' }`，调用方据此隐藏入口或优雅降级。
2. **主区共享多插件标签栏（`PluginSurfaceRegistry`）**：
   - 支持声明 `hostGroup?: 'ide-main'`，让 `code-explorer-ide` 打开的源码文件标签与 `git-release-pilot` 打开的 Diff / Release 标签共享同一条**无原生滚动条标签栏**（支持滚轮横向滚动、左右边缘渐隐、溢出 `‹`/`›` 微调、同名父目录消歧、以及右侧 `N ▾` 已打开标签速查与批量清理菜单）。

### 3.4 会话 ↔ 全屏工作台双向快切（`workbenchNavigationStore`）

- **进入记录**：从会话页点击右上角 `session-topbar` 入口（或按 `Alt+\`）进入全屏工作台时，记录来源上下文 `{ sessionId, projectId, sessionTitle }`。
- **左上角上下文返回胶囊**：`WorkbenchShell` 顶部最左侧常驻 `← 返回对话 · <会话标题> [Alt+\]`；实时订阅来源会话的运行态，后台 AI 生成中显示呼吸状态点，生成完成转为就绪提示点，避免用户反复切回对话盯进度。
- **对称快捷键 `Alt+\`**：在会话页按一次进入全屏工作台（保持上次标签与光标），在工作台再按一次返回原会话（保持输入框草稿与消息滚动条）。

---

## 4. 插件参与混用的 5 条固定规则（开发者契约）

任何内置或外部插件接入工作台混用布局，必须严格遵守以下 5 条红线：

1. **只声明「去哪儿」，绝不管「外框与尺寸」**
   - 仅在 manifest 中声明 `slot`、`order`、`icon`、`keepAlive`；根容器一律 `width: 100%; height: 100%; min-width: 0; min-height: 0` 填充宿主容器。
   - 严禁插件自行渲染外部边框、拖拽手柄或全局 `position: fixed` 遮挡层。
2. **严禁插件间直接依赖**
   - 禁止插件 A `import` 插件 B；跨插件协作只能走宿主 `sdk.commands.execute`，且必须妥善处理 `{ ok: false, reason: 'unavailable' }` 降级态。
3. **样式强制作用域 + 语义 Token 唯一真源**
   - 所有 CSS 必须限定在 `[data-plugin-id="..."]` 下，颜色/边框/圆角/字体全部消费宿主 `--ui-*` 语义变量，确保多插件混排时浅/深色主题视觉统一。
4. **状态按 `projectId` 隔离 + 确定性卸载清理**
   - 所有打开的标签、搜索词、草稿与订阅按 `projectId` 分桶，通过 `activate(sdk)` 返回的 disposable 自动释放；切换项目或停用插件时零串台、零泄漏。
5. **保活与快捷键显式声明**
   - 有持久进程或上下文的视图（如终端、搜索）显式声明 `keepAlive: true`；全局/工作台快捷键统一经由宿主注册表调度，防止键位冲突。

---

## 5. 稳健性与防复杂化工程保障

1. **三层物理边界**：
   - `shared/plugins/types.ts`（纯序列化契约，零 UI/Node 依赖）；
   - `frontend/src/app/plugins/`（通用编排层：注册表、布局状态机、错误边界，**严禁出现任何业务概念**）；
   - `examples/plugins/<name>/`（独立业务插件与纯状态机）。
2. **克制布局模型**：固定「左栏 / 主区 / 底栏 / 状态栏」黄金四区，不引入无限嵌套分屏树，以 10% 的实现复杂度覆盖 95% 的真实 IDE 场景。
3. **单点故障隔离**：每个槽位项与主区标签独立包裹 `PluginErrorBoundary`，单插件异常仅在自身面板提示重载/禁用，绝不拖垮工作台或后台 AI 会话。
4. **纯状态机单测 + 仓库自动化门禁**：布局切换、热卸载回退、导航返回栈、标签消歧全部抽离为无 UI 纯函数并覆盖 `node:test`；叠加 `check:architecture`、`check:type-safety`、`check:ui`、`check:plugins` 强制守护。

---

## 6. 分阶段实施计划与验收标准

- **Phase 1（宿主混用底座）**
  - 扩展 `shared/plugins/types.ts` 新增 3 个槽位与 `keepAlive` / `icon` 字段；
  - 实现 `workbenchNavigationStore`、`session-topbar` 渲染点、`Alt+\` 对称快切与 `WorkbenchShell`；
  - 开放 `sdk.commands.execute` 跨插件调用；通过 `builtinPluginAdapters` 将 `atelier.terminal` 接入 `ide-bottom-panel`。
  - **验收**：单测覆盖槽位注册/热卸载回退/导航返回/跨插件降级；`check:architecture` / `check:type-safety` / `check:ui` 全绿。
- **Phase 2（`code-explorer-ide` 迁移与核心编辑升级）**
  - 移除 `sidebar-section` 寄生槽与重复的 `GitInspectorSurface`；
  - 接入 `ide-sidebar`（文件树+CRUD+大纲、全局搜索替换、置顶）、`ide-main`（无滚动条多标签源码编辑器）与 `ide-bottom-panel`（问题/引用）。
- **Phase 3（多插件混排闭环）**
  - `git-release-pilot` 贡献 `ide-sidebar` 变更面板与 `open-diff` 命令；
  - `task-runner` 贡献 `ide-bottom-panel` 任务面板；
  - 在浅/深双主题下完成无头 Chromium 视觉验收与全仓库回归。
