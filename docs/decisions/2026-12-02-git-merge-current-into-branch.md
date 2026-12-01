# Git 工作区将当前分支快速合并到目标分支

## 问题与范围

当前 Git 工作区「分支与提交」侧栏右键其他本地分支 B 时，仅支持「合并到当前分支」（将 B 合并进当前检出的分支 A）。当用户在分支 A 上开发完成后想将 A 快速合并到目标分支 B（如 `main`）时，必须手动切换分支到 B、合并 A、再切回 A；若当前工作区存在未提交改动或目标分支 B 已在另一工作树中检出，切换流程还会受阻。

本变更在本地分支右键菜单中新增「将当前分支合并到此分支」，保持当前工作区停留在分支 A，同时复用既有桌面 Git IPC 通道、来源守卫与确认对话框体系。不涉及远端分支写入、自动推送或数据库迁移。

## 查阅来源

- [Git `git-merge-tree` 文档](https://git-scm.com/docs/git-merge-tree)（本机实测 Git 2.56.0，与 `git help merge-tree` 核对）：`--write-tree` 完整执行三方合并（含重命名检测与多合并基线），不修改工作区与暂存区；退出码 `0` 表示无冲突并输出顶层树 OID，`1` 表示存在冲突并输出冲突文件与 `CONFLICT` 信息，其他退出码表示错误（如无关历史）。
- [Git `git-commit-tree`](https://git-scm.com/docs/git-commit-tree) 与 [`git-update-ref`](https://git-scm.com/docs/git-update-ref)：使用 `-p <targetOid> -p <sourceOid>` 生成标准双父提交（第一父提交为目标分支 B，第二父提交为来源分支 A），并通过带旧值比较交换（CAS）的 `update-ref` 原子更新目标分支引用，避免并发覆盖。
- 成熟实现对比：
  - `desktop/desktop`（GitHub Desktop `app/src/lib/git/merge.ts`）仅支持检出目标分支后执行 `git merge -- <ref>`，不支持在不切换分支的情况下合并当前分支到其他本地分支。
  - `jesseduffield/lazygit` 默认 `M` 为将选中分支合并到当前分支，无 checkout 合并依赖用户手动执行 `git fetch . A:B`（仅支持 fast-forward）。
- 既有项目设计：[Git 分支侧栏与合并引用决策](2026-11-25-git-history-and-branch-workbench.md)。

## 候选对比

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| 1. 临时切换 `checkout B → merge A → checkout A` | 复用标准 `git merge` | 当前工作区有未提交改动会受阻或风险高；B 已在另一工作树检出时直接失败；触发文件监听与构建工具抖动 | 不采用 |
| 2. 仅支持 `git fetch . A:B` fast-forward | 实现简单，不碰工作区 | 目标分支只要有新提交（分叉）即无法合并 | 不足 |
| 3. 未检出目标走 `merge-base`/`merge-tree --write-tree` + `commit-tree` + CAS `update-ref`；已检出到另一工作树的目标先验洁净与无冲突再在该工作树执行 `git merge --no-edit` | 留在 A 分支、不破坏 A 的未提交改动；同时支持 fast-forward 与无冲突三方合并；跨工作树时保持目标工作树文件与索引同步；冲突时零副作用返回明确冲突详情 | 冲突不能在后台自动解决，需提示用户切换到目标分支合并解决 | **采用** |

## 结论与理由

1. **契约扩展（向后兼容）**：在 `shared/desktop-git.ts` 的 `gitMergeRequestSchema` 增加可选 `direction: 'intoCurrent' | 'currentIntoTarget'`（缺省为 `'intoCurrent'`），在 schema 层约束 `currentIntoTarget` 必须为本地源分支、非空本地目标分支且源与目标不同；在 `gitMergeResultSchema.status` 增加稳定状态枚举 `'conflicts'` 与 `'targetWorktreeDirty'`，由前端按 i18n 词条映射双语文案。
2. **主进程执行逻辑（`desktop/host/git-service.mts`）**：
   - 先核对当前工作树 `HEAD` 仍指向 `refs/heads/<source>`（漂移返回 `targetChanged`），并通过 `show-ref --verify --hash --` 精确解析 `refs/heads/<source>` 与 `refs/heads/<target>` 提交 OID，防止与远端引用或参数标志冲突。
   - 若 `sourceOid` 已是 `targetOid` 的祖先，直接返回 `upToDate`。
   - 通过 `git worktree list --porcelain -z` 检查目标分支是否被任意工作树检出：
     - **未被任何工作树检出**：遵循仓库 `merge.ff` 配置；允许 fast-forward 且可 fast-forward 时直接用带 `<targetOid>` CAS 校验的 `git update-ref` 前移目标分支；需要生成合并提交时用 `git -c core.quotePath=false merge-tree --write-tree --name-only <targetOid> <sourceOid>`（分叉时）计算合并树，遵循 `commit.gpgsign` 用 `git commit-tree` 生成双父提交，再用 CAS `update-ref` 原子更新目标分支。退出码 `1` 时返回 `conflicts` 及冲突详情，不改动任何分支或工作树。
     - **已被另一工作树检出**：拒绝缺失/脏/非 `NORMAL` 状态的目标工作树（脏或进行中操作返回 `targetWorktreeDirty`）；分叉时先用 `merge-tree` 预检冲突，确认无冲突后再核对目标工作树 `HEAD` 并在该工作树执行 `git merge --no-edit -- <sourceRef>`，保证目标工作树文件与索引完全一致且不被留置在半合并状态。
3. **前端交互（`git-branch-sidebar.tsx`）**：右键其他本地分支时在「合并到当前分支」下方提供「将当前分支合并到此分支」（当前游离 HEAD、选中当前分支、或目标工作树状态非 `ready` 时禁用）。确认弹窗明确说明合并方向及当前工作区保持不变，并覆盖双语提示与错误详情展示。

## 验证与回退条件

- **验证**：在隔离临时 Git 仓库中测试（`tests/git-ipc.test.ts`）以下场景：fast-forward 合并（含当前工作区有未提交改动）、分叉无冲突三方合并（核对双父顺序与文件内容）、已包含（`upToDate`）、冲突合并（返回 `conflicts` 且源/目标分支与工作区零改动）、当前分支漂移（`targetChanged`）、`merge.ff=false` 与 `merge.ff=only`、目标分支在另一洁净/脏/冲突工作树检出、无效 schema 校验。并执行 `npm run check`、`npm test`、`npm run build`、`npm run build:desktop` 与 `npm run check:headers`。
- **回退**：回退 `shared/desktop-git.ts`、`desktop/host/git-service.mts`、`frontend/src/features/git/git-history/git-branch-sidebar.tsx`、`shared/i18n/catalogs/git.ts` 及相关测试即可，无持久化数据结构变化。
