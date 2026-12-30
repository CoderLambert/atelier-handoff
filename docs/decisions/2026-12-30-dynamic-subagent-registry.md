# ADR: 统一动态子代理注册表（SubagentRegistry）、权限交集门禁与主对话 `@agent-` 引用架构

- **日期**：2026-12-30
- **状态**：已评审定稿（可按 Wave 1 → Wave 3 启动实施）
- **关联工程规格**：`docs/dynamic-subagent-registry-design.md`
- **关联实施计划**：`docs/superpowers/plans/2026-12-30-dynamic-subagent-registry.md`
- **前置 ADR**：
  - `docs/decisions/2026-12-06-unified-native-execution-and-approval.md`
  - `docs/decisions/2026-12-04-project-rules-context-loading.md`
  - `docs/decisions/2026-11-30-lexical-composer.md`
  - `docs/decisions/2026-12-30-snippet-studio-and-ai-tools.md`

---

## 1. 问题与范围

### 1.1 用户目标与当前基线事实

Atelier 当前已统一至 `@anthropic-ai/claude-agent-sdk@0.3.332` 单一原生执行内核与 `canUseTool` 审批收口，但在“领域专家 / 子代理”能力上存在三套彼此割裂的机制，且在源码层存在硬编码阻断：

1. **运行时原生子代理硬编码锁死**：
   - `server/infra/agent/subagent-run.ts:12-17` 硬编码 `agentKinds = { 'atelier-explore': 'explore', 'atelier-worker': 'worker' }` 与静态 `z.enum(['atelier-explore', 'atelier-worker'])`；
   - `server/modules/runs/sdk/tool-options.ts:119-143` 硬编码传给 SDK `Options.agents` 的 2 个条目，且将 `model` 写死为 `'inherit'`，意外架空了 `server/modules/runs/run-environment.ts:163` 已注入的 `CLAUDE_CODE_SUBAGENT_MODEL`（`provider.subagentModel`）；
   - `server/modules/runs/tools/hooks.ts:185-189` 在 `PreToolUse` 硬编码按 `actor.kind === 'explore' ? exploreTools : workerTools` 校验工具白名单，任何专职 MCP 工具（如 `mcp__atelier__snippet_*`）在子代理内调用都会直接抛出 `子任务未获此工具权限。`。
2. **工作台「智能体配置」（`AgentProfiles`）仅支持独立会话**：
   - `server/infra/agent/profiles.ts` 与 `shared/agents.ts` 已具备项目级 CRUD、版本修订快照与 GitHub 导入，但仅能新建绑定 `session.agentRevisionId` 的独立会话，无法在主对话中通过 `@agent-` 点名或交由主 Agent 动态委派。
3. **工具专员误放于 `Advisors`（主会话叠加层）**：
   - `docs/expert-advisors-design.md` 确立的 `Advisors` 适合需要完整主对话历史上下文、零额外往返的纯评审/咨询视角（如 `code-reviewer`）；
   - 但像 `snippet-architect` 这类绑定 5~6 个专属 `snippet_*` MCP 工具、多步读写闭环、主会话仅需 3 行结果摘要的**工具执行专员**，放在主会话既无法切到低价 `subagentModel`，又把多轮片段探测回执留在主会话上下文中。
4. **静态门禁与热点文件行数约束**：
   - `scripts/checks/import-boundaries/rules.mts` 锁定：`server/app.ts <= 280` 行（当前 271 行）、`server/http/** <= 350` 行（其中 `server/http/runtime-routes.ts` 当前 **349 行**，严禁再往 `runtime-routes.ts` 堆砌新路由装配代码，而 `server/http/agents/routes.ts` 仅 78 行）、`frontend/src/features/extensions/picker/picker.tsx <= 580` 行（当前 **574 行**，改造前必须先抽离纯逻辑/子模块瘦身）、新增非测试业务源码 `<= 550` 行（零豁免 `600` 行），且 `shared/`、`server/modules/runs/`、`frontend/src/features/{chat,extensions}/` 根层均受 `ROOT_FILE_ALLOWLIST` 保护。

---

## 2. 查阅来源与代表性实现对比

1. **本项目锁定依赖源码核实（`@anthropic-ai/claude-agent-sdk@0.3.332`）**：
   - 核查 `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts:40-108`（`AgentDefinition`）与 `sdk.d.ts:259-295,1899-1935`（`Options.agents` / `CanUseTool`）：
     - `AgentDefinition.model`：传 `'inherit'` 强制沿用父会话主模型；**省略 `model`（`undefined`）时才启用默认子代理模型（`CLAUDE_CODE_SUBAGENT_MODEL`）**；
     - `AgentDefinition.mcpServers`：SDK 明确声明**传入 `createSdkMcpServer()` 进程内实例已废弃并会被忽略告警**，宿主进程内 MCP（`mcp__atelier__*`）必须在顶层 `Options.mcpServers` 注册，再由各子代理通过 `AgentDefinition.tools` 白名单按需暴露子集；
     - `AgentDefinition.tools`：传 `'Skill'` 已标记废弃；且顶层 `Options.disallowedTools` 为全局黑名单，连同子代理一并移除。
2. **官方规范对照 — Anthropic Claude Code CLI Subagents（`.claude/agents/*.md`）**：
   - 考察机制：项目级 `.claude/agents/**/*.md` 与用户级 `~/.claude/agents/**/*.md` 的 YAML Frontmatter（`name`、`description`、`tools`、`disallowedTools`、`model`、`maxTurns`、`color`）+ Markdown Body 独立 System Prompt，以及输入框 `@agent-<name>` 显式点名委派语义。
   - **差异与安全裁剪**：Atelier 锁定 `settingSources: []`（见 `2026-12-06` 决策），绝不放开 SDK 隐式磁盘扫描；由服务端 `SubagentRegistry` 受控解析 `.md`，强制 `omitClaudeMd: true`，并在非 `trusted` 档位剥离 `permissionMode`、`background`、`mcpServers`、`hooks` 等可绕过工作台审批门禁的高危字段。
3. **开源代表实现 A — `anomalyco/opencode`（Agent Registry & Mode Intersection）**：
   - 考察位置：`packages/opencode/src/agent/agent.ts` 与 `packages/opencode/src/permission/`。
   - **可借鉴做法**：将智能体明确区分为 `primary`（主会话绑定）与 `subagent` / `all`（可被主会话委派或 `@` 引用），配置一份声明即可双态复用；子代理工具权限并非盲信自身声明，而是与当前会话权限策略做确定性交集裁剪，且默认禁止子代理再次套娃派发子代理。
4. **开源代表实现 B — `RooCodeInc/Roo-Code`（`.roomodes` 角色隔离与工具组收敛）**：
   - 考察位置：`src/core/config/CustomModesManager.ts` 与 `src/shared/modes.ts`。
   - **可借鉴做法**：单文件声明式角色定义、工具按能力组（read / edit / command / mcp）映射并在只读态硬性剥离写工具组；单个自定义配置文件损坏仅局部记录告警，不阻断内置角色与会话启动。

---

## 3. 候选方案对比

### 3.1 `Advisors`、`AgentProfiles` 与 `.claude/agents/*.md` 的概念边界

| 候选方案                                                                                                           | 上下文与 Prefix Cache 表现                                                                                                                       | 用户心智与生态兼容性                                                                                                       | 结论     |
| :----------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :------- |
| **方案 A：把全部 25 个 `Advisors`、`AgentProfiles` 与 `.claude/agents/*.md` 强行合并为单一 Subagent 机制**         | 纯代码审查/架构咨询类顾问失去主对话前序讨论上下文，每次都要冷启动重读文件，延迟与读文件 Token 翻倍                                               | 破坏已落地的轻量按轮顾问体验                                                                                               | **排除** |
| **方案 B：保持三套独立 UI 与两套 `snippet-architect`（既是 Advisor 又是 Subagent）**                               | 同名角色双轨并存，工具挂载条件互相打架                                                                                                           | 用户无法分辨何时选「顾问」、何时敲 `@agent-`                                                                               | **排除** |
| **方案 C：「顾问 vs 子代理」按上下文隔离正交切分 + `AgentProfiles` 与 `.claude/agents/*.md` 统一为多源智能体目录** | 同上下文咨询留给 `Advisors`（保 100% Prefix Cache）；带专属工具闭环的专员（如 `snippet-architect`）彻底迁入 `Subagents` 并切低价 `subagentModel` | 对齐 Claude Code `.claude/agents/*.md` 与 `@agent-<slug>`；工作台智能体一份定义支持「新开对话」与「主对话 `@agent-` 委派」 | **采纳** |

### 3.2 主会话 `Options.agents` 装配策略与 Prefix Cache 保护

| 候选方案                                                                                                   | Prompt Prefix Cache 影响                                                                         | 误派发率与 Token 开销                                                                                              | 结论     |
| :--------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :------- |
| **方案 A：每轮按用户提示词正则/意图动态增删 `Options.agents`**                                             | `Options.agents` 位于顶层 `Tools` Schema，每轮变动直接打穿整段长会话数十万 Token 的 Prefix Cache | 为省百余 Token 描述赔掉全量历史缓存重算成本                                                                        | **排除** |
| **方案 B：所有来源（含全部存量 `AgentProfiles`）无条件全量注入 `Options.agents`**                          | 会话内稳定                                                                                       | 存量宽泛描述的 `AgentProfiles`（如“TypeScript 助手”）会导致主 Agent 把普通对话全部多包一层子代理                   | **排除** |
| **方案 C：双轨触发（`auto` 常驻字典序稳定集 + `manual` 默认零注入，显式 `@agent-` 后会话内单调粘性挂载）** | 普通轮次 `Tools` 字节级恒定；显式 `@agent-` 最多触发 1 次单调增量，后续轮次继续 100% 命中 Cache  | `manual` 子代理平时 0 Token 占用、0 误派发；显式 `@agent-` 配合消息层 `<explicit_subagent_mention>` 达到确定性派发 | **采纳** |

### 3.3 `.claude/agents/**/*.md` 文件发现与热生效机制

| 候选方案                                                                                                                                | 资源开销与跨平台稳定性                                               | 生效及时性                                                    | 结论     |
| :-------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- | :------------------------------------------------------------ | :------- |
| **方案 A：常驻 `chokidar` 监听每个项目的 `.claude/agents/**` 与 `~/.claude/agents/**`**                                                 | 多项目切换、Git 切分支易产生句柄占用与事件风暴，增加桌面退出回收负担 | 实时推送                                                      | **排除** |
| **方案 B：按需 `stat`（目录 + 文件 `mtimeMs:size`）内存快照缓存，在 `prepareRunScope` 与 `GET /api/projects/:id/subagents` 时增量核验** | 零常驻 watcher 句柄、零退出清理负担，单次目录 `stat` `< 1ms`         | 写盘保存后下一次打开 `@` / `/agents` 或发送消息**即时热生效** | **采纳** |

---

## 4. 五分钟红队预审（Red-Team Pre-Review）

1. **抽象是否过重或伪微内核化？**
   - 否。不引入独立插件进程、不新增 npm 依赖、不做破坏性 SQLite 重构（复用现有 `subagents` 表的 `kind: 'explore' | 'worker'` 并在 JSON/宽容映射层扩展可选 `agentType` / `displayName`）。
2. **异常断连、崩溃或并发取消时，子进程、锁与定时器的清理归属是否唯一明确？**
   - 唯一明确：子代理内原生工具审批（`controlled-approval.ts:93`）与进程内 MCP 工具执行（`mcp-tools/index.ts:86`）均已绑定 `AbortSignal.any([runSignal, branchSignal(subagentId)])`；单停子代理调用 `subagents.stop(sdk, id)` 会同步 `abort()` 该分支 `AbortController`、撤销 `ToolInvocationGate` 未核销票据（`toolGate.revokeForActor(id)`）并取消 `PermissionService` 中挂起的审批单；无常驻文件 watcher 故无句柄泄漏。
3. **跨领域工具、降级模式或替代入口是否存在权限/门控绕过？**
   - 已逐项封堵 6 处绕过面：
     - **系统保留名劫持**：`atelier-explore`、`atelier-worker`、`snippet-architect` 及一切 `atelier-*` 前缀列为系统保留 ID，项目/用户文件或 `AgentProfiles` 同名时拒绝覆盖并记入 `issues[]`；
     - **符号链接越界读取**：扫描 `<project>/.claude/agents/**/*.md` 前逐级 `lstat` 校验 `.claude`、`.claude/agents` 及子目录/目标文件均非符号链接且 `realpath` 位于工作区内部，文件读取使用 `readRegularFileNoFollow`（单文件 `<= 64 KB`，最多扫描 64 个文件）；
     - **PreToolUse 二级门禁对齐**：改造 `hooks.ts:185` 从粗粒度 `exploreTools / workerTools` 升级为校验 `subagents.allowsTool(event.agent_id, event.tool_name)`（精确到本次委派锁定的工具集合），同时修复 `execute-run.ts:434` `matchesToolGate` 漏传 `agentId` 的隐患；
     - **原生 `WebFetch` SSRF 绕过**：非 `trusted` 档位下，将自定义子代理声明的 `WebFetch` / `WebSearch` 强制重写为受控 `mcp__atelier__web_fetch` / `mcp__atelier__web_search`，严禁放行原生 `WebFetch`；
     - **高危 Frontmatter 字段剥离**：非 `trusted` 档位强制忽略 `permissionMode`、`background`；所有档位强制忽略外部 `.md` 的 `mcpServers`、`hooks`、嵌套 `Agent`/`Task`/`Skill`，并固定 `omitClaudeMd: true`；
     - **父会话权限交集硬裁剪**：子代理有效工具严格等于 `子代理声明工具 ∩ 父会话当前模式已挂载且授权工具`；`workspace_free`、`/plan` 提案期与 `sideChat` 强制 `delegate = false`。
4. **能否直接复用已有依赖或成熟库？**
   - 100% 复用仓内现有 `@anthropic-ai/claude-agent-sdk@0.3.332`、`zod@4.6.7`、`#server/infra/platform/fs-safe.js`、`inspectMarkdown` Frontmatter 解析底座、Lexical `ComposerReferenceNode` 与 `ExtensionPicker`，**零新增第三方依赖**。

---

## 5. 核心决策结论

1. **四源统一 `SubagentRegistry` 与保留命名空间**：
   - 服务端新建 `server/modules/subagents/`，聚合四层来源：**① 内置系统保留层（最高保护，`atelier-*` 与内置专员不可被外部同名覆盖）**；非保留自定义 ID 按 **② 项目文件 `<project>/.claude/agents/**/*.md` > ③ 项目工作台配置 `AgentProfiles`（已配置合法 `slug` 且 `!archived`、无阻断 `issues`） > ④ 用户全局文件 `~/.claude/agents/**/*.md`（测试环境可通过 `ATELIER_USER_CLAUDE_AGENTS_DIR` 隔离覆盖）** 合并。
2. **工具专员收口与 `snippet-architect` 迁移**：
   - 将 `snippet-architect` 正式迁为首个内置声明式子代理（只开放 `snippet_list_packs`、`snippet_get_pack`、`snippet_validate` 及 `edit` 模式下的 `snippet_upsert`、`snippet_patch_items`、`snippet_delete`），同步下线 `server/modules/advisors/builtins/snippet-architect.md`；对历史草稿传入的 `advisorId: 'snippet-architect'` 在服务端透明兼容转换为显式子代理激活，确保零断层过渡。
3. **模型档位安全解析链**：
   - `frontmatter.model` 解析顺序：`'inherit'` → `'inherit'`（跟随父会话主模型）；`'subagent'` 或未指定 → `undefined`（交由 SDK 自动命中 `CLAUDE_CODE_SUBAGENT_MODEL`）；`'fast'` / `'haiku'` → `'haiku'`（命中 `ANTHROPIC_DEFAULT_HAIKU_MODEL`）；显式 `modelId` → 校验属于当前 Provider 可用模型列表则透传，否则安全回退 `undefined`（默认子代理模型）并附加非阻断诊断提示。
4. **双轨触发、会话粘性保缓存与显式 `@agent-` 路由**：
   - 仅 `invocation: 'auto'` 的子代理默认进入 `Options.agents`（按 `slug` 字典序固定排列，单条 `description <= 300` 字符，总描述预算超过 `2,000` 估算 Tokens 时在 UI 提示精简）；
   - 用户消息包含 `@agent-<slug>`（或 Lexical `kind: 'agent'` 引用）时，将该 `slug` 记入当前会话粘性激活集（保证跨轮次 `Options.agents` 与按需 MCP 工具只增不抖，保护 Prefix Cache），并在本轮用户消息前置注入 `<explicit_subagent_mention>` 引导主 Agent 精准委派。
5. **前端 `@` 统一弹层防抖锚定与 `/agents` 透明化入口**：
   - 复用 `@` 触发器提供「文件」与「子代理」双分区，将 `ExtensionPicker` 选中态从数字下标 `index` 升级为稳定 `selectedKey` 锚定，配合 `useSearchProjectFiles` `keepPreviousData` + 非空查询 `75ms` 防抖，彻底消除异步文件返回导致的回车跳项误选；
   - `ComposerReferenceNode` 扩展 `kind: 'agent'`，`turn-parts.tsx` `renderMentionText` 同步识别 `@agent-<slug>` 渲染专属智能体徽章；
   - 通过 `ExtensionPicker` `extraShortcuts` 零侵入挂载 `/agents` 命令与输入框轻量「子代理 (N)」浮层，直观展示来源层、触发方式、生效模型、裁剪后工具集与告警诊断。

---

## 6. 验证计划与回退条件

- **验证标准**：
  1. **真实 SDK `0.3.332` 探针测试**：参照 `tests/unified-approval-sdk-probe.test.ts` 用回环网关实测验证：① `AgentDefinition.model: undefined` 确实请求 `CLAUDE_CODE_SUBAGENT_MODEL`；② 自定义子代理调用 `mcp__atelier__*` 时 `task.started` 严格先于首个 `PreToolUse` 到达；③ `stopTask` 精准中止子代理内挂起的 `requireManual: true` 审批卡。
  2. **单元与红队安全测试**：覆盖保留名覆盖拦截、`.claude/agents` 软链逃逸拒绝、父会话 `readonly` 对写工具与写 MCP 的硬裁剪、原生 `WebFetch` → 受控 `mcp__atelier__web_fetch` 重写、`permissionMode`/`background`/嵌套 `Agent` 剥离、`@agent-<slug>` 粘性激活及 `ExtensionPicker` 异步文件返回不跳项。
  3. **全量门禁与双主题 UI 验收**：通过 `npm run format:check`、`npm run check`（含 `server/http/ <= 350` 行与 `picker.tsx <= 580` 行边界）、`npm run check:headers -- --base main`、`npm test`，并在无头 Chromium 明暗双主题与中英双语下实测 `@agent-` 弹层、消息徽章、`/agents` 浮层及 Snippet Studio「AI 编写」端到端闭环。
- **回退路径**：
  - 数据库存储层完全向后兼容（`subagents.kind` 仍维持 `'explore' | 'worker'`，`AgentConfig.slug` / `allowAutoDelegate` 均为可选增量字段）；
  - 若需紧急回退，仅需将 `SubagentRegistry` 收窄回内置固定列表并恢复 `snippet-architect.md` 顾问文件即可无损回滚，历史会话与 SQLite 数据无需任何逆向迁移。
