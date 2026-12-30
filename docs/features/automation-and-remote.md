# 定时自动化、Telegram 远程协作与快捷指令面板

> 返回 [功能总览](README.md) · [中文首页](../../README.md)

当部分工程巡检需要定期自动执行，或者你离开电脑后仍需关注长任务进度并审批关键操作时，**atelier.** 提供本地双执行器定时调度、Telegram 双向远程通道与全局模糊快捷指令面板，把高频重复操作压到最少步骤。

## 双执行器定时自动化任务

![定时自动化任务面板：同时管理 AI Agent 巡检与本地脚本任务](../assets/showcase/automation-schedules.jpg)

基于 `croner` 与单定时器的漂移补偿调度循环（`server/modules/schedules/`），支持在本地可靠运行两类自动化任务：

- **AI Agent 任务（`executorKind: 'agent'`）**：按计划向指定会话或新建独立会话派发提示词，支持配置目标模式（`session` / `new_once` / `new`）、模型、推理深度与执行权限档位。
- **本地脚本任务（`executorKind: 'script'`）**：零 AI 成本直接运行本机 Shell 命令（并发上限 4，默认超时 60s、支持 5s–30m，最大捕获 64 KiB 输出并 200ms 流式刷新）。
- **灵活触发节奏与容错策略**：
  - 6 种触发模式：`manual`（手动）、`once`（单次）、`interval`（60 秒至 1 年间隔）、`daily`（每日/每 N 日 `HH:mm`）、`weekly`（指定星期 `HH:mm`）、`cron`（标准 Cron 表达式），并支持单任务独立 Bearer Token 远程 Webhook 触发（`POST /api/triggers/schedules/:idOrSlug`）。
  - 完整的防抖与告警策略：错过触发策略（`misfirePolicy`: `run_once` / `skip`）、重叠策略（`overlapPolicy`: `skip` / `queue`）、通知策略（`notifyPolicy`: `always` / `on_error` / `on_attention` / `on_change` / `never`）。
- **输出哈希变更检测与任务级联**：自动计算脚本输出哈希（`outputHash` / `outputChanged`），仅在结果发生变化或报错时推送提醒，并可按 `on_error` / `on_change` / `on_attention` / `always` 条件自动触发下游回调任务（`callbackTaskId`）。

## Telegram 远程协作通道

基于 `grammy/web` 构建持久化轮询与消息收发队列（`desktop/channels/telegram/`、`server/modules/channels/telegram/`），让你在手机端即可安全掌控本机工作台：

- **私聊配对与多项目管理**：仅接受已配对私聊，支持 `/menu`、`/status`、`/stop` 等 Bot 指令以及内联键盘切换项目、查看任务与新建会话。
- **移动端实时审批卡片**：当本机受控运行触发文件写入或命令审批时，Telegram 会收到带内联按钮（允许 / 拒绝）的远程审批卡片，点选后即时回传本机执行。
- **多模态输入与定时告警**：支持发送语音消息自动转写（STT，上限 6 MB）、图片与文档直接作为会话附件上传（上限 5 MB），并可接收定时任务的失败或变更推送（`notifyTelegram`）。

## 快捷指令面板（Quick Actions）与全局快捷键

![Ctrl+Shift+K 快捷指令面板：按全部/Git/面板/自动化分类模糊搜索并一键执行](../assets/showcase/quick-actions-palette.jpg)

在工作台任意位置按下 **`Ctrl+Shift+K`**（macOS `Cmd+Shift+K`，或单键导航 `Q`）唤起 **快捷指令面板**，支持按「全部 / Git / 面板 / 自动化」分组模糊检索，通过方向键 + `Tab` 切组 + `Enter` 直接触发 Git 拉取/推送/AI 提交、打开面板或立即运行自动化脚本。

### 默认全局快捷键一览

| 快捷键（macOS 换 `Cmd`） | 功能 |
| :--- | :--- |
| `Ctrl+Shift+K` | 打开快捷指令面板（Quick Actions） |
| `Ctrl+;` | 搜索并快速切换会话 |
| `Ctrl+Shift+;` | 打开快捷导航（单键 `H`/`L` 开关左右栏，`G`/`T`/`B` 切 Git/终端/浏览器，`I` 聚焦输入，`1`/`2` 切对话/工单，`Z` 全屏，`X` 关闭面板） |
| `Alt+Shift+G` | Activity Rail 快捷跳转 |
| `Ctrl+Shift+1` / `Ctrl+Shift+2` | 切换 对话工作区 / 项目工单看板 |
| `Ctrl+Shift+\` / `Alt+Shift+W` | 切换当前面板全屏 / 关闭当前面板 |

> 所有全局与编辑器快捷键均可在 **工作台设置 → 快捷操作** 自定义或停用。

## 相关架构与决策文档

- [工作台快捷键体系决策](../decisions/2026-11-26-workbench-shortcuts.md) · [Vim Leader 与 KeyTips 设计](../vim-leader-keytips-design.md)
- [动作扩展开发说明](../action-development.md) · [本地发行与数据目录说明](../local-release.md)
