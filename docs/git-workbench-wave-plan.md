# Atelier Git 工作区增强 — 并行波次任务拆解与执行手册

> **状态**：执行基线（对齐统一 Monaco-First 架构）  
> **日期**：2026-12-29  
> **关联设计**：`docs/git-workbench-enhancement-design.md`  
> **编排原则**：Contract-First（Wave 0 先锁定共享契约与 Monaco Diff 底座）+ 同波次 `exclusivePaths` 严格互斥 + `sharedAppendPaths` 集中注册 + 专用子智能体并行交付

---

## 1. 长期项目开发与验收规范（每波强制执行）

1. **尊重既有规范，拒绝随意编码**：所有修改严格遵循 `AGENTS.md`、`DESIGN.md`、`docs/agent-engineering-standards.md` 与 `.claude/rules/*`；前端仅用 `--ui-*` 变量与 `components/ui` 控件，单文件严守 550 行软棘轮。
2. **TDD 驱动开发**：每个任务先写失败单测（Red），验证失败原因正确后再写最小实现（Green）并重构（Refactor）。
3. **专业子智能体并行分工**：
   - **Backend / Git Engine Subagent**：专攻 `server/modules/git/*`、`server/http/git/*`、安全校验（ref 注入、路径越界、哈希防并发）与 Git CLI 集成单测。
   - **Frontend / Monaco Subagent**：专攻 `frontend/src/components/code/*`、`frontend/src/features/git/*`，遵循 `vercel-react-best-practices`、`product-ui-architecture`、`ui-selection-controls`、`module-boundary-architecture` 与 `KeyScope` 规范。
   - **Independent Code Reviewer Subagent**：每波合入前启动独立只读复审会话（`independent-code-review`），针对完整 diff 与设计约束输出 P0/P1/P2 审查结论，全部 P0/P1 必须清零。
4. **无头浏览器双主题 UI 验收**：涉及 UI / Monaco 渲染变更的波次，必须使用无头 Chromium 采集 `classic`（浅色）与 `midnight`（深色）真实 DOM 截图，核验布局层级、对比度、零溢出与交互状态。
5. **完整门禁与分支保留策略**：
   - 合并前必跑：`npx oxfmt --write <changed>` → `npm run check`（全量 10 项静态/类型/格式/UI/架构门禁）→ `npm run check:headers -- --base origin/main` → 对应 Vitest 单测。
   - **PR 合并后禁止删除原分支**：统一使用 `gh pr merge --merge`（严禁加 `--delete-branch` / `-d`，不删除本地与远端原分支，由项目负责人后续统一清理）。

---

## 2. 全局波次拓扑（Wave 0 → Wave 3，共 9 个任务）

| 波次       | 定位                                      | 并行度        | 前置依赖           | 核心交付物                                                                         |
| ---------- | ----------------------------------------- | ------------- | ------------------ | ---------------------------------------------------------------------------------- |
| **Wave 0** | 共享契约 + 统一 Monaco `<CodeDiffEditor>` | 1（串行前置） | `origin/main` 同步 | `shared/git/*` 契约、`monaco-runtime.ts` 启用 `diffEditor`、`code-diff-editor.tsx` |
| **Wave 1** | P0：Compare + Hunk 操作 + 统一 Diff 接入  | 3 路并行      | Wave 0 合入 `main` | `git-compare` 后端、`git-hunk-ops` + Monaco Hunk 扩展、Compare UI 泛化             |
| **Wave 2** | P1：冲突 CodeLens + Blame/History + `gh`  | 3 路并行      | Wave 1 合入 `main` | Monaco 冲突 CodeLens、整文件 Blame/History、`gh` PR/CI 通用胶囊                    |
| **Wave 3** | P2：Commit Graph + Tags/Pickaxe + AI 审查 | 2 路并行      | Wave 2 合入 `main` | Commit Graph + `--first-parent` + Tags/Pickaxe、Monaco Ask AI + 预审清单           |

---

## 3. 分波次任务表与文件边界

### Wave 0：前置共享契约与统一 Monaco Diff 底座

- Parent Branch：`main`（推送同步 `origin/main` 后启动）

| Task                                   | Branch                    | Subagent Role               | Exclusive Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Shared Append Paths           | Depends On | Verification Commands                                                                                                                                                                                 |
| :------------------------------------- | :------------------------ | :-------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- | :--------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T0: 契约锁定与 `<CodeDiffEditor>` 底座 | `feat/git-w0-monaco-base` | Fullstack / Monaco Subagent | `shared/git/git-workbench.ts`, `shared/git/conflict-parser.ts`, `shared/git/conflict-parser.test.ts`, `shared/desktop/git.ts`, `shared/desktop-rpc/domains/git.ts`, `frontend/src/desktop-rpc/git.ts`, `frontend/src/components/code/monaco/monaco-runtime.ts`, `frontend/src/components/code/monaco/direct-monaco-diff-editor.tsx`, `frontend/src/components/code/monaco/direct-monaco-diff-editor.test.ts`, `frontend/src/components/code/code-diff-editor.tsx` | `shared/i18n/catalogs/git/**` | -          | `npx vitest run shared/git/conflict-parser.test.ts frontend/src/components/code/monaco/monaco-runtime.test.ts frontend/src/components/code/monaco/direct-monaco-diff-editor.test.ts && npm run check` |

### Wave 1：P0 分支 Compare、Hunk 操作与统一 Diff 接入（3 路完全并行）

- Parent Branch：`main`（已合入 T0）

| Task                                            | Branch                        | Subagent Role               | Exclusive Paths                                                                                                                                                                                                                                                                                                                                                                     | Shared Append Paths                                          | Depends On | Verification Commands                                                                                                                      |
| :---------------------------------------------- | :---------------------------- | :-------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- | :--------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| T1.1: Compare 后端引擎与接口                    | `feat/git-w1-compare-backend` | Backend Git Subagent        | `server/modules/git/git-compare*`, `server/http/git/compare.ts`, `tests/git-compare*.test.ts`                                                                                                                                                                                                                                                                                       | `server/http/git/routes.ts`, `server/modules/git/index.ts`   | `T0`       | `npx vitest run server/modules/git/git-compare.test.ts && npm run check`                                                                   |
| T1.2: Hunk 操作、按层丢弃与 Monaco 扩展         | `feat/git-w1-hunk-ops`        | Fullstack / Monaco Subagent | `server/modules/git/git-hunk-ops*`, `server/modules/git/git-file-discard*`, `server/http/git/changes.ts`, `frontend/src/use-query/git/use-git-hunk-ops.ts`, `frontend/src/components/code/extensions/git-hunk-actions*`, `frontend/src/features/git/files/detail-pane.tsx`, `frontend/src/features/git/files/discard-dialog.tsx`, `frontend/src/features/git/styles/files.css`      | `server/modules/git/index.ts`, `shared/i18n/catalogs/git/**` | `T0`       | `npx vitest run server/modules/git/git-hunk-ops.test.ts frontend/src/components/code/extensions/git-hunk-actions.test.ts && npm run check` |
| T1.3: Compare UI 泛化与 `<CodeDiffEditor>` 接入 | `feat/git-w1-compare-ui`      | Frontend / Monaco Subagent  | `frontend/src/use-query/git/use-git-compare*`, `frontend/src/features/git/history/compare-*`, `frontend/src/features/git/history/commit-detail-*`, `frontend/src/features/git/history/use-commit-detail-shortcuts*`, `frontend/src/features/git/history/branch-sidebar.tsx`, `frontend/src/features/git/history/commit-toolbar.tsx`, `frontend/src/features/git/styles/history.css` | `shared/i18n/catalogs/git/**`                                | `T0`       | `npx vitest run frontend/src/features/git/history/*.test.ts && npm run check`                                                              |

### Wave 2：P1 冲突 CodeLens、Blame/History 与本地 `gh` 联动（3 路完全并行）

- Parent Branch：`main`（已合入 Wave 1）

| Task                                          | Branch                          | Subagent Role               | Exclusive Paths                                                                                                                                                                                                                                                                                                                                                                                                                          | Shared Append Paths                                                                       | Depends On | Verification Commands                                                                                                                                 |
| :-------------------------------------------- | :------------------------------ | :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- | :--------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| T2.1: 冲突写回与 Monaco CodeLens 解决器       | `feat/git-w2-conflict-codelens` | Fullstack / Monaco Subagent | `server/modules/git/git-conflict-write*`, `server/http/git/conflicts.ts`, `frontend/src/use-query/git/use-git-conflict-resolve.ts`, `frontend/src/components/code/extensions/git-conflict-codelens*`, `frontend/src/features/git/state-banner.tsx`                                                                                                                                                                                       | `server/http/git/routes.ts`, `server/modules/git/index.ts`, `shared/i18n/catalogs/git/**` | `Wave 1`   | `npx vitest run server/modules/git/git-conflict-write.test.ts frontend/src/components/code/extensions/git-conflict-codelens.test.ts && npm run check` |
| T2.2: 整文件 Blame 槽与单文件 `--follow` 历史 | `feat/git-w2-blame-history`     | Fullstack / Monaco Subagent | `server/modules/git/git-blame.ts`, `server/modules/git/git-file-history*`, `server/http/git/file-history.ts`, `frontend/src/use-query/git/use-git-file-blame.ts`, `frontend/src/use-query/git/use-git-file-history.ts`, `frontend/src/components/code/extensions/git-blame-gutter*`, `frontend/src/features/git/widgets/file-history-list.tsx`, `frontend/src/features/git/files/reader*`, `frontend/src/features/git/styles/reader.css` | `server/http/git/routes.ts`, `server/modules/git/index.ts`, `shared/i18n/catalogs/git/**` | `Wave 1`   | `npx vitest run server/modules/git/git-file-history.test.ts frontend/src/features/git/files/search.test.ts && npm run check`                          |
| T2.3: 本地 `gh` CLI PR / CI 通用挂件          | `feat/git-w2-gh-pr-ci`          | Fullstack Subagent          | `server/modules/git/github-pr*`, `server/http/git/pr.ts`, `frontend/src/use-query/git/use-git-pr*.ts`, `frontend/src/features/git/widgets/pr-*`, `frontend/src/features/git/widgets/create-pr-dialog.tsx`, `frontend/src/features/git/board/board-chrome.tsx`, `frontend/src/features/git/styles/board.css`                                                                                                                              | `server/http/git/routes.ts`, `server/modules/git/index.ts`, `shared/i18n/catalogs/git/**` | `Wave 1`   | `npx vitest run server/modules/git/github-pr.test.ts && npm run check`                                                                                |

### Wave 3：P2 历史拓扑、Tags/Pickaxe 与 AI 原生审查（2 路完全并行）

- Parent Branch：`main`（已合入 Wave 2）

| Task                                                  | Branch                   | Subagent Role           | Exclusive Paths                                                                                                                                                                                                                                                                                                                                                                                                      | Shared Append Paths                                                                       | Depends On | Verification Commands                                                                                                               |
| :---------------------------------------------------- | :----------------------- | :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- | :--------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| T3.1: Commit Graph、`--first-parent`、Tags 与 Pickaxe | `feat/git-w3-graph-tags` | Fullstack Subagent      | `server/modules/git/git-reader.ts`, `server/modules/git/git-tags*`, `server/http/git/tags.ts`, `frontend/src/use-query/git/use-git-tags.ts`, `frontend/src/features/git/history/commit-graph-layout*`, `frontend/src/features/git/history/commit-list.tsx`, `frontend/src/features/git/history/commit-row.tsx`, `frontend/src/features/git/history/tag-*`, `frontend/src/features/git/history/use-commit-filters.ts` | `server/http/git/routes.ts`, `server/modules/git/index.ts`, `shared/i18n/catalogs/git/**` | `Wave 2`   | `npx vitest run server/modules/git/git-tags.test.ts frontend/src/features/git/history/commit-graph-layout.test.ts && npm run check` |
| T3.2: Monaco Ask AI 选区与 Compare 预审清单           | `feat/git-w3-ai-review`  | Fullstack / AI Subagent | `frontend/src/components/code/extensions/git-ask-ai*`, `frontend/src/features/git/ai-review/**`, `frontend/src/use-query/git/use-git-compare-ai-review.ts`, `server/modules/git/compare-ai-review*`, `server/http/git/compare-ai-review.ts`                                                                                                                                                                          | `server/http/git/routes.ts`, `server/modules/git/index.ts`, `shared/i18n/catalogs/git/**` | `Wave 2`   | `npx vitest run server/modules/git/compare-ai-review.test.ts && npm run check`                                                      |

---

## 4. 波次合入检查清单（Wave Gate）

每个波次完成时依次执行：

1. **隔离验证**：每个子分支在独立 worktree 中确认变更文件未越出 `exclusivePaths` + `sharedAppendPaths`，且对应 TDD 单测与 `npm run check` 全绿。
2. **Dry-Run Merge Matrix**：在合入 `main` 前模拟全部已验证分支的组合合并，确认 `sharedAppendPaths`（`routes.ts`、`index.ts`、`i18n`）零冲突。
3. **独立会话复审**：派发只读 `Independent Code Reviewer` 子智能体复审全量 diff，修复全部 P0/P1 问题并补齐回归测试。
4. **无头浏览器双主题 UI 验收**：涉及 UI 变更时在无头 Chromium 中截图核验 `classic`（浅色）与 `midnight`（深色）双主题。
5. **创建并合入 PR（保留原分支）**：运行 `gh pr create` 与 `gh pr merge --merge`（不传 `--delete-branch`），随后同步 `origin/main` 进入下一波次。
