# Atelier Git 工作台演进与功能增强设计方案

> **状态**：设计定稿（待分期排期实现）  
> **日期**：2026-12-29  
> **关联模块**：`shared/git/git-workbench.ts`、`shared/desktop/git.ts`、`shared/i18n/catalogs/git.ts`、`server/modules/git/*`、`server/http/git/*`、`frontend/src/features/git/*`  
> **参考基线**：GitHub 官方 Web 端（PR `Files changed` / `Compare` / `Commit` / `Blame` / `History`）与 Atelier 现有 Git 底层实现

---

## 1. 背景、定位与现状盘点

Atelier Git 工作台不是通用的重型桌面 Git 客户端（如 SourceTree），而是 **AI 研发工作台中的本地代码审查、分支治理与提交编排中枢**。

### 1.1 已有能力盘点（避免重复建设）

经核查 `server/modules/git/` 与 `frontend/src/features/git/`，当前已具备以下成熟能力：

| 领域                   | 已实现能力                                                                                                                                                                | 核心文件                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **变更与提交**         | 分层变更列表（Staged / Unstaged / Untracked）、Quick Commit、Amend、撤回上次提交（`reset --soft HEAD~1`）、AI 多提交规划器（含隐私过滤与预览）、Stash 面板                | `staged-commit.ts`、`commit-plan/*`、`commit-area.tsx`、`stash-panel.tsx`              |
| **分支与历史**         | 本地/远端分组分支树、排序与合并态标记、关键词/作者/时间筛选、HEAD 卡片、Reset（soft/mixed/hard）、Revert、Cherry-pick、Fetch/Pull/Push/Sync                               | `git-reader.ts`、`history/branch-sidebar.tsx`、`commit-dialogs.tsx`、`sync-button.tsx` |
| **提交审查**           | 双栏提交详情（压缩文件树 + 按需懒加载 Diff）、单文件切换 / 全文件流式、Inline / Split 双栏 Diff、按提交持久化的已审（`Viewed`）进度、`KeyScope` 键盘导航（`j/k/v/f/[//`） | `history/commit-detail-pane.tsx`、`diff.tsx`、`use-commit-detail-shortcuts.ts`         |
| **工作树与异常态**     | 会话绑定 Worktree 生命周期、基于分支/提交创建开发会话、合并/变基/摘取冲突及游离 HEAD 全局横幅（`Continue` / `Abort` / 跳转冲突）                                          | `worktree/*`、`state-banner.tsx`、`worktrees.tsx`                                      |
| **代码阅读与 AI 联动** | 文件阅读器（源码 / Markdown 预览、文件内搜索、选区引用到 AI 对话）、后端已实现带缓存的单行 Blame（`readGitLineBlame`）                                                    | `files/reader.tsx`、`git-blame.ts`、`code-selection.ts`                                |

### 1.2 对标 GitHub 官方界面的真实能力断层

| 优先级 | 缺口                                                      | 用户痛点                                                                                                           |
| ------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **P0** | **分支聚合对比（Compare `base...head`）**                 | 只能看单次 Commit 或未提交变更，无法像 GitHub PR `Files changed` 一样审查整个特性分支相对 `main` 的累计改动        |
| **P0** | **行内词级高亮（Word-level Diff）**                       | 改一行中某个变量名或拼写时只有整行红/绿底色，肉眼定位慢                                                            |
| **P0** | **忽略空白（`-w`）与展开上下文行**                        | 格式化/缩进重构满屏噪音；默认 3 行上下文不足以判断函数边界                                                         |
| **P0** | **Hunk 级暂存/取消暂存/丢弃 + 按层精确丢弃**              | 同一文件包含两处独立修改或临时调试代码时只能整文件暂存/丢弃，且双层修改丢弃会误清已暂存层                          |
| **P1** | **冲突文件结构化解决器**                                  | 虽有 `GitStateBanner` 的 `Continue` / `Abort`，但冲突文件在 `diff.tsx` 中仅降级为 `raw` 原始文本，缺少块级一键采纳 |
| **P1** | **文件级 Blame 视图与单文件历史**                         | 后端 `git-blame.ts` 已有 porcelain 解析与缓存，但 UI 尚未在文件阅读器中提供 `Code \| Blame \| History` 视图        |
| **P1** | **本地 `gh` CLI 轻量 PR / CI 联动**                       | Push 后必须切去浏览器看 PR 状态、Review 意见与 CI Checks                                                           |
| **P2** | **可选 Commit Graph + `--first-parent` + Tags + Pickaxe** | 多分支并行（如 Branch Wave）看不出分叉合并拓扑；分支栏无 Tag；无法按路径/变更代码内容检索历史                      |
| **P2** | **Atelier AI 原生审查增强**                               | 现有 `onQuoteCode` 偏静态，缺少 Diff 行内悬浮「Ask AI 审查/生成修复补丁」与分支 Compare 风险清单                   |

---

## 2. 架构设计原则与模块边界

1. **最大复用现有成熟骨架**：
   - 分支 Compare 视图直接泛化现有 `GitCommitDetailPane`（抽离数据源为 `Commit | Compare` 联合类型），复用压缩文件树、Split/Inline Diff、已审（`Viewed`）进度与 `KeyScope` 键盘流，不另起炉灶。
   - 所有新增后端读写继续经由 `server/modules/git/` 纯业务模块 + `server/http/git/` 薄路由，严格遵守 ref 参数校验与 `git-safe-io.ts` 路径越界防护（禁止 `--` 注入与 `.git` 遍历）。
2. **严格遵守前端设计系统与性能护栏**：
   - 遵循 `frontend/DESIGN.md`：仅使用 `--ui-*` 语义变量（兼容 `classic` Light 与 `midnight` Dark）和 `components/ui` 控件，禁止原生 `<select>` / `<input type="checkbox">` 等控件。
   - 单文件严格控制在 550 行以内（遵循 `scripts/checks/architecture.mts` 软棘轮），按职责拆分为纯模型（`*.ts` + `*.test.ts`）与展示组件（`*.tsx`）。
3. **键盘流与可访问性一等公民**：
   - 全部新增局部快捷键统一接入 `useKeyScope`（不直接 `window.addEventListener('keydown')`），高价值工具栏控件标注合理 `data-hint-weight` / `role` 以便 `f` / `Space f` Hint 模式下优先分配单键。
   - 中英双语文案同步写入 `shared/i18n/catalogs/git.ts`。

---

## 3. Phase 1（P0）：GitHub `Files Changed` 级 Diff 与分支 Compare 体验

### 3.1 分支聚合对比视图（Compare `base...head`）

#### 入口与交互

- **分支侧栏入口**：在 `history/branch-sidebar.tsx` 任意本地/远端分支右键菜单及 Hover 操作中增加「**与当前分支对比（Compare with HEAD）**」与「**与默认分支对比（Compare with main）**」。
- **历史顶栏入口**：在 `commit-toolbar.tsx` 右侧增加轻量 `Compare` 按钮，弹出双分支选择器（`Base` 默认 `main` / `origin/main`，`Head` 默认当前检出分支，支持一键互换 `Base ↔ Head`）。
- **视图布局**：复用 `GitCommitDetailPane` 骨架，顶部切换为 `CompareHeader`：
  - 展示 `base...head` 双向徽章、领先/落后提交数（`N commits ahead`）、变更文件数与 `+added / -removed`；
  - 提供子视图切换：`Files changed (N)`（默认）与 `Commits (M)`（展示 `base..head` 间所有提交列表，点选可下钻单提交详情）；
  - 保留已审（`Viewed`）进度条（存储键按 `${baseOid}..${headOid}` 隔离，任一端新提交后仅失效变更文件的已审状态）。

#### 后端与共享契约

- `shared/git/git-workbench.ts` 新增：
  - `GitCompareRequest`: `{ baseRef: string; headRef: string; ignoreWhitespace?: boolean }`
  - `GitCompareSummary`: `{ baseRef: string; headRef: string; baseOid: string; headOid: string; mergeBaseOid: string | null; aheadCount: number; behindCount: number; totalAdded: number; totalRemoved: number; files: GitCommitFileSummary[] }`
- `server/modules/git/git-compare.ts`：
  - 调用 `git merge-base <base> <head>`、`git rev-list --left-right --count <base>...<head>`、`git diff --numstat --find-renames <base>...<head>`（三点语法，与 GitHub Compare 完全一致，只看 `head` 相对共同祖先的增量改动）；
  - 按需懒加载单文件 patch：`git diff [--ignore-all-space] <base>...<head> -- <path>`；
  - 严格校验 `baseRef` / `headRef` 不以 `-` 开头且符合安全 ref 规则。
- `server/http/git/read.ts` 新增：
  - `GET /api/projects/:id/git/compare/summary`
  - `GET /api/projects/:id/git/compare/diff`
  - `GET /api/projects/:id/git/compare/commits`

### 3.2 行内词级高亮（Intra-line / Word-level Diff）

#### 算法与性能护栏

- 新建纯函数模块 `frontend/src/features/git/word-diff.ts` + `word-diff.test.ts`：
  - 在 `PatchHunk`（Inline）与 `SplitPatchHunk`（Split）中，对连续成对的 `removed` / `added` 行块逐行配对；
  - 按词法边界（标识符、数字、空白、标点）切分 token，使用轻量 LCS 计算最小差异区间，返回 `Array<{ text: string; changed: boolean }>`；
  - **性能熔断**：单行超过 `600` 字符、单块连续删增超过 `80` 行、或两行相似度低于 `25%` 时自动降级为整行高亮，保证超大压缩文件/锁定文件零卡顿；
  - 与现有 Shiki/语法 token 高亮正交叠加：语法颜色保留在 `<span>` 前景色，词级变更仅通过语义背景令牌高亮（`--git-diff-word-add-bg` / `--git-diff-word-del-bg`，基于 `--ui-*` `color-mix` 派生，Light/Dark 双主题高对比度）。

### 3.3 忽略空白差异（`-w`）与展开上下文行（Expand Context）

#### 忽略空白差异

- 后端 `readFileDiff`、`readCommitDiff`、`readCompareFileDiff` 统一支持可选参数 `ignoreWhitespace?: boolean`（透传 `-w`）。
- 前端在 `commit-detail-toolbar.tsx` 与文件变更 Diff 顶栏增加「显示设置」Popover（或紧凑切换按钮）：
  - `Hide whitespace`（`-w`），持久化于 `commit-detail-preferences.ts`；开启后在顶栏显示轻量 badge 提示当前已忽略空白差异。

#### 展开上下文行

- 在每个 `git-diff-hunk` 头部（以及最后一个 hunk 尾部）渲染可点击的上下文展开控件：
  - 向上展开 20 行 / 向下展开 20 行 / 展开两块间全部省略行（当间距 `<= 20` 行时合并为单按钮 `Expand all N lines`）。
- 数据来源：直接复用现有 `useGitFileContent`（后端 `git-file-content.ts` 已支持按 `working` / `staged` / `history(commitOid)` 读取完整文本），在前端切片拼接到对应 hunk 旁，不增加额外后端接口，保持语法高亮与行号连续。

### 3.4 Hunk 级局部操作与按层精确丢弃

#### 后端能力（`server/modules/git/git-hunk-ops.ts`）

- **Hunk Patch 构造器（纯函数 + 单测）**：根据目标文件路径、原始 hunk header（`@@ -a,b +c,d @@`）与行列表构造标准 unified diff patch（仅含目标 hunk，精确重算新行计数）。
- **操作语义**：
  - `stageHunk(git, path, hunkPatch)`：`git apply --cached --unidiff-zero`（将工作区单个 hunk 写入暂存区）；
  - `unstageHunk(git, path, hunkPatch)`：`git apply --cached --reverse --unidiff-zero`（将暂存区单个 hunk 撤回工作区）；
  - `discardHunk(git, path, hunkPatch)`：`git apply --reverse --unidiff-zero`（丢弃工作区单个 hunk，操作前需明确确认并支持错误回显）。
- **按层精确丢弃补全（修复 `git-file-discard.ts` 既有缺口）**：
  - `GitFileDiscardTarget` 增加可选 `layer?: 'working' | 'staged' | 'untracked' | 'all'`：
    - `layer === 'working'`（未暂存区丢弃）：执行 `git checkout -- <path>`（或 `git restore --worktree -- <path>`），**保留暂存区内容不被误清**；
    - `layer === 'staged'`（暂存区撤销）：执行 `git restore --staged -- <path>`；
    - `layer === 'untracked'`：安全删除未跟踪文件；
    - `layer === 'all'`（兼容旧语义）：同时恢复索引与工作区至 `HEAD`。
- **前端交互**：在工作区文件变更 Diff（`files/detail-pane.tsx`）的每个 `git-diff-hunk` 行右侧展示克制的悬浮/常驻操作按钮（`暂存此块` / `取消暂存` / `丢弃此块`），支持键盘聚焦与 Hint 触发。

---

## 4. Phase 2（P1）：冲突解决、文件级 Blame/History 与 `gh` PR/CI 联动

### 4.1 冲突文件结构化解决器

- **承接现状**：`state-banner.tsx` 已实现 `MERGING` / `REBASING` / `CHERRY_PICKING` 横幅与 `Continue` / `Abort` 按钮，但点进冲突文件时 `diff.tsx` 仅展示原始 `diff --cc` 文本。
- **新增能力**：
  - 纯函数冲突解析器 `frontend/src/features/git/conflict-parser.ts` + `.test.ts`：解析工作区文件内容中的 `<<<<<<<`、`|||||||`（diff3 base，可选）、`=======`、`>>>>>>>` 区块，输出结构化段列表（普通上下文段 + 冲突块列表，记录各自起止行与分支标签）。
  - **结构化冲突视图**（`frontend/src/features/git/files/conflict-resolver.tsx`）：
    - 顶部进度条：`已解决 X / Y 处冲突`，提供「全部采纳当前（Ours）」「全部采纳传入（Theirs）」「标记为已解决（`git add`）」；
    - 每个冲突块头部提供 `Accept Current` / `Accept Incoming` / `Accept Both` / `保留原文编辑`（点击可跳入现有文件阅读器或外部编辑器）；
    - 每解决一块实时写回文件（经 `server/modules/git/git-conflict-write.ts` 校验路径与预期内容哈希防并发覆盖）；全部冲突解决后，`GitStateBanner` 的 `Continue` 按钮高亮就绪。

### 4.2 文件阅读器 `Code | Blame | History` 三态切换

- **后端扩展**：
  - 复用 `server/modules/git/git-blame.ts` 的 porcelain 解析与缓存机制，新增 `readGitFileBlame(git, path, revision?, signal?)`（对整文件执行一次 `git blame --porcelain` 并按相邻同 commit 合并为 `GitBlameBlock[]`，大幅减少渲染节点；超大文件 `> 5000` 行按可视窗口分页懒加载）。
  - 新增 `readGitFileHistory(git, path, { limit, cursor }, signal?)`（执行 `git log --follow` 追踪重命名，返回该文件专属提交列表）。
- **前端集成**（`frontend/src/features/git/files/reader.tsx`）：
  - 顶栏模式切换升级为 `Code | Blame | History`（Markdown 文件保留 `Preview`）：
  - **Blame 视图**：左侧展示紧凑注释槽（作者头像首字母、相对时间、短 SHA、提交主题截断 + Hover 浮卡展示完整提交信息），按提交新旧映射克制的语义热力色条；点击任意 Blame 块直接打开该提交的 `GitCommitDetailPane`。
  - **History 视图**：复用 `CommitRow` 展示该文件演进记录，点选任意提交直接展开该文件在该次提交中的局部 Diff。

### 4.3 本地 `gh` CLI 轻量 PR & CI Checks 联动

- **设计原则**：零额外 OAuth 配置、零凭据落盘；完全复用用户本机已认证的 `gh` CLI，未安装或未登录时优雅静默不报错。
- **后端模块**（`server/modules/git/github-pr.ts` + `server/http/git/pr.ts`）：
  - 检测 `gh auth status`（带短缓存）与当前仓库远端是否为 GitHub；
  - `GET /api/projects/:id/git/pr/current`：调用 `gh pr view --json number,title,state,isDraft,url,reviewDecision,statusCheckRollup,baseRefName,headRefName,mergeable`，返回当前分支关联 PR 摘要与 Checks 列表；
  - `POST /api/projects/:id/git/pr/create`：支持带确认的 `gh pr create --base <base> --head <head> --title ... --body ...`（可结合 AI 根据 `base...head` 聚合 Diff 预填标题与 Summary）。
- **前端入口**：
  - 在 `GitBoardActionsToolbar` 或 `HeadCard` 上展示紧凑 PR 状态胶囊（如 `PR #180 · Open · 6/6 Checks ✓`）；
  - 点击展开 Popover 查看每项 CI Check 状态、Review 结论与外部跳转链接；若当前非主分支且尚无关联 PR，提供「创建 PR」按钮，直接复用 Compare 视图的 `base...head` 摘要草拟。

---

## 5. Phase 3（P2）：历史拓扑、Tag 管理与 AI 原生审查增强

### 5.1 提交拓扑图（Commit Graph）与 `--first-parent`

- **契约扩展**（`shared/git/git-workbench.ts`）：
  - `GitCommit` 新增可选字段：`readonly parents?: readonly string[]` 与 `readonly refs?: readonly GitCommitRef[]`（区分 `head` / `local` / `remote` / `tag`）；
  - `readGitHistory` 查询参数新增 `firstParent?: boolean`，`git log` 格式追加 `%P` 与 `%D`。
- **渲染策略**：
  - 在 `commit-toolbar.tsx` 增加「拓扑图」开关与「仅主线（`--first-parent`）」切换；
  - 纯函数轨道布局器 `frontend/src/features/git/history/commit-graph-layout.ts` + `.test.ts`，跨分页继承活跃轨道状态；单列最多展示 4 条并行轨道，超限时折入省略边避免挤压提交标题；窄屏（`< 640px`）自动收起轨道仅保留 ref 胶囊。

### 5.2 Tags 分组与高级历史检索

- **Tags 管理**：
  - `readGitOverview` 补充轻量 Tag 列表（`git tag --sort=-creatordate`），在 `branch-sidebar.tsx` 底部增加可折叠 `标签（Tags）` 分组；
  - `CommitRow` 右键菜单增加「在此提交创建标签（Create Tag）」，支持 lightweight / annotated Tag 及可选推送到远端。
- **高级检索**：
  - `commit-toolbar.tsx` 筛选器新增「按路径筛选（`-- <path>`）」与「按变更代码内容检索（`git log -S <query>`，显式防抖与取消令牌避免大仓慢查询阻塞）」。

### 5.3 Atelier 专属 AI 原生审查亮点

- **Diff 行内悬浮「Ask AI」动作条**：
  - 升级 `diff.tsx` 与 `code-selection.ts`：在 Diff 中拖拽框选多行或点击行号旁 `+` 按钮时，弹出轻量动作条：
    - `引用到对话`（保留现有 `onQuoteCode`）
    - `让 AI 审查此段改动`（自动附带文件路径、commit/compare 上下文与变更 hunk）
    - `让 AI 基于此段生成修复建议`
- **Compare 视图 AI Review Risk Checklist**：
  - 在 `CompareHeader` 增加「AI 预审清单」按钮，基于 `base...head` 聚合改动与既有隐私过滤器生成结构化风险项（文件路径 + 行号 + 风险等级 + 建议），点击条目直接滚动定位到对应文件卡片。

---

## 6. 快捷键、无障碍与设计系统约束

1. **快捷键分配（全部接入 `KeyScope`，绝不与全局 Leader 冲突）**：
   - **Compare / Commit Detail**（`priority = 40`）：沿用 `j`/`k`（切换文件）、`v`（标记已审）、`f`（详情全屏）、`[`（折叠文件树）、`/`（筛选文件）、`Esc`（退出全屏/关闭）；新增 `w`（切换忽略空白）、`s`（切换 Split/Inline）。
   - **工作区文件 Diff**（`priority = 30`）：`]` / `[` 在 hunk 间跳转；聚焦 hunk 头时支持 `Enter` / 按钮点击暂存。
   - **冲突解决器**（`priority = 45`）：`n` / `p` 在未解决冲突块间跳转。
   - **Hint 权重**：主工具栏核心按钮（`Compare`、`Create PR`、`Accept Ours/Theirs`、`Stage Hunk`）标注 `data-hint-weight="110"` 以上，保证 `f` / `Space f` 下优先拿到单键。
2. **UI 与 i18n 门禁**：
   - 全量控件使用 `components/ui`（`Button`、`Popover`、`Dialog`、`Switch`、`DropdownMenu` 等），零原生 `<select>` / `<checkbox>`；
   - 同步维护中英双语 `shared/i18n/catalogs/git.ts`，确保英文长词与中文紧凑排版在窄栏与全屏下均不换行错位或溢出；
   - 每个 Phase 交付前必须执行无头 Chromium Light / Dark 双主题实 DOM 视觉自查。

---

## 7. 分期排期与并行开发切分（适配 Branch Wave）

| 阶段              | 范围                                                                               | 可并行模块（Exclusive Paths）                                                                                                                                                                  | 验收核心                                                                              |
| ----------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Phase 1（P0）** | Compare `base...head` + 词级 Diff + 忽略空白/展开上下文 + Hunk 级暂存/按层精确丢弃 | Wave A：`git-compare.ts` + `CompareHeader` / `CommitDetailPane` 泛化<br>Wave B：`word-diff.ts` + `diff.tsx` 词级高亮与上下文展开<br>Wave C：`git-hunk-ops.ts` + `git-file-discard.ts` 按层丢弃 | 单测覆盖 patch 重算、词级 diff 熔断、双层丢弃不误清 staged；Light/Dark 双主题截图验收 |
| **Phase 2（P1）** | 冲突结构化解决器 + 文件 `Code \| Blame \| History` + 本地 `gh` PR/CI 卡片          | Wave A：`conflict-parser.ts` + `conflict-resolver.tsx` + 写回校验<br>Wave B：`git-blame.ts` 整文件块合并 + `files/reader.tsx` 三态视图<br>Wave C：`github-pr.ts` + PR/CI 状态胶囊与创建弹窗    | 模拟冲突仓实测 `Accept Ours/Theirs/Both` + `Continue`；无 `gh` 环境静默降级单测       |
| **Phase 3（P2）** | Commit Graph + `--first-parent` + Tags + Pickaxe + AI Diff 行内审查                | Wave A：`commit-graph-layout.ts` + `commit-list.tsx` 轨道渲染<br>Wave B：Tags 分组与路径/Pickaxe 检索<br>Wave C：Diff 悬浮 Ask AI 与 Compare AI 预审清单                                       | 多分支跨页轨道连线单测；窄屏/大仓取消令牌性能验证                                     |

每个阶段均须跑通完整门禁：`oxfmt --write`、`npm run check`（`checks:static`、`lint:oxlint`、`format:check`、`ast-rules`、`tsc`、`check:ui`、`check:i18n`、`check:headers`）、TDD 单测与 `independent-code-review` 独立复审后合入 `main`。
