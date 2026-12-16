# ADR: Git 分支右键菜单 — 工作树管理子菜单

- **日期**：2026-12-16
- **状态**：已定稿（Phase 1 实施中）
- **基线**：`refactor/ui-desktop-ia` (`dd90bb4`)

## 1. 背景与范围

在 Git 面板「分支与提交」侧边栏中，本地分支仅展示关联工作树名称，无法直接跳转工作区、在系统文件管理器中打开目录或安全移除阻塞分支删除的工作树。

- **Phase 1（本期）**：在本地分支右键菜单新增「工作树 ▸」二级子菜单，支持切换到此工作树、桌面端打开对应目录、删除/回收工作树（可选安全联动删除本地分支）。
- **Phase 2（后续）**：Git「工作树」标签页批量清理已合并/可回收工作树，直接复用本期服务端 `remove` 能力。
- **硬性排除**：不允许删除项目主工作树（`scope === 'project'`）；不支持在存在活跃任务、待审批操作或活跃终端时强制删除；不在工作树删除弹窗中隐式归档会话或强删未合并分支。

## 2. 关键架构决策

### 2.1 `unbind_remove` 崩溃安全顺序（无额外中间态）

执行 `managed` 工作树的 `unbind_remove` 时，在 `exclusive` 写租约内按以下顺序执行：

1. 校验锁、活跃运行、终端占用与脏目录（未传 `force: true` 时返回 `409 / WORKTREE_DIRTY`，不修改 DB）。
2. 在单次 DB 事务内原子完成：解绑所有关联主会话与侧聊（`records.unbind`）、重置 `sdkSessionId`/`sdkConfigKey`/`sdkCostTotal`、持久化并广播 `session.worktree_changed` 时间线事件、删除 `managed` 工作树 DB 记录。
3. 释放目录句柄/监听（`closeDirectory`），执行 `git worktree remove [--force]` + `git worktree prune`，并清理关联快照产物（若存在）。

**权衡**：避免引入新的 `removing` 持久化枚举值与全库状态机改动；即便第 3 步因操作系统句柄锁（如 Windows `EBUSY`）中断，会话也已安全回落至项目主目录，残留目录会自动被 `listGitWorktrees` 识别为 `external` 工作树供用户重试清理。

### 2.2 强删工作树与删除本地分支解耦

`force: true` 仅用于绕过 `git worktree remove` 的脏目录检查。当 `deleteBranch: true` 时，服务端在工作树清理成功后**始终执行安全删除 `git branch -d <branch>`**，严禁自动升级为 `-D`。分支未合并时保留已完成的 worktree 清理结果，返回 `branchDeleteError` 由前端 Toast 提示。`reclaim` 模式下禁止联动删除分支，避免后续快照恢复异常。

### 2.3 错误码边界与未归档会话 `reclaim` 策略

- `409 / DIRECTORY_BUSY`：仅用于活跃任务或终端占用。
- `409 / WORKTREE_SESSIONS_UNARCHIVED`：用于 `managed` 工作树存在未归档空闲会话时尝试 `reclaim`。
- UI 在 `allSessionsArchived === false` 时直接置灰禁用 `reclaim` 并自动将默认选项切至 `unbind_remove`，不做“顺带归档会话”的隐式联动。

### 2.4 分支合并基准与 Overview 性能

- 合并判定基准取 **远端默认分支（如 `origin/<defaultBranch>`）与本地 `<defaultBranch>` 的并集**（无 remote 时退化为本地 `<defaultBranch>`），严禁使用项目主工作树当前 `HEAD`。
- 在 `GET /api/projects/:projectId/git`（Overview）中通过单次 `git branch --merged <ref>` 批量计算已合并分支集合（$O(1)$ 次子进程），结合本地 DB 聚合 `sessionCount`、`allSessionsArchived`，不新增独立预检接口。

### 2.5 安全边界

- 服务端绝不信任前端传入的文件路径；`external` 工作树仅通过 `external-<64位sha256>` 指纹匹配 `listGitWorktrees(git)` 实时结果。
- 桌面端 `files:open-git-worktree` 经 Typed RPC 受信任来源守卫与 `desktopPairingHeader` 向 Runtime 反查绝对路径，并校验 `stat(location).isDirectory()` 后再调用 `shell.openPath(location)`。

## 3. 回滚路径

- 前端仅通过 `branch-worktree-actions.ts` 注入右键子菜单，移除调用即可回退 UI 入口。
- 服务端新增 `location` 与 `remove` 两个独立接口，不改变现有 `reclaim` / `restore` / `checkout` 契约与既有 SQLite 表结构，可随时安全回滚。
