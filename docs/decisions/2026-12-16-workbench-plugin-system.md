# 工作台插件系统（Workbench Plugin System）架构决策

## 问题与范围

当前 `atelier-handoff`（基线 `origin/main@08df0e7`）已经具备面板静态契约（`frontend/src/panel-sdk.ts`、`frontend/src/app/panels/registry.ts`）、一级导航注册表（`frontend/src/app/navigation-registry.ts`）、共享动作契约（`shared/actions/`）与桌面桥接协议（`shared/desktop/`、`shared/desktop-rpc/`），但工作台核心功能模块（**Git 工作区、终端 Terminal、内置浏览器 Browser、Tickets、Schedules、SideChat、Plan**）在入口组织、运行时启停与跨端资源生命周期上仍存在以下结构性问题：

1. **入口体系分裂**：`Chat / Tickets / Extensions / Agents / Schedules` 位于最左侧 `48px` 的 `ActivityRail`，而 `Git / Terminal / Browser` 硬编码在顶栏 `frontend/src/app/workspace/toolbar.tsx` 的 `topbar-tool-group` 中；新增或裁剪工作台能力需同时横跨顶栏、导航轨、路由白名单、面板编排（`use-workspace-panel.ts`）、快捷键与 MCP 工具注册多处硬编码。
2. **不支持运行时动态启停与确定性资源回收**：所有内置功能均常驻开启且无法按需或按项目关闭；`useTerminalCapabilities()` 在工作区启动期无条件发起 15s 轮询请求；关闭功能时缺乏统一的路由回退、活跃 PTY 终止与 Worktree 锁释放、Electron 主进程 `WebContentsView` 真销毁、以及关联领域 MCP 工具（`browser-tools` / `ticket-tools` / `schedule-tools` / `workbench-action-tools`）的一致性联动。
3. **缺少面向未来外部插件的契约分层**：`docs/panel-development.md` 已指出前端静态 `load()` 不能作为不受信代码的安全边界，需要在声明式清单层将「纯序列化插件元数据」与「内置 React 宿主加载器」解耦，为后续进程隔离扩展预留稳定契约。

### 明确职责边界：Workbench Plugin System vs. 现有 `extensions`

| 维度         | 现有 `extensions`（`features/extensions` + `server/modules/extensions` + `shared/extensions/`）          | 新建 **Workbench Plugin System**（`shared/plugins/` + `frontend/src/app/plugins/` + `server/modules/plugins/`） |
| ------------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **服务对象** | **Agent 运行时外部能力生态**：Skills、外部 MCP Servers、GitHub Skill Packages、Tool Bindings、Skill 继承 | **工作台应用功能模块**：Git、Terminal、Browser、Tickets、Schedules、SideChat 等内置工作台视图、面板与本机设施   |
| **运行位置** | 由 `server/infra/skills/` 与 Claude Agent SDK 在会话执行期解析注入给模型                                 | 横跨 Frontend（`ActivityRail` / 视图 / 右侧面板 / 快捷键）、Runtime（HTTP/WS + 内置领域 MCP 门控）与 Desktop    |
| **交集桥接** | 当工作台插件关闭时，单向门控其贡献的 **UI 动作工具（`workbench-action-tools`）与内置领域 MCP 工具组**    | 不接管用户配置的外部 MCP 协议、不接管 Skill 发现或继承模型                                                      |

---

## 查阅来源

### 1. 仓库内部规范与源码核查

- `AGENTS.md`、`.claude/rules/{frontend,features,desktop,api,state,technical-decisions}.md`、`.claude/skills/atelier-electron/SKILL.md`
- 既有 ADR：`docs/decisions/2026-11-27-right-tool-panels.md`（右侧面板 `<Activity>` 保活、1120px 停靠阈值与 450–1440px 共享宽度）、`docs/decisions/2026-12-03-unified-workbench-actions.md`（`shared/actions/` 静态聚合 + `user_version=27` 无损回滚）、`docs/decisions/2026-12-03-desktop-typed-rpc.md`、`docs/panel-development.md`
- 现状代码盘点：`frontend/src/panel-sdk.ts`、`frontend/src/app/panels/{registry,panel-host,use-workspace-panel,workspace-right-panel,browser-panel}.ts(x)`、`frontend/src/app/workspace/{workspace,panels,toolbar,activity-rail,use-shortcuts,use-navigation,state,router}.ts(x)`、`frontend/src/features/terminal/{terminal-client,hooks/use-terminal-workspace}.ts`、`frontend/src/use-query/terminal/use-terminal-capabilities.ts`、`shared/desktop/browser.ts`、`shared/workspace/workspace-location.ts`、`server/http/{bootstrap/routes,terminal/routes,runtime-routes}.ts`、`server/infra/desktop/browser.ts`、`server/modules/terminal/manager.ts`、`server/modules/runs/mcp-tools/{workbench-action-tools,browser-tools,ticket-tools,schedule-tools}.ts`、`desktop/browser/controller.mts`、`scripts/checks/{import-boundaries,architecture}.mts`

### 2. 官方文档与成熟开源方案对照

- **Visual Studio Code Extension Architecture**（`microsoft/vscode`，Extension Anatomy / Extension Host / Process Sandboxing）：
  - 借鉴：`contributes` 声明式多挂载点模型（单插件可同时贡献主视图、右侧面板、动作与设置）、左侧 Activity Bar 统一入口、以及外部扩展基于 Electron `UtilityProcess` + `MessagePort` 的进程隔离。
  - 取舍与克制：Phase 1–2 面向随应用编译的内置模块，**不照搬 VS Code 的 DI 服务容器与运行时 `activationEvents` 字符串事件总线**，直接用 TypeScript 静态契约 + React `lazy()` / 动态 `import()` 实现零额外开销的按需加载；同时将序列化 `PluginManifest` 与内置 React 适配器解耦，确保 Phase 3 接入外部沙箱宿主时无需推翻清单契约。
- **Electron 官方规范与桌面沙箱实践**（`utilityProcess`、`MessagePortMain`、`WebContentsView` 生命周期）：
  - 借鉴：明确区分 `WebContentsView` 的 `Detach`（面板收起时移出窗口层级但保活）与 `Dispose`（插件停用时在主进程中止在途操作并真正销毁 `WebContentsView` 实例，释放 Chromium 渲染进程与音视频/CDP 资源，仅保留磁盘项目 `session partition` 登录态）；服务端与 Electron 主进程之间直接复用既有的 Node 子进程 IPC（`process.send` + `#shared/desktop/browser.js`）驱动主进程资源销毁，不依赖前端窗口中转。

---

## 候选对比

| 维度                 | 候选方案 A：重型微内核 / 运行时 DI 容器 + 字符串事件总线                                                  | **候选方案 B（采用）：纯序列化声明清单 + 内置按需宿主适配器 + 服务端主导停用协调**                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **核心思路**         | 引入运行时 DI 容器与 `activationEvents` 总线，将前后端全部改造成动态插件包，推翻现有 `panel-sdk` 与路由层 | 新增 `shared/plugins/` 纯序列化清单契约、前端 `BuiltinPluginAdapter` 按需懒加载宿主与服务端 `PluginLifecycleService` 停用协调器            |
| **架构内聚与复杂度** | 抽象层厚重，易引入运行时字符串弱类型与隐式依赖                                                            | 100% 强类型零 `any`；内置模块按职责自然内聚（同步调整机械文件行数门禁服务于真实领域边界，不做凑行数的碎片化硬拆）                          |
| **跨端停用可靠性**   | 若依赖前端串行调 API 释放资源，页面刷新或多端连接易产生「配置已关、进程仍活」的脑裂孤儿资源               | `PATCH` 由服务端统一完成忙态校验、原子落盘、直接回收 PTY 与通过子进程 IPC 通知 Electron 主进程销毁 `WebContentsView`，前端仅做幂等 UI 清理 |
| **迁移风险**         | 大爆炸式重写，难以逐个模块独立验收与回退                                                                  | 可按「插件内核与服务端协调器 → Terminal → Browser → Git → Tickets/Schedules/SideChat/Plan」逐模块迁移并独立验收                            |
| **外部插件演进能力** | 微内核仍需另建进程/DOM 沙箱                                                                               | `PluginManifest` 纯数据层跨阶段复用：内置模块走 `BuiltinPluginAdapter`（React `import()`），未来外部插件走 `ExternalSandboxAdapter`        |

---

## 结论与理由

采用 **候选方案 B**，并确立以下 6 项核心架构决策：

### 1. 统一入口模型：左侧 `ActivityRail` 升级为三段式统一插件栏

将原散落在顶栏 `toolbar.tsx` 的 Git / Terminal / Browser 按钮与左侧 `navigation-registry.ts` 合并为由 **Plugin Registry 单源派生**的三段式 `ActivityRail`（保持 `48px` 宽度与 `--ui-*` 主题变量）：

1. **核心工作区（`group: 'workspace'`，主视图）**：`Chat`（核心不可关闭）、`Tickets`（`atelier.tickets`，支持 `keepAlive: true` 与待处理角标）。
2. **工作台工具（`group: 'tools'`，右侧停靠面板开关）**：`Git`（`atelier.git`）、`Terminal`（`atelier.terminal`）、`Browser`（`atelier.browser`）及后续右侧面板插件。
   - **跨视图点击语义**：当前架构下右侧面板容器挂载于会话工作区布局内。在 `Chat` 视图中点击直接展开/收起对应右侧面板；在 `Tickets` / `Schedules` 等非会话主视图点击时，复用现有 `Tickets → onOpenGitWorktrees` 相同的项目上下文衔接逻辑——自动切回当前项目最近活跃会话并展开目标面板（若当前无活跃会话，则进入 `/sessions` 且仅允许 `scope: 'workspace'` 的项目级面板如 Git 打开，会话级工具按 `when` 条件置灰提示）。
3. **管理视图（`group: 'manage'`，主视图）**：`Extensions`（核心 Skills/外部 MCP）、`Agents`、`Schedules`（`atelier.schedules`，可开关）。
4. **底部固定区（`footer`）**：保持现有 **`Search` + `Settings`** 两项（不增设冗余的独立 `Plugins` 图标，通过 `Settings → 插件` 或 `Cmd/Ctrl+Shift+K` 管理），减轻矮视口竖向挤压。
5. **双语义视觉与 ARIA 隔离**：
   - 主视图导航项使用 `aria-current="page"` + **`3px` 主题色左强调条**；
   - 右侧面板工具项使用 `aria-pressed={open}` + **柔和胶囊底色高亮（无左侧 3px 竖条）**，`Chat` 与右侧工具同时开启时视觉层级与读屏语义互不冲突。
6. **溢出提示与条件化焦点回落**：
   - `.activity-rail-nav` 支持竖向滚动并在溢出时呈现上下渐变遮罩；
   - **仅当 `document.activeElement` 位于正在收起或销毁的面板/按钮子树内时**才执行焦点回落（键盘收起面板回落到左侧对应插件按钮并 `scrollIntoView({ block: 'nearest' })`；禁用插件导致按钮移除时回落到 `mainRef.current`），鼠标常规点击右上角关闭时不跨屏强拉焦点。
7. **顶栏瘦身与跨模块优雅降级**：Phase 2 各工具迁入 `ActivityRail` 的同一提交即移除 `toolbar.tsx` 旧按钮；面包屑 `WorkspaceSessionBranch` 与 `Tickets` 页 Worktree 跳转按钮在 `atelier.git` 关闭时自动降级为只读分支文本或隐藏跳转。

### 2. 跨端共享清单契约、多挂载点贡献模型与正交状态

- **纯序列化清单层（`shared/plugins/`）与单向依赖**：
  - `shared/actions/` 保持底层叶节点，仅以可选 `pluginId?: string` 字符串标注动作归属（不反向导入 `shared/plugins/`）；`shared/plugins/` 仅含纯数据与 Zod Schema，零 UI/Node/Electron 导入。
  - **以 `contributes` 多挂载点取代互斥单 `surface` 字段**：单个插件可按需组合声明 `contributes: { rail?: ..., views?: [...], panels?: [...], actions?: [...], mcpToolGroups?: [...] }`。例如 `atelier.schedules` 同时贡献 `/schedules` 主视图与会话右侧 `schedulePanel` 检视面板；`atelier.side-chat` 与 `atelier.plan` 不声明 `rail` 常驻图标，仅贡献上下文右侧面板与动作，自然纳入同一注册表而无伪造槽位。
  - `preferences.ts`：定义 `pluginPreferencesSchema`（`z.looseObject`，`version: 1`、`global: Record<string, boolean>`、`byProject: Record<string, Record<string, boolean>>`）、更新请求 `pluginPreferencePatchSchema`（`{ pluginId, enabled, projectId?, confirm?: boolean }`）及纯函数 `isPluginEnabled(manifest, prefs, projectId?)`（优先级：`!toggleable` → `byProject[projectId][id]` → `global[id]` → `defaultEnabled`）。
- **宿主适配器分层（内置 vs. 未来外部沙箱）**：
  - `BuiltinWorkbenchPlugin`（`frontend/src/app/plugins/registry.ts`）**仅作为 `tier: 'core' | 'builtin'` 的内置宿主适配器**，将 `PluginManifest` 与 Vite 动态 `import()`（`loadView` / `loadPanel` / `loadSettings`）直接绑定，按组件首次渲染或动作触发自然懒加载，**不引入冗余的 `activationEvents` 字符串总线**。
  - Phase 3 外部插件（`tier: 'external'`）复用同一 `PluginManifest`，由独立的 `ExternalSandboxPluginAdapter` 对接 `UtilityProcess` + 受限视图，两类宿主互不耦合。
- **正交状态模型（消除生命周期与可用性命名混用）**：
  - 将插件状态明确拆为两个正交维度：
    1. **`availability`（环境可用性）**：`'available' | 'degraded' | 'unavailable'`（由平台与运行时能力快照派生）；
    2. **`lifecycle`（运行生命周期）**：`'disabled' | 'idle' | 'active'`（含单插件 `pendingTransition` 单飞防重入与 `DisposableStore`）。
  - **收起保活 ≠ 停用**：右侧面板收起（`<Activity>` 隐藏或 Browser `Detach`）以及项目间切换时的视图隐藏均保持在 `active` 态，不触发破坏性卸载；仅当用户在设置中将该插件（全局或当前项目）设为禁用时，才迁移至 `disabled` 并释放资源。
- **门禁规则服务于模块内聚**：
  - 在 `scripts/checks/architecture.mts` 与 `import-boundaries.mts` 中为 `shared/plugins/` 增加零运行时导入、无循环依赖、ID 唯一与 i18n 词条校验，并将 `^shared\/plugins\//` 加入 `DECLARATIVE_LINE_LIMIT_EXEMPTIONS`。
  - **不因机械行数上限强拆内聚模块**：对于 `server/modules/terminal/manager.ts`（现状 677/680 行）、`desktop/browser/controller.mts`（现状 659/700 行）、`workspace.tsx`（780/780 行）与 `settings/page.tsx`（390/390 行），优先按真实职责边界提取插件编排逻辑，同时按实际内聚需要在 `import-boundaries.mts` 中合理调整或放宽 `FILE_LINE_LIMITS`，避免为凑行数制造碎片文件。

### 3. 能力探测保真、内置 MCP 全面联动与桌面通道对齐

- **终端能力快照首屏内联 + 运行时代次按需探测**：
  - 在 `GET /api/bootstrap` 中内联完整的初始 `terminalCapabilities`（含 `supported`、`reason`、`runtimeId`、`shellName`、`protocolVersion`、`limits`），使 `atelier.terminal` 未激活或已禁用时**零启动期额外请求**。
  - **保留 `GET /api/terminals/capabilities`**：仅当 `atelier.terminal` 处于 `active` 态（或 SSE 断线重连后）才启用 `useTerminalCapabilities` 刷新，确保前端 `useTerminalWorkspace` 与 `notifyTerminalRuntime(runtimeId)` 感知 Sidecar Runtime 重启代次的能力完全不退化。
- **LLM 工具全链路门控（覆盖 `ui.action` + 领域 MCP 工具组）**：
  - 除 `server/modules/runs/mcp-tools/workbench-action-tools.ts` 按 `action.pluginId` 门控外，同步接入三大领域 MCP 注册器：
    - `atelier.browser` → 门控 `registerBrowserTools`（`browser-tools.ts` 全部 `browser_*` 工具），杜绝浏览器面板已禁用销毁但 Agent 在主进程后台静默拉起无 UI 可接管的 `WebContentsView`；
    - `atelier.tickets` → 门控 `registerTicketTools`（`list_tickets` / `create_ticket`），防止向已关闭的工单看板静默拆单；
    - `atelier.schedules` → 门控 `registerScheduleTools`（`create_scheduled_task` 等调度变更/查询工具），防止在管理界面关闭期间由 AI 新增不可见的后台定时任务。
  - **注册期裁剪 + 执行期复检与 Prompt Cache 权衡**：新建 Run 时按 `isPluginEnabled(manifest, prefs, host.projectId)` 在注册期裁剪工具（保证单次 Run 内工具集恒定）；工具执行期再次复检 `isPluginEnabled`，若在途运行期间用户关闭了插件，确定性返回插件已禁用提示或拦截调用。注：在同一会话两轮 Run 之间手动开关插件会改变下一轮工具列表并导致该会话历史前缀 Prompt Cache 一次性失效，属于用户显式配置变更可接受的低频代价。
- **快捷键与快捷入口统一过滤**：
  - `frontend/src/app/workspace/use-shortcuts.ts` 与 `frontend/src/app/quick-actions/registry.ts` 统一按动作关联的 `pluginId` 实时过滤已禁用插件（含当前项目 `byProject` 禁用态），自动释放按键绑定并隐藏快捷面板项。
- **桌面通信沿用既有单通道 + Phase 3 沙箱预留**：
  - 原生浏览器销毁不另起 `shared/desktop-rpc/` 双通道，而是直接扩展既有 `#shared/desktop/browser.js` 协议（前端命令通道 `desktopBrowserCommandSchema` 与 Runtime↔Desktop 子进程通道 `desktopBrowserDisposeSchema`）。
  - Phase 3 外部插件预留双轨沙箱：后端逻辑跑在 `utilityProcess.fork()` + 每插件独立 `MessagePortMain`，UI 跑在 `session.fromPartition('plugin:<id>')`（`sandbox: true`、`contextIsolation: true`）或 `json-render` 声明式目录中，严禁暴露 `window.atelierDesktop` / `window.atelierRpc`。

### 4. 服务端主导的原子停用协调、多端幂等同步与路由兜底

为彻底消除「前端先 `PATCH` 落盘再串行调清理 API」导致的脑裂、页面刷新遗留孤儿进程及多客户端（Desktop + Web 标签页）SSE 并发重入风暴，**所有跨进程资源回收统一由服务端 `PluginLifecycleService` 在 `PATCH /api/settings/plugins` 内主导协调**：

1. **前置校验与二次确认协议（服务端兜底）**：
   - 前端关闭前可先查活跃资源摘要弹出确认框，并在请求中携带 `confirm: true`；服务端同样做权威校验（未确认且存在待终止活跃 PTY 时返回 `409 CONFIRMATION_REQUIRED` 及摘要计数），确保任何入口均不会静默误杀资源。
2. **原子持久化与即时门禁生效**：
   - 复用 SQLite `settings` 表（保持 `user_version=27`）写入键 `workbench-plugins-v1`；写入后服务端内存快照与 `isPluginEnabled` 立即生效，瞬间阻断并发 `POST /api/sessions/:id/terminals` 与在途 MCP 工具调用，并通过 `store.events` 广播 `settings.plugins.updated` SSE 事件。
3. **各领域确定性停用语义**：
   - **`atelier.terminal`（服务端直收 PTY + 前端按项目断连 WS）**：
     - `TerminalManager` 新增 `activeSummary(projectId?)`（透出 `GET /api/terminals/active-summary?projectId=`）与 `closeByScope(projectId?)`。
     - `PATCH` 落盘后由**服务端直接调用** `terminalManager.closeByScope(projectId?)`（全局禁用传空，按项目禁用仅传该 `projectId`，绝不误杀其他项目终端），走既有 `SIGHUP → 2s SIGTERM → 3s SIGKILL` 并在退出后释放 Worktree 锁——即使前端窗口中途关闭，服务端也会完整收口。
     - 所有在线渲染进程收到响应或 `settings.plugins.updated` SSE 后，仅幂等执行本地 `disposeTerminalClients({ projectId })` 与路由回退，绝不重复发起服务端关闭请求。
   - **`atelier.browser`（Runtime→Desktop 子进程直推真 `Dispose`）**：
     - 收起面板（`Detach`）保持 `bridge.layout(projectId, null)` 内存保活；
     - **禁用插件（`Dispose`）**：服务端 `PATCH` 后直接通过 `server/infra/desktop/browser.ts` 的 Node 子进程 IPC 向 Electron 主进程发送 `desktop-browser-dispose`（携带可选 `projectId`）。`desktop/browser/controller.mts` 收到后：中止作用域内所有在途 `tab.operation`（`abort()`）、取消或解绑活跃下载、销毁对应 `WebContentsView` 实例以彻底释放 Chromium 渲染进程/音频/CDP，**仅保留磁盘 `session partition` 登录态**（支持从外部 Web 页关闭时桌面端同样可靠释放）；Web 预览端收到 SSE 后卸载组件并停止轮询。
   - **`atelier.git`（注入忙态守卫，不耦合通用设置层）**：
     - `PluginLifecycleService` 通过注入的 `canDisablePlugin('atelier.git', projectId?)` 钩子检查是否存在活跃 `CommitAnalysisSessions` 或提交锁（前端同步检查本窗口 `gitBusy` 与未提交草稿提示）；命中忙态则拒绝 `PATCH` 并提示稍后重试。关闭后仅停用 Git UI 与轮询，保留底层 `DevelopmentWorktrees` 供 Agent 会话正常使用。
   - **`atelier.schedules`（双表面收口 + 后台任务边界透明化）**：
     - 关闭插件时**同时收起 `/schedules` 主视图与会话右侧 `schedulePanel` 检视面板**，并禁用 AI 调度变更 MCP 工具；**不静默中止用户已启用的后台定时任务**（若存在活跃任务，关闭前明确提示「仍有 N 个后台定时任务将继续按计划运行，关闭插件仅隐藏管理界面并暂停 AI 新建调度」）。
4. **设置页路由与启动位置恢复兜底**：
   - 新增 `/settings/plugins`（同步更新 `SettingsSection`、`router.tsx`、`workspace/state.ts` 与 `shared/workspace/workspace-location.ts`）；Phase 1 开放全局开关（Schema 原生支持 `byProject`），Phase 2 末期开放项目级覆盖入口。
   - `resolveInitialWorkspaceRoute()` 恢复 `workspace-location-v1` 时按 `isPluginEnabled` 校验目标路径：已禁用右侧面板路由退回 `/sessions/:id`，已禁用主视图路由退回 `/sessions`。

### 5. 分阶段迁移路线图

- **Phase 1（插件契约 + 服务端协调器 + 左侧三段式插件栏 + 设置页开关）**：
  - 建立 `shared/plugins/`（`contributes` 多挂载点清单、`preferences.ts`、`shared/actions` 单向 `pluginId` 标注）及 `architecture.mts` / `import-boundaries.mts` 规则更新（含按模块内聚调整 `FILE_LINE_LIMITS` 与声明式豁免）；
  - 落地服务端 `PluginLifecycleService`、SQLite KV `workbench-plugins-v1`、`GET/PATCH /api/settings/plugins`、`settings.plugins.updated` SSE、`bootstrap` 内联完整 `terminalCapabilities` 与 `pluginPreferences`；
  - 落地前端 `frontend/src/app/plugins/`（`availability × lifecycle` 正交状态、`BuiltinWorkbenchPlugin` 懒加载适配器、快捷键/快捷入口过滤）；
  - 升级 `ActivityRail` 支持 `workspace / tools / manage` 三组与双语义高亮，上线 `/settings/plugins` 双语管理页，并按新职责边界自然收敛 `workspace.tsx` 与 `settings/page.tsx`。
- **Phase 2（内置模块逐个迁入，迁完即删旧硬编码）**：
  - **2.1 `atelier.terminal`**：落地 `TerminalManager.activeSummary/closeByScope(projectId?)`、服务端停用直收 PTY、创建期门禁、按需激活 `useTerminalCapabilities` 与前端 `disposeTerminalClients({ projectId })`，移除 `toolbar.tsx` 旧终端按钮；
  - **2.2 `atelier.browser`**：在 `#shared/desktop/browser.js`、`server/infra/desktop/browser.ts` 与 `desktop/browser/controller.mts` 落地主进程真 `Dispose`（含在途 `operation` 中止），接入 `registerBrowserTools` + `workbench-action-tools` 双层门控，移除 `toolbar.tsx` 旧浏览器按钮；
  - **2.3 `atelier.git`**：从 `use-workspace-panel.ts` 解耦，接入忙态守卫钩子与面包屑/工单分支标签只读降级，移除 `toolbar.tsx` 旧 Git 按钮；
  - **2.4 `atelier.tickets` / `atelier.schedules` / `atelier.side-chat` / `atelier.plan`**：全部迁入插件清单（含 `schedules` 主视图 + `schedulePanel` 双表面联动、`registerTicketTools` / `registerScheduleTools` 门控），清理 `navigation-registry.ts` 旧硬编码，并在项目设置开放 `byProject` 覆盖 UI。
- **Phase 3（可选后续）**：沉淀 `docs/plugin-development.md` 与 `ExternalSandboxPluginAdapter`（`UtilityProcess` + `MessagePortMain` + 受限视图沙箱）。

---

## 评审修订记录

- **2026-12-16（初版对抗评审修订）**：区分 Browser `Detach` 与 `Dispose`；改为增量 `PATCH` + SSE 广播；明确 `schedules` 不静默停后台任务；精简生命周期三态与 `ActivityRail` 双语义高亮。
- **2026-12-17（`agy-review` 独立红队 + 源码交叉核查修订）**：
  1. **补齐领域 MCP 工具门控**：从仅拦截 `workbench-action-tools` 扩展至 `registerBrowserTools`、`registerTicketTools`、`registerScheduleTools`，封堵插件关闭后 Agent 在后台静默创建无 UI `WebContentsView`、工单或定时任务的漏洞，并说明跨轮次 Prompt Cache 权衡。
  2. **改为服务端主导停用协调（消除脑裂与多端 SSE 风暴）**：`PATCH /api/settings/plugins` 由服务端 `PluginLifecycleService` 统一执行忙态门禁、直接调用 `TerminalManager.closeByScope(projectId?)` 并经既有 Node 子进程 IPC（`#shared/desktop/browser.js`）通知 Electron 主进程中止在途操作并销毁 `WebContentsView`；前端收到响应或 SSE 仅做本地幂等清理（`disposeTerminalClients({ projectId })` + UI 回退），并对齐现有浏览器协议而非另起 `desktop-rpc` 双通道。
  3. **保留终端运行时代次探测**：`GET /api/bootstrap` 内联完整初始 `TerminalCapabilities`（消除未激活期请求），同时保留 `GET /api/terminals/capabilities` 在终端插件激活态按需检测 `runtimeId` 重启。
  4. **升级 `contributes` 多挂载点与正交状态，去伪微内核化**：用 `contributes` 替代互斥单 `surface` 以覆盖 `atelier.schedules`（主视图 + `schedulePanel` 双表面）；将状态拆为 `availability × lifecycle` 两正交维度；移除内置插件冗余的 `activationEvents` 字符串总线并明确 `BuiltinWorkbenchPlugin` 与未来外部沙箱适配器的分层；明确按模块职责内聚调整 `import-boundaries.mts` 的 `FILE_LINE_LIMITS`，不为凑行数做碎片化硬拆；收紧焦点回落触发条件。

---

## 验证和回退条件

### 验证计划

1. **静态与架构门禁**：每个 Phase 提交前运行 `npm run format:check`、`npm run check`、`npm run check:headers -- --base <基线提交>`。
2. **单元与契约测试**：
   - `shared/plugins/`：覆盖 `isPluginEnabled` 优先级裁决、`contributes` 清单完整性与 `pluginPreferencesSchema` / `pluginPreferencePatchSchema` 校验；
   - 后端测试：覆盖 `PluginLifecycleService` 并发增量 `PATCH`、未确认活跃 PTY 时的 `409 CONFIRMATION_REQUIRED`、服务端直调 `closeByScope(projectId?)` 与 Worktree 锁释放、子进程 `desktop-browser-dispose` 消息下发、以及 `browser-tools` / `ticket-tools` / `schedule-tools` / `workbench-action-tools` 的注册期裁剪与执行期拦截；
   - 前端测试：覆盖 `availability × lifecycle` 状态推导与单飞防重入、`disposeTerminalClients({ projectId })` 局部清理、`schedulePanel` 联动关闭、`resolveInitialWorkspaceRoute` 禁用路由回退、快捷键与快捷入口同步过滤、条件化焦点回落。
3. **构建与真实桌面验收**：运行 `npm test`、`npm run build`、`npm run desktop:build`；在隔离数据根的真实 Electron 窗口中核对 `ActivityRail` 三段式布局与双语义高亮、Browser 禁用后在途操作中止与 `WebContentsView` 真销毁（重开免重登）、Terminal 按项目/全局安全终止 PTY、以及禁用插件后 Agent 无法后台唤起对应领域工具。

### 回退条件与策略

- 本方案不修改 SQLite schema 版本（保持 `user_version=27`），所有插件开关均存储在 `settings` 表的独立键 `workbench-plugins-v1` 中。
- 任意 Phase 如遇阻断或验收异常，直接回退对应特性提交即可无损恢复至 `origin/main@08df0e7`；旧版应用自动忽略未知 KV 键，现有项目、会话、工单、定时任务与浏览器 Profile 数据零影响。
