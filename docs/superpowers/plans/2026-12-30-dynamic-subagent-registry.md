# 统一动态子代理注册与主对话 `@agent-` 引用 — 工程任务拆分与波次验收计划（终审可执行版）

> **关联 ADR**：`docs/decisions/2026-12-30-dynamic-subagent-registry.md`  
> **关联设计规格**：`docs/dynamic-subagent-registry-design.md`  
> **日期**：2026-12-30  
> **执行铁律**：严格 TDD（RED → GREEN → REFACTOR）、单文件单一职责（严禁 `*-and-*` 复合文件名、`server/http/** <= 350` 行、不向 `server/app.ts` 271/280 行与 `server/http/runtime-routes.ts` 349/350 行净增行数、`picker.tsx` 先抽离减负保持 `<= 540` 行）、严守 `ROOT_FILE_ALLOWLIST`；每个 PR 独立可编译可合并，合并前必过 `npm run format:check && npm run check && npm run check:headers -- --base main && npm test`。

---

## 1. Wave 依赖图（DAG）、分支命名与正交文件边界矩阵

```text
[Wave 1: PR 1A · feat/subagent-w1/t01-subagent-contracts-registry]
(跨端 Zod v4 契约 + 四源 SubagentRegistry + 软链/保留名门禁 + 权限交集编译器 + GET /api/projects/:id/subagents)
          │
          ├──────────────────────────────────────────────────────────┐
          ▼                                                          ▼
[Wave 2: PR 1B · feat/subagent-w2/t02-runtime-dynamic-dispatch]    [Wave 2: PR 2A · feat/subagent-w2/t03-composer-agent-mentions]
(SDK 0.3.332 探针 + SubagentRun/hooks.ts 实例级白名单 +            (TanStack Query 目录 + Lexical kind:'agent' + @ 双分区 selectedKey
 粘性挂载 + snippet-architect 迁出 Advisor 闭环)                    防跳项 + turn-parts 历史气泡徽章 + 审批卡子代理身份展示)
          │                                                          │
          └────────────────────────────┬─────────────────────────────┘
                                       ▼
             [Wave 3: PR 3A · feat/subagent-w3/t04-profiles-bridge-agents-popover]
             (AgentProfiles slug/allowAutoDelegate UI 桥接 + /agents 快捷入口 +
              输入框「子代理 (N)」透明化浮层 + Snippet Studio AI 编写切换 + 双主题无头验收)
```

> **并行正交校验**：Wave 2 中 `PR 1B`（纯服务端运行时 `server/**` + `tests/**`）与 `PR 2A`（纯前端输入器/气泡 `frontend/**` + `shared/i18n/**`）的 `exclusivePaths` 与 `sharedAppendPaths` **100% 零交集**，可在双 Worktree 中完全并行推进，零合并冲突。

| 波次 / PR（推荐 3 段分支名）                                                | 独占新增/修改路径边界（`exclusivePaths`）                                                                                                                                                                                                                                                                                                                                                                                                        | 共享追加/注册路径（`sharedAppendPaths`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 热点行数守卫与核心验收门禁                                                                                                    |
| :-------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **Wave 1 · PR 1A**<br>`feat/subagent-w1/t01-subagent-contracts-registry`    | `shared/subagents/schema.ts`, `shared/subagents/mentions.ts`, `shared/subagents/index.ts`, `server/modules/subagents/types.ts`, `server/modules/subagents/builtins.ts`, `server/modules/subagents/file-loader.ts`, `server/modules/subagents/tool-compiler.ts`, `server/modules/subagents/registry.ts`, `server/modules/subagents/index.ts`, `tests/subagent-registry.test.ts`                                                                   | `shared/run/subagents.ts`（+2 可选字段）, `shared/agents.ts`（+2 可选字段）, `server/infra/agent/profiles.ts`（`agentConfig` 放行 `slug`/`allowAutoDelegate`）, `server/http/agents/routes.ts`（78 → ~125 行，≤350）, `server/http/runtime-routes.ts`（仅同行传参，保持 ≤349 行）                                                                                                                                                                                                                                                                                                      | `tests/subagent-registry.test.ts`, `npm run check:architecture`, `tsc --noEmit`                                               |
| **Wave 2 · PR 1B**<br>`feat/subagent-w2/t02-runtime-dynamic-dispatch`       | `server/infra/agent/subagent-run.ts`, `server/modules/runs/sdk/tool-options.ts`, `server/modules/runs/sdk/subagent-scope.ts`, `server/modules/runs/mcp-tools/snippet-tools.ts`, `server/modules/advisors/builtins/snippet-architect.md`（下线移除）, `tests/dynamic-subagents-sdk-probe.test.ts`, `tests/dynamic-subagent-execution.test.ts`                                                                                                     | `server/modules/runs/tools/hooks.ts`（按实例 `allowsTool` 校验，保持 ≤530 行）, `server/modules/runs/prepare-run-scope.ts`, `server/modules/runs/runner/execute-run.ts`（`matchesToolGate` 补 `agentId` 并委托 `subagent-scope.ts`，保持 ≤548 行）, `server/modules/runs/runner/start-connection.ts`, `server/modules/advisors/registry.ts`（同步移除 `snippet-architect` 内置引用，若有静态列表）, `tests/advisors.test.ts`                                                                                                                                                           | `tests/dynamic-subagents-sdk-probe.test.ts`, `tests/dynamic-subagent-execution.test.ts`, `npm run check`, `npm test`          |
| **Wave 2 · PR 2A**<br>`feat/subagent-w2/t03-composer-agent-mentions`        | `frontend/src/use-query/subagents/keys.ts`, `frontend/src/use-query/subagents/use-project-subagents.ts`, `frontend/src/use-query/subagents/index.ts`, `frontend/src/features/chat/editor/types.ts`, `frontend/src/features/chat/editor/reference-node.ts`, `frontend/src/features/extensions/picker/at-mentions.ts`, `frontend/src/features/extensions/picker/at-mentions.test.ts`, `frontend/src/features/inspector/subagent-progress-model.ts` | `frontend/src/use-query/projects/use-search-project-files.ts`（`keepPreviousData`）, `frontend/src/features/extensions/picker/picker.tsx`（抽离后降至 ≤535 行，上限 580）, `frontend/src/features/extensions/picker/completion-menu.tsx`, `frontend/src/features/extensions/picker/types.ts`, `frontend/src/features/chat/styles/composer.css`, `frontend/src/features/chat/transcript/turn-parts.tsx`（保持 ≤545 行）, `frontend/src/features/chat/transcript/turn-parts-mentions.test.ts`, `frontend/src/features/inspector/subagents.test.ts`, `shared/i18n/catalogs/extensions.ts` | `tsc -p frontend/tsconfig.json`, `npm run check:query`, `npm run check:ui`, `npm run check:i18n`, `npm run test:frontend`     |
| **Wave 3 · PR 3A**<br>`feat/subagent-w3/t04-profiles-bridge-agents-popover` | `frontend/src/features/chat/subagents/subagents-popover.tsx`, `frontend/src/features/chat/subagents/subagent-status-pill.tsx`, `frontend/src/features/chat/subagents/index.ts`, `frontend/src/features/chat/subagents/subagents-popover.test.ts`                                                                                                                                                                                                 | `frontend/src/features/agents/**`（智能体编辑表单补齐 `slug` 与「允许主对话自动按需委派」开关 + 一键复制 `@agent-<slug>`）, `frontend/src/features/chat/composer/composer.tsx`（保持 ≤255 行，上限 260）, `frontend/src/features/chat/composer/use-composer-controller.ts`, `frontend/src/app/workspace/overlays.tsx`（Snippet Studio `onAskAi` 切为 `@agent-snippet-architect `）, `shared/i18n/catalogs/chat.ts`, `shared/i18n/catalogs/extensions.ts`                                                                                                                               | `npm run format:check`, `npm run check`, `npm run check:headers -- --base main`, `npm test`, 无头 Chromium 明暗双主题截图验收 |

---

## 2. 分波次实施细则与 TDD 测试矩阵

### Wave 1 · PR 1A：跨端契约、四源 `SubagentRegistry` 与安全权限交集编译器

#### Step 1A.1 — 跨端 Zod v4 契约与显式 `@agent-` 解析纯函数（TDD）

- **目标文件**：`shared/subagents/{schema,mentions,index}.ts`、`shared/run/subagents.ts`、`shared/agents.ts`。
- **实施要点**：
  1. 使用 `zod@4.6.7`（`z.strictObject` / `z.int()`）定义 `subagentSlugSchema`、`subagentCatalogItemSchema`、`subagentCatalogIssueSchema`、`subagentCatalogResponseSchema`。
  2. 在 `shared/subagents/mentions.ts` 实现纯函数 `extractExplicitSubagentMentions(text: string): string[]`（跳过 fenced code blocks 与行内反引号，提取去重后的 `@agent-<slug>` 列表）与 `estimateDescriptionTokens(text: string): number`。
  3. 在 `shared/run/subagents.ts` 增量添加可选 `agentType?: string`、`displayName?: string`；在 `shared/agents.ts` 与 `server/infra/agent/profiles.ts` 增量支持可选 `slug`（带唯一性与保留名校验）和 `allowAutoDelegate`（默认 `false`）。

#### Step 1A.2 — 安全磁盘扫描器、`stat` 快照缓存与四源合并注册表（TDD）

- **目标文件**：`server/modules/subagents/{types,builtins,file-loader,tool-compiler,registry,index}.ts`、`tests/subagent-registry.test.ts`。
- **实施要点**：
  1. **`builtins.ts`**：定义 3 个内置保留子代理：
     - `atelier-explore`（`invocation: 'auto'`, `kind: 'explore'`, `requestedModel: 'subagent'`）；
     - `atelier-worker`（`invocation: 'auto'`, `kind: 'worker'`, `requestedModel: 'inherit'`）；
     - `snippet-architect`（`invocation: 'auto'`, `kind: 'worker'`, `requestedModel: 'subagent'`, 复用原 `snippet-architect.md` 精炼 System Prompt，声明工具精确限定为 `snippet_list_packs`、`snippet_get_pack`、`snippet_validate`、`snippet_upsert`、`snippet_patch_items`、`snippet_delete`）。
  2. **`file-loader.ts`**：
     - 扫描 `<projectRoot>/.claude/agents/**/*.md` 与 `$ATELIER_USER_CLAUDE_AGENTS_DIR ?? ~/.claude/agents/**/*.md`；
     - 逐级 `lstat` 拒绝任何符号链接目录或符号链接文件，核验 `realpath` 位于根目录内，使用 `readRegularFileNoFollow` 读取（单文件 `<= 64 KB`，单源最多 `64` 个 `.md`，深度 `<= 4`）；
     - 基于目录与文件 `mtimeMs:size` 做内存缓存，零 `chokidar` 常驻句柄；
     - 复用 `inspectMarkdown` 解析 YAML Frontmatter，剥离 `permissionMode`、`background`（非 `trusted` 时）、`mcpServers`、`hooks`。
  3. **`tool-compiler.ts`**：实现设计文档第 4.1–4.2 节的 `compileSubagentTools()`（剔除 `Agent`/`Task`/`Skill`、重写受控 `WebFetch`/`WebSearch`、父会话 `readonly` 裁剪一切写工具与写 MCP）与 `resolveSubagentSdkModel()`（`'subagent'` → `undefined` 以激活 `CLAUDE_CODE_SUBAGENT_MODEL`；未知第三方 `modelId` 回退 `undefined` 并记录 `MODEL_FALLBACK`）。
  4. **`registry.ts`**：按 `内置保留名拦截 → 项目文件 → AgentProfiles → 用户全局文件 → 内置底座` 合并，输出前端可读目录 `listForProject()` 与运行时快照 `resolveForRun()`。
- **TDD 红灯测试矩阵（`tests/subagent-registry.test.ts`）**：
  - ① `.claude/agents/atelier-explore.md` 与 `.claude/agents/snippet-architect.md` 同名覆盖被拒绝并产生 `RESERVED_SUBAGENT_NAME` issue；
  - ② `.claude/agents/leak.md` 指向仓外文件的软链及 `.claude/agents` 目录软链均被拒绝并产生 `SYMLINK_REJECTED` issue；
  - ③ 单个损坏 YAML 不影响其余子代理加载；修改 `.md` 内容后二次调用无需重启即时热更新；
  - ④ 非 `trusted` 下自定义 `.md` 声明 `tools: [Read, WebFetch, Write, Bash, Agent], permissionMode: bypassPermissions`：在父会话 `readonly` 下精确裁剪为 `['Read', 'mcp__atelier__web_fetch']`，`Agent` 与 `permissionMode` 被彻底剥离；
  - ⑤ 模型解析：`model: subagent` 编译为 `undefined`，`model: inherit` 编译为 `'inherit'`，未知网关模型安全回退并产出 `MODEL_FALLBACK`。

#### Step 1A.3 — 复合挂载 `GET /api/projects/:id/subagents`

- **源码锚点**：`server/http/agents/routes.ts`（78 行）、`server/http/runtime-routes.ts`（349 行）。
- **实施要点**：在 `createAgentRoutes(agents, subagents?)` 中匹配 `GET /api/projects/:projectId/subagents?mode=readonly|edit`，用 `subagentCatalogResponseSchema` 校验输出；`runtime-routes.ts` 保持 **≤ 349 行**。

---

### Wave 2 · PR 1B：运行时动态派发、`PreToolUse` 实例级门禁与 `snippet-architect` 闭环

#### Step 1B.1 — 真实 SDK `0.3.332` 动态子代理与 MCP 审批探针（TDD）

- **目标文件**：`tests/dynamic-subagents-sdk-probe.test.ts`（参照 `tests/unified-approval-sdk-probe.test.ts` 回环 `/v1/messages` 网关）。
- **实测锁定 3 项事实**：
  1. `AgentDefinition` 省略 `model`（`undefined`）时，子代理请求确实发往 `CLAUDE_CODE_SUBAGENT_MODEL`，而主会话请求发往 `ANTHROPIC_MODEL`；
  2. 自定义 `subagent_type: 'snippet-architect'` 调用顶层 `mcp__atelier__*` 工具时，`agentTaskFrames.started` 先于首个子代理 `PreToolUse` 到达，`event.agent_id` 准确映射；
  3. 子代理挂起在 `requireManual: true` 审批期间调用 `subagents.stop(sdk, subagentId)`，仅取消该子代理审批卡，父运行正常收尾。

#### Step 1B.2 — 动态化 `SubagentRun`、`tool-options.ts` 与 `hooks.ts` 实例白名单

- **源码锚点**：`server/infra/agent/subagent-run.ts:12-17,114-158`、`server/modules/runs/sdk/tool-options.ts:119-143`、`server/modules/runs/tools/hooks.ts:185-189`、`server/modules/runs/runner/execute-run.ts:433-434`。
- **实施要点**：
  1. `SubagentRun` 构造函数接收本轮已编译的 `allowedSubagents: ReadonlyMap<string, CompiledRunSubagent>`；`reserve()` 动态校验 `allowedSubagents.has(args.subagent_type)`，在 `Task` 中记录 `allowedTools: ReadonlySet<string>`、`agentType`、`displayName`，并在 `journal.startSubagent(...)` 落库 `agentType` 与 `displayName`。
  2. `subagents.actor(sdkAgentId)` 返回 `{ id, kind, agentType, allowedTools }`；`hooks.ts:185` 改为 `if (actor && !actor.allowedTools.has(event.tool_name)) throw new Error('子任务未获此工具权限。');`（彻底解除只能用 `exploreTools`/`workerTools` 的硬编码限制，同时防止跨子代理工具串权）。
  3. 修复 `execute-run.ts:434`：`matchesToolGate` 接收并透传 `agentId` 给 `appToolId(useId, agentId)`；将动态子代理会话粘性集合推导抽至 `server/modules/runs/sdk/subagent-scope.ts`，确保 `execute-run.ts` 总行数 **< 548 行**。
  4. `buildRunSdkToolOptions` 接收字典序排好序的 `agents: Record<string, AgentDefinition>`。

#### Step 1B.3 — 粘性激活、`<explicit_subagent_mention>` 路由与 `snippet-architect` 顾问迁出

- **源码锚点**：`server/modules/runs/prepare-run-scope.ts`、`server/modules/runs/mcp-tools/snippet-tools.ts:62-70`、`server/modules/advisors/builtins/snippet-architect.md`。
- **实施要点**：
  1. 从当前会话已持久化的 `subagents` 记录提取历史 `agentType` 集合，并入本轮 `extractExplicitSubagentMentions(request.text)`（以及兼容转换旧请求 `request.advisorId === 'snippet-architect'`），形成单调只增的 `stickySubagentSlugs`。
  2. 当本轮存在显式 `@agent-<slug>` 引用且目标子代理可用时，在 `resolvedInput` 消息层前置注入 `<explicit_subagent_mention>` 提示块。
  3. 更新 `shouldRegisterSnippetTools`：当 `activeSubagentSlugs.has('snippet-architect')`、命中 `SNIPPET_INTENT_PATTERN` 或历史工具含 `snippet_` 时挂载 `snippet_*` MCP 工具。
  4. 删除 `server/modules/advisors/builtins/snippet-architect.md` 并更新 `tests/advisors.test.ts` 计数/断言，新增 `tests/dynamic-subagent-execution.test.ts` 覆盖端到端委派、权限裁剪与旧 `advisorId` 兼容转发。

---

### Wave 2 · PR 2A（与 PR 1B 并行）：前端 `@` 双分区 `selectedKey` 防跳项、Lexical 节点与气泡徽章

#### Step 2A.1 — TanStack Query 子代理目录与文件搜索平滑防闪

- **目标文件**：`frontend/src/use-query/subagents/{keys,use-project-subagents,index}.ts`、`frontend/src/use-query/projects/use-search-project-files.ts`。
- **实施要点**：
  1. 封装 `useProjectSubagents(projectId, mode, enabled)`，请求 `/api/projects/:id/subagents?mode=...`，使用 `subagentCatalogResponseSchema` 校验并声明 `meta: { refreshOnSseReconnect: true }`。
  2. 为 `useSearchProjectFiles` 添加 `placeholderData: keepPreviousData`，消除连续输入时文件列表闪空导致的布局高度塌陷。

#### Step 2A.2 — 抽离 `picker/at-mentions.ts`（`picker.tsx` 瘦身）与 Lexical `kind: 'agent'`（TDD）

- **源码锚点**：`frontend/src/features/extensions/picker/picker.tsx`（**574/580 行**）、`frontend/src/features/chat/editor/{types,reference-node}.ts`。
- **实施要点**：
  1. 扩展 `ComposerEditorReferenceValue['kind']` 支持 `'agent'`，在 `composer.css` 补齐 `.composer-inline-agent` 语义色胶囊样式（使用语义 CSS 变量，零硬编码 `#hex`）。
  2. 新建 `frontend/src/features/extensions/picker/at-mentions.ts` 承载 `@` 分区过滤、排序、`75ms` 非空防抖词计算与 `resolveAnchoredSelectionKey()` 纯函数，顺带将 `picker.tsx` 内原 `fileRows` 映射抽入该文件，使 `picker.tsx` 行数降至 **≤ 535 行**。
  3. **TDD 测试矩阵（`picker/at-mentions.test.ts`）**：
     - ① 输入 `@src/app`、`@foo.ts`、`@app:L12` 时子代理列表 100% 隐藏；
     - ② 输入 `@` 或 `@app` 时文件分区排第一且默认 `selectedKey` 指向首个文件；
     - ③ 输入 `@agent`、`@agent-snip` 或 `@snip` 时子代理置顶且默认高亮 `agent:snippet-architect`；
     - ④ 模拟异步文件列表晚 50ms 到达插入顶部/底部时，已锁定的 `selectedKey` 不跳变（防 Enter 误选）。

#### Step 2A.3 — 历史对话气泡 `@agent-<slug>` 徽章与审批卡子代理身份

- **源码锚点**：`frontend/src/features/chat/transcript/turn-parts.tsx:118-158`、`frontend/src/features/inspector/subagent-progress-model.ts:25-45`。
- **实施要点**：
  1. 在 `turn-parts.tsx` 的 `renderMentionText` 优先识别 `@agent-([a-z0-9]+(?:-[a-z0-9]+)*)` 渲染 `.composer-agent-mention-badge`（`Bot` 图标 + `@agent-` + `<strong>{slug}</strong>`），在 `turn-parts-mentions.test.ts` 补充代码块内不误渲染、标点边界、与 `@README.md` 混排用例。
  2. 在 `permissionSubagentSource` 透出 `subagent?.displayName` 与 `subagent?.agentType`，使子代理触发的人工审批卡清晰展示专职子代理名称。

---

### Wave 3 · PR 3A：`AgentProfiles` UI 双向打通、`/agents` 透明化浮层与双主题验收

#### Step 3A.1 — `AgentProfiles` 编辑表单扩展 `slug` 与主对话委派开关

- **目标文件**：`frontend/src/features/agents/**`。
- **实施要点**：
  1. 在工作台「智能体」新建/编辑表单增加可选「主对话引用标识（`@agent-<slug>`）」（支持从英文名自动建议 kebab-case、实时校验保留词冲突）与「允许主对话自动按需委派」（Switch，默认关闭并附简明说明：关闭时仅在手动输入 `@agent-<slug>` 时调用，零日常 Token 开销）。
  2. 智能体卡片增加一键「复制 `@agent-<slug>`」快捷按钮；保存/归档 Profile 时同步 `invalidateQueries({ queryKey: subagentKeys.project(projectId) })`。

#### Step 3A.2 — `/agents` 斜杠命令与输入框「子代理 (N)」透明化浮层

- **目标文件**：`frontend/src/features/chat/subagents/{subagents-popover,subagent-status-pill,index}.ts(x)`、`frontend/src/features/chat/composer/{composer.tsx,use-composer-controller.ts}`。
- **实施要点**：
  1. **严守 `composer.tsx <= 260` 行红线**：工具栏仅挂载单行 `<SubagentStatusPill ... />` 组件，所有浮层结构封装在 `frontend/src/features/chat/subagents/` 内；所有悬浮提示一律使用 `AppTooltip`（零原生 `title=`）。
  2. 通过 `ExtensionPicker` 的 `extraShortcuts` 注入 `/agents` 快捷项，回车即打开同一 `SubagentsPopover` 并自动清空 `/agents` 临时输入。
  3. 浮层完整展示：四源徽章、触发方式（自动 / 仅 `@`）、生效模型、裁剪后工具集、自动描述 Token 预算条、折叠 `issues[]` 告警，以及点击任意条目直接向 Lexical 光标处插入 `@agent-<slug> ` 引用节点。

#### Step 3A.3 — Snippet Studio「AI 编写」切换与全量双主题真机/无头验收

- **源码锚点**：`frontend/src/app/workspace/overlays.tsx:180-192`。
- **实施要点**：
  1. 将 `SnippetStudioDialog` 的 `onAskAi` 从写入 `advisorId: 'snippet-architect'` 更新为向目标会话草稿写入 `@agent-snippet-architect ${prompt}`（保留 `advisorId: undefined` 与项目下 `mode: 'edit'`）。
  2. 补齐 `shared/i18n/catalogs/{chat,extensions}.ts` 中英文双语词条。
  3. 构建并使用无头 Chromium 在 **Light / Dark 双主题** 与 **中 / 英双语** 下完成真实 DOM 渲染与截图核验：验证 `@` 弹层双分区、`@agent-snippet-architect` 输入框胶囊与消息气泡徽章、`/agents` 状态浮层无溢出截断且 Console 0 报错。

---

## 3. 并行分支编排工作台可直接导入的波次 JSON

> 按 `docs/branch-wave-task-splitting-guide.md` 规范生成，可直接复制粘贴至 Atelier「并行分支编排工作台 → 导入 JSON」（默认以 `planning` / `draft` 安全草稿态创建，待人工核对后按波次启动）：

```json
{
  "defaultParentBranch": "main",
  "designDocPath": "docs/dynamic-subagent-registry-design.md",
  "devStandards": [
    "严格 TDD（Red -> Green -> Refactor）：先编写失败单测确认红灯原因正确，再写最小实现至绿灯，严禁无测试提交行为变更。",
    "严格 TypeScript 与 Schema-first SSOT：禁止 any、as never、@ts-ignore、非空断言 ! 与新增 as unknown as；跨端契约统一由 Zod v4（z.strictObject / z.int）单源推导。",
    "严守架构与行数边界：统一用路径别名（#server/*、#shared/*、@/*、@features/*、@components/*、@shared/*），禁 ../../、禁 *-and-* 文件名、禁 export *；遵守 ROOT_FILE_ALLOWLIST 与行数红线（server/app.ts<=280、server/http/**<=350、picker.tsx<=580、composer.tsx<=260、新增业务源码<=550）。",
    "UI 规范与双主题实测：涉及前端改动必读 DESIGN.md，复用 @components/ui/* 与 AppTooltip（零原生 title=、零硬编码 #hex），同步补齐中英双语 i18n，并用无头 Chromium 完成明暗双主题真实 DOM 渲染截图验收（Console 0 报错）。",
    "全量门禁与独立审查：提交推送前跑通 npm run format:check、npm run check、npm run check:headers -- --base origin/main 与相关单测，更新变更文件 @file/@implementation/@updated 维护头，并完成独立代码审查清零 Critical/Important 问题。"
  ],
  "waves": [
    {
      "title": "Wave 1 · 跨端契约、四源 SubagentRegistry 与权限交集编译器",
      "tasks": [
        {
          "id": "t01-subagent-contracts-registry",
          "title": "跨端契约、四源 SubagentRegistry、安全磁盘加载与 GET /api/projects/:id/subagents",
          "branchName": "feat/subagent-w1/t01-subagent-contracts-registry",
          "exclusivePaths": [
            "shared/subagents/**",
            "server/modules/subagents/**",
            "tests/subagent-registry.test.ts"
          ],
          "sharedAppendPaths": [
            "shared/run/subagents.ts",
            "shared/agents.ts",
            "server/infra/agent/profiles.ts",
            "server/http/agents/routes.ts",
            "server/http/runtime-routes.ts"
          ],
          "verificationCommands": [
            "node --import tsx --test tests/subagent-registry.test.ts",
            "npm run check",
            "npm run check:headers -- --base origin/main",
            "npm run format:check"
          ],
          "promptText": "按 docs/dynamic-subagent-registry-design.md 第 2~4、6 节与计划 PR 1A 实施：1) 在 shared/subagents/ 建立 Zod v4 契约与 @agent-<slug> 提取纯函数，在 shared/run/subagents.ts 兼容扩展可选 agentType/displayName，在 shared/agents.ts 与 profiles.ts 扩展可选 slug/allowAutoDelegate；2) 在 server/modules/subagents/ 实现内置底座（atelier-explore, atelier-worker, snippet-architect）、逐级 lstat 防软链 .claude/agents 文件加载器（stat 快照缓存免 watcher）、系统保留名防覆盖拦截、工具别名重写（WebFetch->mcp__atelier__web_fetch）与父会话权限交集编译器、模型档位解析器（subagent->undefined 激活 CLAUDE_CODE_SUBAGENT_MODEL）；3) 在 server/http/agents/routes.ts 挂载 GET /api/projects/:id/subagents（保持 runtime-routes.ts <= 349 行）；4) 先写 tests/subagent-registry.test.ts 覆盖保留名劫持、软链越界、只读裁剪、模型回退与热生效，跑通全量门禁后提交并推送到目标分支。"
        }
      ]
    },
    {
      "title": "Wave 2 · 后端动态派发门禁与前端 @agent- 引用并行落地",
      "tasks": [
        {
          "id": "t02-runtime-dynamic-dispatch",
          "title": "SDK 0.3.332 探针、运行时动态派发、hooks 实例白名单与 snippet-architect 迁出 Advisor",
          "branchName": "feat/subagent-w2/t02-runtime-dynamic-dispatch",
          "exclusivePaths": [
            "server/infra/agent/subagent-run.ts",
            "server/modules/runs/sdk/tool-options.ts",
            "server/modules/runs/sdk/subagent-scope.ts",
            "server/modules/runs/mcp-tools/snippet-tools.ts",
            "server/modules/advisors/builtins/snippet-architect.md",
            "tests/dynamic-subagents-sdk-probe.test.ts",
            "tests/dynamic-subagent-execution.test.ts"
          ],
          "sharedAppendPaths": [
            "server/modules/runs/tools/hooks.ts",
            "server/modules/runs/prepare-run-scope.ts",
            "server/modules/runs/runner/execute-run.ts",
            "server/modules/runs/runner/start-connection.ts",
            "server/modules/advisors/registry.ts",
            "tests/advisors.test.ts"
          ],
          "verificationCommands": [
            "node --import tsx --test tests/dynamic-subagents-sdk-probe.test.ts tests/dynamic-subagent-execution.test.ts tests/advisors.test.ts",
            "npm run check",
            "npm run check:headers -- --base origin/main",
            "npm run format:check"
          ],
          "promptText": "按 docs/dynamic-subagent-registry-design.md 第 4 节与计划 PR 1B 实施：1) 编写 tests/dynamic-subagents-sdk-probe.test.ts 实测验证 SDK 0.3.332 自定义 agents 省略 model 命中 CLAUDE_CODE_SUBAGENT_MODEL、started 先于 PreToolUse 时序及子代理 MCP 审批单分支 stopTask 中止；2) 改造 SubagentRun 按本次 Run 编译白名单动态校验 subagent_type 并保存实例级 allowedTools/agentType/displayName；3) 将 hooks.ts:185 升级为 actor.allowedTools 精确校验，修复 execute-run.ts:434 matchesToolGate 漏传 agentId（保持 execute-run.ts < 548 行）；4) 实现会话单调粘性激活 stickySubagentSlugs 与 <explicit_subagent_mention> 注入，升级 shouldRegisterSnippetTools，下线 advisors/builtins/snippet-architect.md 并对旧 advisorId='snippet-architect' 透明兼容转发；5) 跑通全量门禁与单测后提交并推送到目标分支。"
        },
        {
          "id": "t03-composer-agent-mentions",
          "title": "前端 TanStack Query 目录、@ 双分区 selectedKey 防跳项、Lexical 节点与气泡徽章",
          "branchName": "feat/subagent-w2/t03-composer-agent-mentions",
          "exclusivePaths": [
            "frontend/src/use-query/subagents/**",
            "frontend/src/features/chat/editor/types.ts",
            "frontend/src/features/chat/editor/reference-node.ts",
            "frontend/src/features/extensions/picker/at-mentions.ts",
            "frontend/src/features/extensions/picker/at-mentions.test.ts",
            "frontend/src/features/inspector/subagent-progress-model.ts"
          ],
          "sharedAppendPaths": [
            "frontend/src/use-query/projects/use-search-project-files.ts",
            "frontend/src/features/extensions/picker/picker.tsx",
            "frontend/src/features/extensions/picker/completion-menu.tsx",
            "frontend/src/features/extensions/picker/types.ts",
            "frontend/src/features/chat/styles/composer.css",
            "frontend/src/features/chat/transcript/turn-parts.tsx",
            "frontend/src/features/chat/transcript/turn-parts-mentions.test.ts",
            "frontend/src/features/inspector/subagents.test.ts",
            "shared/i18n/catalogs/extensions.ts"
          ],
          "verificationCommands": [
            "npm run test:frontend",
            "npm run check",
            "npm run check:headers -- --base origin/main",
            "npm run format:check"
          ],
          "promptText": "按 docs/dynamic-subagent-registry-design.md 第 5.1~5.2 节与计划 PR 2A 实施：1) 在 frontend/src/use-query/subagents/ 封装 useProjectSubagents（含 refreshOnSseReconnect: true），为 useSearchProjectFiles 增加 keepPreviousData；2) 扩展 ComposerReferenceNode 支持 kind: 'agent' 与语义色胶囊样式；3) 新建 picker/at-mentions.ts 抽离 @ 双分区过滤排序、非空 75ms 防抖及 selectedKey 锚定防跳项逻辑（将 picker.tsx 降至 <= 535 行），编写 at-mentions.test.ts 覆盖路径短路、默认文件置顶、@agent 置顶与异步文件返回不跳项；4) 在 turn-parts.tsx renderMentionText 支持 @agent-<slug> 历史消息徽章，并在 permissionSubagentSource 透出子代理 displayName/agentType；5) 跑通全量门禁、双语 i18n 与无头双主题渲染核验后提交并推送到目标分支。"
        }
      ]
    },
    {
      "title": "Wave 3 · AgentProfiles 双向桥接、/agents 状态浮层与端到端收口",
      "tasks": [
        {
          "id": "t04-profiles-bridge-agents-popover",
          "title": "AgentProfiles slug UI 桥接、/agents 快捷入口、子代理透明化浮层与 Snippet Studio 接线",
          "branchName": "feat/subagent-w3/t04-profiles-bridge-agents-popover",
          "exclusivePaths": ["frontend/src/features/chat/subagents/**"],
          "sharedAppendPaths": [
            "frontend/src/features/agents/**",
            "frontend/src/features/chat/composer/composer.tsx",
            "frontend/src/features/chat/composer/use-composer-controller.ts",
            "frontend/src/app/workspace/overlays.tsx",
            "shared/i18n/catalogs/chat.ts",
            "shared/i18n/catalogs/extensions.ts"
          ],
          "verificationCommands": [
            "npm test",
            "npm run check",
            "npm run check:headers -- --base origin/main",
            "npm run format:check"
          ],
          "promptText": "按 docs/dynamic-subagent-registry-design.md 第 5.3 节与计划 PR 3A 实施：1) 在工作台智能体配置表单补齐可选 slug（实时校验 kebab-case 与保留词）和 allowAutoDelegate 开关（默认 false）及一键复制 @agent-<slug>；2) 在 frontend/src/features/chat/subagents/ 实现 SubagentStatusPill 与 SubagentsPopover（展示四源徽章、触发模式、生效模型、裁剪后工具、描述 Token 预算、折叠 issues[] 及点击插入 @agent-<slug>），保持 composer.tsx <= 255 行且一律使用 AppTooltip；3) 经 ExtensionPicker extraShortcuts 零侵入挂载 /agents 命令；4) 将 overlays.tsx 中 SnippetStudioDialog onAskAi 切换为插入 @agent-snippet-architect ；5) 完成全量门禁、单测与无头 Chromium 明暗双主题 + 中英双语截图验收后提交并推送到目标分支。"
        }
      ]
    }
  ]
}
```
