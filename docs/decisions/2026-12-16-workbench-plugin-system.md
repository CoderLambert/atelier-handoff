# 工作台插件系统（Workbench Plugin System）架构决策

## 问题与范围

当前 `atelier-handoff`（基线 `origin/main@08df0e7`，SQLite `LATEST_SCHEMA_VERSION = 29`）已经具备面板静态契约（`frontend/src/panel-sdk.ts`、`frontend/src/app/panels/registry.ts`）、一级导航注册表（`frontend/src/app/navigation-registry.ts`）、共享动作契约（`shared/actions/`）、桌面桥接协议（`shared/desktop/`、`shared/desktop-rpc/`）以及面向 GitHub 仓库的包解析底座（`server/infra/skills/github-skill.ts`），但工作台在内置模块治理与外部定制扩展上仍存在以下核心缺口：

1. **入口体系分裂与核心文件耦合**：`Chat / Tickets / Extensions / Agents / Schedules` 位于最左侧 `48px` 的 `ActivityRail`，而 `Git / Terminal / Browser` 硬编码在顶栏 `frontend/src/app/workspace/toolbar.tsx`；每新增一个功能视图需同步翻改顶栏、左栏、4 处路由白名单、面板编排（`use-workspace-panel.ts`）、快捷键与后端 MCP 工具注册表。
2. **不支持运行时动态启停与确定性资源回收**：内置模块无法按全局或按项目关闭；`useTerminalCapabilities()` 启动期无条件发起轮询；关闭功能时缺乏统一的路由回退、活跃 PTY 终止与 Worktree 锁释放、Electron 主进程 `WebContentsView` 真销毁，以及关联领域 MCP 工具（`browser-tools` / `ticket-tools` / `schedule-tools` / `workbench-action-tools`）的一致性门控。
3. **缺少「客户端免改代码、支持 GitHub 链接直装」的独立插件能力**：除本仓库直接编写的核心功能外，用户与团队需要能够不修改客户端源码、不重编译安装包，直接通过 **GitHub 仓库链接**（或本地开发目录）安装带自定义 UI（如 Todo 看板、项目笔记、业务仪表盘）、持久化存储与 AI 协同工具的独立工作台插件。

### 明确职责边界：Workbench Plugin System vs. 现有 `extensions`

| 维度         | 现有 `extensions`（`features/extensions` + `server/modules/extensions` + `shared/extensions/`）             | 新建 **Workbench Plugin System**（`shared/plugins/` + `frontend/src/app/plugins/` + `server/modules/plugins/`）      |
| ------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **服务对象** | **纯 Agent 提示词与协议生态**：Skills（`SKILL.md`）、用户外部 MCP Servers、Tool Bindings、Skill 继承        | **带工作台 UI 与跨端生命周期的功能插件**：内置核心模块（Git/Terminal/Browser 等）+ 外部独立安装插件（如 Todo 看板）  |
| **运行位置** | 无自定义工作台视图，由 `server/infra/skills/` 与 Claude Agent SDK 在会话执行期注入模型                      | 横跨工作台 `ActivityRail` / 主视图 / 右侧面板 / 快捷键 + 通用 `PluginStorage` + Runtime 路由/MCP 工具 + Desktop 宿主 |
| **交集桥接** | 外部插件安装器直接复用 `server/infra/skills/github-skill.ts` 与 `github-public-auth.ts` 的 Git 树拉取与校验 | 工作台插件启用时可向会话动态贡献受开关门控的 UI Action 与领域 MCP 工具；不接管 `SKILL.md` 发现或继承模型             |

---

## 两类插件模型与选型准则（`builtin` vs. `external`）

本系统同时支持**内置源码插件**与**外部独立安装插件**，共享同一套 `PluginManifest` 声明模型、`ActivityRail` 入口、全局/项目级开关与通用 `PluginStorage`，按以下准则明确分工与选型：

| 维度             | **类型一：内置源码插件（`tier: 'core' \| 'builtin'`，本仓库直接编写）**                                      | **类型二：外部独立插件（`tier: 'external'`，客户端免改代码 / GitHub 链接直装）**                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **典型代表**     | `Git`、`Terminal`、`Browser`、`Tickets`、`Schedules`、`SideChat`、`Plan`                                     | `Todo 看板`、项目随手记、Prompt 模板库、API 调试器、工时统计、团队内部系统看板                                                               |
| **开发与分发**   | 在本仓 `frontend/src/features/*` 与 `server/modules/*` 直接用 TS/TSX 编写，随桌面客户端统一编译分包          | **客户端零代码改动、零重编译**：独立 GitHub 仓库（含 `atelier-plugin.json` + 预构建 `ui/` + 可选 `server/`），粘贴 GitHub URL 或本地路径即装 |
| **UI 渲染方式**  | **宿主原生 React 直连**（`BuiltinPluginAdapter`）：零边界共享宿主 React 树、shadcn/ui、TanStack Query、Redux | **无同源特权的沙箱 Web 容器**（`<iframe sandbox="allow-scripts">` + `@atelier/plugin-sdk` Bridge）或 `json-render` 声明式卡片；技术栈不限    |
| **系统底层权限** | 可经受控桥接操作 Electron 原生窗口视图（如 `WebContentsView` 挖洞叠加）、本机 PTY 与 `DevelopmentWorktrees`  | **严格权限沙箱**：无 `window.atelierDesktop` / `window.atelierRpc`；仅通过 `MessageChannel` 调用已授权的存储、上下文、通知与后端工具接口     |
| **后端与 AI**    | 通过 `defineServerPlugin` 直接挂载 Runtime 路由与内置 MCP 工具                                               | 优先用零进程的**声明式 `storageTools`** 让 AI 直接读写插件看板数据；复杂逻辑经授权在独立 Node.js `child_process.fork()` Worker 中运行        |

### 选型判断口诀（何时写在本仓库 vs. 何时做成独立外部插件）

- **选择「内置源码插件（`builtin`）」——当满足任一条件时**：
  1. 需要操控 Electron 原生视图层级（如 `WebContentsView`）或深度耦合 Runtime 核心内部状态/进程锁（如 PTY 生命周期、Git Worktree 租约、主会话流式草稿）；
  2. 属于所有 Atelier 用户开箱必备的基础设施，且必须与主界面共享高频 React 状态或跨平台安装包验收。
- **选择「外部独立插件（`external`）」——当满足以下特征时**：
  1. 属于个性化定制、垂直工作流或团队自研扩展（如 **Todo 看板**、自定义仪表盘、外部 SaaS 集成），希望不改主仓代码即可独立迭代；
  2. 希望通过一个 **GitHub 仓库链接**直接分享给其他客户端一键安装/升级，或在本机挂载独立目录热开发；
  3. 所需能力可由「自定义 Web UI（主视图/右侧面板）+ 结构化持久化（`PluginStorage`）+ 向 AI 暴露业务 MCP 工具 + 可选隔离 Worker 脚本」完整表达。

---

## 查阅来源

### 1. 仓库内部规范与源码核查

- `AGENTS.md`、`.claude/rules/{frontend,features,desktop,api,state,database,technical-decisions}.md`、`.claude/skills/atelier-electron/SKILL.md`
- 既有 ADR：`docs/decisions/2026-11-27-right-tool-panels.md`、`docs/decisions/2026-12-03-unified-workbench-actions.md`、`docs/decisions/2026-12-03-desktop-typed-rpc.md`、`docs/panel-development.md`
- 现状代码盘点：`frontend/src/app/panels/{registry,panel-host,use-workspace-panel,workspace-right-panel}.ts(x)`、`frontend/src/app/workspace/{workspace,toolbar,activity-rail,use-shortcuts,state,router}.ts(x)`、`frontend/src/features/terminal/hooks/use-terminal-workspace.ts`、`shared/desktop/browser.ts`、`shared/workspace/workspace-location.ts`、`server/db/connection.ts`（`LATEST_SCHEMA_VERSION = 29`）、`server/infra/skills/{github-skill,github-public-auth,package}.ts`、`server/infra/desktop/browser.ts`、`server/modules/terminal/manager.ts`、`server/modules/runs/mcp-tools/{workbench-action-tools,browser-tools,ticket-tools,schedule-tools}.ts`、`desktop/browser/controller.mts`、`scripts/checks/{import-boundaries,architecture}.mts`

### 2. 官方文档与成熟开源方案对照

- **Visual Studio Code Extension Architecture**（`microsoft/vscode`）：
  - 借鉴：`contributes` 多挂载点声明清单、左侧 Activity Bar 统一入口、以及外部不受信后端代码的独立子进程隔离。
  - 差异化优化：VS Code 把内置 Git 等模块也塞进隔离宿主导致 UI 只能画受限 TreeView 或笨重 Webview，且禁用插件常需 `Reload Window`；本方案采用**双轨适配器**——内置模块保持原生 React 零损耗直连，外部插件走免编译 GitHub 直装 + 沙箱 iframe Bridge，且两类插件均由服务端协调实现**免重载窗口的热停用与资源真销毁**。
- **Obsidian Community Plugins & GitHub Direct Install 模型 + Electron 安全规范**：
  - 借鉴 Obsidian 基于 GitHub 仓库直装独立插件的极简分发体验，但规避其「外部插件直接跑在主渲染进程拥有完整 Node/Electron 权限」的严重安全隐患：
    1. 安装链路复用本仓 `github-skill.ts` 的 **40 位 Commit SHA 锁定 + 逐文件 Git Blob SHA 校验 + 路径穿越/体积预算拦截**；
    2. 外部插件 UI 挂载于**不带 `allow-same-origin` 的 `<iframe sandbox="allow-scripts">`**（拥有不透明 `null` Origin，物理隔绝主站 Cookie、CSRF Token 与 `window.atelierDesktop`），仅通过显式 `MessageChannel` 窄接口与宿主交互。

---

## 候选对比

| 维度                 | 候选方案 A：所有插件一刀切走跨进程 Webview + 重型 DI 微内核                                 | **候选方案 B（采用）：统一 `PluginManifest` + 内置/外部双轨宿主适配器 + 通用存储与 GitHub 直装底座**                        |
| -------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **内置模块体验**     | Git / Terminal / Browser 被迫降级进 iframe 或跨进程序列化，破坏原生交互与 `WebContentsView` | 内置插件走 `BuiltinPluginAdapter` 原生 React `import()` 直连，零性能损耗、零心智负担                                        |
| **外部定制开发体验** | 必须引入复杂 SDK 构建链与重型容器                                                           | 独立仓库放 `atelier-plugin.json` + 静态 `ui/` 即可通过 GitHub URL 直装；内置免迁移 `PluginStorage` 与声明式 AI 工具         |
| **跨端停用可靠性**   | 前端串行清理在刷新或多端连接时易遗留孤儿进程                                                | 服务端 `PluginLifecycleService` 主导忙态门禁、直收 PTY、子进程 IPC 销毁 `WebContentsView` 及终止外部插件 Worker             |
| **代码组织与门禁**   | 机械迎合文件行数上限易产生碎片化拆分                                                        | 按真实领域内聚组织代码（路由从清单自动派生、服务端 `defineServerPlugin` 一站式注册，同步放宽 `import-boundaries` 机械行数） |

---

## 结论与理由

采用 **候选方案 B**，确立以下 7 项核心架构决策：

### 1. 统一入口模型：左侧 `ActivityRail` 升级为三段式插件栏 + 动态插件路由

- **三段式 `ActivityRail`（单源派生自内置 + 已安装外部插件清单，保持 `48px` 宽）**：
  1. **核心工作区（`group: 'workspace'`，主视图）**：`Chat`（核心常驻）、`Tickets`（`atelier.tickets`）及用户安装的外部工作区看板插件（如 `Todo 看板`，支持角标与可选 `keepAlive`）。
  2. **工作台工具（`group: 'tools'`，右侧停靠面板）**：`Git`、`Terminal`、`Browser` 及外部右侧面板插件。在非 `Chat` 主视图点击时，沿用 `Tickets → onOpenGitWorktrees` 的上下文衔接逻辑切回当前项目最近活跃会话并展开面板（无活跃会话则回 `/sessions` 且仅允许 `scope: 'workspace'` 面板打开）。
  3. **管理视图（`group: 'manage'`，主视图）**：`Extensions`（Skills/外部 MCP）、`Agents`、`Schedules` 及外部管理类插件。
  4. **底部固定区（`footer`）**：保持 **`Search` + `Settings`** 两项（插件管理与 GitHub 安装统一收口在 `Settings → 插件` 或 `Cmd/Ctrl+Shift+K`）。
- **双语义高亮、溢出遮罩与条件化焦点回落**：
  - 主视图项用 `aria-current="page"` + **`3px` 左强调条**；右侧工具项用 `aria-pressed={open}` + **胶囊底色高亮（无左竖条）**；
  - `.activity-rail-nav` 支持竖向滚动与溢出渐变遮罩；**仅当 `document.activeElement` 位于正在收起或销毁的面板/按钮子树内时**才将焦点回落至左侧触发按钮（插件禁用按钮移除时回落 `<main>`），鼠标点击关闭不跨屏抢焦点。
- **路由白名单从插件清单自动派生与前后端职责切分**：
  - 前端 `router.tsx` 新增通用插件主视图路由 `/plugins/$pluginId`（内置模块保留 `/tickets`、`/schedules` 等固定路径映射）与右侧面板参数支持；
  - `shared/workspace/workspace-location.ts`（`isWorkspaceLocation`）仅负责**纯同步语法级放行**（校验 `/plugins/<valid-plugin-id>` 格式，不依赖数据库异步状态）；目标插件是否「已安装且当前启用」统一由前端 `resolveInitialWorkspaceRoute()` 结合 `bootstrap` 下发的 `installedPlugins + pluginPreferences` 判定，未安装或已禁用时自动回退至 `/sessions/:id` 或 `/sessions`。

### 2. 统一清单契约、双轨宿主适配器与低摩擦扩展底座

- **纯序列化清单（`shared/plugins/`）与 `contributes` 多挂载点**：
  - `shared/actions/` 仅以可选字符串 `pluginId?: string` 单向标注归属；`shared/plugins/` 零运行时导入（加入 `DECLARATIVE_LINE_LIMIT_EXEMPTIONS`）。
  - 以 **`contributes: { rail?, views?, panels?, actions?, mcpToolGroups?, storageTools? }`** 取代互斥单 `surface` 字段，原生支持双表面插件（如 `atelier.schedules` 同时贡献 `/schedules` 主视图与右侧 `schedulePanel`）和无常驻图标的上下文插件（`atelier.side-chat`、`atelier.plan`）。
  - 状态拆为正交双维度：**`availability`**（`'available' | 'degraded' | 'unavailable'`）× **`lifecycle`**（`'disabled' | 'idle' | 'active'`，含 `pendingTransition` 单飞锁与 `DisposableStore`；面板收起保活仍为 `active`）。
- **分阶段持久化策略：Phase 1–2 零 Schema 迁移（保持 `v29`），Phase 3 引入通用 `PluginStorage`（`v30`）**：
  - **Phase 1–2（内置模块治理）保持 `LATEST_SCHEMA_VERSION = 29` 不变**：所有插件全局与项目级开关均存储在既有 `settings` 表的独立键 `workbench-plugins-v1` 中，确保 Phase 1–2 任意提交均可纯代码无损回退至 `origin/main`（`v29`）。
  - **Phase 3（外部插件与通用存储）新增纯增量 SQLite 迁移 `0030-workbench-plugins.sql`（`LATEST_SCHEMA_VERSION = 30`）**，建立两张独立基础表：
    1. `installed_plugins`：记录已安装外部插件元数据、来源（GitHub `{ owner, repo, ref, subdir, commitSha }` 或受控 `localPath`）、已授予权限集、落盘目录与安装时间；
    2. `plugin_storage (plugin_id, scope_key, item_key, value_json, updated_at, PRIMARY KEY (plugin_id, scope_key, item_key))`：`scope_key` 支持 `'global'` 或 `'project:<projectId>'`，单插件配额上限防滥用。
  - Phase 3 中 Runtime 暴露标准 `GET / PUT / DELETE /api/plugins/:pluginId/storage`（受插件启用态与 `storage` 权限校验），写盘成功后广播 `plugins.storage.updated` SSE；内置插件调 `usePluginStorage(pluginId, projectId)`、外部插件调 `bridge.storage.*`、AI 工具读写同一数据源，**此后开发任何新插件（如 Todo 看板）均无需再写一行 SQL 迁移**。
- **服务端一站式插件注册口（`defineServerPlugin`）**：
  - 内置模块通过 `defineServerPlugin({ id, routes?, mcpTools?, canDisable?, onDisable? })` 聚合后端 HTTP 路由、MCP 工具与停用钩子，由框架层统一织入 `isPluginEnabled(manifest, prefs, projectId)` 门控；按模块真实内聚边界组织代码，并在 `scripts/checks/import-boundaries.mts` 中同步调整或放宽机械 `FILE_LINE_LIMITS`（如 `TerminalManager`、`browser/controller.mts`、`workspace.tsx`、`settings/page.tsx`）。

### 3. 外部独立插件架构与 GitHub 链接直装机制

- **外部插件包规范（`atelier-plugin.json`）**：
  - 独立 GitHub 仓库（或子目录）包含：`atelier-plugin.json`（`id`、`name`、`version`、`apiVersion: 1`、`contributes`、`permissions: ('storage' | 'mcp-tools' | 'backend-worker' | 'network')[]`）、`ui/`（静态入口 `index.html` + 资源，或零构建 `catalog.json` GenUI 声明）以及可选 `server/index.mjs`。
- **GitHub URL 直装、受控本地热开发与供应链安全校验**：
  - **支持来源与 `local:` 安全边界**：支持公开/已授权 GitHub 链接（`https://github.com/<owner>/<repo>`、`.../tree/<ref>/<subdir>`，复用 `server/infra/skills/github-skill.ts` 的分支路径消歧与 `github-public-auth.ts` 鉴权）；本机开发目录导入（`local:<absPath>`）**仅在显式开启开发环境变量 `ATELIER_ENABLE_LOCAL_PLUGINS=1` 或桌面端经 Electron 原生系统目录选择器（`dialog.showOpenDialog`）交互授权时放行**，杜绝生产环境退化为任意本机目录读取点。
  - **两阶段预览与授权安装（Preview → Confirm）**：
    1. `POST /api/plugins/external/preview`：拉取远端 Git Tree，解析 `atelier-plugin.json`，锁定 **40 位 Commit SHA** 与全部文件 Git Blob SHA，校验文件数/总大小上限并拒绝符号链接、路径穿越与大小写冲突，向前端返回插件清单与**权限申请列表**；
    2. 用户确认来源、Commit SHA 与请求权限后调用 `POST /api/plugins/external/install`：逐文件校验 Blob 哈希并原子写入 `$ATELIER_DATA_DIR/plugins/<pluginId>/<commitSha>/`（**目录权限 `0o700`、普通文件权限 `0o600`**，不执行 `npm install` postinstall 任意脚本），写入 `installed_plugins` 并广播 `plugins.catalog.updated` SSE —— **免重启客户端，左侧栏与路由即时挂载生效**。
  - **升级、回滚与卸载**：支持一键检查源仓库指定 `ref` 的新 Commit（若新版申请了新增权限，必须重新弹窗确认才可切换版本目录；旧版本目录在切换成功后清理）；卸载时支持选择「保留插件数据」或「连同 `plugin_storage` 一并清除」。
- **外部插件 UI 沙箱、不透明 Origin ESM CORS 与 `@atelier/plugin-sdk` 桥接**：
  - 外部 Web UI 通过受控只读静态路由 `/plugin-assets/:pluginId/:commitSha/*` 加载进 `<iframe sandbox="allow-scripts">`（**严禁赋予 `allow-same-origin`**，确保 iframe 处于隔离的不透明 `null` Origin，无法读取宿主 Cookie、CSRF Token、`localStorage` 或 `window.atelierDesktop`）。
  - **静态资源防软链逃逸与 `Origin: null` ESM 兼容**：静态路由每次读取前均执行 `realpath` 校验目标文件严格位于已登记插件包根目录内；由于无 `allow-same-origin` 的 iframe 以 `Origin: null` 发起 `<script type="module">`、动态 `import()`、字体及同包 JSON 请求，`/plugin-assets/*` 必须显式返回 **`Access-Control-Allow-Origin: *`、`Cross-Origin-Resource-Policy: cross-origin`、`X-Content-Type-Options: nosniff`**（且**绝不返回** `Access-Control-Allow-Credentials`），同时施加默认禁止外联的 CSP（仅当声明并获批 `network` 白名单域名时放行 `connect-src`）。
  - 宿主通过 `window.postMessage` 移交专用 `MessagePort` 建立类型化通道：自动注入工作台当前 `--ui-*` 主题 CSS 变量、语言与 `{ projectId, sessionId }` 上下文，转发 `bridge.storage.*`、`bridge.toast` 及受控会话导航请求。
- **外部插件与 AI 协同的两档模式（Desktop 与纯 Web 一致）**：
  - **零进程声明式 `storageTools`（默认推荐）**：像 **Todo 看板** 这类插件只需在 `atelier-plugin.json` 声明 `storageTools`（定义集合名、Zod/JSON Schema 字段与操作类型 `list | get | upsert | delete`），Runtime 自动将其编译为当前会话的受控 MCP 工具读写 `plugin_storage` 并触发 SSE 刷新看板 UI，零额外进程开销；
  - **隔离 Node.js 子进程 Worker（按需高阶）**：声明并获批 `backend-worker` 权限的插件，在 `server/modules/plugins/external/worker-host.ts` 中由 **Node.js 原生 `child_process.fork()`** 启动隔离 Worker（净化最小 `env`、受限只读 `cwd`、`execArgv: ['--max-old-space-size=256']`、基于 Node IPC 通道的 JSON-RPC 调度），确保 Desktop Sidecar 与纯 Web 服务端行为完全一致，插件停用/卸载或调用超时即刻 `SIGKILL` 回收。

### 4. 能力探测保真与 LLM 工具/快捷键全链路门控

- **终端能力首屏内联 + 激活态按需刷新**：`GET /api/bootstrap` 内联完整初始 `terminalCapabilities`（含 `runtimeId`、`shellName`、`limits`）以消除未打开终端时的启动期请求；保留 `GET /api/terminals/capabilities` 仅在 `atelier.terminal` 处于 `active` 态（或 SSE 重连）时按需检测 `runtimeId` 重启。
- **LLM 工具全覆盖门控**：将注册期按项目裁剪 + 执行期复检统一覆盖至：① `workbench-action-tools.ts`（`ui.action`）、② 内置领域工具（`registerBrowserTools`、`registerTicketTools`、`registerScheduleTools`）、③ 外部插件贡献的 `storageTools` 与 Worker MCP 工具。在会话两轮 Run 之间切换插件开关会导致下一轮工具列表变更及该会话历史前缀 Prompt Cache 一次性失效，属于用户显式配置变更可接受的低频代价。
- **快捷键与快捷面板实时过滤**：`use-shortcuts.ts` 与 `quick-actions/registry.ts` 统一按 `pluginId` 与当前项目启用态动态绑定/过滤。

### 5. 服务端主导的原子停用协调与多端幂等同步

插件偏好存于 SQLite `settings` 表键 `workbench-plugins-v1`（`global` + `byProject`），所有停用/卸载资源回收统一由服务端 `PluginLifecycleService` 在 `PATCH /api/settings/plugins`（及 `DELETE /api/plugins/external/:id`）内主导协调：

1. **权威前置校验**：服务端校验二次确认标志（存在待终止活跃 PTY 且 `confirm !== true` 时返回 `409 CONFIRMATION_REQUIRED`）与注入的忙态守卫（如 `atelier.git` 检查活跃 `CommitAnalysisSessions` / 提交锁），命中则拒绝变更。
2. **原子落盘与即时门禁**：落盘后立即更新服务端启用态快照（瞬间阻断并发创建终端、插件存储写入与在途 MCP 调用），并广播 `settings.plugins.updated` SSE。
3. **跨端确定性回收**：
   - **`atelier.terminal`**：服务端直调 `terminalManager.closeByScope(projectId?)` 走 6s 优雅信号退避并释放 Worktree 锁；各在线前端收到 SSE 仅幂等执行本地 `disposeTerminalClients({ projectId })`。
   - **`atelier.browser`**：收起面板保持 `Detach` 保活；禁用插件时由服务端通过 `server/infra/desktop/browser.ts` 子进程 IPC 向 Electron 主进程发送 `desktop-browser-dispose(projectId?)`（沿用 `#shared/desktop/browser.js` 单通道），主进程中止在途 `tab.operation`、清理活跃下载并真销毁 `WebContentsView`，仅保留磁盘 `session partition` 登录态。
   - **`atelier.schedules`**：同时收起 `/schedules` 主视图与右侧 `schedulePanel` 并门控 AI 调度变更工具；不静默中止已有后台定时任务（关闭前明确提示活跃任务数）。
   - **外部插件（`tier: 'external'`）**：若运行了 `child_process.fork()` Worker 则由服务端立即终止进程（`SIGKILL`）；前端收到 SSE 后卸载对应沙箱 iframe / 面板并回退路由。

### 6. 分阶段迁移路线图

- **Phase 1（统一插件契约 + 零迁移偏好持久化 + 服务端协调器 + 三段式左栏 + 设置页）**：
  - 落地 `shared/plugins/`（`contributes` 多挂载点清单、`preferences.ts`、`externalPluginManifestSchema`）、语法级插件路径放行及 `import-boundaries.mts` / `architecture.mts` 规则更新（保持 `LATEST_SCHEMA_VERSION = 29`）；
  - 落地服务端 `PluginLifecycleService`、`defineServerPlugin`、`workbench-action-tools` 插件门控、`GET/PATCH /api/settings/plugins` 与 `bootstrap` 快照扩展；
  - 落地前端 `frontend/src/app/plugins/`、动态插件路由与恢复回退、快捷键过滤、三段式 `ActivityRail` 与 `/settings/plugins` 管理页。
- **Phase 2（内置工作台模块全量迁入并清退硬编码，保持 `v29` 零迁移）**：
  - 依次迁入 `2.1 atelier.terminal` → `2.2 atelier.browser` → `2.3 atelier.git` → `2.4 atelier.tickets / atelier.schedules / atelier.side-chat / atelier.plan`（迁完即删 `toolbar.tsx` 与 `navigation-registry.ts` 旧硬编码，接入全部领域 MCP 门控，并在项目设置开放 `byProject` 覆盖 UI）。
- **Phase 3（`0030` 通用插件存储 + 外部插件宿主、GitHub 链接直装与官方 Todo 看板样板验收）**：
  - 引入 `0030-workbench-plugins.sql`（`LATEST_SCHEMA_VERSION = 30`：`installed_plugins` + `plugin_storage`）与 `PluginStorage` HTTP/SSE 接口；复用 `github-skill.ts` 底座落地外部插件 `preview / install / update / uninstall` 与受控 `local:<path>` 本地开发挂载；
  - 落地无 `allow-same-origin` 的沙箱 iframe 容器（含 `/plugin-assets/*` `realpath` 校验与 `Access-Control-Allow-Origin: *` ESM 支持）、`@atelier/plugin-sdk` Bridge、零进程声明式 `storageTools` MCP 映射及按需 Node.js `child_process.fork()` Worker 宿主；
  - 编写一个完整的独立仓库样板插件 **`todo-kanban`（Todo 看板：左侧栏入口 + 拖拽看板 UI + 项目级 `PluginStorage` + AI `todo_*` MCP 工具协同）** 完成免改客户端代码的 GitHub 链接一键安装端到端验收，并沉淀 `docs/plugin-development.md`。

---

## 评审修订记录

- **2026-12-16（初版对抗评审修订）**：区分 Browser `Detach` 与 `Dispose`；改为增量 `PATCH` + SSE；明确 `schedules` 后台边界与 `ActivityRail` 双语义高亮。
- **2026-12-17（`agy-review` 独立红队 + 源码交叉核查修订）**：补齐 `browser/ticket/schedule` 领域 MCP 门控；改为服务端主导停用协调（子进程 IPC 直驱 `browser.dispose` 与服务端直收 PTY）；保留激活态终端 `runtimeId` 探测；采用 `contributes` 多挂载点与 `availability × lifecycle` 正交状态，去伪微内核化并放宽机械文件行数限制。
- **2026-12-17（双轨定制与 GitHub 直装扩展修订）**：
  1. 明确 **`builtin`（本仓直接编写）与 `external`（客户端免改代码独立安装）双轨模型及选型准则**。
  2. 补齐三大低摩擦扩展底座：路由从插件清单全自动派生、增量迁移 `0030-workbench-plugins.sql` 提供免迁移通用 `PluginStorage`（含 SSE 同步）与 `installed_plugins` 表、以及服务端 `defineServerPlugin` 一站式注册口。
  3. 落地基于 `github-skill.ts` 底座（40 位 Commit SHA + Blob 哈希锁定 + 权限确认）的 **GitHub 链接直装与受控本地目录挂载架构**、无 `allow-same-origin` 的沙箱 iframe（含 ESM CORS 与 `realpath` 防护）+ `@atelier/plugin-sdk` Bridge、零进程声明式 `storageTools` 与跨端一致的 Node.js `child_process.fork()` Worker 宿主，并将 `0030` 迁移延后至 Phase 3 以保障 Phase 1–2 纯代码无损回退。

---

## 验证和回退条件

### 验证计划

1. **静态与架构门禁**：每个 Phase 提交前运行 `npm run format:check`、`npm run check`、`npm run check:headers -- --base <基线提交>`。
2. **单元与契约测试**：
   - `shared/plugins/`：覆盖内置与外部 `PluginManifest` 校验、`isPluginEnabled` 优先级裁决、动态插件路由匹配与禁用回退；
   - 后端测试：覆盖 `0030-workbench-plugins.sql` 迁移与 `PluginStorage` 配额/按项目隔离、GitHub 插件链接解析/Commit SHA 与 Blob 哈希校验/路径穿越拦截/权限变更重授权、`PluginLifecycleService` 服务端直收 PTY 与 `desktop-browser-dispose`、以及内置领域工具 + 外部 `storageTools` 的注册期裁剪与执行期拦截；
   - 前端测试：覆盖 `availability × lifecycle` 正交状态、沙箱 iframe `MessageChannel` 主题与存储桥接（验证无同源特权逃逸）、`disposeTerminalClients({ projectId })`、`schedulePanel` 联动关闭及快捷键过滤。
3. **构建与真实桌面端到端验收**：运行 `npm test`、`npm run build`、`npm run desktop:build`；在隔离数据根的真实 Electron 窗口中验收内置插件动态启停资源真释放，以及**在不修改客户端代码的前提下通过 GitHub 仓库链接一键安装、使用（UI + AI 读写 Todo 看板）、升级与卸载外部 `todo-kanban` 插件**。

### 回退条件与策略

- **Phase 1–2 纯代码无损回退（保持 `LATEST_SCHEMA_VERSION = 29`）**：插件开关均存储在既有 `settings` 表的独立键 `workbench-plugins-v1` 中，零数据库版本迁移；任意提交如遇阻断可直接回退至 `origin/main`（`v29`），旧版应用自动忽略未知 KV 键。
- **Phase 3 隔离验证与备份回退（升级至 `LATEST_SCHEMA_VERSION = 30`）**：Phase 3 的 `0030-workbench-plugins.sql` 新增独立表 `installed_plugins` 与 `plugin_storage`（外部插件静态文件存于 `$ATELIER_DATA_DIR/plugins/`）；开发验收统一使用隔离 `$ATELIER_DATA_DIR`，正式切换前保留 v29 SQLite 备份副本（因 `v29` 旧版应用会拒绝高于自身版本的 `v30` 数据库，回退越过 Phase 3 时需同步恢复迁移前 DB 备份）。外部单个插件异常可通过设置页一键禁用或卸载并即时终止其沙箱 iframe / Worker。
