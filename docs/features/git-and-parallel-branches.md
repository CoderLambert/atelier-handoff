# Git 工作区、独立工作树与并行分支编排

> 返回 [功能总览](README.md) · [中文首页](../../README.md)

**atelier.** 将日常 Git 审查、AI 提交规划、隔离 Worktree 会话与中大型多分支并行开发收束在同一工作区中，减少在终端、编辑器与 Git GUI 之间反复切换的上下文损耗。

![Git 工作区：分支与提交历史及提交详情 Diff](../assets/showcase/git-workspace-history.jpg)

## Git 工作区三大核心视图

通过右侧活动栏（或快捷导航 `G`）随时唤出 **Git 工作区**，支持多仓库切换、全屏展开与跨项目返回：

1. **文件变动（File changes）**：
   - 分层展示已暂存（`staged`）与未暂存（`unstaged`）文件，支持并排（Split）与统一（Unified）Diff、分层对比、单/多文件安全丢弃确认、Hunk 级操作、行级 Blame 与文件历史查看。
   - **一键 AI 提交**（快速提交）：后台自动分析暂存/未暂存改动生成规范提交说明，支持随时取消；若存在冲突或挂起的多提交计划则自动阻断保护。
   - **AI 多提交计划与手动分组提交**：支持指定模型、用自然语言连续追问微调提交分组（「告诉 AI 怎么改」并支持撤销上次 AI 修改）、凭据与隐私风险扫描、依赖顺序检查（暂存先于未暂存），并通过日志化执行器（`commit-journal`）在本地安全落盘。
2. **分支与提交（Branches and commits）**：
   - 左侧分支树与 **Tags 标签管理**（支持列表、定位与创建带说明的 Tag），中间 SVG 提交图支持按提交信息/哈希/作者与时间范围（全部 / 最近 7 天 / 最近 30 天）检索，右键支持创建分支、Reset、Revert、Cherry-pick 与将当前改动合并至目标分支。
   - **提交详情面板（Commit Detail Pane）**：内置文件树过滤、单文件「已审」状态持久化、忽略空白切换、全屏沉浸审查。
   - **分支对比与 AI 预审（Compare & AI Pre-Review）**：任选 Base / Head 分支并一键互换，查看 Ahead/Behind 计数、变更文件与提交记录，并运行规则 + Diff 驱动的 **AI 预审清单**（按 `high` / `medium` / `info` 分级标注影响路径，支持一键发给 AI 处理）。
3. **工作树（Worktrees）**：
   - 统一管理托管、外部与游离（detached）工作树，展示锁定状态、保留原因与每路径可重建缓存开关；支持从任意分支/提交直接拉起 **独立开发工作树会话** 与侧聊工作树，归档前校验快照，重开时一键恢复暂存区与文件，并支持幂等回收重试。

## 并行分支编排工作台（Branch Orchestration）

面向需要拆分多个并行子任务的中大型需求，内置 **并行分支编排工作台**（支持波次切换、表单新建与 JSON 批量导入，以及任务列表 / 时间线 / 多宫格监控视图）：

- **`exclusivePaths` / `sharedAppendPaths` 冲突雷达**：在本地 Worktree 或云端派发前，对活跃任务的跨依赖路径做段感知 Glob 冲突检测；自动豁免 `sharedAppendPaths`（如共享追加索引），若存在阻塞级 `exclusivePaths` 重叠则直接拦截派发，并持续检测运行期越界修改。
- **Dry-Run 合并矩阵（Fail-Closed）**：真正合入父分支前强制运行 `dryRunMergeWave` 模拟合并，逐分支输出冲突矩阵；任何分支预演失败即阻断正式合入。
- **检查点合入与自动/手动回滚**：正式合入前校验父工作区干净状态、Git 身份与签名配置，先持久化 `checkpointCommit`，再按序执行 `--no-ff` 合并；若中途任一分支合入失败，自动执行 `git reset --hard --end-of-options <checkpointCommit>` 原子回滚，并支持随时手动触发波次回滚。
- **实时验证日志流与设计文档差异计划**：支持实时查看各子分支验证命令流式日志，以及根据设计文档变更自动生成后续波次任务草案。

## 提交详情面板专属快捷键

焦点位于提交详情面板（`git.commit-detail` 作用域，自动避让输入法与搜索框）时可使用单键高频审查：

| 快捷键 | 功能 |
| :--- | :--- |
| `J` / `K` | 切换下一个 / 上一个变更文件（循环） |
| `V` | 切换当前文件「已审」标记 |
| `S` | 切换并排（Split）/ 统一（Unified）Diff |
| `W` | 切换忽略空白差异 |
| `/` / `[` | 聚焦文件树搜索框 / 开关文件树侧栏 |
| `F` / `Esc` | 切换全屏审查 / 退出全屏或关闭详情面板 |

## 相关架构与决策文档

- [Git 工作台增强设计](../git-workbench-enhancement-design.md) · [并行分支编排工作台设计](../parallel-branch-workbench-design.md) · [分支波次任务拆分指南](../branch-wave-task-splitting-guide.md)
- [AI 快速提交](../decisions/2026-12-02-git-quick-ai-commit.md) · [AI 多提交计划](../decisions/2026-11-24-ai-multi-commit.md) · [独立 Git 工作区](../decisions/2026-11-29-independent-git-workspace.md)
- [独立开发工作树会话](../decisions/2026-11-24-git-development-sessions.md) · [并行分支波次调度与控制栏](../decisions/2026-12-23-branch-wave-scheduler-and-control-bar.md) · [实时验证日志流与波次协同](../decisions/2026-12-26-live-verification-log-stream-and-wave-coordination.md)
