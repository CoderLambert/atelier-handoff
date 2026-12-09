# 执行模式与审批管线统一方案：单一原生内核 + `canUseTool` 审批收口

> 状态：**已实施完成（Phase 0 → Phase 3 全部落地并通过审核与回归验证）**  
> 日期：2026-12-06  
> 实施分支与提交范围：`fix/session-run-pipeline-audit`（基线 `4878cd00` → `1b1673af`，含 Phase 0–3、RTK 移除、同目录并发对齐及独立审核修复提交）  
> 锁定 SDK 版本：`@anthropic-ai/claude-agent-sdk` `0.3.332`  
> 关联决策：[桌面本机执行](2026-11-22-native-harness.md)、[本机 Skill 继承](2026-11-25-skill-inheritance.md)、[内置 RTK Hook（已废弃移除）](2026-11-26-builtin-rtk-hook.md)、[原生权限回退](2026-11-30-native-permission-fallback.md)、[跨平台 macOS/Windows 支持](2026-12-04-cross-platform-macos-windows.md)、[项目规则上下文加载](2026-12-04-project-rules-context-loading.md)

## 一、背景与现状问题

### 1. 原双轨架构的痛点

Atelier 此前同时维护着两条平行的任务执行链路：`native-v1`（本机信任模式）与 `project-v1`（项目受控审批模式）。早期分叉是为了在不信任执行环境下通过自建 MCP 工具做路径守卫、diff 预览、基线校验与异步审批，但演进至今带来了显著的维护负担与体验割裂：

1. **平行工具链双倍维护**：同一套文件与命令能力同时存在两套实现——原生 SDK 工具（`Read`/`Glob`/`Grep`/`Edit`/`Write`/`Bash`）与工作台内置 MCP 工具（`mcp__atelier__list_files`、`search_files`、`write_file`、`edit_file`、`delete_file`、`run_command`），对应两套系统提示词（`preset: 'claude_code'` vs `buildControlledSystemPrompt`）、两套工具输出记录与两套中断收尾路径。
2. **`if (native)` 分支广泛散落**：全仓涉及 `native-v1` / `project-v1` / `executionPreference` 的文件超过 65 个，任何新能力（如规则加载、`/plan` 审批、子代理插入）都容易遗漏其中一侧。
3. **跨平台命令沙盒维护成本高**：`project-v1` 的 `run_command` 依赖 Linux `bwrap --unshare-all --cap-drop ALL` 无网隔离沙盒，在 macOS/Windows 上维护等价 OS 沙盒复杂度极高；本地开发者桌面工作台的实际安全预期更贴近官方 Claude Code / Cursor 的“原生 Shell + 审批卡 + Git Worktree 隔离”。
4. **SDK 权限链路存在短路隐患**：
   - 原 `native-v1` 把原生工具放进了裸 `allowedTools`，触发锁定版本 SDK 的 `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` 告警；
   - `server/modules/runs/tools/hooks.ts` 的 `PreToolUse` 末尾无条件返回 `permissionDecision: 'allow'`，会直接跳过 `canUseTool`，导致审批机制无法统一承接原生工具。

### 2. 已排除的激进方案与保留边界

经独立审核确认，**保持 `settingSources: []` 与 `server/infra/agent/project-rules.ts` 边界，不放开 `settingSources: ['project', 'local']` 或 `['user']`**，原因如下：

- 项目级 `.claude/settings.json` / `settings.local.json` 包含可执行任意命令的 `hooks`、先于 `canUseTool` 短路放行的 `permissions.allow`，以及可覆盖 `ANTHROPIC_BASE_URL` 多模型桥接路由的 `env`；
- 隐式发现 `.claude/skills/` 与 `.claude/agents/` 会绕过工作台 Skill 继承边界与 `SubagentRun` 权限收窄/停止信号管辖；
- 仓内 `server/infra/agent/project-rules.ts` 已完整实现 `CLAUDE.md`、`AGENTS.md`、`.claude/rules/**/*.md`（全局常驻 + `paths:` 动态按需加载 + 子目录 `CLAUDE.md` + 子代理 `SubagentStart` 注入与按 `actorId` 独立去重）。

### 3. 实施期新增架构决策：彻底移除内置 RTK 插件

在推进 Phase 2 前，经团队评审决定**彻底删除内置 RTK 插件、打包逻辑、设置 UI 及 `ToolCall.rtk` 轨迹字段**（而非仅限定在 `trusted` 档位启用），原因如下：

- RTK 在 `PreToolUse` 通过返回 `allow` + 改写命令实现透明包装，与 `canUseTool` 统一审批路径存在语义冲突（审批卡展示原命令而实际执行改写命令的风险），且在跨平台打包、二进制分发、设置项同步与测试维护上带来不成比例的复杂度；
- 如有压缩输出需求，后续可通过项目级 Hook / 外部工具按需挂载，不再侵入工作台核心执行与审批内核；
- 因 `server/db/mappers/session-records.ts` 顶层使用 `z.looseObject`，历史 SQLite 记录中已落库的 `ToolCall.rtk` 字段无需迁移即可安全忽略解码。

---

## 二、目标与最终落地架构

放弃底层双轨工具实现，统一为**单一官方原生执行内核（`preset: 'claude_code'` + 原生 `Read`/`Glob`/`Grep`/`Edit`/`Write`/`Bash`/`Agent`）**，通过清晰的正交权限档位驱动，将**硬安全守卫（`PreToolUse`）**与**人类审批（`canUseTool` + `PermissionService`）**彻底解耦。

### 1. 四档统一权限模型（`shared/run/permission-tier.ts`）

| 权限档位 (`PermissionTier`)              | 底层兼容映射 (`mode` / `executor` / `approvalMode`) | 工具与 `PreToolUse`（硬安全守卫）                                                                                                                        | `canUseTool`（唯一审批入口）                                                                                                         |
| ---------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **`readonly`（只读）**                   | `readonly` / `project-v1` / `undefined`             | 仅开放 `Read`/`Glob`/`Grep` + 只读 MCP；`PreToolUse` 校验路径不越出工作区、拒绝软链/硬链、敏感路径与 `[...]`/`{a,b}` glob 绕过                           | 读工具直接放行                                                                                                                       |
| **`approval`（逐次审批）**               | `edit` / `project-v1` / `undefined`                 | 开放原生 `Read`/`Glob`/`Grep`/`Edit`/`Write`/`Bash`/`TaskStop` + `delete_file` + 受控 `web_fetch`；`PreToolUse` 校验输入与落库 `ToolCall` 后返回 `'ask'` | 读工具自动放行；`Write`/`Edit`/`Bash`/`delete_file` 统一经 `PermissionService.request()` 弹审批卡（diff 预览 + 120s TTL + 基线复核） |
| **`auto_edits`（自动改代码，命令审批）** | `edit` / `project-v1` / `'auto_edits'`              | 同 `approval`，写操作仍走路径边界校验、`ToolCall` 落库与放行前后 `verifyDispatch()`                                                                      | `Write`/`Edit` 自动 `allow`（记录 `decisionSource: 'automatic'` 并复核基线）；`Bash`/`delete_file`/外部高危 MCP 弹审批卡             |
| **`trusted`（本机信任）**                | `edit` / `native-v1` / `undefined`                  | 开放全原生工具，允许宿主路径，无 `PreToolUse` 路径受限拦截                                                                                               | 全部自动 `allow`                                                                                                                     |

> **兼容保留**：`approvalMode: 'automatic'`（全工具自动审批）保留在后端契约、SQLite 解码、无人值守定时任务（`schedules`）与历史轨迹只读展示中，确保无人值守定时任务不会因人工审批卡死，且老库记录 100% 兼容。

### 2. 工具层取舍最终状态

- **已下线的 5 个重复基础 MCP 工具**（`server/modules/runs/mcp-tools/builtin-tools.ts`）：
  - `list_files`、`search_files` → 统一用原生 `Glob` / `Grep`（`skill_tool_bindings` 通过 `resolveBuiltinSkillTool` 自动兼容历史绑定）。
  - `write_file`、`edit_file` → 统一用原生 `Write` / `Edit`。
  - `run_command` → 统一用原生 `Bash`（所有项目运行统一启用 `NativeBashTasks`、`sdkTemp` 与 `hostEnvironment(process.env)`）。
- **保留的 2 个最小边界 MCP 工具**：
  - `mcp__atelier__delete_file`：保留删除前全文 diff 预览与基线校验，同时作为实时 `/plan` 批准后 `atelier_edit` 动态服务中的唯一文件删除工具。
  - `mcp__atelier__web_fetch`（非信任档位）：维持私网/回环地址 SSRF 防护（禁用原生 `WebFetch`）。
- **保留全部工作台独占 MCP 工具**：
  - `publish_artifact`、`read_tool_output`、`request_clarification`、`update_plan`、`web_search`、`weather_lookup`，以及 `browser-tools`、`schedule-tools`、`extension-tools`、`workbench-action-tools`、`workspace-free-tools`。

### 3. 并发与进程生命周期规则

- **同目录并发规则（`server/modules/runs/execution-slots.ts`）**：对齐官方 Claude Code CLI 策略——**允许同项目目录下多个独立会话并行运行**（不因另一会话在执行而阻塞当前会话），仅保留单会话内并发互斥（`run.sessionId === sessionId`）、嵌套父子重叠目录保护、未转正侧聊保护及全局并发上限（`active.length >= 3`）；写操作冲突通过 `Edit` 精确匹配与 `PermissionService` 文件基线复核防护，需要独立分支隔离时可按需开启 Git Worktree。
- **进程树清理（`server/infra/agent/agent.ts` + `server/modules/runs/run-process-owner.ts`）**：通过 `trackProcessTree = native || (!workspaceFree && !proposal && run.mode === 'edit' && allowed('command'))`，为具备 `Bash` 能力的受控运行同样启用 `createHarnessProcess` 进程组/子进程树清理，防止用户停止或超时遗留孤儿 `Bash` 子进程。
- **子代理工具边界与独立中止（`server/modules/runs/sdk/tool-options.ts` + `controlled-approval.ts`）**：`atelier-explore` 仅开放只读工具（`Read`/`Glob`/`Grep` + 只读 MCP），禁止 `Write`/`Edit`/`Bash`；受控 `edit` 模式下的 `atelier-worker` 开放原生 `Write`/`Edit`/`Bash`/`TaskStop` + `mcp__atelier__delete_file`，其审批单携带对应 `subagentId`，并串联 `options.signal`、`runSignal` 与 `branchSignal` 支持单分支精准中止。
- **跨平台宿主 `Bash` 语义与 `commands.ts` 保留边界**：所有项目运行统一使用白名单 `hostEnvironment(process.env)` + `CLAUDE_CONFIG_DIR: sdkDirectory`（维持 `settingSources: []`），解除 Windows/macOS 原生 `Bash` 启动阻塞；受控 `approval`/`auto_edits` 下的 `Bash` 语义明确为“宿主 Shell + 人工审批卡 + 进程树回收”。原 `server/infra/tools/commands.ts`（`bwrap` 隔离沙盒）不再供 `mcp__atelier__run_command` 使用，**仅保留服务于 `server/modules/runs/mcp-tools/extension-tools.ts` 的 `run_skill_script`（Skill 包脚本执行）**，后续勿误作死代码删除。
- **受限智能体（Bound Agent）边界**：只读智能体在 `create-run.ts`、`execution-policy.ts`、`sessions/lifecycle.ts` 与前端 `composer/policy.ts` / `mode-selector.tsx` 各层均禁止切换至 `edit` / `auto_edits` / `automatic` / `trusted`。

---

## 三、SDK `0.3.332` 实测关键结论（Phase 0 探针证据）

以下行为已在 `tests/unified-approval-sdk-probe.test.ts` 中通过真实 SDK `0.3.332` + 回环 `/v1/messages` 网关实测锁定：

1. **清空裸 `allowedTools`（`allowedTools: []`）** 可彻底消除 `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` 告警。
2. **`PreToolUse` 必须对受控 `Write`/`Edit`/`Bash` 返回 `permissionDecision: 'ask'`**（而非 `{}`）：在 `permissionMode: 'default'` 下，返回 `{}` 会让 SDK 自动放行工作区只读工具以及 SDK 自判为只读的 `Bash` 命令（如 `git status`、`env`）而跳过 `canUseTool`；返回 `'ask'` 可 100% 强制所有受控写操作与全部 `Bash` 命令进入 `canUseTool`。
3. **严格时序与 ID 一致性**：`PreToolUse` 严格先于 `canUseTool` 触发，且 `event.tool_use_id === options.toolUseID`、`event.agent_id === options.agentID`，确保 `PreToolUse` 通过 `appToolId(id, agentId)` 落库的 `ToolCall` 记录在 `PermissionService.request()` 调用前必定存在。
4. **子代理精准中止**：`sdk.stopTask(taskId)` 会立即触发该子代理挂起中的 `canUseTool` 回调内的 `options.signal`，联动取消对应待审批项而不影响其他并发分支。
5. **SDK 原生写前提约束**：SDK `0.3.332` 要求在 `Write`/`Edit` 覆写已有文件前先执行 `Read`，否则 SDK 会在进入 `canUseTool` 前直接拒绝对话。

---

## 四、已实施提交记录与改动明细

所有实现均在分支 `fix/session-run-pipeline-audit` 上以原子提交落地（净改动 93 个文件，+3,581 / -4,370 行，净精简 **789 行**）：

| 阶段               | 提交哈希                | 核心内容                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 0**        | `210ede4b`              | 新增 `tests/unified-approval-sdk-probe.test.ts`（1,201 行），零生产改动实测锁定 SDK `0.3.332` 钩子顺序、ID 对齐、8 条 `PermissionService` 挂起/超时/取消/基线漂移/子代理中止路径与只读 `Bash` `ask` 行为。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Phase 1**        | `7b49170c`              | 受控只读与 `/plan` 提案统一至原生 `Read`/`Glob`/`Grep`；`files.ts` 增加 `anyType` 与 `validateControlledSearchArgs`（拦截越界、软硬链、敏感路径、裸 `.claude` 根与 `[...]`/`{a,b}` glob 绕过）；`harness-progress.ts` 忽略搜索结果动态 `durationMs`；下线 `mcp__atelier__list_files`/`search_files` 并在 `shared/extensions/extensions.ts`、`tool-bindings.ts`、`extension-tools.ts` 及前端 `tool-bindings` 补齐历史绑定兼容映射；新增 `tests/controlled-readonly-native.test.ts`。                                                                                                                                                                                                                                                     |
| **RTK 清理**       | `e982527b`              | 彻底删除 20 个内置 RTK 文件（`server/rtk-plugin/`、`server/infra/rtk/`、`server/db/repositories/rtk-settings.ts`、`shared/rtk/`、`scripts/linux/rtk.mts`、前端设置页/查询层与 6 个 RTK 测试文件），清理服务端、桌面端、Linux 打包、i18n 与死参数引用。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Phase 2**        | `93153736`              | 新增 `server/modules/runs/sdk/controlled-approval.ts`，统一承接受控原生 `Write`/`Edit`/`Bash` 审批（diff 预览、歧义 `Edit` 预检、审批前后二次 `verifyDispatch()`、规范路径 `file_path: target` 回填、三路 `AbortSignal` 合并与失败终态收口）；下线 `mcp__atelier__write_file`/`edit_file`/`run_command` 与 `buildControlledSystemPrompt`，统一至 `preset: 'claude_code'` 并清空 `nativeSdkOptions().allowedTools`；打通实时 `/plan` 批准态 `isLivePlanEditing` 与 `verifyEditing()`（`dev:ino` 工作区强校验）；为受控 `Bash` 启用 `NativeBashTasks` 与 `trackProcessTree` 进程树清理；抽离 `createToolFeedbackCollector` 使 `agent.ts` 维持在 800 行边界内；新增 `tests/controlled-write-bash-approval.test.ts` 并迁移 7 个受影响测试。 |
| **Phase 3**        | `72b7f872`              | 新增 `shared/run/permission-tier.ts` 收口四档权限契约；扩展 `ApprovalMode = 'automatic'                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 'auto_edits'`与 API 可选`permissionTier` 归一化；`permissions.ts`支持`auto_edits`仅自动放行`write`/`edit`而对`Bash`/`delete_file`/高危 MCP 保持人工审批；`execution-slots.ts`统一按写模式同目录互斥；更新前端`mode-selector.tsx`、`run/mode.ts`、`utils/run-mode.ts`、`composer/help.tsx`、`drafts.ts`、`use-send-session-message.ts`与`shared/i18n/catalogs/chat.ts`；新增 `tests/permission-tiers-phase3.test.ts`与前端`policy.test.ts` 用例。 |
| **同目录并发对齐** | `14d7e72d` / `75be4280` | 对齐官方 Claude Code CLI，允许同项目目录下多个独立会话并行运行，清理 `assertExecutionSlot` 冗余参数与测试标题。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **独立审核修复**   | `1b1673af`              | 迁移 `tests/channel-session-routing.test.ts` 与 `tests/conversation-transcript-sdk.test.ts` 至原生 `Write`/`Bash`/`WebFetch`；清理 `docs/licenses/README.md` 与 `rtk-oss-1.2.1-LICENSE.txt` 残留；在 `assertSafeGlobExpression` 增加嵌套花括号拦截。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

---

## 五、全仓影响面总览（供后续维护与其他智能体审核）

### 1. 核心执行与审批链路（Backend P0）

- `server/infra/agent/agent.ts`（797 行 `<= 800`）：运行编排、`isLivePlanEditing`、`trackProcessTree`、`controlledCanUseTool` 与 `NativeBashTasks` 接线。
- `server/infra/agent/native-harness.ts`：`nativeSdkOptions()`（`allowedTools: []`）与 `controlledPresetSystemPrompt()`（统一 `preset: 'claude_code'`）。
- `server/infra/agent/permissions.ts`：`PermissionService` 支持 `automatic` 与 `auto_edits`（写/改自动放行 + 基线复核；命令/删除/MCP/浏览器人工审批）。
- `server/modules/runs/sdk/controlled-approval.ts`：受控 `Write`/`Edit`/`Bash` 的 `canUseTool` 统一实现与 `validateControlledWriteInput`。
- `server/modules/runs/sdk/tool-options.ts`：工具白名单/黑名单、子代理 `exploreTools`/`workerTools` 与 `canUseTool` 注入。
- `server/modules/runs/tools/hooks.ts`：`PreToolUse` 路径/输入守卫、`ToolCall` 落库与受控写/命令返回 `permissionDecision: 'ask'`。
- `server/modules/runs/plan/live-sdk.ts` & `proposal-sdk.ts`：实时 `/plan` 批准后切入原生 `Write`/`Edit` 受控审批，`atelier_edit` 保留 `delete_file` 并维持 `dev:ino` 工作区强校验。
- `server/modules/runs/run-environment.ts` & `run-execution-scope.ts`：全项目运行启用 `sdkTemp` 与 `hostEnvironment(process.env)`（维持 `CLAUDE_CONFIG_DIR: sdkDirectory` 与 `settingSources: []`），按 `approvalMode` 注入系统提示词。
- `server/modules/runs/mcp-tools/{builtin-tools.ts,index.ts,types.ts}`：下线 5 个旧基础工具，保留 `delete_file`、`web_fetch`、`weather_lookup`。
- `server/infra/attachments/files.ts` & `server/infra/agent/harness-progress.ts`：路径/glob 守卫与停滞反馈收集抽离。

### 2. 契约、准入、并发、调度与兼容（Shared / Backend P1）

- `shared/run/permission-tier.ts`、`shared/types.ts`、`shared/extensions/extensions.ts`、`shared/i18n/catalogs/chat.ts`。
- `server/modules/runs/{create-run.ts,execution-policy.ts,execution-slots.ts,message-input.ts}`、`server/http/sessions/inputs.ts`、`server/modules/sessions/lifecycle.ts`。
- `server/db/mappers/session-records.ts`（宽容解码旧库 `native-v1`/`project-v1`/`automatic` 及新增 `auto_edits`，`z.looseObject` 自动忽略已移除的 `ToolCall.rtk`）。
- **明确维持原边界的模块（经全仓核对）**：
  - `server/modules/message-queue/live-insertion.ts:63`：严格比对 `request.approvalMode === run.approvalMode`，杜绝跨档位静默插话。
  - `shared/channels/channels.ts` & `server/modules/channels/session-routing.ts`：Telegram 通道对 `auto_edits` 安全降级为逐次审批，不提权。
  - `server/modules/schedules/`、`shared/schedules.ts`：无人值守定时任务限定 `readonly` / `automatic` / `native-v1`，不引入人工审批阻塞。
  - 历史轨迹只读兼容：`frontend/src/features/chat/run/stage.ts`、`inspector/tools/detail-format.ts`、`server/infra/attachments/artifacts.ts`、`tools/evidence.ts`、`tools/output-context.ts`、`agent/project-rules.ts`、`runs/tools/call-recorder.ts` 保留对历史 `mcp__atelier__write_file`/`edit_file`/`run_command` 记录的只读展示与检索。

### 3. 前端模式选择器与草稿流（Frontend P2）

- `frontend/src/features/chat/{mode-selector.tsx,run/mode.ts,composer/help.tsx,composer/policy.test.ts}`
- `frontend/src/utils/run-mode.ts`
- `frontend/src/app/drafts.ts`、`frontend/src/use-query/sessions/use-send-session-message.ts`
- `frontend/src/features/extensions/tool-bindings/{model.ts,tool-bindings.tsx,model.test.ts}`（历史 `list_files`/`search_files` 绑定映射至 `Glob`/`Grep`）。

### 4. 内置 RTK 移除影响面（Desktop / Server / Frontend / Packaging）

- **已删除（20 文件）**：`server/rtk-plugin/`、`server/infra/rtk/`、`server/db/repositories/rtk-settings.ts`、`shared/rtk/`、`scripts/linux/rtk.mts`、`frontend/src/features/extensions/rtk-settings*`、`frontend/src/use-query/rtk-settings/` 及 6 个 RTK 测试文件。
- **已清理引用的联动文件**：`desktop/{main.mts,bootstrap/environment.mts,host/lifecycle/runtime.mts}`、`server/{app.ts,main.ts,store.ts,db/connection.ts,http/runtime-routes.ts,http/settings/routes.ts,runtime/types.ts}`、`frontend/src/features/extensions/index.tsx`、`frontend/src/features/inspector/tools/{detail.tsx,detail.test.ts}`、`shared/i18n/catalogs/{extensions.ts,inspector.ts}` 及 Linux 打包与冒烟脚本。

---

## 六、深度审核记录与验证基线

### 1. 实施期间通过穷举审核发现并闭环的关键隐患

1. **审批挂起期间授权/状态漂移**（`controlled-approval.ts`）：补充审批前后二次 `verifyDispatch()` 与规范路径 `updatedInput: { ...input, file_path: target }` 回填。
2. **实时 `/plan` 编辑态能力放行与 `dev:ino` 校验**（`agent.ts`、`live-sdk.ts`、`proposal-sdk.ts`）：修复 `allowed('write')` 在 `livePlan.isEditing` 时被 `proposal` 屏蔽的问题，并补齐 `verifyEditing()` 强校验与 `atelier_edit` 兜底。
3. **受控 `Bash` 孤儿进程风险**（`agent.ts`）：为具备命令能力的受控运行启用 `trackProcessTree`（`createHarnessProcess`），确保停止/超时时回收整棵子进程树。
4. **`auto_edits` 前端发送 400 阻断缺陷**（`frontend/src/app/drafts.ts:349`）：修复 `auto_edits` 误带 `maxSearchChargeFen` 导致服务端 400 的问题。
5. **无项目草稿与模式选择器禁用边界**（`server/modules/sessions/lifecycle.ts:184`、`frontend/src/features/chat/mode-selector.tsx:116`）：补齐对 `auto_edits` 的显式拦截与禁用状态覆盖。

### 2. 最终验证结果（独立审核修复后 `1b1673af`）

- **静态与构建门禁**：`prettier --check`、`npm run check:headers`、`npm run check`（`check:architecture` / `check:deps` / `check:query` / `check:i18n` / `check:ui` / 全部 `tsc`）、`npm run desktop:build` 全部通过；`server/infra/agent/agent.ts` **797 行**（`<= 800`），`server/app.ts` **293 行**（`<= 300`）。
- **后端回归与修复验证**：独立审核指出的 2 个 Phase 2 遗漏迁移测试（`tests/channel-session-routing.test.ts` 3/3 与 `tests/conversation-transcript-sdk.test.ts` 1/1）以及 `tests/native-bash-control-sdk.test.ts`（2/2）、`tests/controlled-readonly-native.test.ts`（5/5）在干净 `HOME` 环境下已 **11/11 全部通过**（0 回归）。
- **前端测试（`npm run test:frontend`）**：非浏览器单元测试全部通过（Playwright 用例仅受沙箱内 `127.0.0.1` 策略限制）。

---

## 七、2026-12-09 补充决策：宿主会话环境变量白名单与排查纪律对齐

### 1. 背景与问题

在桌面本机排查案例（OpenBot AppImage 卸载残留排查）中，同一模型在 Claude CLI 中完整命中全部残留，而在 atelier SDK 会话中漏报了 `app-openbot@autostart.service`。根因是 `server/infra/agent/native-harness.ts` 的 `HOST_ENV_ALLOWLIST` 仅透传了 `XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_CACHE_HOME`，剥离了 `XDG_RUNTIME_DIR`、`DBUS_SESSION_BUS_ADDRESS` 等会话寻址变量，导致 `systemctl --user` 在 SDK `Bash` 中直接报 `$DBUS_SESSION_BUS_ADDRESS and $XDG_RUNTIME_DIR not defined`；叠加模型使用 `2>/dev/null` 吞掉 stderr，将“命令失败”误判为“服务不存在”。

### 2. 白名单增补清单与边界

在 `server/infra/agent/native-harness.ts` 的 `HOST_ENV_ALLOWLIST` 中新增以下非静态凭据变量，并删除 `server/modules/runs/run-environment.ts` 中与 `hostEnvironment()` 重复的 10 个环境变量二次拷贝，收口为单一权威来源：

- **XDG / 语言区域补齐**：`XDG_STATE_HOME`、`LC_MESSAGES`（与 `project-picker.ts` 及 Linux CLI 行为对齐）。
- **会话寻址组**：`XDG_RUNTIME_DIR`、`DBUS_SESSION_BUS_ADDRESS`、`DISPLAY`、`WAYLAND_DISPLAY`、`XAUTHORITY`、`XDG_SESSION_TYPE`、`XDG_CURRENT_DESKTOP`、`DESKTOP_SESSION`。
- **继续明确排除**：
  - `SSH_AUTH_SOCK`（属高危凭据代理 socket，不默认透传给 Agent 子进程）；
  - 云厂商密钥、模型 API Key、工作台内部密钥（`AWS_SECRET_ACCESS_KEY`、`OPENAI_API_KEY`、`ATELIER_*` 等），坚持白名单制而非全量透传 `process.env`。

### 3. 信任依据与隔离边界

- **与 Claude CLI 对齐**：原生 `Bash` 本就运行在当前登录用户的宿主环境，受工作台统一审批策略（`approval` / `auto_edits` 下的 `canUseTool` 审批卡、`trusted` 下的显式本机信任）约束；放行会话寻址变量使 `systemctl --user`、`busctl`、`journalctl`、`gsettings`、`xdg-open` 等桌面 CLI 具备与 Claude CLI 一致的可用性。
- **不削弱加固沙箱**：`server/infra/platform/command-sandbox/linux-bwrap.ts` 仅服务于 `server/infra/tools/commands.ts`（`run_skill_script`），维持 `--unshare-all --clearenv`，不绑定 `/run/user` 或 D-Bus，与 SDK 原生 `Bash` 保持独立信任边界。
- **提示词排查纪律**：在 `nativeInstructions` 与 `controlledPresetSystemPrompt` 中共用 `discoveryDiscipline`，区分单一事实确认与穷举/清点/卸载类任务，要求存在性检查避免默认用 `2>/dev/null` 等方式吞掉报错，并将非零退出/报错明确判读为“未查明”而非“不存在”。
- **同源范围说明**：右侧内置人工终端走 `server/modules/terminal/process.ts` 的 `terminalEnvironment()`（黑名单模式，默认保留会话变量），本次不改动；若后续发现终端内 `systemctl --user` 等行为出现偏差，按本节同一口径对齐。

### 4. 回退条件

本决策为白名单纯增量与提示词微调，单次提交可直接 `git revert`。若后续在特定隔离场景中不希望 Agent 子进程接触 X11/Wayland 显示服务，可收窄白名单仅保留 `XDG_RUNTIME_DIR`、`DBUS_SESSION_BUS_ADDRESS`、`XDG_STATE_HOME` 与 `LC_MESSAGES`，并在回归测试中同步更新断言。
