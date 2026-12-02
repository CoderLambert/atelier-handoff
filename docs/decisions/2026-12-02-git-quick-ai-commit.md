# Git 工作区快速提交与非阻塞 AI 自动生成提交

## 问题与范围

当前 Git 工作区「文件变动」顶部工具栏的 `AI 提交` 直接进入多提交规划弹窗（需先选择模型、等待分析、审查分组再确认），而左下角手动提交区必须先手动暂存并手写提交说明。日常单次提交场景下步骤偏重。

本变更新增轻量「快速提交」流程：
1. 顶部 `AI 提交` 改造为组合拆分按钮：点击主按钮打开轻量提交弹窗；点击右侧下拉箭头可切换「快速提交」「AI 多提交计划」「手动分组提交」。
2. 快速提交弹窗展示目标分支、文件数量及 `+新增 / -删除` 行数统计，提供「包含未暂存的改动」复选框（无暂存内容时默认勾选，已有暂存时默认仅提交暂存，可随时切换）与单文本框（支持手写，也支持留空由 AI 自动生成）。
3. 留空直接点击「提交」或按 `Enter` 时，弹窗立即关闭，工具栏主按钮以非阻塞状态展示「正在生成提交信息… / 正在提交…」，后台生成并自动提交，支持通过下拉菜单中途取消生成；手写消息提交失败时保留用户输入。

## 查阅来源

- 既有设计：[AI 提交草稿与本机暂存提交](2026-11-24-ai-git-commit.md)、[Git 分支侧栏与工作台](2026-11-25-git-history-and-branch-workbench.md)。
- [Git `git-add`](https://git-scm.com/docs/git-add) + `GIT_INDEX_FILE` + [`git-write-tree`](https://git-scm.com/docs/git-write-tree)：在临时索引副本上执行 `git add --all` 与 `git write-tree` 可精确计算「包含未暂存与未跟踪文件」的树对象、行级统计与补丁差异，且在预览或 AI 生成阶段完全不修改真实 `.git/index`。
- 成熟实现对比：
  - VS Code Git 扩展（`extensions/git/src/git.ts`）与 GitHub Desktop 支持在无暂存时自动全量暂存提交；
  - 现代 AI IDE 快速提交对话框（提交弹窗留空自动生成 + 顶部按钮非阻塞进度条）将「生成等待」移出模态框，避免阻塞代码 diff 浏览和对话操作。

## 候选对比

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| 1. 直接在真实 `.git/index` 上先 `git add -A` 再调 AI 生成 | 实现简单 | 生成失败或用户取消时会污染原有暂存区；无法安全预览勾选前后统计 | 不采用 |
| 2. 走 Electron IPC `git commit -a` | 不经 Node 运行时 | 绕过工作树排他租约与统一模型路由，无法复用 `suggestCommitMessage` 与 `version` 防并发校验 | 不采用 |
| 3. 扩展现有 `staged-commit.ts`：用临时索引副本计算 `commit-summary` 与 `includeUnstaged` 版本的 `commit-draft`，确认提交时在 `index.lock` 下校验 `version`、写入提交与引用后再将临时索引原子替换 `.git/index` | 生成与预览零副作用；提交前核对 `version` 防止生成期间改动被静默提交；原子保持 `HEAD` 与 `.git/index` 同步；完全复用现有模型路由、签名策略与排他写入租约 | 需新增一个只读统计端点 `GET .../commit-summary` 并为 `commit-draft` / `commit` 增加可选 `includeUnstaged` 字段 | **采用** |

## 结论与理由

1. **共享契约（`shared/git-workbench.ts`）**：
   - 新增 `gitCommitSummary`（含 `branch`、`staged: { fileCount, added, removed }`、`all: { fileCount, added, removed }`）。
   - 为 `gitCommitDraftRequest` 和 `gitCommitRequest` 增加向后兼容的 `includeUnstaged: z.boolean().default(false)`。
2. **服务端（`server/modules/git/staged-commit.ts`、`worktree-writes.ts`、`server/http/git/read.ts`）**：
   - 新增 `GET /api/projects/:id/git/worktrees/:treeId/commit-summary`：在单次临时索引副本中同时计算 `staged` 与 `all` 两个维度的统计（文件数、新增/删除行数），不修改真实索引。
   - `readStagedChanges` / `commitStagedChanges` 支持 `includeUnstaged`：为 `true` 时在临时索引副本上执行 `git add --all` 计算树和 `version`（将 `includeUnstaged` 纳入指纹防跨模式提交），提交阶段持有 `index.lock` 完成 `commit-tree` 和 `update-ref` 后，将临时索引写入 `index.lock` 并原子 `rename` 覆盖 `.git/index`。
3. **前端（`use-git-commit-summary.ts`、`use-git-quick-commit.ts`、`git-quick-commit-dialog.tsx`、`git-views.tsx`）**：
   - 遵循 TanStack Query 规则在 `frontend/src/use-query/git/` 独立封装 `useGitCommitSummary`，业务编排收口在 `useGitQuickCommit`。
   - 弹窗内支持 `Enter`（非 IME 组合且未按 `Shift`）与 `Ctrl/Cmd+Enter` 快速提交；提交触发后立即关闭弹窗，主按钮展示实时阶段（`正在生成提交信息…` / `正在提交…`），下拉菜单在生成阶段提供「取消生成」，空闲阶段提供「快速提交」「AI 多提交计划」「手动提交」。

## 验证与回退条件

- **验证**：
  - `tests/git-workbench.test.ts`：覆盖 `commit-summary`（含未暂存与未跟踪文件统计）、`includeUnstaged: true` 起草不污染真实索引、自动生成并提交后工作区与索引完全洁净、提交期间文件变化触发 `409 GIT_COMMIT_STALE`、既有仅暂存提交路径回归。
  - `frontend/src/features/git/git-quick-commit.test.ts`：在隔离 Chromium 中验证中英文双语下的拆分按钮、弹窗统计切换、留空自动生成后台进度与取消、手写提交与失败保留草稿、以及下拉进入多提交计划入口。
  - 运行 `npm run check`、`npm run check:headers`、`npm run build`、`npm run build:desktop`。
- **回退**：回退上述共享契约、服务端路由/提交模块与前端组件即可恢复原双按钮入口，无持久化 schema 变更。
