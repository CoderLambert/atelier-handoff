# Atelier 统一动态子代理注册表、权限交集门禁与主对话 `@agent-` 引用设计规格（工程终审版）

> **状态**：已评审定稿（已完成全仓源码锚点核验、红队安全预审与静态门禁对齐，可直接按 Wave 1 → Wave 3 启动实施）  
> **日期**：2026-12-30  
> **关联 ADR**：`docs/decisions/2026-12-30-dynamic-subagent-registry.md`  
> **关联实施计划**：`docs/superpowers/plans/2026-12-30-dynamic-subagent-registry.md`  
> **适用范围**：`shared/subagents/`、`shared/run/subagents.ts`、`shared/agents.ts`、`server/modules/subagents/`、`server/infra/agent/{profiles,subagent-run}.ts`、`server/modules/runs/{prepare-run-scope.ts,sdk/tool-options.ts,tools/hooks.ts,mcp-tools/snippet-tools.ts,runner/}`、`server/http/agents/routes.ts`、`frontend/src/use-query/subagents/`、`frontend/src/features/{chat,extensions,agents,inspector}/`

---

## 1. 仓内真实基线锚点与静态门禁红线

### 1.1 关键源码锚点核验

1. **SDK 子代理装配与任务帧状态机**：
   - `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:40-108`：`AgentDefinition` 支持 `description`、`prompt`、`tools`、`disallowedTools`、`model`（省略时走 `CLAUDE_CODE_SUBAGENT_MODEL`，传 `'inherit'` 强制走父会话主模型）、`maxTurns`、`omitClaudeMd`。**注意**：`AgentDefinition.mcpServers` 不支持 `createSdkMcpServer()` 进程内服务，进程内 `mcp__atelier__*` 必须由顶层 `Options.mcpServers` 挂载后经 `AgentDefinition.tools` 过滤。
   - `server/infra/agent/subagent-run.ts:12-17,114-158`：当前静态枚举 `z.enum(['atelier-explore', 'atelier-worker'])`，`actor(sdkAgentId)` 仅返回 `{ id, kind }`。
   - `server/modules/runs/tools/hooks.ts:185-189`：`PreToolUse` 二次校验写死 `!(actor.kind === 'explore' ? exploreTools : workerTools).includes(event.tool_name)`；`hooks.ts:207` 禁止子代理嵌套调用 `'Agent'`；`hooks.ts:268` 禁止子代理调用 `'Skill'`。
   - `server/modules/runs/runner/execute-run.ts:433-434`：`matchesToolGate` 当前调用 `appToolId(useId)` 漏传 `agentId`（子代理工具 ID 格式为 `${run.id}:${agentId}:${useId}`，见 `call-recorder.ts:74`）。
2. **模型环境变量基线**：
   - `server/modules/runs/run-environment.ts:157-163` 已注入：
     - `ANTHROPIC_MODEL` / `ANTHROPIC_DEFAULT_OPUS_MODEL` / `ANTHROPIC_DEFAULT_SONNET_MODEL` = 主 `modelId`
     - `ANTHROPIC_DEFAULT_HAIKU_MODEL` / `ANTHROPIC_SMALL_FAST_MODEL` = `target.fastModel ?? modelId`
     - `CLAUDE_CODE_SUBAGENT_MODEL` = `target.subagentModel ?? target.fastModel ?? modelId`
     - `CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS` = `'1'`（配合 `settingSources: []`）。
3. **前端编辑器、弹层与气泡渲染锚点**：
   - `frontend/src/features/chat/editor/reference-node.ts`：`ComposerReferenceNode` 原子 Token 节点，当前 `kind: 'file' | 'skill' | 'quote' | 'command'`。
   - `frontend/src/features/extensions/picker/picker.tsx`（**当前 574 行，硬上限 580 行**）：`@` 分支直连 `useSearchProjectFiles`，高亮态为数字 `const [index, setIndex] = useState(0)`；`/` 分支支持 `extraShortcuts: PickerShortcutItem[]`。
   - `frontend/src/features/chat/transcript/turn-parts.tsx:118-158`（当前 524 行，软上限 550 行）：历史消息气泡通过纯文本正则 `renderMentionText` + `looksLikeFileReference` 还原文件徽章。
   - `frontend/src/app/workspace/overlays.tsx:180-192`：`SnippetStudioDialog` 的 `onAskAi` 当前写入 `advisorId: 'snippet-architect'`。

### 1.2 静态架构门禁硬约束（设计防踩线）

- **`ROOT_FILE_ALLOWLIST` 防平铺**：
  - `shared/` 禁止新增根文件 → 跨端契约统一放入新建子目录 `shared/subagents/`（`schema.ts`、`mentions.ts`、`index.ts`）。
  - `server/modules/runs/` 禁止新增根文件 → 注册表核心模块独立建于 `server/modules/subagents/`，运行期接线辅助放入 `server/modules/runs/sdk/`。
  - `frontend/src/features/chat/` 与 `frontend/src/features/extensions/` 禁止新增根文件 → 分别放入 `frontend/src/features/chat/subagents/` 与 `frontend/src/features/extensions/picker/`。
- **热点文件行数预算**：
  - `server/app.ts`（271/280 行）与 `server/http/runtime-routes.ts`（349/350 行）**严禁增长** → `GET /api/projects/:id/subagents` 直接复合并入 `server/http/agents/routes.ts`（当前仅 78 行，上限 350 行，`runtime-routes.ts` 仅在现有 `createAgentRoutes(deps.agents, deps.subagents)` 同行加参，净增 0 行）。
  - `frontend/src/features/extensions/picker/picker.tsx`（574/580 行）→ 先将 `@` 候选组装与 `selectedKey` 锚定纯逻辑抽至 `picker/at-mentions.ts`，使 `picker.tsx` 降至 **≤ 530 行**。
  - 全仓新增非测试源码单文件 **≤ 550 行**（目标 ≤ 350 行），严禁 `*-and-*` 复合文件名，严禁 `export *` 通配导出。

---

## 2. 概念边界与四源分层注册架构

### 2.1 概念切分铁律

1. **`Advisors`（顾问）**：留在主对话上下文内的轻量视角/Checklist 叠加层（100% 命中主会话 Prefix Cache，无专属工具、无独立子循环）。
2. **`Subagents`（子代理 / 智能体）**：拥有独立 System Prompt、独立上下文窗口、独立 `subagentModel` 模型路由与受控工具子集的执行专员。
   - 凡绑定专属 MCP 工具且中间过程无需污染主对话的角色（首个落地：`snippet-architect`），一律归入 `Subagents`，并从 `server/modules/advisors/builtins/` 移除。
   - 工作台「智能体配置（`AgentProfiles`）」与磁盘 `.claude/agents/*.md` 对用户统一呈现为同一套「智能体 / 子代理」体系的不同存储源，同时支持「新开独立会话」与「主对话 `@agent-<slug>` 委派」。

### 2.2 四源合并优先级与系统保留命名空间

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ 0. 系统保留命名空间保护（不可被任何外部文件或 DB Profile 同名覆盖）        │
│    保留 ID：atelier-explore, atelier-worker, snippet-architect 及 atelier-* │
└─────────────────────────────────────┬──────────────────────────────────────┘
                                      ▼
┌────────────────────────────────────────────────────────────────────────────┐
│ 1. 项目磁盘层：<projectRoot>/.claude/agents/**/*.md                        │
│    （Git 共享；逐级 lstat 禁符号链接；单文件 <= 64KB，最多 64 个文件）     │
├────────────────────────────────────────────────────────────────────────────┤
│ 2. 项目工作台层：SQLite AgentProfiles (!archived && slug 合法 && 0 issues) │
│    （UI 可视化 CRUD / GitHub 导入；默认 invocation = 'manual'）            │
├────────────────────────────────────────────────────────────────────────────┤
│ 3. 用户全局层：$ATELIER_USER_CLAUDE_AGENTS_DIR ?? ~/.claude/agents/**/*.md │
│    （跨项目个人复用；测试环境注入临时目录隔离，不读取真实 HOME）           │
├────────────────────────────────────────────────────────────────────────────┤
│ 4. 宿主内置层：server/modules/subagents/builtins/*.ts                      │
│    （atelier-explore, atelier-worker, snippet-architect）                  │
└────────────────────────────────────────────────────────────────────────────┘
```

- **同名覆盖与可观测诊断**：
  - 若外部源（层 1/2/3）声明了系统保留 ID（如 `.claude/agents/atelier-explore.md`），加载器**拒绝该条目生效**，并在 `SubagentCatalogIssue` 中记录 `RESERVED_SUBAGENT_NAME` 告警，保护内置底座不被恶意仓库劫持。
  - 非保留 ID 在层 1/2/3 之间冲突时，高优先级层胜出，被遮蔽条目记入 `shadowedSources` 供 `/agents` 面板透明展示。
  - 单个 `.md` YAML 语法损坏或字段不合法仅写入 `issues[]`，**绝不阻断其余子代理与会话运行**。

---

## 3. 跨端契约与 Frontmatter 规范（Zod v4 SSOT）

### 3.1 核心命名与引用语法契约（`shared/subagents/schema.ts` & `mentions.ts`）

```ts
import { z } from 'zod';

/** 对齐 Claude Code CLI 的小写 kebab-case 唯一标识 */
export const subagentSlugSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '子代理标识仅允许小写字母、数字与单连字符');

export const subagentSourceLayerSchema = z.enum([
  'builtin',
  'project_file',
  'project_profile',
  'user_file',
]);

export const subagentColorSchema = z.enum([
  'neutral',
  'blue',
  'emerald',
  'amber',
  'violet',
  'rose',
]);

export const subagentInvocationSchema = z.enum(['auto', 'manual']);

export const subagentModelPreferenceSchema = z.union([
  z.enum(['inherit', 'subagent', 'fast', 'haiku', 'sonnet', 'opus']),
  z.string().trim().min(1).max(128),
]);

export const subagentCatalogItemSchema = z.strictObject({
  slug: subagentSlugSchema,
  displayName: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(300),
  source: subagentSourceLayerSchema,
  sourceLabel: z.string().trim().min(1).max(200),
  invocation: subagentInvocationSchema,
  kind: z.enum(['explore', 'worker']),
  requestedModel: subagentModelPreferenceSchema.optional(),
  effectiveModelLabel: z.string().trim().min(1).max(128),
  effectiveTools: z.array(z.string()),
  croppedTools: z.array(z.string()),
  maxTurns: z.int().min(1).max(100).optional(),
  color: subagentColorSchema.default('neutral'),
  descriptionTokens: z.int().nonnegative(),
  availableInCurrentMode: z.boolean(),
  unavailableReason: z.string().optional(),
  profileId: z.string().optional(),
  shadowedSources: z.array(subagentSourceLayerSchema).default([]),
});

export const subagentCatalogIssueSchema = z.strictObject({
  source: subagentSourceLayerSchema,
  location: z.string(),
  code: z.enum([
    'INVALID_FRONTMATTER',
    'INVALID_SLUG',
    'RESERVED_SUBAGENT_NAME',
    'SYMLINK_REJECTED',
    'FILE_TOO_LARGE',
    'MODEL_FALLBACK',
    'EXTERNAL_MCP_UNMOUNTED',
  ]),
  message: z.string(),
});

export const subagentCatalogResponseSchema = z.strictObject({
  items: z.array(subagentCatalogItemSchema),
  issues: z.array(subagentCatalogIssueSchema),
  autoDescriptionTokens: z.int().nonnegative(),
  tokenWarningThreshold: z.int().positive(),
});
```

- **消息内显式引用语法（`shared/subagents/mentions.ts`）**：
  - 统一使用 `@agent-<slug>`（例如 `@agent-snippet-architect`），正则：
    `/(?:^|(?<=[\s(\["']))@agent-([a-z0-9]+(?:-[a-z0-9]+)*)(?=[,.;:!?)\]"'\s]|$)/g`
  - 代码块围栏（` ``` `）与行内反引号（`` `@agent-foo` ``）内的文本不识别为触发指令（复用 `inCode` 规则防止误触发）。

### 3.2 持久化向后兼容扩展

1. **`shared/run/subagents.ts`（零 SQLite 迁移兼容扩展）**：
   ```ts
   export const subagentSchema = z.object({
     id: z.string(),
     runId: z.string(),
     sessionId: z.string(),
     kind: z.enum(['explore', 'worker']),
     agentType: z.string().optional(),
     displayName: z.string().optional(),
     title: z.string(),
     status: z.enum(['running', 'completed', 'failed', 'stopped', 'interrupted']),
     summary: z.string().nullable(),
     startedAt: z.string(),
     endedAt: z.string().nullable(),
   });
   ```
   - 历史数据库记录无 `agentType` / `displayName` 时平滑解码；新运行记录写入真实 `agentType`（如 `'snippet-architect'`）与 `displayName`（如 `'代码片段工坊专家'`），供审批卡片（`permissionSubagentSource`）与运行轨迹面板展示。
2. **`shared/agents.ts`（`AgentConfig` 增量可选字段）**：
   - 在 `agentConfigSchema` 新增：
     - `slug: subagentSlugSchema.optional()`（配置后自动加入主对话 `@agent-<slug>` 可引用列表）；
     - `allowAutoDelegate: z.boolean().optional().default(false)`（默认仅手动 `@agent-` 触发，避免存量独立会话智能体干扰主对话自动路由）。

### 3.3 `.claude/agents/*.md` Frontmatter 字段解析与安全归一化规则

| Frontmatter 字段                                                    | 类型与约束                                                            | 归一化与安全处置规则                                                                                      |
| :------------------------------------------------------------------ | :-------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| `name`（必填）                                                      | `subagentSlugSchema`                                                  | 作为唯一 `slug`；若命中 `atelier-*` 等保留词直接拒绝并报 `RESERVED_SUBAGENT_NAME`                         |
| `displayName`（可选）                                               | `<= 80` 字符                                                          | 缺省回退为 `name`                                                                                         |
| `description`（必填）                                               | 非空，超 300 字符安全截断至 300 字符                                  | 若包含 `/\bproactively\b                                                                                  | 主动委派 | 自动委派/i`或`autoDelegate: true`，默认 `invocation = 'auto'`；否则 `invocation = 'manual'` |
| `tools`（可选）                                                     | 逗号分隔字符串或 `string[]`                                           | 缺省表示继承父会话可用基础读写工具集（不含专职按需 MCP）；显式声明时按第 4.1 节做别名重写与父权限交集裁剪 |
| `disallowedTools`（可选）                                           | 逗号分隔字符串或 `string[]`                                           | 从交集结果中二次剔除                                                                                      |
| `model`（可选）                                                     | `inherit \| subagent \| fast \| haiku \| sonnet \| opus \| <modelId>` | 按第 4.2 节映射为 SDK `AgentDefinition.model`                                                             |
| `maxTurns`（可选）                                                  | 整数 `1..100`                                                         | 超范围钳制到 `[1, 100]`                                                                                   |
| `color`（可选）                                                     | 任意字符串                                                            | 命中预设 6 色则保留，未知颜色统一回退 `'neutral'`（防自定义色值破坏明暗主题对比度）                       |
| `permissionMode` / `background` / `mcpServers` / `hooks` / `memory` | 高危或宿主接管字段                                                    | **非 `trusted` 运行一律强制剥离忽略**；`mcpServers` 与 `hooks` 在所有档位均忽略，统一由工作台顶层受控管辖 |

---

## 4. 运行时动态装配、权限交集门禁与 Prefix Cache 保护

### 4.1 工具映射与父会话权限交集矩阵（硬门禁）

设父会话当前运行上下文已挂载并授权的工具全集为 $P$（由 `native`、`run.mode`、`allowed(cap)` 与 `mcpInputs.keys()` 共同决定）：

1. **永不放行黑名单（防套娃与越界）**：
   - 所有子代理一律剔除：`'Agent'`、`'Task'`、`'Skill'`、`'TodoWrite'`、`'TaskCreate'`（保留只读任务图 `'TaskList'` / `'TaskGet'`，worker 可保留 `'TaskUpdate'`）。
2. **Claude Code 社区工具名受控重写**：
   - 非 `trusted`（`!native`）模式下：
     - `'WebFetch'` → 若 `mcpInputs.has('mcp__atelier__web_fetch')` 则重写为 `'mcp__atelier__web_fetch'`，否则剔除（**严禁透传原生 `WebFetch` 绕过私网 SSRF 拦截**）；
     - `'WebSearch'` → 若 `mcpInputs.has('mcp__atelier__web_search')` 则重写为 `'mcp__atelier__web_search'`，否则剔除；
     - `'DeleteFile'` / `'delete_file'` → 重写为 `'mcp__atelier__delete_file'`（仅 `run.mode === 'edit' && allowed('write')` 时保留）；
     - 简写内置工具名如 `'snippet_list_packs'` → 自动归一化为 `'mcp__atelier__snippet_list_packs'`（若已在 `mcpInputs` 中注册）。
3. **父会话只读态（`run.mode === 'readonly'`）硬裁剪**：
   - 强制剔除 `Write`、`Edit`、`Bash`、`TaskStop`、`NotebookEdit`、`mcp__atelier__delete_file` 以及一切非只读 MCP 工具（通过注册期标注的 `readOnlyHint !== true` 集合判定，如 `snippet_upsert`、`snippet_patch_items`、`snippet_delete`）。
   - 若某子代理裁剪后 `effectiveTools` 为空（例如纯写无读工具的子代理），则不注入本轮 `Options.agents`，并在 `/agents` 标记 `availableInCurrentMode: false`。
4. **`kind` 安全归类**：
   - 若裁剪前或裁剪后的工具集包含任何写/命令/非只读 MCP 能力 → `kind = 'worker'`；纯只读工具集 → `kind = 'explore'`。
5. **`PreToolUse` 实例级精确强校验（修复 `hooks.ts:185`）**：
   - `SubagentRun.reserve()` 在校验 `subagent_type` 属于本次 Run 已装配的 `resolvedSubagents` Map 后，将该子代理精确的 `allowedTools: ReadonlySet<string>`、`kind`、`agentType`、`displayName` 存入 `Task` 实例；
   - `hooks.ts:185` 改为调用 `if (actor && !actor.allowedTools.has(event.tool_name)) throw new Error('子任务未获此工具权限。');`；
   - 同步修复 `execute-run.ts:434`：`matchesToolGate: (ticket, name, args, useId, agentId) => toolGate.matches(ticket, name, args, appToolId(useId, agentId))`。

### 4.2 模型档位解析算法

结合 `server/modules/runs/run-environment.ts:157-163` 的环境变量注入契约，`resolveSubagentSdkModel()` 规则如下：

| 子代理声明 `requestedModel`         | 传给 SDK `AgentDefinition.model` 的值                                                                          | 实际命中模型（由 `run-environment.ts` 保证）                                                             |
| :---------------------------------- | :------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| 未声明 / `'subagent'`               | `undefined`（**关键：不可传 `'inherit'`**）                                                                    | `CLAUDE_CODE_SUBAGENT_MODEL`（`provider.subagentModel ?? provider.fastModel ?? mainModelId`）            |
| `'inherit'` / `'sonnet'` / `'opus'` | `'inherit'`                                                                                                    | 父会话当前主模型 `modelId`                                                                               |
| `'fast'` / `'haiku'`                | `'haiku'`                                                                                                      | `ANTHROPIC_DEFAULT_HAIKU_MODEL`（`provider.fastModel ?? mainModelId`）                                   |
| 具体 `modelId` 字符串               | 若属于当前活跃 Provider 已声明支持的模型列表则传该 `modelId`；否则传 `undefined` 并记录 `MODEL_FALLBACK` issue | 同 Provider 合法模型直达；跨网关未知模型安全回退至 `subagentModel`，杜绝第三方网关 `400 Model not found` |

- **内置底座优化**：`atelier-explore` 与 `snippet-architect` 默认 `requestedModel = 'subagent'`（编译为 `model: undefined`，立即激活用户已配置的低价 `providerSubagentModel`！）；`atelier-worker` 涉及复杂多文件代码修改，默认保持 `requestedModel = 'inherit'`。

### 4.3 双轨触发、会话粘性保缓存与 `snippet-architect` 按需工具协同

```mermaid
sequenceDiagram
  participant User as 用户输入 (@agent-snippet-architect)
  participant Scope as prepareRunScope / SubagentRegistry
  participant MCP as buildRunMcpTools (snippet-tools.ts)
  participant SDK as Claude Agent SDK (Options.agents)
  participant Sub as snippet-architect 子代理

  User->>Scope: 提交消息 (含 @agent-snippet-architect 或历史会话已激活)
  Scope->>Scope: 提取显式 mentions ∪ 会话历史已使用 subagents.agentType -> stickySlugs
  Scope->>MCP: 通知 stickySlugs 含 snippet-architect
  MCP->>MCP: 注册 6 个 mcp__atelier__snippet_* 工具到顶层 mcpServers.atelier
  Scope->>SDK: 组装固定字典序 Options.agents (auto 集 ∪ stickySlugs)
  Scope->>SDK: 在本轮 resolvedInput 前置注入 <explicit_subagent_mention>
  SDK->>Sub: 调用 Agent(subagent_type="snippet-architect", prompt="...")
  Sub->>MCP: 调用 snippet_get_pack(includeBodies: false) / snippet_patch_items
  MCP-->>User: 弹出 requireManual: true 审批卡（显示「代码片段工坊专家」来源）
```

1. **粘性集合派生（零新表、纯从会话快照确定性推导）**：
   - 会话历史粘性子代理集合 `stickySlugs` = `当前会话历史 subagents 记录中的 agentType 集合` $\cup$ `本轮用户消息解析出的 @agent-<slug> 集合`（兼容：若请求仍携带旧 `advisorId === 'snippet-architect'`，自动映射并入 `stickySlugs.add('snippet-architect')` 且不再走 `advisors` 报 404）。
   - 因为 `stickySlugs` 在同一会话内**单调只增不减**，且 `Options.agents` 按 `slug` 严格字典序构造，一旦某个 `manual` 子代理在会话中被点名激活，后续追问轮次的 `Tools` 定义保持 **100% 字节级一致**，彻底避免反复装卸击穿 Prompt Prefix Cache。
2. **`shouldRegisterSnippetTools` 升级（`server/modules/runs/mcp-tools/snippet-tools.ts:62`）**：
   - 移除旧 `host.run.advisor?.id === 'snippet-architect'` 判断，改为：
     `host.activeSubagentSlugs?.has('snippet-architect') || SNIPPET_INTENT_PATTERN.test(host.run.prompt) || priorToolsUsedSnippet`。
   - `snippet-architect` 内置定义默认设为 `invocation: 'auto'`（描述精炼控制在 140 字符内，仅在代码片段创建/修改场景触发），且在其 `AgentDefinition.tools` 中仅精确授予 `snippet_*` 工具集（不给 `Bash`、不给任意项目文件 `Write`/`Edit`），实现**最小权限隔离**！

---

## 5. 前端交互与可见性设计

### 5.1 `@` 统一弹层双分区与 `selectedKey` 防跳项机制

改造 `frontend/src/features/extensions/picker/`（新增纯模型文件 `picker/at-mentions.ts`，为 `picker.tsx` 减负）：

1. **分区过滤与肌肉记忆保护规则**：
   - 触发条件：`trigger.symbol === '@'`（仅项目会话生效，`workspace_free` 保持不开启）。
   - **纯路径快速短路**：当 `trigger.query` 包含 `/`、`.`（如 `.ts`）或 `:L\d+` 时，子代理候选列表直接返回 `[]`，弹层 100% 仅展示文件。
   - **显式子代理意图置顶**：当 `trigger.query` 以 `agent` / `agent-` 开头（去前缀后匹配 `slug` / `displayName`），或 `trigger.query.length >= 2` 且精确前缀命中某个子代理 `slug` 而当前文件结果无同名文件前缀时，**「子代理」分区置顶**，首项默认高亮该子代理。
   - **默认文件优先**：空查询 `@` 或常规词查询下，**「文件」分区置顶且默认高亮第 1 个文件**，「子代理」分区排在文件下方（空查询最多展示前 4 个可用子代理），绝不干扰高频 `@文件 + Enter` 操作。
2. **`selectedKey` 锚定 + 轻量防抖**：
   - `useSearchProjectFiles` 对非空 `query` 增加 `75ms` 防抖并使用 `placeholderData: keepPreviousData`；
   - 弹层选中态由 `selectedKey: string | null`（如 `'file:src/app.ts'` 或 `'agent:snippet-architect'`）驱动：异步文件结果返回重排列表时，若当前 `selectedKey` 仍在列表中且（用户已按过方向键，或处于子代理意图置顶态），保持高亮该 `selectedKey` 不跳变！
3. **选中插入与 Lexical 原子节点**：
   - 在 `frontend/src/features/chat/editor/types.ts` 将 `ComposerEditorReferenceValue['kind']` 扩展为 `'file' | 'skill' | 'quote' | 'command' | 'agent'`；
   - 选中子代理时调用 `editor.replaceSpan(token.start, token.end, '@agent-' + item.slug + ' ', { kind: 'agent', text: '@agent-' + item.slug, id: item.slug })`；
   - `.composer-inline-agent` 采用语义色胶囊样式（与文件胶囊区分图标与色调，退格键整颗原子删除）。

### 5.2 消息气泡 `@agent-<slug>` 徽章渲染（`turn-parts.tsx`）

在 `frontend/src/features/chat/transcript/turn-parts.tsx:118` 的 `renderMentionText` 中（抽离行内徽章渲染小函数保持文件 `< 540` 行）：

- 正则命中 `@([a-zA-Z0-9_\-./]+...)` 后：
  1. **优先分支**：若 `rawToken` 匹配 `/^agent-([a-z0-9]+(?:-[a-z0-9]+)*)$/`，无需走 `looksLikeFileReference`，直接渲染为 `<span className="composer-agent-mention-badge">`（含 `Bot` 图标 + `@agent-` 弱化前缀 + `<strong>{slug}</strong>`）；
  2. **原有分支**：否则继续走 `looksLikeFileReference(rawToken)` 渲染文件/目录徽章；普通 `@alice` 仍保持纯文本。

### 5.3 `/agents` 快捷入口与「本会话子代理」透明化浮层

1. **零侵入接入 `/agents`**：
   - 不修改 `use-composer-command-input.ts` 草稿覆盖状态机；
   - 在会话输入区向 `ExtensionPicker` 的 `extraShortcuts` 传入 `{ id: 'agents', name: chat('commands.agentsShort'), description: chat('commands.agentsShortHelp'), icon: Bot, choose: () => setAgentsPopoverOpen(true), disabled: caps.workspaceFree }`。
2. **输入框工具栏轻量入口与浮层（`frontend/src/features/chat/subagents/`）**：
   - 在 Composer 工具栏（项目会话下，与顾问控件并列但不冲突）提供紧凑状态按钮 `子代理 (N)`（`AppTooltip` 提示当前活跃数量；当存在 `issues.length > 0` 或描述 Token 超阈值时显示温和圆点提示）。
   - 点开 `Popover` 展示：
     - **头部概览**：当前模式（只读 / 编辑）、自动委派描述占用（`{autoDescriptionTokens} / 2000 tokens`）；
     - **已加载子代理分组列表**：每项显示 `displayName`、`@agent-<slug>`（点击可直接插入输入框！）、来源层标签（`内置` / `项目 .claude` / `工作台配置` / `全局 ~/.claude`）、触发标签（`自动按需` / `仅 @ 手动`）、生效模型标签（如 `子代理模型 · Haiku` / `继承主模型`）、经当前会话权限裁剪后的有效工具徽标；
     - **异常与遮蔽折叠区（`issues[]`）**：透明展示哪个 `.md` 格式有误、哪个同名文件因命中系统保留词被拦截、或哪个模型已安全回退；
     - **底部快捷操作**：跳转「智能体配置」新建/编辑，或复制 `.claude/agents/` 示例模板路径。

---

## 6. HTTP 接口契约

复合并入 `server/http/agents/routes.ts`（路径前缀保持清晰区分）：

- **`GET /api/projects/:projectId/subagents?mode=readonly|edit`**
  - **用途**：供前端 `@` 补全弹层与 `/agents` 状态浮层读取当前项目四源合并及权限预裁剪后的子代理目录。
  - **响应 Schema**：`subagentCatalogResponseSchema`（`200 OK`）。
  - **查询缓存与热刷新**：前端封装于 `frontend/src/use-query/subagents/use-project-subagents.ts`，`staleTime: 10_000`，配置 `meta: { refreshOnSseReconnect: true }`；当工作台创建/修改/归档 `AgentProfile` 或打开 `/agents` 浮层时主动 `invalidateQueries` 即可秒级同步最新磁盘 `.claude/agents/*.md` 与 DB 状态。
