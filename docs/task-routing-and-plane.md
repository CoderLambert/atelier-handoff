# 任务路由、Plane 协作与共享终端操作细则

本文件承接 [AGENTS.md](../AGENTS.md) 中的协作流程细则，保持主入口精简且避免超出规则长度上限。

## 一、任务路由与续接（Git + gh + Plane）

**长期协作约定**：本项目所有开发进度都要同步到 Plane（`atelier` / `ATELIER`），无需用户逐次提醒。续接先读任务，开工、阶段验收、阻塞、恢复和交付时按下述规则回写；同步失败明确标为待同步，恢复后先查重再补写。只读咨询不建单。

1. **按交付结果选一个主域**：`agent` 会话/派发/调度，`mcp` 工具接入与发现，`gateway` 模型协议与权限策略，`plugin` SDK/插件业务，`workbench` 宿主/编辑器/终端/Electron，`git` 代码检索/版本管理/分支编排，`eng` 门禁/协作/发行。先看对应 Module 的职责和入口；不按改动目录重复建单。
2. **查重再认领**：核对 Plane 工作区 `atelier`、项目 `ATELIER`。按编号或 `external_source=atelier-handoff` + `external_id=<slug>` 查找，再核对描述末尾 `[atelier:<slug>]`、PR 和标题（含已完成及可查归档）。新任务 slug 用 `<module>-<feature>`，独立后续交付追加语义后缀；已有锚点不变。冲突或他人已认领不覆盖；超时先回读，离线注明待同步。只读咨询不建单。
3. **单会话单交付**：开工明确目标、允许范围、明确不做和验收；跨 Wave 默认一张主单加清单，仅独立认领或验收时拆子单。无关问题另记 Backlog；仅允许当前文件内经核实不改变行为的顺手清理及直接相关测试、维护头和基线收紧，仍须反查公共导出。
4. **新开发分支固定四段**：`<module>/<feature>/<type>/<slice>`，小写 kebab-case，type 限 `feat`、`fix`、`refactor`、`test`、`docs`、`chore`、`epic`。记录实际 Base 和起始 SHA；默认从最新 `origin/main` 起，不能分批进主线时才用 `<module>/<feature>/epic/main` 集成。历史分支不迁移，合并后保留源分支，新切片不复用旧叶子。
5. **先恢复现场**：主会话核对 `git worktree list`、目标树的 `git status -sb`、未暂存及暂存 Diff，再查 `git diff --stat <base>...HEAD` 和 `git log --oneline <base>..HEAD`。用 `gh pr list --state all` 定位候选，核实完整 head、base、正文锚点及合并结果，再读任务快照确认漂移；不凭空 Diff、分支残留或子 PR 推断完成。
6. **按节点回写**：授权范围内开工转 In Progress，记录分支/工作树；暂停有关键决定或阻塞时写明下一步入口、已验证项和遗留。未排期留 Backlog，可开工用 Todo；已开工受外部条件阻塞加 `blocked` 并注明解除条件，恢复后移除。新建后回读确认锚点和唯一主模块，保留人工字段。
7. **按证据收尾**：PR 标题 `<type>(<module>/<feature>): <简述>`，正文写 `Plane: [atelier:<slug>]` 和实际 `Base:`。代码任务合入 main 且约定验收通过才 Done；无代码任务凭交付证据关闭。回写 PR/SHA、验证层级及下一步；仅职责、里程碑或重点变化时更新模块卡。上述流程不扩大 Git、外部写入、付费调用或发行授权。

### 使用 Plane 同步子智能体

- 在项目根目录的新 Claude Code 会话中，可显式委派 `@agent-plane-task-sync`，例如「`@agent-plane-task-sync` 只读核对 ATELIER-76 的子任务状态」。定义见 [plane-task-sync](../.claude/agents/plane-task-sync.md)。让子智能体使用当前会话已授权的 Plane MCP；文件定义不会安装或授权连接。
- 专员固定配置 `gpt-6.1-terra` / `high`，需要 Claude Code 使用能路由该模型及推理档位的已授权网关。不支持时请停止并报告，不换模型。也可从项目根目录直接启动专员会话：`claude --agent plane-task-sync --model gpt-6.1-terra --effort high`。
- 委派写入时传入任务编号或稳定锚点、允许更新的字段、真实 Base/PR/SHA 和验收结论；同步专员回读确认，主会话核对结果。禁止将代码变更、Git 操作或发布委派给它。
- 当前 Atelier 桌面内建派发不读取此项目定义。若选择器没有该子智能体、Plane MCP 未传入子会话或写入未授权，保持现有主会话流程：由主会话在授权范围内同步，或标记待同步。此配置不启动调度任务。

## 二、验收收尾细则

- **Plane 进度同步**：沿用已确认可用的 Plane 入口和任务编号，身份、状态或权限有变化时重新核对。相邻节点可合并回写，只补充新增结果、阻塞或下一步，避免重复粘贴整份记录。
- **开发过程 review**：每个完整功能验收后，按 [开发过程 review](development-process-review.md) 在执行日志记录简短反思，交付流程中发现的重复操作、多余等待或状态误报一并记录证据与改进项。
- **公共契约反查与波次兜底**：改动公共契约、默认注册表（LSP / builtin skills / MCP 白名单）或核心运行时，合并前须全仓反查既有调用方与测试基线，并按 [Agent 工程开发与防回归规范](agent-engineering-standards.md) 做 `origin/main` 漂移预检与 Wave 结束全量回归（已知沙盒限制按差集核对，清单外 0 容忍）。
- **文件维护头**：每个完整功能验收后，对职责或关键实现变化的文件更新维护头（`@file`、`@implementation`、`@updated`），按实际范围运行 `npm run check:headers`（暂存区 / `-- --files` / `-- --base`）。支持后台只读子代理的环境可派发单批整理建议由主会话核对写入，不支持时由主会话直接更新，不绑定特定模型或外部 CLI。细则见 [文件维护规则](file-maintenance.md)。

## 三、共享终端与交互操作

- **选路**：无状态命令（单测、check、git、构建）一律走原生 `Bash`（已注入非交互环境变量）；共享终端仅用于长驻服务与人工可见交互。
- **发送与等待**：优先 `{ type: "text", value: "...", appendEnter: true }` 原子发送并同轮传 `waitForIdle`/`patterns`/`sinceHash`/`maxSilenceMs`，禁拆步漏回车或 `sleep` 盲等。
- **守卫与边界**：遇 `busy` 停手（中断发 `Ctrl+C`，REPL 显式传 `allowWhileBusy=true`）；遇 `awaiting_password` 请用户输入；勿在终端操控编辑器或调试器。
