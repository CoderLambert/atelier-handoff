# Code Explorer IDE vs. VS Code 竞品分析与后续演进规划

- **日期**：2026-12-20
- **状态**：规划留档（依赖 `docs/decisions/2026-12-20-workbench-slot-composition.md` Phase 1 宿主混用底座）
- **分析基准**：基于 `examples/plugins/code-explorer-ide`、`examples/plugins/git-release-pilot` 与 `frontend/src/components/code/`（Monaco + LSP 桥接）当前源码盘点

---

## 1. 产品定位校准

在 Atelier Handoff 这类 AI Agent 工作台中，开发者使用内嵌代码工作台的核心任务流不是「从零手写十万行代码」，而是：

> **审阅 AI 改动 → 全局检索与批量修正 → 精修局部代码 → 核对 Diff 与 LSP 诊断 → 携带精确代码位置回到对话继续迭代**

因此，产品策略应当遵循 **「高频编辑链路对齐 VS Code，重型工程能力保持克制，已有插件能力直接混用」**：
- **必须做透**：文件树基础操作（CRUD）、全局搜索与替换、单文件查找替换入口、快速打开（`⌘P`）、无滚动条多标签管理、问题/引用精准预览。
- **直接复用其他插件**：Git Diff / Commit / Release 复用 `community.git-release-pilot`；终端复用内置 `atelier.terminal`；任务脚本复用 `community.task-runner`。
- **刻意不做（反臃肿边界）**：DAP 断点调试器、复杂 Git Rebase/Graph 图形化、插件市场嵌套、默认开启 Minimap。

---

## 2. 现有底座盘点（避免重复造轮子）

| 层级 | 已具备能力 | 明确缺口 |
| :--- | :--- | :--- |
| **宿主 Monaco 编辑器** (`code-editor-monaco.tsx` / `monaco-lsp-bridge.ts`) | 单文件内置 Find/Replace（`⌘F`/`⌘H`）、多光标、代码折叠、保存（`⌘S` + 409 冲突保护）、LSP 定义跳转（`F12`）、查引用（`⇧F12`）、悬停文档、实时诊断波浪线 | 工具栏缺少显式「查找/替换」触发入口；缺少「选区发送到当前对话」动作；尚未接入 `documentSymbol` 大纲 |
| **插件后端 Worker** (`code-explorer-ide/worker/index.mjs`) | `fs.listDir` / `fs.readFile` / `fs.stat`、`search.grep`（支持正则/大小写）、`git.status` / `git.diff` / `git.log` | 缺文件增删改（`fs.createFile` / `fs.createDir` / `fs.rename` / `fs.delete`）；缺全局替换（`search.replace`）与 include/exclude glob 过滤 |
| **同仓兄弟插件** | `git-release-pilot` 已有完整 Diff / Commit / Changelog；内置 `atelier.terminal` 已有完整 PTY 终端 | 尚未通过宿主 `ide-sidebar` / `ide-bottom-panel` 槽位混排到同一工作台 |

---

## 3. VS Code 高频能力竞品比对矩阵

| 能力维度 | VS Code 标杆体验 | 当前 Code Explorer 现状 | 改进方案 | 优先级 |
| :--- | :--- | :--- | :--- | :--- |
| **全局搜索与替换** | 独立搜索侧栏：搜索框 + 可展开替换框 + `Aa`/`ab`/`.*` 开关 + 包含/排除路径 + 分组逐条/批量替换 | 仅只读 `search.grep`，且在外部独立 Surface，无替换与路径过滤 | 收入 `ide-sidebar`「搜索」Tab；补齐可展开替换框、`Aa/ab/.*` 开关、glob 过滤，支持带确认的单条与按文件批量替换 | **P0** |
| **单文件查找替换** | `⌘F` 查找 / `⌘H` 替换内嵌浮条 | Monaco 已原生支持，但工具栏无入口，不记快捷键易遗漏 | 工具栏补齐「查找/替换」图标按钮，直接调用 Monaco `actions.find` / `editor.action.startFindReplaceAction` | **P0** |
| **文件树 CRUD 与导航** | 侧栏顶栏支持新建文件/目录、定位当前文件、全部折叠；右键/行内支持重命名与删除 | 仅支持只读浏览与置顶 | 文件树顶栏补齐「新建文件 / 新建目录 / 定位当前文件 / 全部折叠 / 刷新」；行内支持重命名与带确认删除 | **P0** |
| **快速打开 (`⌘P`)** | 顶栏模糊搜文件名直达，优先排已打开与近期文件 | 需在目录树逐层手动展开 | 全屏工作台顶栏提供 `⌘P` 模糊搜索弹框，优先命中已打开标签与近期变更文件 | **P0** |
| **多标签栏交互** | 无丑陋原生滚动条，支持滚轮横滚、同名消歧、下拉速查全部标签 | 已完成同名父目录消歧与批量关闭，仍保留原生横向滚动条 | 彻底隐藏原生滚动条，改为边缘渐隐 + 滚轮横滚 + 溢出 `‹`/`›` 箭头 + 右侧 `N ▾` 标签速查与批量清理菜单 | **P0** |
| **Git 变更与 Diff 审阅** | 侧栏源代码管理 + 主区并排 Diff | `code-explorer-ide` 内部重复维护了一套简陋 `GitInspectorSurface` | **删除重复实现**，通过宿主 `ide-sidebar` 与跨插件命令直接混用 `community.git-release-pilot` | **P0（复用）** |
| **内嵌终端与任务** | 底部面板与 Problems 同排切换 | 终端独立在宿主抽屉，未与代码工作台融合 | 通过宿主 `ide-bottom-panel` 混用内置 `atelier.terminal`（`keepAlive: true`）与 `task-runner` | **P0（复用）** |
| **文件大纲 (Outline)** | 侧栏底部可折叠 `OUTLINE`，快速定位函数/组件/类 | 缺失 | 在「文件」侧栏底部增加可折叠大纲区块（优先消费 LSP `documentSymbol`，无 LSP 时降级轻量符号提取） | **P1** |
| **AI 会话双向联动** | 依赖第三方扩展 | 仅单向打开文件 | 编辑器选中代码后支持一键「引用到当前对话」（携带 `path:L11-L25` 回填会话输入框并切回对话）；侧栏标出本轮 AI 修改文件 | **P1** |
| **双语文案跟随宿主** | 跟随全局语言包 | 宿主中文，插件文案硬编码英文 | 增加轻量中英文词典（跟随 `document.documentElement.lang` 自动切换） | **P1** |
| **重型 IDE 能力** | DAP 调试器、Minimap、Git Graph、无限嵌套分屏 | 暂无 | 暂缓，保持工作台轻量与专注 | **P2（暂缓）** |

---

## 4. 目标全屏工作台侧边栏与编辑区规划

落地宿主槽位混用（Phase 1）后，全屏工作台的最终信息架构如下：

1. **顶部工作台条（宿主统一提供）**：
   - 左：`← 返回对话 · <来源会话名> [Alt+\]`（带后台 AI 运行/完成状态点）+ 侧栏折叠按钮（`⌘B`）+ 项目/分支标识；
   - 右：`⌘P 快速打开文件或符号...` 触发框。
2. **左侧组合栏（`ide-sidebar`，可拖拽 200–380px）**：
   - **文件（`code-explorer-ide`）**：顶栏 CRUD 快捷按钮 + 全高文件树 + 底部可折叠「大纲（Outline）」；
   - **搜索（`code-explorer-ide`）**：VS Code 式搜索与替换面板（含大小写/全词/正则与路径过滤）；
   - **变更（`git-release-pilot` 混入）**：分支状态、已暂存/工作区变更、提交入口；
   - **置顶（`code-explorer-ide`）**：手动置顶文件 + 当前会话 AI 读写文件快捷列表。
3. **右侧主编辑区（`ide-main`）**：
   - 无滚动条多插件共享标签栏（源码页与 Git Diff 页混排）；
   - 精简文件工具栏（弱化目录前缀 + 粗体文件名；右侧三层分组：`保存`（仅脏态高亮）/`引用`/`查找替换`｜`换行`/`对比 Diff`｜`置顶`/`复制路径`/`重载` + 选区「发送到对话」）；
   - 全高 Monaco 编辑器。
4. **底部组合面板（`ide-bottom-panel`，可拖拽调高/最大化）**：
   - `问题`（`code-explorer-ide`）｜`引用`（`code-explorer-ide`，带源码行预览）｜`终端`（内置 `atelier.terminal`，保活）｜`任务`（`task-runner` 混入）。

---

## 5. 后续执行清单（按依赖顺序）

1. **前置**：完成 `docs/decisions/2026-12-20-workbench-slot-composition.md` 中的 **Phase 1 宿主混用底座**。
2. **P0 核心编辑闭环**：
   - Worker 补充 `fs.createFile` / `fs.createDir` / `fs.rename` / `fs.delete` 与 `search.replace`（含路径白名单防越界校验与单测）；
   - 实现左侧「文件树 CRUD」与「搜索替换」面板、顶栏 `⌘P` 快速打开、无滚动条标签栏与单文件查找替换按钮；
   - 清理 `code-explorer-ide` 内重复的 `GitInspectorSurface`，改为调用 `git-release-pilot`。
3. **P1 增效与差异化**：
   - 接入文件大纲（Outline）、选区「引用到当前对话」回填联动、以及中英文双语自动跟随。
