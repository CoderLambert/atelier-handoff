# 定时任务支持无 AI 介入的 Bash 脚本执行与 AI 辅助初始化

日期：2026-12-02  
状态：已确认（开始实现）

## 背景与目标

现有「自动化任务（Schedules）」仅支持按计划或按需拉起 AI Agent 会话执行 Prompt。对于高频、确定性强、无需 LLM 推理的重复性操作（例如定时查询 GitHub Issue 同步状态、`git fetch`、健康检查或本地同步脚本），每次拉起 Agent 会产生不必要的模型调用开销、延迟以及侧边栏会话污染。

本方案在现有定时任务体系内将 **无 AI 介入的 Bash 脚本任务** 作为一等能力支持，达成以下目标：

1. **零模型开销的确定性执行**：脚本任务直接由后端子进程在项目目录执行，不创建对话 Session，不消耗 LLM Token。
2. **与 AI 任务清晰隔离**：在自动化任务页面通过 2 个顶层 Tab（`AI 任务` / `脚本任务`）分开管理，各自展示专属表单和运行日志。
3. **复用现有调度底座**：复用 6 种定时规则、时区、错失触发、重叠保护、Webhook 触发、连续失败自动暂停与防环链路深度（`SCHEDULE_MAX_CHAIN_DEPTH = 3`）。
4. **AI 辅助初始化 + 回调联动**：支持表单内 AI 生成脚本草稿与对话内 MCP 工具操作（人工确认门禁），并支持输出变更检测（`on_change`）、Telegram 告警转发及链式触发 AI 任务深度处理。

## 已确认的关键决策

1. **Tab 分类粒度（2 个 Tab）**
   - 顶层仅设 **`AI 任务`** 与 **`脚本任务`** 两个 Tab（附数量计数），不设「全部」Tab，降低心智负担；新建任务默认继承当前 Tab 的执行类型。
2. **脚本存储形式（直接存入 SQLite）**
   - 脚本正文直接存储在 `scheduled_tasks.prompt`（上限 32KB），与项目 Git 工作区解耦，避免切分支、`git clean` 或目录移动导致脚本丢失，且 `scheduled_task_runs.prompt_snapshot` 天然保留每次运行的脚本快照。
   - 若项目内已有现成脚本文件，直接在脚本框内调用 `bash ./scripts/xxx.sh` 即可，无需维护双轨文件路径校验。
3. **执行环境与权限隔离预留**
   - 一期默认 `script_env_policy = 'host_inherit'`：直接继承当前登录用户的完整 Shell 环境（`bash -lc`，保留 `PATH`、`gh`、`git` 等本地凭证与工具链），工作目录默认为项目根目录（可选相对子目录 `script_cwd`）。
   - 在 `ScriptRunner` 抽象 `ScriptExecutionProfile` / `ScriptEnvironmentPolicy` 接口，为后续引入敏感操作隔离（环境变量白名单、受限沙箱、高危命令拦截钩子）预留扩展位。
4. **双入口 AI 辅助初始化**
   - **表单内生成**：新增 `POST /api/schedules/script-draft`，基于 `defaultLlmClient` 轻量生成 `{ title, script, suggestedTiming, explanation, requiredTools }` 并回填表单，默认不自动保存或执行，待用户审阅/试跑确认。
   - **对话内 MCP 工具**：扩展 `schedule-tools.ts` 的 `list_scheduled_tasks` / `create_scheduled_task` / `update_scheduled_task` / `trigger_scheduled_task`，支持脚本任务的创建、改写与触发；涉及创建或修改脚本正文时强制触发 `requireManual: true` 人工审批。
5. **变更检测通知策略（`on_change`）**
   - `scheduleNotifyPolicySchema` 新增 `on_change`：脚本成功退出（`exitCode === 0`）后对规范化 `stdout` 计算 SHA-256 存入 `output_hash`，与上次成功运行比对；首次运行或哈希变化时标记 `output_changed = true` 并触发通知，完全一致时静默完成；失败（非 0 或超时）始终通知。
6. **回调联动（Telegram 转发 + 链式触发 AI 任务）**
   - 脚本任务支持配置 `callbackCondition`（`on_error` / `on_change` / `on_attention` / `always`）、`callbackTaskId`（目标 AI 任务 ID 或别名）以及 `notifyTelegram` 开关。
   - 命中回调条件时：
     - 若开启 `notifyTelegram`，将结构化结果（任务名、退出码、耗时、错误/输出摘要）通过事件载荷与已绑定 Telegram 通道推送。
     - 若配置了 `callbackTaskId`，通过 `scheduler.trigger(callbackTaskId, { triggerKind: 'script', input, chainDepth: chainDepth + 1, visitedTaskIds })` 触发下游 AI 任务分析处理；若该 AI 任务绑定了 Telegram 会话，分析结果将自动回传同步至 Telegram。
7. **超时、日志与并发默认值**
   - 默认单次超时 **60 秒**（可配范围 `5s ~ 30min`），超时按独立进程组 `SIGTERM` → 宽限 3 秒 → `SIGKILL` 清理。
   - 单次 `stdout` / `stderr` 各最多保留 **64KB**（超出尾部截断并标记 `output_truncated = 1`），沿用单任务最多 200 条历史记录裁剪。
   - 脚本任务使用独立并发池（默认上限 4），不挤占 AI 会话槽位（`SCHEDULE_CONCURRENCY_CAP = 2`）。

## 数据库迁移（Schema v26）

迁移文件：`server/db/migrations/0026-schedule-script-executor.sql`

- `scheduled_tasks` 新增列：
  - `executor_kind TEXT NOT NULL DEFAULT 'agent'`
  - `script_cwd TEXT`
  - `script_env_policy TEXT NOT NULL DEFAULT 'host_inherit'`
  - `callback_condition TEXT`
  - `callback_task_id TEXT`
  - `notify_telegram INTEGER NOT NULL DEFAULT 0`
- `scheduled_task_runs` 新增列：
  - `exit_code INTEGER`
  - `duration_ms INTEGER`
  - `stdout TEXT`
  - `stderr TEXT`
  - `output_truncated INTEGER NOT NULL DEFAULT 0`
  - `output_hash TEXT`
  - `output_changed INTEGER`

## 补充决策：Telegram 定向 Chat 推送与 `/tasks` 统一交互菜单（Schema v27）

1. **任务级目标 Chat（`notify_telegram_chat_id`）**
   - 在 `scheduled_tasks` 增加 `notify_telegram_chat_id`（迁移 `0027-schedule-telegram-chat.sql`），表单开启「转发告警/结果到 Telegram」后可从已配对的 Telegram 聊天列表中指定目标 Chat（留空则回退到首个已配对聊天）。
   - 后端通过 `server/modules/schedules/telegram-alerts.ts` 队列与 `/api/channels/telegram/schedule-alerts`、`/api/channels/telegram/ack-schedule-alert` 接口向桌面端 Telegram 适配器投递定向告警，并在告警消息下方附带快捷操作按钮（立即执行、查看详情、暂停/恢复、用 Bot 修改）。
2. **Telegram Bot 统一菜单（`/tasks`）与对话操控修改**
   - 在 Bot 命令菜单（`setMyCommands`）新增 `/tasks`，展示全部定时任务（区分 `[脚本]` / `[AI]` 与运行状态），支持分页选择查看任意任务的最新运行结果（退出码、耗时、变更状态、stdout/stderr 摘要）及最近历史记录。
   - 支持直接通过内联按钮执行「立即执行」「暂停/恢复」「查看历史」，以及点击「用 Bot 修改」自动将当前聊天切换到任务所属项目并引导用户以自然语言描述修改需求，由 Bot 调用 `update_scheduled_task` MCP 工具并下发移动端人工审批确认按钮。
