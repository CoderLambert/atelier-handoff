# 会话独立化重构与项目引用表（v23）决策

状态：Batch 1 已批准实施（项目引用表迁移与只读切流），Batch 2 规划中（无项目独立会话与 `workspace_free` 受限运行），Batch 3 留待后续独立里程碑（存量使用方切流并移除 `Session.projectId`）。

## 问题与范围

Atelier 的 `projects` 与 `sessions` 在 SQLite 中原本已是两张独立文档表，但应用层在创建、快照读取、列表筛选与执行链路上仍假定所有会话必须归属单一 `projectId`。为支持无项目独立对话、跨项目只读管理定时任务，以及未来编排/Bot 使用方独立管理会话引用，需要把**会话本体（`Session`）**、**使用方引用（如 `project_session_refs`）**与**显式运行范围（`RunScope`）**解耦，同时 100% 保留现有项目工作台、定时任务（`session`/`new_once`/`new`）、Telegram 渠道路由（含 `channel-assistant`）、侧聊（未晋升/已晋升）和 Git 工作树/分叉语义。

首期范围锁定为 Batch 1 与 Batch 2：不引入多租户 RBAC/ACL 框架，不新增“全局会话/编排会话/Bot 会话”类型或 `ownerType`/`ownerId` 字段，不创建“全局项目”占位记录，也不建包揽所有业务的中央绑定表。

## 查阅来源

- 仓库内既有实现核查（基于 `main` `1b0a2c2`，Schema v22）：
  - 存储与迁移：`server/store.ts`、`server/db/connection.ts`、`server/db/migrations/0019-side-chats.sql`、`server/db/migrations/0022-live-plan-reviews.sql`、`scripts/linux/package.mts`、`scripts/smoke-linux.mts`。
  - 会话创建与读取：`server/modules/sessions/lifecycle.ts`、`server/modules/sessions/side-chats.ts`、`server/session-forks.ts`、`server/modules/git/development-worktrees.ts`、`server/modules/schedules/scheduler.ts`、`server/modules/channels/session-routing.ts`、`server/http/sessions/routes.ts`、`server/http/bootstrap/routes.ts`。
  - 前端依赖核查：`frontend/src/features/inspector/channel-session-settings.tsx`、`frontend/src/app/workspace-state.ts`。
- 前期架构评审与交接基线：《会话独立化重构交接说明.md》。

## 候选对比

| 方案 | 优点 | 缺点与排除原因 |
|---|---|---|
| **方案 A（采用）：项目工作台独立维护 `project_session_refs`，配合 `RunScope` 显式隔离，分三批平滑演进** | 会话本体保持单一模型；项目引用按外键与索引显式建模；Batch 1 双写兼容且对外零行为变化，迁移可重复执行 | 需要维护过渡期双写直到 Batch 3 才移除 `sessions.data.projectId` |
| **方案 B（排除）：新增全局占位项目或 `sessionType` / `ownerType` 字段** | 短期改动少 | 污染项目列表与会话核心模型，后续每新增使用方都要修改 `Session` 与业务分支 |
| **方案 C（排除）：新建统一中央绑定表管理项目、侧聊、渠道、定时任务** | 单表查询集中 | 违背模块解耦原则，不同使用方的删除与引用语义被强行耦合 |

## 结论与理由

1. **Batch 1（v23 迁移）**：新增 `STRICT` 表 `project_session_refs(project_id, session_id, created_at)`，复合主键 `(project_id, session_id)`，两列均设 `ON DELETE CASCADE` 外键指向 `projects(id)` 与 `sessions(id)`；删除项目仅解除引用不级联删会话，删除会话自动清理引用。
2. **幂等回填边界**：仅回填 `projects` 中真实存在、`projectId <> 'channel-assistant'`、`creatingFork = 0` 且非未晋升侧聊（`sc.session_id IS NULL OR sc.promoted = 1`）的记录；`created_at` 通过 `json_type(s.data, '$.createdAt') = 'text'` 兜底避免 `STRICT` 写入报错；指向不存在项目的孤儿记录保持原样不猜测归属。
3. **双写与读取切流**：`lifecycle.create`、`side-chats.promote`、`session-forks` 提交事务及 `development-worktrees.finishCreate`（新建非侧聊工作树会话）在同事务内双写 `project_session_refs` 与 `sessions.data.projectId`；`GET /api/sessions` 与 `GET /api/bootstrap` 的项目会话列表切至 `project_session_refs` 读取（Telegram 渠道路由在 Batch 1 保持零改动），并对 `channel-assistant` 保留兼容透传以确保 Batch 1 对外零行为变化。
4. **Batch 2 约束**：后续引入联合类型 `RunScope = { kind: 'workspace'; projectId: string; worktreeId?: string | null } | { kind: 'workspace_free' }`，`workspace_free` 禁止挂载项目目录、终端、浏览器、扩展及本机执行权限，仅提供独立只读跨项目定时任务状态工具，并在 `sdk-resume.ts` 与 `session-checkpoint.ts` 同时实施 scope 隔离。

## 验证与回退条件

- **验证**：
  - 使用临时 v22 数据库副本覆盖普通会话、已晋升/未晋升侧聊、`channel-assistant`、孤儿会话、未完成分叉与异常 `createdAt`，验证首次升级与回拨 `user_version` 重复迁移 100% 幂等。
  - 验证全部双写路径、删除级联、`GET /api/sessions` 与 `GET /api/bootstrap` 行为一致，以及 `check:architecture`、`check:query`、`check:i18n`、`check:ui`、`check:headers`、后端/桌面/工具 TypeScript 检查和回归单测通过。
- **回退条件**：
  - 升级前须保留 v22 数据库一致性备份；回退时**不得**直接用旧版本程序打开 v23 数据库，应切回旧版本程序并恢复升级前备份。
  - 若在 Batch 1 仅需紧急停用读取切流，可保留 v23 表结构并将项目列表读取回退为 `sessions.data.projectId` 过滤（因为 Batch 1 全程保持双写且未删除 `sessions.data.projectId`）。
