---
name: parallel-branch-orchestration
description: 指导基于并行分支编排工作台的任务拆分、分支建立、Git Preflight 同步、多宫格并发执行、隔离验收、Dry-Run 合并矩阵与检查点合并/回滚策略。在需要将中大型需求拆分为多个并行分支、规划 exclusivePaths/sharedAppendPaths 边界、创建并行波次、编写子分支 Prompt、或协调多分支安全合入与回滚时使用。
---

# 并行分支编排与合并策略 (Parallel Branch Orchestration)

将中大型需求按「文件独占边界」拆分为零冲突的并行分支波次，在发射前强校验远端基线同步，在隔离 Worktree 逐项验收，并通过 Dry-Run 合并矩阵与检查点机制安全合入或回滚。

## 适用场景

- 将跨模块需求、重构或冲刺拆分为 2-4 个可安全并行的子分支。
- 为波次任务规划 `exclusivePaths`、`sharedAppendPaths`、`dependsOnTaskIds` 与 `verificationCommands`。
- 制定父分支同步、子分支命名、云端 Web 会话或本地 Worktree 派发规范。
- 指导多宫格监控、单槽位人工接管/交还、失败日志回传、Dry-Run 预检与合并回滚。

## 执行步骤

### 1. 按文件所有权拆分任务（契约先行）

按互不重叠的文件所有权切分任务，不要让两个无依赖关系的并行分支修改同一个核心文件。

- **共享契约先行**：先在父分支（或作为前置任务）定稿 `shared/**` 类型、API Schema 或公共接口并 `git push`，再启动并行的后端、前端与测试分支。
- **同类批量任务先样板后并行（Pilot-then-Fan-Out）**：凡 `>= 3` 个结构相似的模块重构、拆分或批量迁移，先派发 1 个代表性样板任务跑通全部格式/维护头/测试门禁，用踩坑经验修正共享 Prompt 模板后，再放开其余任务并行。
- **控制单波次规模为 2-4 个任务**：与右侧浏览器 `2x2` 多宫格对齐，确保一屏可监工；更大的史诗拆分为串行波次（`Wave 1 -> Wave 2`）。
- **划定互不重叠的 `exclusivePaths`**：为每个并行任务指定最紧凑的目录或文件 glob（如 `server/modules/<domain>/**`、`frontend/src/features/<domain>/**`）。若冲突雷达报路径重叠，必须缩小范围、合并任务或添加 `dependsOnTaskIds` 串行边。
- **公共注册表归入 `sharedAppendPaths`**：路由注册、入口导出（`index.ts`）、i18n 词条表与文档索引等仅追加写入的文件放进 `sharedAppendPaths`，避免误报路径冲突或在验收时被判越界改动。

### 2. 分支建立与 Git Preflight 基线门禁

- **统一分支命名**：使用 `<type>/<scope>-<task-slug>`（例如 `feat/auth-api`、`feat/auth-ui`、`test/auth-e2e`），禁止包含 `..`、`@{`、`HEAD`、`.lock` 或以 `-` 开头。
- **父分支远端强一致**：云端会话从 `origin/<parentBranch>` 拉取基线；发射前必须保证本地 `parentBranch` 无未推送提交且与 `origin/<parentBranch>` SHA 一致。
- **先过校验再发射**：执行 **校验 Git 同步** 并确认零 `conflict_blocked` 后再点击 **批量发射云端任务**；若提示本地领先或落后远端，先推送/同步父分支，禁止绕过门禁。

### 3. 编写自包含任务 Prompt 并批量发射

每个并行分支运行在独立上下文中，彼此不可见，每张任务卡的 Prompt 必须包含 5 项要素：

1. 目标分支名 `branchName` 与父分支基线说明。
2. 允许修改的 `exclusivePaths` 与 `sharedAppendPaths` 边界，明确禁止越界修改。
3. 清晰的功能需求、验收标准与边界条件。
4. 交付前必须执行的 `verificationCommands`。
5. 收口要求：在 `branchName` 提交清晰 commit 并推送至 `origin/<branchName>`。

执行器选择：

- **云端 Web 会话 (`cloud-web`)**：适合独立功能切片、前端模块与单测，可配合 `2x2` 多宫格并发推进。
- **本地 Worktree (`local-worktree`)**：适合依赖本地原生二进制、私有服务或强本地文件耦合的任务。

### 4. 后台静默巡检与精准干预

- **主会话零噪音**：批量发射后关闭波次弹窗，交由后台 `BranchWaveScheduler`（`15s -> 30s` 动态退避）静默巡检；仅在出现审批、登录墙、停滞或待验收等有效事件时响应工具栏未处理计数点。
- **单槽位接管隔离**：某一格需要人工点击或登录时，仅对该格点击 **人工接管**（不阻塞其他格后台巡检），处理完点 **交还** 自动恢复跟踪。
- **按需使用主会话工具**：查询进度用只读 `branch_wave_status`，追问/验收/关闭/恢复用受限 `branch_wave_act`；高风险审批、合并与回滚统一在工作台 UI 经人工确认执行。
- **关闭单格不丢任务**：点单格 `x` 只分离标签并暂停轮询，不会将任务标为 `closed`；需要恢复时从任务卡重新打开 `sessionUrl` 即可自动重绑。

### 5. 隔离验收、Dry-Run 预检与安全合并

- **隔离 Worktree 验收**：任务进入 **待验收** 后，先在独立临时 Worktree 拉取 `origin/<branchName>`，校验无越界改动并运行 `verificationCommands`。
- **有限轮次失败回传**：验收失败时直接回传结构化报错日志给云端继续修复（受 `maxTurns` 上限保护），避免人工在半成品分支上直接手改导致状态分叉。
- **合并前必跑 Dry-Run 合并矩阵与 `origin/main` 漂移预检**：先 `git fetch origin <parentBranch>` 并执行 `git merge-tree --write-tree` 模拟合入，确认零冲突与无并发基线漂移（特别是 `shared/`、公共注册表、`index.ts`、棘轮基线 `*-ratchet.json` 与锁文件）；若 `origin/<parentBranch>` 在共享区已前进，先同步基线并重跑门禁再合并。
- **带检查点合并与回滚**：确认本地已切回 `parentBranch` 且工作区干净后执行合并（自动记录 `checkpointCommit`）。若合入后发现回归：
  - 已推送或共享分支默认使用 `revert`（`git revert -m 1`）保留安全历史；
  - 仅在未推送的本地分支且经明确确认时才使用 `reset`。
- **Wave 结束全量回归兜底**：多分支波次全部合入主干后，补跑一轮全量回归（全量后端/插件单测按已知沙盒限制做差集校验 + `desktop:build` + `check:bundle`），防止跨分支契约漂移累积到下一波次。
- **合并后清理**：终检通过后清理已合并任务的云端标签与临时 Worktree。

## 任务拆分输出模板

当用户要求拆分需求为并行波次时，直接输出可直接录入工作台的结构化方案：

```markdown
### 波次方案：<波次标题>

- 父分支：`<parentBranch>`（发射前需确保已推送并与 `origin/<parentBranch>` 同步）
- 前置依赖：<共享契约提交或前置任务，无则填无>

| 任务       | 分支名          | 执行器      | 独占路径 (exclusivePaths) | 共享追加路径 (sharedAppendPaths) | 依赖 | 验证命令          |
| :--------- | :-------------- | :---------- | :------------------------ | :------------------------------- | :--- | :---------------- |
| T1: <标题> | `feat/<slug-1>` | `cloud-web` | `path/a/**`               | `shared/index.ts`                | -    | `npm test -- ...` |
| T2: <标题> | `feat/<slug-2>` | `cloud-web` | `path/b/**`               | `shared/index.ts`                | -    | `npm test -- ...` |

#### 自包含任务 Prompt

- **T1**：<包含分支、路径边界、需求、验证命令与推送要求的完整指令>
- **T2**：<包含分支、路径边界、需求、验证命令与推送要求的完整指令>
```

## 常见踩坑

- **未推送父分支就发射**：云端拉不到本地新提交，必然出现基线漂移与大面积冲突。
- **同类批量任务冷启动全量并行**：未经 1 个样板任务验证模板就直接并发 4+ 个相似重构，容易让所有子任务同时踩中同一个格式、边界或维护头坑。
- **`exclusivePaths` 过宽**：把 `src/**` 或 `server/**` 整目录划给单个任务会锁死所有兄弟分支，应精确到具体业务子目录。
- **漏配 `sharedAppendPaths`**：路由表、词条表未列入共享追加路径会导致验收误报越界改动。
- **跳过 Dry-Run 直接合并**：单个分支测试通过不代表多分支组合无冲突，务必先跑 Dry-Run 合并矩阵。
- **共享棘轮与跨边界入口漏同步**：`*-ratchet.json` 只在最终集成提交统一更新，避免子分支交叉漂移；凡向 `knip` 忽略目录（如 `examples/**`）暴露的公共 SDK 入口，须同步登记到 `knip.json` `entry`。
