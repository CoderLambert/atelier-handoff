# 多源子代理架构与红队 5 个阻断项（Blocker）修订方案

- **日期**：2026-12-30
- **状态**：2026-12-30 历史评审。2026-12-31 起按[现行决策](2026-12-30-dynamic-subagent-registry.md)及[实施计划](../superpowers/plans/2026-12-30-dynamic-subagent-registry.md)验收；下列模型、票据、触发与强制覆盖字段的假设不得直接作为实现指令。
- **关联决策**：`docs/decisions/2026-12-06-unified-native-execution-and-approval.md`
- **依赖内核**：`@anthropic-ai/claude-agent-sdk`（`sdk.d.ts` `AgentDefinition` / `Options.agents`）

## 背景与核心裁决

在主对话内通过 `Options.agents` 引用并委派扩展/自定义子代理，完全契合「单一原生内核 + 统一审批收口」路线。但在进入编码前，红队评审对照当前源码核查出 **5 个代码级 Blocker**，必须在实现前落定硬约束。

概念模型收敛为**两个正交概念**，不再强行三合一：

- **Advisors（专家顾问，如 `code-reviewer`）**：主会话角色/提示词视角增强，不改变顶层工具集或创建独立任务实例。
- **Agents / Subagents（内置专员、`AgentProfiles`、`.claude/agents/*.md`）**：由统一多源目录（Catalog）汇总，经校验与降权后映射为 SDK `Options.agents`，在独立上下文中执行受控子任务。

---

## 5 个阻断项（Blocker）的硬性修订方案

### Blocker 1：漏改 `PreToolUse` 二次硬拦截，自定义/专职 MCP 工具会被 100% 拒绝

- **源码定位**：
  - `server/modules/runs/tools/hooks.ts:197-201`
    ```ts
    if (actor && !(actor.kind === 'explore' ? exploreTools : workerTools).includes(event.tool_name))
      throw new Error('子任务未获此工具权限。');
    ```
  - `server/modules/runs/sdk/tool-options.ts:175-213`：`exploreTools` / `workerTools` 硬编码仅放行 `web_search` / `web_fetch` / `read_tool_output` / `delete_file`，不包含 `snippet_*` 或任何扩展 MCP 工具。
- **修订方案**：
  1. 在 `server/infra/agent/subagent-run.ts` 的 `reserve()`（`112-122` 行）按 `args.subagent_type` 解析对应 Agent 定义，在任务实例上绑定独立的 `allowedTools: ReadonlySet<string>`（落库兼容字段 `kind: 'explore' | 'worker'` 保持不变）。
  2. `hooks.ts` 的 `PreToolUse` 改为按实例校验：`actor.allowedTools.has(event.tool_name)`（仅当未绑定独立集合时回退至 `exploreTools` / `workerTools`）。
  3. **禁止**把专职工具（如 `snippet_*`）塞进公共 `workerTools`，避免所有 worker 越权获得专职工具。

### Blocker 2：内置底座同名覆盖劫持（Shadowing）与 `.claude/agents` 软链越界读取

- **源码定位**：`server/modules/runs/run-environment.ts:172` 已锁定 `CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS: '1'`，配合 `settingSources: []` 由工作台自建扫描器接管。
- **修订方案**：
  1. **保留命名空间**：将所有内置 ID（如 `atelier-explore`、`atelier-worker`、`snippet-architect` 等）以及 `atelier-*` 前缀设为系统保留命名空间。任何外部来源（项目 `.claude/agents/*.md`、用户全局、`AgentProfiles`）同名时直接拒绝覆盖，并写入诊断列表 `issues[]`。
  2. **软链与工作区边界校验**：自建扫描器读取 `<project>/.claude/agents/**/*.md` 时必须先执行 `lstat`，并对解析后的真实路径做工作区边界校验（`resolveProjectPath`），拒绝指向工作区外的符号链接（防止 `~/.ssh/id_rsa` 等宿主敏感文件被当作 System Prompt 读入并回显给主会话）。

### Blocker 3：模型档位解析与环境变量冲突

- **源码定位**：
  - `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:56-59`：`'inherit'` 会强制使用主模型；**仅在省略 `model`（`undefined`）时**，SDK 才会使用已配置的默认子代理模型。
  - `server/modules/runs/run-environment.ts:157-163`：`ANTHROPIC_DEFAULT_OPUS_MODEL` 与 `ANTHROPIC_DEFAULT_SONNET_MODEL` 均已绑定至当前主 `modelId`，仅 `HAIKU` 绑定至 `target.fastModel ?? modelId`，`CLAUDE_CODE_SUBAGENT_MODEL` 绑定至 `target.subagentModel ?? target.fastModel ?? modelId`。
- **修订方案**：
  1. 解析器默认**省略 `model`（`undefined`）**而非填 `'inherit'`，确保 `CLAUDE_CODE_SUBAGENT_MODEL` 真实生效（同时修复现状 `atelier-explore` 写死 `'inherit'` 导致低价子代理模型失效的问题）。
  2. 在使用第三方 OpenAI 兼容网关（`anthropicBridge`）时，校验 `.claude/agents/*.md` 声明的显式 `modelId` 是否属于当前 Provider 可路由范围；未知外部 `modelId` 自动安全降级至 `subagentModel` 并记录告警，避免子代理请求直接 `400`。

### Blocker 4：`permissionMode` 与 `background` 透传会打穿受控审批门禁

- **源码定位**：
  - `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:78-90`：`AgentDefinition` 原生接收 `background?: boolean` 与 `omitClaudeMd?: boolean`（以及 `permissionMode`）。
  - `server/infra/agent/subagent-run.ts:114`：受控模式下明确禁止后台子代理（`if (!this.native && args.run_in_background) throw new Error('受控子代理只能在前台运行。');`）。
  - `server/modules/runs/tools/hooks.ts:503-520`：项目规则统一经由 `SubagentStart` Hook 受控注入。
- **修订方案**：
  1. 非 `trusted` 档位（`readonly` / `approval` / `auto_edits`）**一律强制剥离**外部 Agent 定义中的 `permissionMode` 与 `background`，防止短路 `canUseTool` 审批链或触发受控模式状态机异常。
  2. 所有来源的子代理**一律强制设置 `omitClaudeMd: true`**，确保项目规则继续统一走 `SubagentStart`（`hooks.ts:503-520`）受控注入。

### Blocker 5：按需 MCP 工具挂载与自动委派的「先有鸡还是先有蛋」悖论

- **源码定位**：
  - `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:61-63`：明确禁止向 `AgentDefinition.mcpServers` 传入 `createSdkMcpServer()` 进程内实例（已废弃并忽略），必须挂载到顶层 `Options.mcpServers`。
  - `server/modules/runs/mcp-tools/snippet-tools.ts:68-76`：`shouldRegisterSnippetTools` 当前仅在 `host.run.advisor?.id === SNIPPET_ARCHITECT_ADVISOR_ID`、`SNIPPET_INTENT_PATTERN.test(host.run.prompt)` 或历史会话已出现 `snippet_*` 工具时才挂载。
- **修订方案**：
  1. **顶层能力声明聚合**：当 Run 启用的 `Options.agents` 中存在声明了某类内部 MCP 工具集（如 `mcpCapabilities: ['snippet']`）的可用子代理时，在 Run 启动阶段即由顶层 `Options.mcpServers` 按需注册对应只读/受控工具（同时仍受 `host.allowed('read' | 'write')` 与 `PreToolUse` 的实例级 `allowedTools` 约束）。
  2. **最小权限可见性**：通过 `AgentDefinition.tools` / `allowedTools` 将专职 MCP 工具（如 `snippet_*`）收束到声明了该能力的子代理实例上，既避免污染主 Agent 上下文，又消除「用户未命中正则导致委派后无工具可用」的悖论。

---

## 实施前验收清单

- [ ] `SubagentRun.reserve()` 为每个子任务实例绑定独立 `allowedTools: ReadonlySet<string>`，并在 `hooks.ts` `PreToolUse` 改为按实例校验。
- [ ] 单测覆盖：恶意 `.claude/agents/atelier-explore.md` 被保留命名空间拒绝并写入 `issues[]`。
- [ ] 单测覆盖：`.claude/agents/evil.md -> ~/.ssh/id_rsa` 软链被 `lstat` + 真实路径边界校验拦截。
- [ ] 单测覆盖：省略 `model` 时走 `CLAUDE_CODE_SUBAGENT_MODEL`；第三方网关遇到未知 `modelId` 时安全降级并告警。
- [ ] 单测覆盖：非 `trusted` 档位自动剥离 `permissionMode` / `background`，且所有子代理强制 `omitClaudeMd: true`。
- [ ] 单测覆盖：用户未命中 `SNIPPET_INTENT_PATTERN` 但主 Agent 委派 `snippet-architect` 时，顶层 `mcpServers` 已注册且仅该子代理实例在 `PreToolUse` 放行 `snippet_*`。
