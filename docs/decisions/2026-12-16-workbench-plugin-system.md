# 工作台插件系统（Workbench Plugin System）架构决策

## 问题与范围

当前 `atelier-handoff`（基线 `origin/main@08df0e7`）已经具备面板静态契约（`frontend/src/panel-sdk.ts`、`frontend/src/app/panels/registry.ts`）、一级导航注册表（`frontend/src/app/navigation-registry.ts`）、共享动作契约（`shared/actions/`）与桌面类型化 RPC（`shared/desktop-rpc/`），但工作台核心面板与主视图（**Git 工作区、终端 Terminal、内置浏览器 Browser、Tickets、Schedules、SideChat、Plan**）在接入方式与运行时控制上仍存在以下结构性耦合与限制：

1. **入口体系分裂**：`Chat / Tickets / Extensions / Agents / Schedules` 位于最左侧 `48px` 的 `ActivityRail`，而 `Git / Terminal / Browser` 硬编码在顶栏 `frontend/src/app/workspace/toolbar.tsx` 的 `topbar-tool-group` 中；新增工作台功能需同时改动顶栏、导航轨、路由、快捷键与快捷入口多处文件。
2. **面板编排与热点文件过载**：`frontend/src/app/panels/use-workspace-panel.ts`（514 行）持有 5 套面板局部状态与 4 个硬编码 `triggerRef`；`frontend/src/app/workspace/workspace.tsx`（780/780 行）与 `frontend/src/features/inspector/settings/page.tsx`（390/390 行）均已触及 `scripts/checks/import-boundaries.mts` 的行数上限，继续追加内置功能不可持续。
3. **不支持运行时动态启停与资源释放**：所有内置面板均默认启用且无法在运行时关闭；`useTerminalCapabilities()` 在工作区启动期无条件触发；`server/modules/runs/mcp-tools/workbench-action-tools.ts` 暴露给 LLM 的 `ui.action` 工具无法感知面板开关状态；关闭功能时缺乏统一的路由回退、活跃 PTY 终止、原生 `WebContentsView` 隐藏与订阅回收机制。
4. **缺少面向未来外部插件的演进边界**：`docs/panel-development.md` 已明确指出静态 `load()` 不能作为不受信代码的安全边界，需要在本轮契约设计阶段提前预留跨进程隔离与能力授权接口位。

### 明确职责边界：Workbench Plugin System vs. 现有 `extensions`

| 维度         | 现有 `extensions`（`features/extensions` + `server/modules/extensions` + `shared/extensions/`）                              | 新建 **Workbench Plugin System**（`shared/plugins/` + `frontend/src/app/plugins/`）                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **服务对象** | **Agent 运行时能力生态**：Skills、MCP Servers、GitHub Skill Packages、Tool Bindings、Skill 继承                              | **工作台应用功能模块**：Git、Terminal、Browser、Tickets、Schedules、SideChat 等 UI 与本机辅助设施       |
| **运行位置** | 由 `server/infra/skills/` 与 Claude Agent SDK 在会话执行期解析注入给模型                                                     | 横跨 Frontend `ActivityRail` / 右侧停靠槽位 / 设置页 / 快捷键 + 可选 Runtime HTTP/WS + 可选 Desktop IPC |
| **交集桥接** | 仅通过 `shared/actions/` 的 `exposure: ['ui', 'llm']` 单向联动：某工作台插件关闭时，其关联的 LLM UI 动作在新建运行中自动裁剪 | 不接管 MCP 协议、不接管 Skill 发现或继承模型                                                            |

---

## 查阅来源

### 1. 仓库内部规范与既有决策（已逐文件核对源码）

- `AGENTS.md`、`.claude/rules/{repo-structure,frontend,features,desktop,api,state,technical-decisions}.md`、`.claude/skills/atelier-electron/SKILL.md`
- 既有 ADR：`docs/decisions/2026-11-27-right-tool-panels.md`（右侧面板 `<Activity>` 隐藏保活、1120px 停靠阈值与 450–1440px 共享宽度）、`docs/decisions/2026-12-03-unified-workbench-actions.md`（`shared/actions/` 静态聚合 + `architecture.mts` 门禁 + `user_version=27` 无损回滚）、`docs/decisions/2026-12-03-desktop-typed-rpc.md`（`shared/desktop-rpc/`）、`docs/panel-development.md`
- 现状代码盘点：`frontend/src/panel-sdk.ts`、`frontend/src/app/panels/{registry,panel-host,use-workspace-panel,workspace-right-panel,browser-panel}.ts(x)`、`frontend/src/app/workspace/{workspace,panels,toolbar,activity-rail,use-shortcuts,use-navigation,use-layout-sync,router}.ts(x)`、`frontend/src/app/browser/use-native-browser-slot.ts`、`frontend/src/app/quick-actions/registry.ts`、`frontend/src/features/inspector/settings/page.tsx`、`frontend/src/features/terminal/terminal-client.ts`、`server/app.ts`、`server/http/{runtime-routes,terminal/routes}.ts`、`server/db/repositories/workspace-layout.ts`、`server/modules/runs/mcp-tools/workbench-action-tools.ts`、`desktop/main.mts`、`desktop/bootstrap/ipc-and-window.mts`、`desktop/host/rpc/trusted-guard.mts`、`scripts/checks/{import-boundaries,architecture}.mts`

### 2. 官方文档与成熟开源方案对照

- **Visual Studio Code Extension Architecture**（`microsoft/vscode`，官方 Extension Anatomy / Extension Host / Process Sandboxing 文档）：
  - 借鉴：`contributes` 声明式贡献点、`activationEvents` 懒激活（已启用 ≠ 启动即加载）、`extensionKind` 运行宿主拓扑声明、左侧 Activity Bar 统一承载全部扩展入口、以及基于 Electron `UtilityProcess` + `MessagePort` 的隔离 Extension Host。
  - 差异：本仓库 Phase 1–2 面向随应用编译的受信内置插件，直接复用 Vite 静态 `import()` 与现有 `shared/desktop-rpc/`，不引入 VS Code 庞大的 DI 容器与插件市场；Phase 3 才按需引入外部插件的 `UtilityProcess` 隔离宿主。
- **Electron 官方文档**（锁定版本 `electron` 架构规范：`utilityProcess`、`MessagePort`、`WebContentsView` 资源管理）：
  - 借鉴：明确区分 `WebContentsView` 的 `Detach`（隐藏/移出层级但保活）与 `Dispose`（幂等释放 debugger/listener/观察器并保留磁盘 session partition）；高频插件流不经主进程 `ipcMain` 中转，未来外部插件采用 `utilityProcess.fork()` + `MessageChannelMain` 分配专用 `MessagePortMain`。
- **社区 Electron Agent Skills 与沙箱实践调研**（检索词：`site:github.com "SKILL.md" electron plugin OR architecture OR ipc`、`utilityProcess electron plugin architecture MessagePort`）：
  - 核查了 `agents-inc/skills`（`desktop-framework-electron` / `desktop-ipc-electron`）、`full-stack-skills/electron-skills`、`rohitg00/awesome-claude-code-toolkit`（`electron-developer.md`）与 `zixiao-labs/logos`（`docs/extensions/sandbox-architecture.md`）。
  - 结论：社区通用 Electron Skill 偏基础封装（`contextIsolation`、基础 IPC、打包），无法覆盖本项目的 Sidecar Runtime + `WebContentsView` + 动态启停场景；本仓库自带的 `.claude/skills/atelier-electron/SKILL.md` 已更深入。仅吸收其中经过验证的工程原则：**首屏后延迟激活、强类型零 `any` IPC、确定性 Disposable 回收、每外部扩展唯一 `MessagePort` 鉴权通道**。

---

## 候选对比

| 维度                 | 候选方案 A：全新微内核 / 运行时 DI 服务容器重写                                                                                                                | **候选方案 B（采用）：演进式声明契约 + 左侧 ActivityRail 统一插件栏**                                                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **核心思路**         | 前后端引入独立 DI/Service Container，将 Chat/Session/Git/Terminal 等全部重构为动态加载 Bundle，推翻现有 `panel-sdk`、`navigation-registry` 与 `runtime-routes` | 基于现有 `panel-sdk`、`navigation-registry`、`shared/actions` 与 `shared/desktop-rpc` 演进；新增 `shared/plugins/` 纯元数据契约 + `frontend/src/app/plugins/` 宿主，将全部内置面板与独立视图统一收口到左侧 `ActivityRail` |
| **与仓库门禁契合度** | 需大改 `import-boundaries.mts` 与热点文件，易引入隐式依赖与 `unknown`/类型断言，违背 `check:type-safety` 红线                                                  | 100% 契合 `repo-structure.md`、Command-First 动作体系、TanStack Query 零豁免与 `user_version=27` 无损回滚原则                                                                                                             |
| **冷启动与分包性能** | 动态容器初始化开销较高，难以静态分析分包                                                                                                                       | 编译期全强类型（`satisfies WorkbenchPlugin<Props>`）+ `activationEvents` + Vite 静态 `import()`，未激活或已关闭插件零加载                                                                                                 |
| **迁移风险**         | 大爆炸式改动，难以按单个功能独立验收与回退                                                                                                                     | 可按「内核骨架 → Terminal → Browser → Git → Tickets/Schedules/SideChat」逐一迁移并独立验收                                                                                                                                |
| **外部插件演进能力** | 微内核本身仍需另建进程/DOM 沙箱                                                                                                                                | 从第一版即在 `PluginManifest` 预留 `tier: 'external'`、`executionHosts`、`requires` 与 `apiVersion`，Phase 3 平滑对接 `UtilityProcess` + `MessagePortMain` + 沙箱视图                                                     |

---

## 结论与理由

采用 **候选方案 B**，并确立以下 6 项核心架构决策：

### 1. 统一入口模型：左侧 `ActivityRail` 升级为 VS Code 风格统一插件栏

将原散落在顶栏 `toolbar.tsx` 的 Git / Terminal / Browser 按钮与左侧 `navigation-registry.ts` 合并为由 **Plugin Registry 单源派生**的四段式 `ActivityRail`（保持现有 `48px` 宽度、`--ui-*` 主题变量与 `3px` 主色左强调条）：

1. **核心工作区（`group: 'workspace'`，`surface: 'main-view'`）**：`Chat`（核心不可关闭）、`Tickets`（`atelier.tickets`，支持 `keepAlive: true` 与角标）。
2. **工作台工具（`group: 'tools'`，`surface: 'right-panel'`）**：`Git`（`atelier.git`）、`Terminal`（`atelier.terminal`）、`Browser`（`atelier.browser`）及未来新增右侧面板插件。点击展开/收起右侧停靠面板；若当前处于非 `Chat` 主视图，点击工具图标时先切回会话再展开面板；收起面板后焦点回落到左侧对应的插件触发按钮（由 `ActivityRail` 维护 `Map<pluginId, HTMLButtonElement>` 引用表）。
3. **管理视图（`group: 'manage'`，`surface: 'main-view'`）**：`Extensions`（核心 MCP/Skills）、`Agents`、`Schedules`（`atelier.schedules`，可开关）。
4. **底部固定区（`footer`）**：`Search`、**`Plugins`（直达 `/settings/plugins` 插件开关管理）**、`Settings`。
5. **溢出与响应式保护**：`.activity-rail-nav` 开启 `overflow-y: auto; scrollbar-width: none`，确保在较矮桌面视口（如 720px 高）下新增工具图标不会挤出或遮挡底部固定区。
6. **上下文插件（`surface: 'contextual'`）**：`atelier.plan`（核心/受能力门控）与 `atelier.side-chat`（可开关）不占左侧常驻图标位，仍纳入同一插件注册表与启停控制。
7. **顶栏瘦身与跨模块降级**：移除 `toolbar.tsx` 硬编码的 `gitAction` / `sessionActions`；面包屑 `WorkspaceSessionBranch` 与 Tickets 页的 Worktree 跳转按钮均读取 `isPluginEnabled('atelier.git')`，在 Git 插件关闭时自动降级为只读展示或隐藏跳转。

### 2. 跨端共享契约与前端宿主分层

- **共享契约层（`shared/plugins/`）**：
  - `types.ts`：定义 `PluginManifest`、`PluginTier`（`'core' | 'builtin' | 'external'`）、`PluginSurface`（`'main-view' | 'right-panel' | 'contextual'`）、`ActivityBarGroup`、`ExecutionHost`（`'ui' | 'runtime' | 'desktop'`）、`PluginCapability`、`ActivationEvent` 与 `contributes` 结构。
  - `preferences.ts`：定义 `pluginPreferencesSchema`（`z.looseObject`，`version: 1`、`global: Record<string, boolean>`、`byProject: Record<string, Record<string, boolean>>`）及生效裁决纯函数 `isPluginEnabled(manifest, prefs, projectId?)`（优先级：`!toggleable` → `byProject[projectId][id]` → `global[id]` → `defaultEnabled`）。
  - `manifests/*.ts` + `index.ts`：按领域声明内置插件清单并静态聚合；同步在 `scripts/checks/import-boundaries.mts` 与 `scripts/checks/architecture.mts` 增加与 `shared/actions/` 对齐的静态门禁（零 UI/Node 导入、禁止反向导入 `index.ts`、无漏聚合、ID 唯一、i18n 词条存在性校验）。
- **前端插件运行时（`frontend/src/app/plugins/`）**：
  - `registry.ts`：将静态 `PluginManifest` 与懒加载入口（`loadPanel` / `loadView` / `loadSettings`）及生命周期钩子（`activate` / `canDeactivate` / `deactivate`）绑定。
  - `lifecycle.ts`：实现 `PluginLifecycleManager` 与 `PluginDisposableStore`，按 `activationEvents` 懒激活（`disabled → enabled-idle → activating → active → deactivating → disabled`），并在插件停用、页面重载或退出时幂等执行全部已登记的 `disposables`。
  - `use-plugins.ts`：消费 `/api/bootstrap` 与 `use-query/settings/use-plugin-preferences.ts`，结合 `RuntimeCapabilitySnapshot` 推导每个插件的有效状态（`active` / `enabled-idle` / `degraded` / `unavailable` / `disabled`），统一供 `ActivityRail`、`useWorkspacePanel`、`useWorkspaceShortcuts`、`QuickActionLauncher` 与设置页消费。

### 3. 跨端能力探测与安全边界

- **能力探测与优雅降级**：
  - `atelier.terminal`（`executionHosts: ['ui', 'runtime', 'desktop']`，`requires: ['desktop-host', 'pty-terminal']`）：仅 Web 或非支持平台自动标记 `unavailable` 并给出原因，不发起 WS 连接。
  - `atelier.browser`（`executionHosts: ['ui', 'desktop']`，`degradedMode: 'web-preview'`）：桌面端挂载 Electron 原生 `WebContentsView`；Web 端降级为只读 `WebBrowserPreviewPanel`。
  - `atelier.git`（`executionHosts: ['ui', 'runtime']`，`requires: ['local-git']`）：Web 与桌面端均可使用完整工作区，仅按 `window.atelierRpc` 存在与否决定桌面原生目录操作按钮的可用性。
- **桌面 IPC 与未来外部插件隔离**：
  - Phase 1–2 内置插件的桌面 IPC 继续全部收口在 `desktop/main.mts` 组合根与 `desktop/host/rpc/trusted-guard.mts`（`createTrustedIpcGuard`），不在插件内私自注册 `ipcMain.handle`。
  - Phase 3 外部插件预留双轨隔离：后端逻辑运行在 `utilityProcess.fork()` 启动的独立 Extension Host 中，通过 `new MessageChannelMain()` 为每个插件实例分配唯一带能力鉴权的 `MessagePortMain`；UI 运行在独立 `session.fromPartition('plugin:<id>')` + `sandbox: true` + `contextIsolation: true` 的受限容器或 `json-render` 声明式目录中，严禁直接访问 `window.atelierDesktop` / `window.atelierRpc`。

### 4. 持久化存储、路由一致性与设置页集成

- **零 Schema 迁移持久化**：复用 SQLite 现有 `settings` KV 表（保持 `user_version=27`），新增键 `workbench-plugins-v1`；新增 `GET /api/settings/plugins` 与 `PUT /api/settings/plugins`（接入 `server/http/settings/workspace-preferences.ts`），并在 `GET /api/bootstrap` 返回 `pluginPreferences` 首屏快照。
- **开关粒度分阶段**：Phase 1 先在设置页提供**全局开关**（Schema 预留 `byProject` 字段并兼容持久化）；Phase 2 末期在项目设置弹窗开放按项目覆写 UI。
- **设置页与路由白名单同步**：新增 `/settings/plugins` 路由，同步更新 `frontend/src/app/types.ts`（`SettingsSection`）、`router.tsx`、`workspace/state.ts` 与 `shared/workspace/workspace-location.ts`；实施前先将 `settings/page.tsx` 的分区配置拆分，确保始终低于 390 行上限。
- **启动位置恢复兜底**：`resolveInitialWorkspaceRoute()`（`frontend/src/app/workspace/state.ts`）读取 `workspace-location-v1` 时校验目标路由所属插件是否启用；若对应插件已关闭，右侧面板路由自动退回 `/sessions/:id`，一级视图路由自动退回 `/sessions`。

### 5. 动态关闭插件的四步安全停用事务（含跨会话终端收口）

用户关闭任意可切换插件时，统一按以下顺序执行：

1. **前置守卫（`canDeactivate`）**：
   - **`atelier.git`**：若 `gitBusy === true`（正在执行 AI 提交/多提交/分支合并/Worktree 变更），**阻断关闭**并提示等待当前 Git 操作完成，保护原子 I/O 事务。
   - **`atelier.terminal`**：由于用户通常在 `/settings/plugins` 界面执行全局关闭，可能存在**其他会话**中的活跃 PTY。服务端补充 `GET /api/terminals/active-summary`（返回 `{ runtimeId, activeCount, sessions }`）与 `POST /api/terminals/close-all`（按 `runtimeId` 关闭全部活跃终端并释放 Worktree 锁）。若 `activeCount > 0`，弹出 `Dialog`（`role="dialog"`）提示「关闭终端插件将终止当前 N 个活跃终端并释放工作树占用」，确认后继续。
2. **视图、路由与意图回退**：若当前打开的右侧面板或主视图属于被关闭插件，立即退出并导航回安全路由（`/sessions/:id` 或 `/sessions`）；清理 Redux 中归属该插件的 `panelIntent` 与未消费 `uiAction`。
3. **资源释放（`deactivate`）**：
   - **`atelier.terminal`**：执行 `disposeTerminalClients()` 断开全部前端 xterm/WS，并调用 `POST /api/terminals/close-all` 终止活跃 PTY 进程、释放 Worktree 租约。
   - **`atelier.browser`**：区分 `Detach`（收起）与 `Dispose`（关闭插件），卸载组件并强制发送 `bridge.layout(projectId, null)` 解除 Electron `WebContentsView` 遮挡、停止 Web 预览轮询与 CDP 观察（保留磁盘项目 session partition 登录态）。
   - **`atelier.git`**：停止实时轮询与临时面板态；保留底层 `DevelopmentWorktrees` 核心服务，不影响 Agent 会话 Worktree 的正常运行。
   - **`atelier.tickets` / `atelier.schedules`**：卸载保活容器并释放对应 `DisposableStore`。
4. **入口、快捷键与 LLM 动作同步**：`ActivityRail`、`ShortcutHost`、`QuickActionLauncher` 响应式隐藏该插件条目；后端 `registerWorkbenchActionTools()` 读取最新 `pluginPreferences`，新建运行自动裁剪已关闭插件的 LLM UI 工具（单次运行内工具列表保持静态以保护 Prompt Cache）。

### 6. 分阶段迁移路线图

- **Phase 1（插件内核 + 持久化 + 左侧统一插件栏骨架 + 设置页开关）**：
  - 落地 `shared/plugins/` 契约与 `architecture.mts` / `import-boundaries.mts` 静态门禁；
  - 落地 SQLite KV `workbench-plugins-v1`、`GET/PUT /api/settings/plugins`、`bootstrap` 下发及前端 TanStack Query hooks；
  - 落地 `frontend/src/app/plugins/` 内核与 `DisposableStore`；
  - 升级 `ActivityRail` 支持 `workspace / tools / manage` 三组与底部 `Plugins` 快捷入口，新增 `/settings/plugins` 双语管理页。
- **Phase 2（全量内置插件逐个迁移与启停闭环）**：
  - **2.1 `atelier.terminal`**：补齐 `/api/terminals/active-summary` 与 `/api/terminals/close-all`，接入 `activationEvents` 懒加载、`canDeactivate` 确认终止 PTY 与路由回退；
  - **2.2 `atelier.browser`**：从 `workspace.tsx` 解耦，接入 `Detach` / `Dispose` 生命周期与 `workbench-action-tools.ts` LLM 动作裁剪；
  - **2.3 `atelier.git`**：从 `use-workspace-panel.ts` 与 `workspace.tsx` 解耦，接入 `gitBusy` 守卫与跨模块分支标签降级；
  - **2.4 `atelier.tickets` / `atelier.schedules` / `atelier.side-chat`**：统一迁移至左侧插件栏与上下文插件注册表，清理 `navigation-registry.ts` 与 `toolbar.tsx` 旧硬编码，并在项目设置中开放 `byProject` 覆盖 UI。
- **Phase 3（可选后续）**：沉淀 `docs/plugin-development.md` 与外部插件 `UtilityProcess` + `MessagePortMain` 沙箱接入规范。

---

## 验证和回退条件

### 验证计划

1. **静态与架构门禁**：每个 Phase 提交前运行 `npm run format:check`、`npm run check`（含 `check:architecture`、`check:deps`、`check:query`、`check:type-safety`、`check:i18n`、`check:ui`、`tsc`、`check:desktop`、`check:tools`）、`npm run check:headers -- --base <基线提交>`。
2. **单元与契约测试**：
   - `shared/plugins/`：覆盖 `isPluginEnabled` 优先级裁决（`toggleable=false`、`byProject`、`global`、`defaultEnabled`）、`pluginPreferencesSchema` 响应前向兼容测试；
   - 后端测试：覆盖 `GET/PUT /api/settings/plugins`、`bootstrap` 透出、`GET /api/terminals/active-summary` + `POST /api/terminals/close-all` 释放 Worktree 锁、`registerWorkbenchActionTools` 按插件开关裁剪 LLM 工具；
   - 前端测试：覆盖 `PluginLifecycleManager` 懒激活与 `DisposableStore` 幂等回收、`resolveInitialWorkspaceRoute` 禁用路由回退、快捷键与快捷入口同步过滤。
3. **构建与真实桌面验收**：运行 `npm test`、`npm run build`、`npm run desktop:build`；在隔离数据根的真实 Electron 窗口中核对左侧 `ActivityRail` 三组布局、矮视口滚动、焦点回归、Browser `WebContentsView` 关闭后无残留遮挡、以及 Terminal 跨会话活跃 PTY 确认终止与重开恢复。

### 回退条件与策略

- 本方案不修改 SQLite schema 版本（保持 `user_version=27`），所有插件开关均存储在 `settings` 表的独立键 `workbench-plugins-v1` 中。
- 任意 Phase 如遇阻断或验收异常，直接回退对应特性提交即可无损恢复至 `origin/main@08df0e7`；旧版应用自动忽略未知 KV 键，现有项目、会话、工单、定时任务与浏览器 Profile 数据零影响。
