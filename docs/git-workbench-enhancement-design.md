# Atelier Git 工作台演进与统一 Monaco 底座设计方案

> **状态**：设计定稿（已统一为 Monaco-First 双工作台共用架构）  
> **日期**：2026-12-29  
> **关联模块**：`shared/git/*`、`shared/desktop/git.ts`、`shared/desktop-rpc/domains/git.ts`、`shared/i18n/catalogs/git/*`、`server/modules/git/*`、`server/http/git/*`、`frontend/src/components/code/*`、`frontend/src/features/git/*`  
> **配套任务拆解**：`docs/git-workbench-wave-plan.md`  
> **参考基线**：GitHub 官方 Web 端（PR `Files changed` / `Compare` / `Commit` / `Blame` / `History`）、VS Code Monaco Diff/CodeLens 体验与 Atelier 现有 Git/Monaco 底层实现

---

## 1. 背景、定位与现状盘点

Atelier Git 工作台不是孤立的重型桌面 Git 客户端，而是与**代码编辑工作台**共享底层能力的 **AI 研发本地代码审查、分支治理与提交编排中枢**。核心设计目标是：**所有新增 Git 阅读、Diff、Hunk 操作、冲突解决、Blame、PR/CI 与 AI 审查能力一次性构建在通用底座上，Git 工作区与代码编辑工作台零适配层直接复用**。

### 1.1 已有能力盘点（避免重复建设）

经核查 `server/modules/git/`、`frontend/src/components/code/` 与 `frontend/src/features/git/`，当前已具备以下成熟能力：

| 领域                   | 已实现能力                                                                                                                                                                | 核心文件                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **变更与提交**         | 分层变更列表（Staged / Unstaged / Untracked）、Quick Commit、Amend、撤回上次提交（`reset --soft HEAD~1`）、AI 多提交规划器（含隐私过滤与预览）、Stash 面板                | `staged-commit.ts`、`commit-plan/*`、`commit-area.tsx`、`stash-panel.tsx`              |
| **分支与历史**         | 本地/远端分组分支树、排序与合并态标记、关键词/作者/时间筛选、HEAD 卡片、Reset（soft/mixed/hard）、Revert、Cherry-pick、Fetch/Pull/Push/Sync                               | `git-reader.ts`、`history/branch-sidebar.tsx`、`commit-dialogs.tsx`、`sync-button.tsx` |
| **提交审查**           | 双栏提交详情（压缩文件树 + 按需懒加载 Diff）、单文件切换 / 全文件流式、Inline / Split 双栏 Diff、按提交持久化的已审（`Viewed`）进度、`KeyScope` 键盘导航（`j/k/v/f/[//`） | `history/commit-detail-pane.tsx`、`diff.tsx`、`use-commit-detail-shortcuts.ts`         |
| **工作树与异常态**     | 会话绑定 Worktree 生命周期、基于分支/提交创建开发会话、合并/变基/摘取冲突及游离 HEAD 全局横幅（`Continue` / `Abort` / 跳转冲突）                                          | `worktree/*`、`state-banner.tsx`、`worktrees.tsx`                                      |
| **代码编辑与 AI 联动** | 裁剪版懒加载 Monaco 离线运行时（零冷启动主包增量）、`inline-git-blame.ts` 行尾 Blame、`monaco-inline-diff.tsx` AI 修复预览、后端带缓存的单行 Blame（`readGitLineBlame`）  | `components/code/monaco/*`、`extensions/inline-git-blame.ts`、`git-blame.ts`           |

### 1.2 对标 GitHub 与 VS Code 的真实能力断层

| 优先级 | 缺口                                                                      | 用户痛点                                                                                                      |
| ------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **P0** | **统一 Monaco Diff 底座（词级 Diff / Inline-Split / `-w` / 展开上下文）** | 原 DOM Diff 缺少词级高亮、忽略空白与展开上下文，且无法在代码编辑工作台复用，工作区也无法边看 Diff 边直接修改  |
| **P0** | **分支聚合对比（Compare `base...head`）**                                 | 只能看单次 Commit 或未提交变更，无法像 GitHub PR `Files changed` 一样审查整个特性分支相对 `main` 的累计改动   |
| **P0** | **Hunk 级暂存/取消暂存/丢弃 + 按层精确丢弃**                              | 同一文件包含两处独立修改或临时调试代码时只能整文件暂存/丢弃，且双层修改丢弃会误清已暂存层                     |
| **P1** | **统一 Monaco CodeLens 冲突解决器**                                       | 虽有 `GitStateBanner` 的 `Continue` / `Abort`，但冲突文件仅降级为原始文本，缺少块级一键采纳且与编辑器体验割裂 |
| **P1** | **整文件 Blame 槽与单文件历史（`--follow`）**                             | 后端 `git-blame.ts` 已有 porcelain 解析与缓存，但缺少整文件块合并视图与单文件历史下钻                         |
| **P1** | **本地 `gh` CLI 轻量 PR / CI 联动**                                       | Push 后必须切去浏览器看 PR 状态、Review 意见与 CI Checks                                                      |
| **P2** | **可选 Commit Graph + `--first-parent` + Tags + Pickaxe**                 | 多分支并行（如 Branch Wave）看不出分叉合并拓扑；分支栏无 Tag；无法按路径/变更代码内容检索历史                 |
| **P2** | **Atelier AI 原生审查增强**                                               | 现有选区引用偏静态，缺少 Monaco 选区悬浮「Ask AI 审查/生成修复补丁」与分支 Compare 风险清单                   |

---

## 2. 统一 Monaco-First 三层架构与模块边界

核心决策：**在已懒加载的 `frontend/src/components/code/monaco/monaco-runtime.ts` 中重新启用 `diffEditor`（仍不引入 6.9MB `ts.worker`，主包冷启动 0 KB 增量）**，将所有代码/Diff/冲突/Blame/AI 能力下沉为宿主级 Monaco 通用原语与无状态挂件，彻底消除 Git 工作区与代码编辑工作台之间的适配层。

### 2.1 三层零耦合架构

1. **Layer 1 — 共享契约与数据层（全工作台共用）**
   - `shared/git/git-workbench.ts`、`shared/git/conflict-parser.ts`、`shared/desktop/git.ts`、`shared/desktop-rpc/domains/git.ts`
   - `server/modules/git/*` + `server/http/git/*`（纯业务模块 + 薄路由，严格校验 ref 防 `-` 参数注入与 `git-safe-io.ts` 路径越界防护）
   - `frontend/src/use-query/git/*`（统一 React Query 缓存，任一工作台触发暂存/写回/提交均自动同步刷新）
2. **Layer 2 — 宿主级 Monaco 通用原语（`frontend/src/components/code/`）**
   - `code-diff-editor.tsx`（+ `monaco/direct-monaco-diff-editor.tsx`）：统一 `<CodeDiffEditor />`，原生提供：
     - `diffAlgorithm: 'advanced'`（词级/字符级行内高亮）
     - `renderSideBySide: boolean`（`Split` / `Inline` 即时切换）
     - `ignoreTrimWhitespace: boolean`（`-w` 忽略空白即时切换）
     - `hideUnchangedRegions: { enabled: true, contextLineCount: 3, revealLineCount: 20 }`（原位展开上下 20 行上下文）
     - `readOnly: boolean`（Compare / Commit 详情只读；工作区变更右侧支持直接编辑并保存）
   - `extensions/git-hunk-actions.ts`：Hunk 级 Stage / Unstage / Discard（Gutter 标记 + 每个 Hunk 首行触发一次操作，禁止逐行重复渲染按钮）。
   - `extensions/git-conflict-codelens.ts`：复用 `shared/git/conflict-parser.ts` 解析 `<<<<<<< / ||||||| / ======= / >>>>>>>`，在 Monaco 中渲染语义底色与 CodeLens（`Accept Current | Accept Incoming | Accept Both`），写回经 `git-conflict-write.ts` 哈希防并发覆盖。
   - `extensions/git-blame-gutter.ts`：扩展现有 `inline-git-blame.ts`，支持「行尾弱提示」与「整文件 Blame 边栏」一键切换，点击提交直接通过 `atelier:open-git-commit-diff` 事件跳转。
   - `extensions/git-ask-ai.ts`：选区悬浮 Ask AI，直接复用 `monaco-lsp/ai-fix-prompt.ts` 与 `MonacoInlineDiffOverlay`。
3. **Layer 3 — 无状态 Git 挂件与领域视图（`frontend/src/features/git/`）**
   - `widgets/pr-status-pill.tsx` & `widgets/create-pr-dialog.tsx`：仅接收 `{ projectId, worktreePath, baseRef?, headRef? }`，可直接挂在 Git 顶栏或代码编辑工作台状态栏。
   - `widgets/file-history-list.tsx`：仅接收 `{ projectId, filePath, onOpenCommit }`，两处工作台均可直接嵌入。
   - **性能边界护栏**：单文件审查、工作区变更、冲突解决、Blame 统一复用**单个 Monaco 实例 + `setModel` 切换**（切换耗时 `< 5ms`，零内存膨胀）；仅当 Compare / Commit Detail 切换到「全文件流式（All-files stream）」一次展开大量文件时，保留现有轻量 DOM `diff.tsx` 作为只读流式视图兜底。

### 2.2 前端设计系统、信息层级与工程护栏

- **四层 UI 信息层级**：
  - **L1 极简顶栏**：工作区标题、仓库/分支标识、`PrStatusPill`、主题与快捷键入口。
  - **L2 模式导航与按需上下文栏**：`分支对比` / `文件变动` / `分支与提交` / `冲突解决`，右侧仅展示当前模式相关动作。
  - **L3 左树右画布（+ L3.5 文件级粘性顶栏）**：左侧压缩文件树/分支树/提交图，右侧统一 `<CodeDiffEditor />` / `<CodeEditor />` 画布。
  - **L4 渐进式浮层与抽屉**：PR Checks Popover、AI 预审风险清单抽屉、Discard 确认弹窗、选区悬浮 Ask AI 与 Live Hint (`f`) 徽章。
- **硬性项目规范**：
  - 严格遵循 `DESIGN.md`：`--ui-*` 语义变量（兼容 `classic` Light 与 `midnight` Dark）、`components/ui` 控件（零原生 `<select>` / `<checkbox>`）、零 `< 20px` 裸像素字号。
  - 严格遵循 SRP 与架构护栏：单文件控制 550 行软棘轮内，纯模型与展示组件解耦，TDD（Red-Green-Refactor）驱动。
  - 全部局部快捷键统一接入 `useKeyScope`，中英双语文案写入 `shared/i18n/catalogs/git/*`。

---

## 3. Phase 1（P0）：统一 Monaco Diff 底座、分支 Compare 与 Hunk 级操作

### 3.1 统一 `<CodeDiffEditor />` 底座（Wave 0）

- 在 `frontend/src/components/code/monaco/monaco-runtime.ts` 引入 Monaco `diffEditor` 模块，保持在现有懒加载 chunk 内，校验主包体积零回归。
- 封装 `frontend/src/components/code/code-diff-editor.tsx` 与 `monaco/direct-monaco-diff-editor.tsx`：
  - 支持 `originalValue` / `modifiedValue`、`language` / `filePath`、`renderSideBySide`、`ignoreTrimWhitespace`、`hideUnchangedRegions`、`readOnly`、`onChange`（工作区可编辑模式）；
  - 复用 `monaco-theme-sync.ts` 自动同步 Atelier `classic` / `midnight` 主题；
  - 切换文件时复用同一 DiffEditor 实例，通过 `setModel` 替换并及时 `dispose` 旧 model，防止内存泄漏。

### 3.2 分支聚合对比视图（Compare `base...head`）

- **入口**：`branch-sidebar.tsx` 右键/Hover 菜单增加「与当前分支对比」「与默认分支对比」；`commit-toolbar.tsx` 右侧增加轻量 `Compare` 按钮（双分支选择器 + 一键互换 `Base ↔ Head`）。
- **视图**：泛化 `GitCommitDetailPane` 支持 `Commit | Compare` 数据源，顶部切换 `CompareHeader`（`Files changed (N)` / `Commits (M)` 子视图、领先/落后提交数、按 `${baseOid}..${headOid}` 隔离的 `Viewed` 进度条），单文件区直接接入 `<CodeDiffEditor />`。
- **后端**：`server/modules/git/git-compare.ts`（`git merge-base`、`git rev-list --left-right --count`、`git diff --numstat --find-renames <base>...<head>`、按文件读取基线与目标内容供 Monaco Diff 渲染）+ `server/http/git/compare.ts`（`/compare/summary`、`/compare/file-pair`、`/compare/commits`）。

### 3.3 Hunk 级局部操作与按层精确丢弃

- **后端**（`server/modules/git/git-hunk-ops.ts` + `git-file-discard.ts`）：
  - 纯函数 Hunk Patch 重算构造器（单测覆盖边界行号与无尾换行）；
  - `stageHunk`（`git apply --cached --unidiff-zero`）、`unstageHunk`（`git apply --cached --reverse --unidiff-zero`）、`discardHunk`（`git apply --reverse --unidiff-zero`）；
  - `GitFileDiscardTarget` 增加 `layer?: 'working' | 'staged' | 'untracked' | 'all'`，确保未暂存丢弃不误清暂存区。
- **前端（双工作台通用）**：`frontend/src/components/code/extensions/git-hunk-actions.ts` 在 Monaco Gutter / Hunk 首行提供 `Stage Hunk` / `Unstage Hunk` / `Discard Hunk`（带 `components/ui` 确认弹窗），同时在 Git 工作区文件变更 Diff 与代码编辑工作台生效。

---

## 4. Phase 2（P1）：Monaco CodeLens 冲突解决、Blame/History 与本地 `gh` 联动

### 4.1 统一 Monaco CodeLens 冲突解决器

- 纯函数冲突解析器 `shared/git/conflict-parser.ts` + `.test.ts`（放在 `shared/git/` 供前后端与双工作台共用）：解析 `<<<<<<<`、`|||||||`（diff3）、`=======`、`>>>>>>>`，输出结构化冲突块与起止行号。
- 安全写回 `server/modules/git/git-conflict-write.ts`：校验路径在仓库内且比对内容 SHA-256 防止并发覆盖，支持全部解决后自动 `git add`。
- Monaco 扩展 `frontend/src/components/code/extensions/git-conflict-codelens.ts`：在冲突块上方渲染 `Accept Current | Accept Incoming | Accept Both` CodeLens 与语义背景装饰，顶部配合 `GitStateBanner` 实时更新「已解决 X/Y 处」并点亮 `Continue` 按钮。

### 4.2 整文件 Blame 槽与单文件历史

- 后端扩展 `server/modules/git/git-blame.ts` 新增 `readGitFileBlame`（相邻同 commit 合并为 `GitBlameBlock[]`，超大文件 `> 5000` 行按可视区范围查询）；新增 `server/modules/git/git-file-history.ts`（`git log --follow` 追踪重命名）。
- 前端升级 `extensions/git-blame-gutter.ts`（复用 `inline-git-blame.ts` 基础设施与 `atelier:open-git-commit-diff` 事件）并新增无状态挂件 `widgets/file-history-list.tsx`，在 Git 文件阅读器与代码编辑工作台均可一键切换 `Code | Blame | History`。

### 4.3 本地 `gh` CLI 轻量 PR & CI Checks 联动

- 零 OAuth、零凭据落盘；复用本机已认证的 `gh` CLI，未安装或未登录时优雅静默降级。
- 后端 `server/modules/git/github-pr.ts` + `server/http/git/pr.ts`（`GET /pr/current`、`POST /pr/create`）。
- 前端无状态挂件 `widgets/pr-status-pill.tsx` + `widgets/create-pr-dialog.tsx`，同时挂载于 Git 工作区顶栏与代码编辑工作台状态栏。

---

## 5. Phase 3（P2）：Commit Graph、Tags/Pickaxe 与 AI 原生审查

### 5.1 提交拓扑图（Commit Graph）与 `--first-parent`

- `shared/git/git-workbench.ts` 的 `GitCommit` 新增 `parents?: readonly string[]` 与 `refs?: readonly GitCommitRef[]`；`readGitHistory` 支持 `firstParent?: boolean`。
- 纯函数轨道布局器 `frontend/src/features/git/history/commit-graph-layout.ts` + `.test.ts`（跨分页继承活跃轨道，最多 4 条并行轨道，窄屏 `< 640px` 自动收起）。

### 5.2 Tags 分组与高级历史检索

- `server/modules/git/git-tags.ts` + `server/http/git/tags.ts`：支持 `git tag --sort=-creatordate` 列表与轻量/附注标签创建；`branch-sidebar.tsx` 新增可折叠 Tags 分组。
- `commit-toolbar.tsx` 新增按路径筛选（`-- <path>`）与 Pickaxe 内容检索（`git log -S <query>`，带防抖与 `AbortSignal` 取消令牌）。

### 5.3 Atelier AI 原生审查增强

- `frontend/src/components/code/extensions/git-ask-ai.ts`：Monaco 选区悬浮动作条（引用到对话 / 审查此段改动 / 生成修复补丁），与现有 `monaco-lsp/ai-fix-prompt.ts` 合流。
- `server/modules/git/compare-ai-review.ts` + `frontend/src/features/git/ai-review/`：Compare 视图「AI 预审风险清单」抽屉，点击风险项直接定位并高亮对应文件与行号。

---

## 6. 快捷键、质量门禁与交付规范

1. **快捷键分配（全部接入 `useKeyScope`）**：
   - Compare / Commit Detail（`priority = 40`）：`j`/`k` 切文件、`v` 标记已审、`s` 切 Split/Inline、`w` 切忽略空白、`[` 折叠侧栏、`/` 筛选、`Esc` 关闭。
   - 冲突解决（`priority = 45`）：`n`/`p` 跳至下一个/上一个未解决冲突块。
   - 核心工具栏控件标注 `data-hint-weight="110"` 以上，保证 `f` / `Space f` 优先获得单键。
2. **全流程交付门禁**：
   - 每个波次严格执行 **TDD（Red-Green-Refactor）**、**专用子智能体并行实现**、**独立会话代码复审（`independent-code-review`）**、**无头 Chromium Light/Dark 双主题实 DOM 视觉验收**。
   - 合并前必跑完整门禁：`oxfmt --write` + `npm run check` + `npm run check:headers -- --base origin/main` + 目标单测。
   - **PR 合并后严禁删除原分支**（`gh pr merge --merge`，不传 `--delete-branch`，保留本地与远端原分支由人工统一清理）。
