# 执行模式与审批管线统一方案：单一原生内核 + `canUseTool` 审批收口

> 状态：待实施（已完成独立架构审核与影响范围盘点，建议在新任务会话按 Phase 0 → Phase 3 分阶段推进）  
> 日期：2026-12-06  
> 基线分支与提交：`fix/session-run-pipeline-audit`（`5ea5741`）  
> 关联决策：[桌面本机执行](2026-11-22-native-harness.md)、[本机 Skill 继承](2026-11-25-skill-inheritance.md)、[内置 RTK Hook](2026-11-26-builtin-rtk-hook.md)、[原生权限回退](2026-11-30-native-permission-fallback.md)、[跨平台 macOS/Windows 支持](2026-12-04-cross-platform-macos-windows.md)、[项目规则上下文加载](2026-12-04-project-rules-context-loading.md)

## 一、背景与现状问题

### 1. 当前双轨架构的痛点

Atelier 当前同时维护着两条平行的任务执行链路：`native-v1`（本机信任模式）与 `project-v1`（项目受控审批模式）。早期分叉是为了在不信任执行环境下通过自建 MCP 工具做路径守卫、diff 预览、基线校验与异步审批，但演进至今带来了显著的维护负担与体验割裂：

1. **平行工具链双倍维护**：同一套文件与命令能力同时存在两套实现——原生 SDK 工具（`Read`/`Glob`/`Grep`/`Edit`/`Write`/`Bash`）与工作台内置 MCP 工具（`mcp__atelier__list_files`、`search_files`、`write_file`、`edit_file`、`delete_file`、`run_command`），对应两套系统提示词（`preset: 'claude_code'` vs `buildControlledSystemPrompt`）、两套工具输出记录与两套中断收尾路径。
2. **`if (native)` 分支广泛散落**：全仓涉及 `native-v1` / `project-v1` / `executionPreference` 的文件超过 65 个，涉及 6 个基础 MCP 工具名的文件共 23 个，任何新能力（如规则加载、`/plan` 审批、RTK 压缩、子代理插入）都容易遗漏其中一侧。
3. **跨平台命令沙盒维护成本高**：`project-v1` 的 `run_command` 依赖 Linux `bwrap --unshare-all --cap-drop ALL` 无网隔离沙盒，在 macOS/Windows 上维护等价 OS 沙盒（Seatbelt / Windows 降级）复杂度极高，而本地开发者桌面工作台的实际安全预期更贴近官方 Claude Code / Cursor 的“原生 Shell + 审批卡 + Git Worktree 隔离”。
4. **SDK 权限链路存在短路隐患**：
   - `native-v1` 把原生工具放进了裸 `allowedTools`，触发锁定版本 SDK 的 `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` 告警；
   - `server/modules/runs/tools/hooks.ts` 的 `PreToolUse` 末尾无条件返回 `permissionDecision: 'allow'`，会直接跳过 `canUseTool`，导致审批机制无法统一承接原生工具。

### 2. 已排除的激进方案与保留边界

经独立审核确认，**不能直接放开 `settingSources: ['project', 'local']` 或 `['user']`**，原因如下：

- 项目级 `.claude/settings.json` / `settings.local.json` 仍包含可执行任意命令的 `hooks`、先于 `canUseTool` 短路放行的 `permissions.allow`，以及可覆盖 `ANTHROPIC_BASE_URL` 多模型桥接路由的 `env`；
- 隐式发现 `.claude/skills/` 与 `.claude/agents/` 会绕过工作台 Skill 继承边界（`2026-11-25-skill-inheritance.md`）与 `SubagentRun` 权限收窄/停止信号管辖；
- 仓内刚落地并经真实 SDK E2E 验证的 `server/infra/agent/project-rules.ts` 已完整实现 `CLAUDE.md`、`AGENTS.md`、`.claude/rules/**/*.md`（全局常驻 + `paths:` 动态按需加载 + 子目录 `CLAUDE.md` + 子代理 `SubagentStart` 注入与按 `actorId` 独立去重），放开 `settingSources` 反而会造成重复注入。

---

## 二、目标架构：单一原生内核 + 两层清晰职责

放弃底层 `native-v1` / `project-v1` 双轨执行器，统一为**单一官方原生执行内核（`preset: 'claude_code'` + 原生 `Read`/`Glob`/`Grep`/`Edit`/`Write`/`Bash`/`Agent`）**，通过清晰的正交权限档位驱动，将**硬安全守卫（`PreToolUse`）**与**人类审批（`canUseTool`）**彻底解耦。

### 1. 四档统一权限模型

| 权限档位                                 | 适用场景                                        | 工具与 `PreToolUse`（硬安全守卫）                                                                                                                                             | `canUseTool`（唯一审批入口）                                                                                                     |
| ---------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **`readonly`（只读）**                   | 代码阅读、调研、排查                            | 仅开放 `Read`/`Glob`/`Grep` + 只读 MCP；校验路径不越出工作区、拒绝软链与敏感文件                                                                                              | 读工具直接 `allow`                                                                                                               |
| **`approval`（逐次审批）**               | 替代原 `project-v1` 受控编辑、Telegram 远程审批 | 开放原生 `Read`/`Glob`/`Grep`/`Edit`/`Write`/`Bash` + 轻量 `delete_file` + 受控 `web_fetch`；`PreToolUse` 仅做路径校验与 `ToolCall` 入库，**对写/命令返回 `{}` 绝不短路放行** | 读工具自动 `allow`；`Edit`/`Write`/`Bash` 统一调用 `PermissionService.request()` 弹审批卡（含 diff 预览、120s 有效期与基线复核） |
| **`auto_edits`（改代码自动，命令审批）** | 对齐官方 `acceptEdits`，日常高频开发            | 同上，写操作仍走路径边界校验与同项目串行保护                                                                                                                                  | `Edit`/`Write` 自动 `allow`；仅 `Bash` 弹审批卡                                                                                  |
| **`trusted`（本机信任）**                | 替代原 `native-v1`，完全放手                    | 开放全原生工具，允许宿主路径，启用内置 RTK 命令压缩                                                                                                                           | 全部自动 `allow`                                                                                                                 |

### 2. 工具层取舍明细

- **下线 5 个与原生重复的基础 MCP 工具**（`server/modules/runs/mcp-tools/builtin-tools.ts`）：
  - `list_files`、`search_files` → 统一用原生 `Glob` / `Grep`
  - `write_file`、`edit_file` → 统一用原生 `Write` / `Edit`
  - `run_command` → 统一用原生 `Bash`（注：若后续需保留高敏仓库无网沙盒，可将 `run_command` 降级为独立可选的“命令沙盒开关”，与审批档位正交）
- **保留 2 个原生无完美等价的最小边界工具**：
  - `mcp__atelier__delete_file`：SDK 无独立 `Delete` 工具，保留它可维持“删除前全文 diff 预览 + 基线校验”，并确保只有 `write` 而无 `command` 能力的受限智能体仍可安全删除文件。
  - `mcp__atelier__web_fetch`（非信任档位）：维持私网/回环地址 SSRF 防护。
- **保留全部工作台独占 MCP 工具**：
  - `publish_artifact`、`read_tool_output`、`request_clarification`、`update_plan`、`web_search`、`weather_lookup`，以及 `browser-tools`、`schedule-tools`、`extension-tools`、`workbench-action-tools`、`workspace-free-tools`。

### 3. 上下文加载与并发规则

- **上下文面维持 `settingSources: []` + `project-rules.ts`**：后续如需支持项目级 `.claude/agents/*.md` 或 `.claude/skills/`，延续“安全扫描解析 + 权限交集校验 + 显式传入 `options.agents`/`options.plugins`”路径。
- **同目录并发规则统一**：`server/modules/runs/execution-slots.ts` 改为按**是否具备写权限（`approval` / `auto_edits` / `trusted`）**做同目录互斥，只读会话允许无限并行；多任务并行改代码统一使用工作台已有的 Git Worktree 隔离。

---

## 三、已识别的关键技术风险与硬约束清单

实施过程中必须逐项闭环以下 7 个已验证风险，不得跳过：

1. **`PreToolUse` 短路与 RTK 联动**：
   - 必须清空裸 `allowedTools`（消除 `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED`）；
   - `PreToolUse` 对需审批的原生工具必须返回 `{}` 或 `'ask'`，仅对已校验放行的只读/内部工具返回 `'allow'`；
   - 内置 RTK CLI 插件（`2026-11-26-builtin-rtk-hook.md`）依赖 `PreToolUse` 返回 `allow` 才改写，必须限定仅在 `trusted` 档位启用，防止审批卡展示原命令而实际执行包装命令。
2. **`ToolCall` 入库与 Telegram 审批时序**：
   - `PermissionService.request()` 强依赖 `tools` 表中已存在 `operation.toolCallId` 对应的记录（用于关联 `subagentId` 与 Telegram 移动端审批卡）；
   - 必须验证并保证 `PreToolUse` 严格先于 `canUseTool` 执行且落库 `ToolCall`，两端使用同一 `appToolId(toolUseID, agentID)`。
3. **非信任模式路径越界与敏感文件拦截**：
   - 原生 `Read`/`Glob`/`Grep`/`Edit`/`Write` 不经过 `resolveProjectPath()`；在 `readonly`/`approval`/`auto_edits` 档位必须在 `PreToolUse` 统一对 `file_path`/`path`/`notebook_path` 执行根目录逃逸、符号链接与敏感文件黑名单拦截。
4. **写文件 TOCTOU 与并发覆盖缓解**：
   - `canUseTool` 返回 `allow` 到 SDK 实际写盘之间无法包裹 `ProjectWrites.run()` 锁；`Edit` 具备 `old_string` 匹配自检，`Write` 需在 `PermissionService.decide()` 放行前复核文件 mtime/hash 基线并在同项目写路径串行排队。
5. **Windows 跨平台原生 `Bash` 环境**：
   - 原受控分支仅传 `{ HOME: sdkDirectory }`，无法在 Windows 启动原生 `Bash`；统一后需通过 `hostEnvironment` 透传 `SystemRoot`/`COMSPEC`/`USERPROFILE`/`CLAUDE_CODE_GIT_BASH_PATH` 等必要宿主变量，并在文档/UI 明确“审批档位为宿主 Shell 人工确认”。
6. **受限智能体（Bound Agent）能力边界**：
   - `server/infra/agent/scope.ts` 中仅有 `command` 而无 `write` 能力的智能体开放原生 `Bash` 会绕过写限制，需在能力校验层明确提示或约束。
7. **历史数据库、Skill 工具绑定与 UI 轨迹向后兼容**：
   - **数据库宽容解码**：`server/db/mappers/session-records.ts`、`message_queue`、`schedules`（迁移 `0014`）、`channel_sessions.execution_mode`（迁移 `0018`）中已持久化的 `'native-v1' | 'project-v1'` 与旧模式值必须保留读时归一化，不可直接删除枚举导致老库报错。
   - **Skill 工具绑定迁移**：`shared/extensions/extensions.ts`、`server/infra/skills/tool-bindings.ts`、`frontend/src/features/extensions/tool-bindings/model.ts` 中已存库的 `'list_files' | 'search_files'` 绑定须平滑映射到 `'Glob' | 'Grep'`。
   - **历史工具轨迹只读渲染**：前端 `stage.ts`、`detail-format.ts`、`ordered-model.ts` 及后端 `artifacts.ts`、`output-context.ts`、`project-rules.ts` 须保留对历史 `mcp__atelier__write_file` / `edit_file` / `run_command` 记录的只读展示与日志检索。
   - **无人值守定时任务防卡死**：`schedules` 触发的后台运行不得落入需要人工点击的 `approval` 阻塞等待。

---

## 四、真实影响范围总览

- **P0 核心主链路（~9 文件）**：`server/infra/agent/agent.ts`、`native-harness.ts`、`permissions.ts`、`server/modules/runs/sdk/tool-options.ts`、`runtime-adapter.ts`、`tools/hooks.ts`、`run-environment.ts`、`run-execution-scope.ts`、`mcp-tools/builtin-tools.ts`。
- **P1 契约、准入、多端与兼容（~20 文件）**：`execution-policy.ts`、`execution-slots.ts`、`create-run.ts`、`prepare-run-scope.ts`、`message-input.ts`、`controls.ts`、`plan/input.ts` & `proposal-sdk.ts`、`side-chat/policy.ts`、`mcp-tools/schedule-tools.ts`、`sdk-resume.ts`、`session-checkpoint.ts`、`channels/session-routing.ts` & `mobile-approvals.ts`、`schedules/service.ts` & `agent-dispatcher.ts`、`sessions/lifecycle.ts`、`git/development-worktrees.ts`、`skills/tool-bindings.ts`、`db/mappers/session-records.ts`、`shared/types.ts`、`shared/schedules.ts`、`shared/channels/channels.ts`、`shared/extensions/extensions.ts`。
- **P2 前端展示与测试套件（~35+ 文件）**：前端 `drafts.ts`、`session/chat.tsx`、`use-start-draft-session.ts`、`run/mode.ts`、`utils/run-mode.ts`、`inspector/run-trace.tsx`、`schedules/form*.tsx`、`tool-bindings/model.ts`；后端约 25 个 `tests/*.test.ts` 与前端约 8 个测试文件。

---

## 五、分阶段实施与验收计划

### Phase 0 · SDK 0.3.332 行为探针（零生产改动）

- 新增独立探针测试（复用回环 `/v1/messages` 夹具），实测验证：
  1. 移除裸 `allowedTools` 且 `PreToolUse` 返回 `{}` 时，严格按 `PreToolUse → canUseTool → 工具执行 → PostToolUse` 顺序触发，且 `toolUseID`/`agentID` 一致；
  2. `canUseTool` 挂起等待 `PermissionService`（批准、拒绝、120s 超时、用户停止、子代理中止）无孤儿进程与悬挂工具；
  3. 审批档位下内置 RTK 插件不会在审批前改写或放行命令。
- **验收标准**：探针用例全绿，确认无 SDK 版本行为阻塞后再进入 Phase 1。

### Phase 1 · 只读工具层收口（最低风险）

- 受控模式切换为原生 `Read`/`Glob`/`Grep`，在 `PreToolUse` 补齐 `resolveProjectPath` 路径与敏感文件守卫；
- 下线 `mcp__atelier__list_files`、`mcp__atelier__search_files`，在 `tool-bindings.ts` 保留历史绑定向 `Glob`/`Grep` 的兼容映射；
- 保留 `mcp__atelier__web_fetch` 维持 SSRF 防护。

### Phase 2 · 写与命令审批收口到 `canUseTool`

- 将 `Edit`/`Write`/`Bash` 接入 `canUseTool` + `PermissionService`（支持桌面/Web/Telegram 审批卡、diff 预览与放行前基线复核）；
- 保留轻量 `mcp__atelier__delete_file`；
- 下线 `mcp__atelier__write_file`、`edit_file`、`run_command` 及 `buildControlledSystemPrompt`，统一使用 `preset: 'claude_code'`；
- 迁移相关核心审批与 Telegram 移动端审批测试。

### Phase 3 · 权限档位契约、UI 与历史兼容收口

- 前后端将 `executor` + `mode` + `approvalMode` 收口为 4 档清晰权限模型（`readonly` / `approval` / `auto_edits` / `trusted`）；
- 更新 `execution-slots.ts`（按写模式互斥）、定时任务表单与前端模式选择器；
- 验证老库反序列化兼容、历史轨迹只读展示、`npm run check` 与全量核心测试通过。
