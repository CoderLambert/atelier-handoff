# 会话原子化底座与项目工单 MVP 设计决策

状态：已冻结设计基线（分支 `feat/project-tickets-mvp`，待 UI 原型确认后按阶段实施）。

## 一、背景与核心目标

基于 `main`（`7a1e2f70`）已完成的 `project_session_refs`、`RunScope`、`DevelopmentWorktrees` 与统一原生执行/4 档权限体系，本里程碑分两步推进：
1. **第一步（后端原子化底座）**：补齐 `ScopeProvider` 扩展点与列表可见性注册源，将“项目侧边栏可见性”与“工作区执行授权”彻底解耦，并扩展 `DevelopmentWorktrees` 支持可读目录名与多阶段原子会话共享同一工单 Worktree。
2. **第二步（项目工单 MVP）**：落地与“项目会话”同级的“项目工单”看板功能，支持工单专属分支/按需 Worktree、极简阶段流水线与抽屉内嵌入式原子会话接力。

## 二、已冻结的 MVP 规则

1. **分支与 Worktree 策略**
   - **专属分支**：创建/启动工单时由用户手工选择基线分支（默认项目主分支 `main`，无 `main` 时回退当前默认分支），自动预填可读分支名（如 `ticket/t-001`）并允许手工修改。
   - **按需 Worktree**：单工单在专属分支工作；涉及多个并行功能开发或需要保护主目录工作区时，使用独立 `linked` Worktree 隔离执行。实现上不切换主仓库当前分支，直接基于基线原子创建工单分支与 Worktree。
   - **路径与命名**：复用现有应用数据托管目录（`<dataDir>/worktrees/`），目录名采用可读且防重名的格式（如 `<projectSlug>-<ticketCode>-<shortId>`）。

2. **极简流水线与 Plan 跳过规则**
   - 不引入自定义流程模板配置；收敛为一条默认流水线：**Plan（可选，只读）→ Implement（核心，编码，支持打回追加 Fix）→ Review（验收）**。
   - Plan 用于复杂任务提前规划；简单或工作量明确的任务由用户自行决定跳过（支持创建/启动前跳过，以及 Plan 执行中或待确认时一键跳过直接进入编码）。
   - 以“连续稳定跑完若干真实工单闭环、无 Worktree/并发/审批故障”作为后续评估开放自定义能力的验收标准。

3. **信息架构与视图切换**
   - **同级互斥视图**：“项目会话”（现有项目树 + 当前会话）与“项目工单”属于同一层级，不同时展示。
   - **切换入口与保活**：在界面最左侧新增窄图标导航栏（Activity Rail），通过小图标切换工作内容；记住上次离开时的视图；切换时另一个视图在后台静默保活（保留草稿、筛选与状态）。
   - **跨视图提醒与默认隐藏**：工单进入 `needs_attention`（待审批/Plan 确认/运行失败）时，在最左侧“项目工单”图标显示轻量角标；工单会话默认只在“项目工单”内展示，不污染“项目会话”树。

## 三、分阶段实施边界

- **阶段 1（后端原子化底座，零 UI 侵入）**：
  - `ScopeProvider` 注册机制：解耦 `server/infra/store/consumer-scope.ts`、`server/modules/git/session-workspace.ts`、`server/modules/runs/execution-slots.ts` 对 `project_session_refs` 与 `sideChats` 的硬编码。
  - 列表可见性注册源：解耦 `server/http/bootstrap/routes.ts` 与 `server/http/sessions/routes.ts` 中写死的隐藏会话过滤。
  - `DevelopmentWorktrees` 扩展：支持可读目录名及工单级多会话共享同一 Worktree（按 `ScopeProvider` 授权与引用计数回收）。
- **阶段 2（项目工单 MVP 闭环）**：
  - 独立模块 `server/modules/tickets/` 与 SQLite 迁移（`tickets`、`ticket_stages`、`ticket_session_refs`），接入 `ScopeProvider`、`VisibilityFilter` 与 `SessionDeletionParticipant`。
  - 并发调度升级（区分交互式会话优先与工单后台排队）。
  - 前端 Activity Rail + 5 列看板（`backlog` / `in_progress` / `needs_attention` / `in_review` / `done`）+ 工单详情抽屉与 `<EmbeddedSession />`。
