# 工作台插件系统（内置模块化 + 外部 GitHub 直装）实施计划

> **架构规范**：[工作台插件系统架构决策](../../decisions/2026-12-16-workbench-plugin-system.md)
> **执行方式**：主会话把控跨模块契约、服务端停用协调、桌面真机验收与 Git 提交；文件域正交的子任务按阶段并行派发子代理实现（子代理严禁执行任何 git 命令）。

## 交付目标

1. **统一入口与按需开关**：将工作台内置功能（`Git`、`Terminal`、`Browser`、`Tickets`、`Schedules`、`SideChat`、`Plan`）收口至三段式左侧 `ActivityRail` 与统一插件注册表，支持全局及按项目（`byProject`）动态启停。
2. **确定性跨端热回收与 AI 门控**：禁用插件免重载窗口，由服务端 `PluginLifecycleService` 统一协调忙态门禁、回收活跃 PTY 与 Worktree 锁、通过子进程 IPC 驱动 Electron 主进程真销毁 `WebContentsView`，并同步裁剪/拦截关联的 `ui.action` 与领域 MCP 工具（`browser_*` / `ticket_*` / `schedule_*`）。
3. **免改客户端代码的外部插件与 GitHub 链接直装**：提供免 SQL 迁移的通用 `PluginStorage`、无同源特权的 `<iframe sandbox="allow-scripts">` + `@atelier/plugin-sdk` 主题/存储桥接、零进程声明式 `storageTools` AI 协同及 GitHub URL 两阶段安全安装（40 位 Commit SHA + Blob 哈希锁定 + 权限确认），并以独立的 **`todo-kanban`（Todo 看板）** 完成端到端验收。

---

## 阶段与任务拓扑（依赖与并行度）

```text
[T1 共享契约 + 动作标注 + 语法级路径放行 + 门禁调整]
   ├──▶ [T2 服务端协调器(v29 KV) + workbench-action-tools 门控] ──┐
   └──▶ [T3 前端插件宿主 + 动态路由回退 + 快捷键过滤]           ──┼──▶ [T4 三段式 ActivityRail + /settings/plugins] (Phase 1 闭环, 保持 v29)
                                                                  │
        ┌─────────────────────────────────────────────────────────┘
        ├──▶ [T5 atelier.terminal 迁移] ──┐
        ├──▶ [T6 atelier.browser 迁移]  ──┼──▶ [T7 atelier.git 迁移与顶栏清退] ──▶ [T8 tickets/schedules/side-chat/plan + byProject] (Phase 2 闭环, 保持 v29)
        │                                                                                                     │
        └──▶ [T9 SQLite v30 + PluginStorage + GitHub/受控 local: 安装器] ──▶ [T10 沙箱 iframe(CORS/realpath) + storageTools + Node Worker] ──┴──▶ [T11 todo-kanban 样板与全量桌面验收] (Phase 3 闭环)
```

---

## 具体任务拆分（Task 1 – Task 11）

### Phase 1：插件底座契约、通用存储、服务端协调器与统一左栏

#### T1：共享插件契约、动作单向归属与架构门禁更新

- **依赖**：无
- **文件边界**：
  - 新建 `shared/plugins/{types,preferences,external-manifest,routes,index}.ts`
  - 新建 `shared/plugins/manifests/{chat,tickets,git,terminal,browser,schedules,side-chat,plan}.ts`
  - 修改 `shared/actions/{types,browser,git,panels,schedules,side-chat,terminal}.ts`（单向补充可选 `pluginId?: string`）
  - 修改 `shared/workspace/workspace-location.ts`（`isWorkspaceLocation` 仅对 `/plugins/<valid-plugin-id>` 做纯同步语法级放行；已安装且启用判定统一交由前端 `resolveInitialWorkspaceRoute`）
  - 修改 `scripts/checks/{import-boundaries,architecture}.mts`（新增 `shared/plugins/` 纯声明校验与 `DECLARATIVE_LINE_LIMIT_EXEMPTIONS`，按真实内聚放宽 `TerminalManager`、`browser/controller.mts`、`workspace.tsx`、`settings/page.tsx` 的机械 `FILE_LINE_LIMITS`）
  - 修改 `shared/i18n/catalogs/`（补齐插件分类、状态、权限说明、安装与确认弹窗的中英文词条）
- **核心产出**：`PluginManifest`（`contributes` 多挂载点）、`externalPluginManifestSchema`、`isPluginEnabled(manifest, prefs, projectId?)` 纯函数与静态门禁。
- **验收标准**：契约单测通过；`npm run check:architecture`、`npm run check:i18n`、`npm run check:type-safety` 通过。

#### T2：服务端生命周期协调器（保持 SQLite `v29`）与 `workbench-action-tools` 门控

- **依赖**：T1（纯 `server/` 文件域，与纯前端 T3 完全正交并行）
- **文件边界**：
  - 新建 `server/db/repositories/plugins.ts`，接入 `server/db/connection.ts` 与 `server/store.ts`（复用既有 `settings` 表 `workbench-plugins-v1` 键，**保持 `LATEST_SCHEMA_VERSION = 29` 零迁移**以支持 Phase 1–2 纯代码无损回退）
  - 新建 `server/modules/plugins/{types,lifecycle-service,server-plugin,index}.ts`
  - 新建 `server/http/plugins/routes.ts`（`GET/PATCH /api/settings/plugins`），接入 `server/http/runtime-routes.ts` 与 `server/app.ts`
  - 修改 `server/http/bootstrap/routes.ts`（内联 `pluginPreferences`、`installedPlugins` 与完整初始 `terminalCapabilities`）
  - 修改 `server/modules/runs/mcp-tools/{types,workbench-action-tools}.ts` 与 `server/infra/agent/agent.ts`（按插件启用态在注册期裁剪 + 执行期拦截 `ui.action` 工具）
- **核心产出**：
  - `GET/PATCH /api/settings/plugins`（事务单键合并、`confirm` 权威二次确认、注入式忙态守卫、`settings.plugins.updated` SSE）；
  - `defineServerPlugin` 对称注册底座与 `workbench-action-tools` 双层门控。
- **验收标准**：`PATCH` 并发合并、核心模块锁定、`409 CONFIRMATION_REQUIRED` 单测、`workbench-action-tools` 注册裁剪与执行期复检单测全部通过，且数据库保持 `user_version = 29`。

#### T3：前端插件宿主、查询层、动态插件路由回退与快捷键过滤

- **依赖**：T1（纯 `frontend/` 文件域，与纯服务端 T2 完全正交并行）
- **文件边界**：
  - 新建 `frontend/src/use-query/plugins/{keys,use-plugin-preferences}.ts`（接入 `frontend/src/app/events.ts` SSE 事件监听与 `frontend/src/api/{types,session-schemas}.ts` `bootstrap` 扩展）
  - 新建 `frontend/src/app/plugins/{types,registry,lifecycle,use-plugins,plugin-view-host}.ts(x)`
  - 修改 `frontend/src/app/types.ts`、`router.tsx`、`workspace/state.ts`（注册 `/settings/plugins` 与 `/plugins/$pluginId`，`resolveInitialWorkspaceRoute` 结合 `installedPlugins + pluginPreferences` 执行未安装/已禁用路由自动回退）
  - 修改 `frontend/src/app/workspace/use-shortcuts.ts`、`frontend/src/app/quick-actions/registry.ts`（按 `action.pluginId` 过滤快捷键与快捷入口）
- **核心产出**：`availability × lifecycle` 正交状态推导、`BuiltinWorkbenchPlugin` 按需 `import()` 适配器、每插件 `pendingTransition` 单飞锁、`DisposableStore` 与快捷键自动门控。
- **验收标准**：前端状态机与单飞防重入测试、禁用/未安装路由回退测试、快捷键动态解绑测试通过。

#### T4：三段式 `ActivityRail` 升级与 `/settings/plugins` 管理页（Phase 1 里程碑）

- **依赖**：T2、T3
- **文件边界**：
  - 修改 `frontend/src/app/workspace/activity-rail.tsx`、`activity-rail.css`
  - 新建 `frontend/src/features/inspector/settings/plugins/`，修改 `frontend/src/features/inspector/settings/page.tsx`
- **核心产出**：
  - `ActivityRail` 支持 `workspace / tools / manage` 三组渲染、主视图 `3px` 左竖条（`aria-current="page"`）与右侧工具胶囊底色（`aria-pressed`）双语义高亮、溢出渐变遮罩及条件化焦点回落；
  - `/settings/plugins` 双语管理页（分类列表、环境可用性提示、全局开关及二次确认弹窗）。
- **验收标准**：`npm run check`、`npm test` 通过；隔离浏览器交互测试覆盖左栏三段导航、ARIA 高亮语义与设置页开关实时同步。

---

### Phase 2：内置工作台模块全量迁入与跨进程资源真回收

#### T5：`atelier.terminal` 迁移（服务端直收 PTY + 按需代次探测）

- **依赖**：T4（可与 T6 并行）
- **文件边界**：
  - 修改 `server/modules/terminal/manager.ts`、`server/http/terminal/routes.ts`
  - 修改 `frontend/src/use-query/terminal/use-terminal-capabilities.ts`、`frontend/src/features/terminal/terminal-client.ts`、`frontend/src/app/panels/use-workspace-panel.ts`、`frontend/src/app/workspace/toolbar.tsx`
- **核心产出**：
  - `TerminalManager.activeSummary(projectId?)` 与 `closeByScope(projectId?)`，服务端停用时直调 6s 退避终止 PTY 并释放 Worktree 锁，创建接口校验插件启用态；
  - `useTerminalCapabilities` 复用 `bootstrap.terminalCapabilities` 作初值，仅在 `atelier.terminal` 激活态启用轮询检测 `runtimeId` 变化；前端 SSE 响应按 `projectId` 局部断开 WS；迁入左栏并删除顶栏旧终端按钮。
- **验收标准**：按项目隔离终止 PTY 与锁释放单测通过；终端关闭/未打开时零轮询请求；顶栏旧按钮移除且左栏开关正常。

#### T6：`atelier.browser` 迁移（子进程 IPC 主进程真 `Dispose` + `browser_*` 工具门控）

- **依赖**：T4（可与 T5 并行）
- **文件边界**：
  - 修改 `shared/desktop/browser.ts`、`server/infra/desktop/browser.ts`、`desktop/main.mts`、`desktop/browser/controller.mts`
  - 修改 `server/modules/runs/mcp-tools/browser-tools.ts`
  - 修改 `frontend/src/app/panels/browser-panel.tsx`、`frontend/src/app/browser/use-native-browser-slot.ts`、`frontend/src/app/workspace/toolbar.tsx`
- **核心产出**：
  - Runtime 停用浏览器插件时经子进程 IPC 发送 `desktop-browser-dispose(projectId?)`，`controller.mts` 中止在途 `tab.operation`、清理活跃下载、真销毁对应 `WebContentsView` 并保留磁盘 `session partition`；
  - `registerBrowserTools` 接入注册期裁剪与执行期复检；迁入左栏并删除顶栏旧浏览器按钮。
- **验收标准**：主进程销毁视图与中止在途操作测试通过；禁用状态下 Agent 调用 `browser_*` 被拦截且绝不后台新建隐藏 `WebContentsView`；重开插件保留登录态。

#### T7：`atelier.git` 迁移（忙态守卫 + 跨模块降级 + 清空顶栏旧工具组）

- **依赖**：T5、T6
- **文件边界**：
  - 修改 `server/modules/git/`（向 `PluginLifecycleService` 提供活跃 `CommitAnalysisSessions` / 提交锁忙态守卫）
  - 修改 `frontend/src/app/panels/use-workspace-panel.ts`、`frontend/src/app/workspace/workspace.tsx`、`frontend/src/app/workspace/toolbar.tsx`
  - 修改面包屑分支组件与 `frontend/src/features/tickets/` Worktree 跳转入口
- **核心产出**：前后端双重忙态保护；顶栏 `topbar-tool-group` 旧硬编码彻底清零；`atelier.git` 关闭时面包屑与工单分支入口平滑降级为只读文本；从 `Tickets` 等非会话主视图点击左栏工具顺滑衔接到活跃会话。
- **验收标准**：提交分析期间拒绝关闭测试通过；跨模块只读降级与跨视图打开 Git 面板交互测试通过。

#### T8：`tickets / schedules / side-chat / plan` 收口与项目级（`byProject`）开关（Phase 2 里程碑）

- **依赖**：T7
- **文件边界**：
  - 修改 `server/modules/runs/mcp-tools/{ticket-tools,schedule-tools}.ts`
  - 修改 `frontend/src/app/navigation-registry.ts`、`frontend/src/app/plugins/registry.ts`、`frontend/src/app/panels/workspace-right-panel.tsx`
  - 修改项目设置组件（开放 `byProject` 覆盖开关 UI）
- **核心产出**：
  - `registerTicketTools` 与 `registerScheduleTools` 接入插件门控；
  - `atelier.schedules` 关闭时同步收起 `/schedules` 主视图与会话右侧 `schedulePanel`（弹窗明确提示已有后台任务继续按计划运行）；
  - 全部内置模块完成插件化收口，支持项目级独立开关覆盖。
- **验收标准**：`npm run check`、`npm test`、`npm run build` 全绿；验证双表面收口、AI 工具裁剪与跨项目切换不误杀其他项目资源。

---

### Phase 3：外部独立插件宿主、GitHub 链接直装与 `todo-kanban` 样板验收

#### T9：SQLite `0030` 通用插件存储迁移 + 外部插件安装器（GitHub 直装与受控 `local:` 挂载）

- **依赖**：T4（需在隔离 `$ATELIER_DATA_DIR` 下验证 `v29 → v30` 迁移）
- **文件边界**：
  - 新建 `server/db/migrations/0030-workbench-plugins.sql`、`apply-workbench-plugins.ts`、`server/db/schema/plugins.ts`，更新 `server/db/connection.ts`（`LATEST_SCHEMA_VERSION = 30`）、`scripts/linux/release-manifest.mts` 与 `server/db/repositories/plugins.ts`
  - 新建 `server/modules/plugins/storage-service.ts`、`frontend/src/use-query/plugins/use-plugin-storage.ts`
  - 新建 `server/modules/plugins/external/{github-installer,local-loader,package-validator}.ts`（复用 `server/infra/skills/github-skill.ts` 与 `github-public-auth.ts`；`local:` 仅在 `ATELIER_ENABLE_LOCAL_PLUGINS=1` 或桌面端原生系统目录选择器授权时允许）
  - 扩展 `server/http/plugins/routes.ts`（`GET/PUT/DELETE /api/plugins/:pluginId/storage`、`POST /api/plugins/external/{preview,install,check-update}`、`DELETE /api/plugins/external/:pluginId`）
  - 扩展 `frontend/src/features/inspector/settings/plugins/`（GitHub URL / 受控本地目录安装弹窗、权限审阅清单、40 位 Commit SHA 展示、检查更新与保留/清除数据卸载选项）
- **核心产出**：`installed_plugins` + 免迁移 `plugin_storage` 表与接口；两阶段安全安装（预览权限与 Commit SHA → 逐文件校验 Git Blob SHA 落盘 `$ATELIER_DATA_DIR/plugins/<id>/<sha>/`，**目录 `0o700`、文件 `0o600`** → `plugins.catalog.updated` SSE 免重启热挂载）、版本升级重授权与干净卸载。
- **验收标准**：v29→v30 迁移与 `PluginStorage` 跨项目隔离/配额测试、GitHub 链接解析测试、哈希不匹配/路径穿越/未授权 `local:` 拦截测试、权限新增强制重确认测试通过。

#### T10：无同源特权沙箱 UI Bridge（含 `Origin: null` ESM CORS）、零进程 `storageTools` 与隔离 Node Worker 宿主

- **依赖**：T9
- **文件边界**：
  - 新建 `shared/plugins/sdk-protocol.ts`（`@atelier/plugin-sdk` 消息协议与类型定义）
  - 新建受控静态资源路由 `/plugin-assets/:pluginId/:commitSha/*`（每次读取前执行 `realpath` 包根目录归属校验防软链逃逸；显式返回 `Access-Control-Allow-Origin: *`、`Cross-Origin-Resource-Policy: cross-origin`、`X-Content-Type-Options: nosniff` 且禁止 `Access-Control-Allow-Credentials` 以支持不透明 `null` Origin 下的 ESM `import` / 字体加载；严格 CSP 默认禁外联）
  - 新建 `frontend/src/app/plugins/external/{sandbox-frame,bridge-host}.tsx`
  - 新建 `server/modules/plugins/external/{storage-mcp-tools,worker-host}.ts`
- **核心产出**：
  - `<iframe sandbox="allow-scripts">`（无 `allow-same-origin`）容器 + `MessageChannel` Bridge（实时注入 `--ui-*` 主题变量、语言、项目上下文与 `bridge.storage.*` / `bridge.toast` RPC，兼容 `json-render` 零构建目录）；
  - 声明式 `storageTools` 自动映射为会话受控 MCP 工具读写 `plugin_storage`；获批 `backend-worker` 的插件在服务端通过 **Node.js 原生 `child_process.fork()`**（净化最小 `env`、受限只读 `cwd`、`--max-old-space-size=256`、IPC JSON-RPC）跨端一致隔离运行并在停用/超时即刻 `SIGKILL` 销毁。
- **验收标准**：沙箱隔离与 ESM 模块 CORS 加载测试（`origin === "null"`、软链越界拦截、零宿主凭据泄漏）、亮暗主题同步测试、AI 调用 `storageTools` 驱动沙箱 UI 实时更新测试、Node Worker 超时/停用强杀测试通过。

#### T11：`todo-kanban` 独立样板插件开发、真实桌面端到端验收与开发文档沉淀（Phase 3 里程碑）

- **依赖**：T8、T10
- **文件边界**：
  - 构建独立外部插件样板包 `todo-kanban`（`atelier-plugin.json` + `Backlog / Doing / Done` 看板 UI + 项目级 `PluginStorage` + `todo_list / todo_upsert / todo_move / todo_delete` 声明式 AI 工具）
  - 新建 `docs/plugin-development.md`（沉淀 `builtin` vs `external` 选型指南、外部插件仓库模板、SDK 协议与 GitHub 发布规范），更新 `docs/panel-development.md`
  - 更新变更文件维护头、`openspec/roadmaps/build-atelier-desktop/task-log.md` 与开发过程 review
- **验收标准**：
  - `npm run format:check`、`npm run check`、`npm test`、`npm run build`、`npm run desktop:build`、`npm run check:headers -- --base origin/main` 全部通过；
  - 隔离数据根真实 Electron 窗口实测：① 内置插件（Terminal / Browser / Git / Schedules）动态关闭与重开资源真释放；② 不改客户端代码直接通过 GitHub 链接（及本地路径）一键安装 `todo-kanban`，在看板拖拽卡片与在 Chat 会话中让 AI 增删改 Todo 双向实时同步，升级与卸载无残留。
