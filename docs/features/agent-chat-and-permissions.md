# 对话、权限四档模型、子智能体与交付物

> 返回 [功能总览](README.md) · [中文首页](../../README.md)

**atelier.** 的对话工作区围绕「过程透明、权限可控、长会话不失控」设计：所有工具调用、文件差异、子智能体并行状态与 Token 成本均可实时核对，并支持在不中断当前任务的前提下按需调整执行边界。

![核心对话与四档运行模式选择器](../assets/showcase/agent-chat-permissions.jpg)

## 四档权限模型与运行中热切换

权限模型由 `shared/run/permission-tier.ts` 统一定义，并在输入框底部随时可见、随会话持久化：

| 规范档位（`permissionTiers`） | 界面名称（中文 / English） | 文件读取与搜索 | 文件写入与编辑 | Shell 命令 | 运行中热切换 | 典型适用场景 |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `readonly` | **只读** / Read only | 自动（项目内） | 禁止 | 禁止 | 下一轮生效 | 代码阅读、架构审计、方案讨论（顾问模式自动锁定） |
| `approval` | **受控修改** / Controlled edits | 自动（项目内） | 逐次审批 | 逐次审批 | **支持实时切换** | 谨慎改动关键逻辑、受控排错 |
| `auto_edits` | **自动改代码** / Auto-approve edits | 自动（项目内） | 项目内自动放行 | 逐次审批 | **支持实时切换** | 高频迭代写代码，同时守住 Bash 与删除操作边界 |
| `trusted` | **本机信任** / Trust this device | 当前用户 OS 权限 | 当前用户 OS 权限 | 当前用户 OS 权限 | 下一轮生效 | 深度本机开发、运行完整工具链与原生 Skill 命令 |

> 界面另保留 `全工具自动化`（`automatic`，兼容映射至 `auto_edits` 档位并支持配置 `maxSearchChargeFen` 联网搜索预算上限）。通过 `changeRunPermissionMode`（`server/modules/runs/permissions/mode.ts`）在运行中切换受控档位时，服务端会在单一事务中同步更新当前运行状态、待执行消息队列并写入 `run.permission_mode_changed` 审计事件。

## 长会话控制与典型流程

1. **先规划后实施（`/plan`）**：在输入框键入 `/plan [目标]` 进入版本化规划模式，支持 `approve`、`revise`、`dismiss`、`cancel` 多轮评审；确认方案后再切回编辑模式执行。
2. **上下文治理（`/compact`）**：在长任务中通过 `/compact [聚焦主题]` 压缩历史上下文并保留关键结论，配合顶部上下文用量浮层实时查看 Token 占比与模型窗口余量。
3. **不丢上下文的探索**：支持 **消息分支（Fork）**、**会话回退（Rewind）**、**侧聊（Side Chat）** 与 **无项目独立会话**（区分 `text_only` 与 `cross_project_readonly` 工具策略）。
4. **运行中排队与插话**：任务执行期间按 `Enter` 可排队追加下一条指令；当需要立即纠偏时，使用 `Ctrl+Enter` 或 `Alt+Enter` 直接向正在运行的任务插话（IME 组合输入受保护，不会误触提交）。

## 子智能体、GenUI 与交付物

- **子智能体（Subagents）**：支持 `explore` 与 `worker` 两类子智能体，状态（`running` / `completed` / `failed` / `stopped` / `interrupted`）持久化记录；为保持主对话界面整洁与权限隔离，子智能体默认不挂载外部插件 MCP 工具，并禁止直接调用 `mcp__atelier__render_ui`。
- **结构化生成式界面（GenUI）**：通过 `mcp__atelier__render_ui` 支持三种渲染模式——完整声明式 `spec`、固定契约预设模板（`option_comparison` 方案对比、`risk_checklist` 风险核对单、`git_diff_review` 差异评审）与 RFC 6902 JSON Patch 增量更新；内置 **24 个受控组件**（6 布局、10 展示、1 图表、7 表单）与 **6 类受限动作**（`send_reply`、`copy_text`、`open_url`、`open_file`、`open_panel`、`create_ticket_draft`）。
- **模型、推理深度与多模态附件**：底部模型选择器支持按会话切换模型、调节推理深度（Reasoning Effort）与手动输入模型 ID；支持代码/文本、PDF、DOCX、XLSX、图片及音视频附件预览、语音转写（STT）以及显式交付物不可变快照。

## 关键快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `Enter` | 发送消息（带 50ms IME 组合结束防误触保护） |
| `Ctrl+Enter` / `Alt+Enter` | 运行中快速插话（当存在活跃运行任务时） |
| `Ctrl+;`（macOS `Cmd+;`） | 搜索并快速切换会话 |
| `Escape` | 取消输入框聚焦或关闭当前弹层 |

## 相关架构与决策文档

- [统一执行与四档权限决策](../decisions/2026-12-06-unified-native-execution-and-approval.md) · [运行期权限模式热切换](../decisions/2026-12-15-run-level-permission-mode-switch.md)
- [实时规划评审（Live Plan Review）](../decisions/2026-11-30-live-plan-review.md) · [上下文压缩与工具预算](../decisions/2026-12-05-context-compaction-and-tool-budget.md)
- [会话回退（Rewind）](../decisions/2026-11-21-conversation-rewind.md) · [动态子智能体注册表设计](../dynamic-subagent-registry-design.md)
- [生成式 UI 最佳实践](../generative-ui-best-practices.md) · [模型选择器与推理深度](../decisions/2026-11-20-session-model-picker.md)
