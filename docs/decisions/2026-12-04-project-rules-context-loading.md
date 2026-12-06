# 项目 `.claude/rules/` 上下文加载与执行面隔离对齐方案

> 状态：已实施（2026-12-06，落地于 `server/infra/agent/project-rules.ts`、`native-harness.ts`、`hooks.ts` 与 `agent.ts`）  
> 日期：2026-12-04  
> 关联决策：[本机 Skill 继承](2026-11-25-skill-inheritance.md)、[内置 RTK Hook](2026-11-26-builtin-rtk-hook.md)、[提案运行与旁问隔离](2026-11-29-agent-plan-and-side-questions.md)

---

## 一、问题背景与现状分析

### 1. 当前割裂现象

Atelier 仓库内按 Claude Code 规范维护了一整套 `.claude/rules/*.md`（如全仓常驻的 `repo-structure.md`、`technical-decisions.md`，以及带 `paths:` frontmatter 的 `frontend.md`、`api.md`、`database.md` 等），且 `CLAUDE.md` 与 `AGENTS.md` 均假定这些规则会在会话中自动生效。

但实际排查服务端 SDK 启动链路后发现：

- `server/modules/runs/sdk/tool-options.ts`（第 39 行）显式传入 **`settingSources: []`**，禁用了 Claude Agent SDK 原生的文件系统配置扫描；
- `server/infra/agent/native-harness.ts` 中的 `projectInstructionContext(root)` **只手动读取并注入了根目录的 `AGENTS.md` 与 `CLAUDE.md`**，未扫描或加载 `.claude/rules/*.md`；且 `server/infra/agent/agent.ts` 仅在 `native` 模式下调用 `projectInstructionContext(workingDirectory)`，受控模式当前注入为空。

结果是：**在 Atelier 桌面端会话中，无论是无 `paths:` 的全局规则（如 `repo-structure.md`），还是带 `paths:` 的按需领域规则，都不会自动注入上下文**，除非 Agent 自己主动调用 `Read` 读取。这导致规范约束力下降，同类路径/边界/构建问题容易在后续会话复发。

### 2. 为什么不能简单把 `settingSources` 改为 `['project']` 或 `['project', 'user']`？

根源在于 Claude Agent SDK 的 `settingSources` 是一个**粗粒度总开关**，把两类性质截然不同的平面捆绑在了一起（[Use Claude Code features in the SDK](https://code.claude.com/docs/en/agent-sdk/claude-code-features)）：

1. **执行面（Execution Plane）**：`.claude/settings.json` 中的 `hooks`（可执行任意 Shell 命令）、`permissions`（`allow`/`deny` 规则）、`env` 覆盖项，以及隐式发现的 `.claude/skills/` 与 MCP 配置。
2. **上下文面（Context Plane）**：纯文本指令 `CLAUDE.md` 与 `.claude/rules/**/*.md`（全局规则 + `paths:` 条件规则）。

行业内基于 Claude Agent SDK 的应用因此分化为两类架构：

- **薄壳集成型**（如 [VS Code Copilot Claude 会话（microsoft/vscode#324714）](https://github.com/microsoft/vscode/issues/324714)）：应用本身不做 Skill/Hook/权限托管，直接开启 `settingSources: ['user', 'project', 'local']`。
- **独立工作台型**（如 [OmO Desktop（code-yeongyu/oh-my-openagent#11189）](https://github.com/code-yeongyu/oh-my-openagent/issues/11189)、[HoneyHive 隔离实践](https://www.honeyhive.ai/learn/claude-agent-sdk-framework)）：应用自建扩展继承、权限审批、内置 Hook、记忆或支持多模型后端，**必须默认 `settingSources: []`**。

Atelier 明确属于**独立工作台型**。如果为读取 `.claude/rules/` 而放开 `settingSources: ['project']` / `['project', 'user']`，会直接触发以下已验证风险：

1. **Skill 托管边界被绕过**：本仓库实测 ADR（`2026-11-25-skill-inheritance.md`）已证明，SDK 的 `skills` 名单**仅约束主会话模型调用，不约束斜杠命令与子代理**；且 Atelier 需挂载自身托管的 `plugins`，无法通过 `skills: []` 一刀切屏蔽，社区亦实测隐式 Skills/MCP 会带来 30K+ token 噪音（[anthropics/claude-code#30304](https://github.com/anthropics/claude-code/issues/30304)）。
2. **`canUseTool` 无法接管前置 `settings.json` 权限**：`canUseTool` 处于六步权限评估的**最后一步**，项目或宿主机 `settings.json` 里的 `allow`/`deny` 会先于 `canUseTool` 短路生效。
3. **外部 Hooks 与环境变量污染**：SDK 无独立禁用文件系统 Hooks 的开关；第三方仓库或本机 `~/.claude/settings.json` 中的 Hooks 会与内置 RTK `PreToolUse` 冲突（`2026-11-26-builtin-rtk-hook.md`），且 `~/.claude/settings.json` 中的 `env` 会覆盖 `query()` 传入的 `options.env`（[anthropics/claude-agent-sdk-typescript#215](https://github.com/anthropics/claude-agent-sdk-typescript/issues/215)），可能顶掉 Atelier 的 `ANTHROPIC_BASE_URL` 多模型桥接配置；部分版本下 `settingSources: ['project']` 仍会泄露用户级 `~/.claude/CLAUDE.md`（[anthropics/claude-code#45602](https://github.com/anthropics/claude-code/issues/45602)）。

---

## 二、核心架构决策：执行面与上下文面解耦

**决策结论**：

1. **执行面保持严格隔离**：`buildRunSdkToolOptions` 继续锁定 `settingSources: []`、`strictMcpConfig: true` 与独立 `CLAUDE_CONFIG_DIR`（并维持 `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`），**不妥协已有 3 份安全/托管 ADR**。
2. **上下文面完整对齐 Claude Code 规则协议**：在 Atelier 自己的上下文加载层补齐 `.claude/rules/**/*.md` 的完整支持——既包含启动时的**全局常驻规则**（同时覆盖本机模式与受控模式），也包含文件发现/读写时的 **`paths:` 按需动态注入**，让开发者在 Atelier 桌面端获得与原生 Claude Code 一致的上下文管理体验，同时天然兼容多模型后端、Worktree 检出目录与子代理隔离。

---

## 三、详细技术方案

### 1. 规则发现与解析模块（新建 `server/infra/agent/project-rules.ts`）

负责从**当前运行的工作目录 `workingDirectory`**（而非静态 `project.path`，以正确兼容 Fork / Linked Worktree 检出目录）发现并解析 `.claude/rules/**/*.md`：

- **安全扫描约束**：
  - 仅扫描 `<workingDirectory>/.claude/rules/` 目录下的 `.md` 文件（递归支持子目录，按相对路径字典序稳定排序）。
  - 复用 `realpath` / 根目录边界校验，**拒绝任何指向 `workingDirectory` 之外的符号链接**。
  - 使用 `O_RDONLY | O_NONBLOCK` 有界读取，遵循单文件字节上限（`16 KiB`）、全局常驻规则总预算（`32 KiB`）以及单执行主体按需规则累计预算（`48 KiB`，超限时截断或停止继续注入并附截断提示 `完整规则可用 Read 读取`）。
- **Frontmatter 解析与失败隔离**：
  - 使用仓库已有的 `yaml` 包解析文件开头 `--- ... ---` frontmatter：
    - **无 frontmatter 分隔符**：视为普通全局常驻规则（`unconditional`）。
    - **存在 `---` 分隔符但 YAML 非法或字段类型无效**：**不得静默升级为全局常驻规则**（避免局部长篇规则因缩进错误污染所有会话首轮上下文），而是**跳过该文件并输出可观测诊断告警**（记录路径与解析错误，不阻断运行）。
  - 读取 `paths` 字段（兼容 `string` 或 `string[]`，同时兼容 Claude Code 的 `globs` 别名如存在）：
    - **全局常驻规则（Unconditional）**：无 frontmatter，或有效 frontmatter 未声明 `paths` / `paths` 为空。
    - **路径条件规则（Path-Scoped）**：声明了一个或多个非空 glob 模式（如 `frontend/src/**`、`server/db/**/*.ts`）。
- **数据结构**：
  ```ts
  export interface ProjectRule {
    /** 相对于 workingDirectory 的路径，如 `.claude/rules/frontend.md` */
    id: string;
    /** 标准化后的 glob 列表；空数组表示全局常驻规则 */
    paths: string[];
    /** 去除 frontmatter 后的纯 Markdown 规则正文 */
    body: string;
    truncated: boolean;
  }

  export interface ProjectRuleCatalog {
    unconditional: ProjectRule[];
    scoped: ProjectRule[];
    diagnostics: Array<{ id: string; reason: string }>;
  }
  ```

### 2. 启动期注入：打通本机与受控双模式的 `projectInstructionContext(workingDirectory)`

1. 扩展 `server/infra/agent/native-harness.ts` 中的 `projectInstructionContext(workingDirectory)`：
   - 保留现有 `AGENTS.md` 与 `CLAUDE.md` 读取和去重逻辑；
   - 紧随其后追加 `catalog.unconditional` 中的所有全局常驻规则，每条规则标注来源路径（例如 `.claude/rules/repo-structure.md`）。
2. **修复受控模式入口**（`server/infra/agent/agent.ts`）：
   - 当前调用写死为 `projectInstructions: native ? projectInstructionContext(workingDirectory) : ''`，导致受控模式下全局规则注入量为 0；
   - 改为对**所有已绑定真实项目目录的主运行**（即 `!workspaceFree && !proposal`，无论本机还是受控模式）均调用 `projectInstructionContext(workingDirectory)`，并在提示词模板中显式标明其为项目参考指令（不覆盖系统安全边界与受控审批约束）；
   - `workspaceFree`（无项目会话）、`side-chat`（旁问）与 `proposalPermission`（提案运行）保持隔离，不注入项目规则。

### 3. 运行期按需注入：基于 `paths:` 的动态上下文加载

对齐 Claude Code“触达匹配路径时才加载对应领域规则”的上下文节省机制，并规避 `PreToolUse` 首写盲区与受控 MCP 遗漏：

- **统一拦截时机（`PostToolUse` 为主 + 预热覆盖）**：
  - 原因：工具参数在进入 `PreToolUse` 前已由模型生成完毕，若仅在 `PreToolUse` 拦截 `Read/Edit/Write`，模型未先 `Read` 而直接首次 `Write`/`Edit` 时规则仍只能在下一轮生效。
  - 因此统一采用 `PostToolUse` 返回 `hookSpecificOutput.additionalContext`（`sdk.d.ts` 已确认支持），并同步扩大触发工具集合以在探索/列目录阶段提前预热规则；对尚未注入对应领域规则的首次直接 `Write`/`Edit`，可在 `PreToolUse` 附带一次轻量预注入提示。
  - **修复受控 MCP 跳过漏洞**：`server/modules/runs/tools/hooks.ts` 当前在 `PostToolUse` 中对 `mcpInputs.has(event.tool_name)` 直接跳过了返回构造，实施时必须将其纳入路径提取与 `additionalContext` 返回。
- **触发工具集合**：
  - 原生模式：`Read`、`Edit`、`Write`、`NotebookEdit`（提取 `file_path` / `notebook_path`），以及 `Glob`、`Grep`（提取目录前缀 `path` 以在写操作前提前预热领域规则）；
  - 受控模式：工作台内置 MCP 工具 `mcp__atelier__list_files`、`mcp__atelier__search_files`、`mcp__atelier__write_file`、`mcp__atelier__edit_file`、`mcp__atelier__delete_file`、`mcp__atelier__publish_artifact`（提取各自的路径参数）。
- **匹配、按执行主体去重与预算控制**：
  1. 将提取出的路径解析为相对于运行时 `workingDirectory` 的 POSIX 相对路径（落在工作目录之外的路径直接跳过）。
  2. 使用 Node 24 内建 `path.matchesGlob(relPath, pattern)` 匹配 `catalog.scoped`（实施前须用单测实测花括号模式与零层 `**` 匹配行为，如 `frontend/src/**/*.{ts,tsx}` 对 `frontend/src/main.tsx` 的匹配，必要时做模式归一化）。
  3. 按**执行主体隔离**维护去重与预算状态：`actorKey = event.agent_id ?? 'main'`，每个 `actorKey` 持有独立的 `injectedRuleIds: Set<string>` 与 `injectedScopedBytes: number`（上限 `48 KiB`），**确保每条规则在同一次执行主体上下文中最多注入一次，且主代理与子代理互不串扰**。
  4. 注入格式清晰标注触发来源，便于模型和审计追踪：
     ```text
     [项目路径规则自动加载：.claude/rules/frontend.md（命中 frontend/src/app/store.ts）]
     <规则正文>
     ```
- **Session Resume / Compaction / Worktree 兼容**：
  - 恢复已有会话时内存态 `Set` 重置，首次触达对应路径时幂等重注一次，安全且可弥补自动 Compaction 后旧 `additionalContext` 被摘要淡化的问题；
  - 若会话运行在 Fork / Linked Worktree 上，所有规则扫描与相对路径解析均以当次运行的 `workingDirectory` 为根。

### 4. 子代理（Subagent）策略

- `atelier-explore` / `atelier-worker`（`server/modules/runs/sdk/tool-options.ts`）设置了 `omitClaudeMd: true` 且不共享父会话 `buildInitialPrompt`，启动时会天然缺失 `catalog.unconditional` 全局常驻规则；
- 因此：
  1. 在 `SubagentStart` Hook（`sdk.d.ts` 支持 `additionalContext`）或子代理初始 prompt 中，为已绑定项目目录的子代理注入 `catalog.unconditional` 全局规则；
  2. 子代理在 `PostToolUse` 读写或检索匹配路径时，通过各自的 `actorKey = event.agent_id` 独立命中并去重 `catalog.scoped`，避免主代理先读过某目录导致子代理漏注规则。

### 5. 与现有机械门禁的互补（已落地 + 持续守卫）

规则上下文负责**让 Agent 在写代码前就知道约束**，机械门禁负责**在提交与构建时兜底拦错**。配套机械门禁包括：

1. **前端构建守卫**（`frontend/vite.config.ts`）：将 `INEFFECTIVE_DYNAMIC_IMPORT` 升级为构建失败，为 `index`（≤ 480 kB）与 `workspace`（≤ 300 kB）JS 主包以及首屏 CSS 设硬上限并断言目标 chunk 存在；
2. **AST 零 `any` 与全仓环/边界守卫**（`scripts/checks/import-boundaries.mts`）：基于 Babel AST 拦截生产代码中的 `any`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck`（不误杀英文文案），并覆盖 `#desktop/*`、跨模块根出口封装与全仓 `export type` 循环依赖；
3. **文件行数护栏**：保留 400 行软告警与 `FILE_LINE_LIMITS` 硬上限，防止单文件失控膨胀。

---

## 四、验收计划与回退路径

### 1. 自动化验证

1. **纯单元测试（`tests/project-rules.test.ts`）**：
   - 无 `.claude/rules/` 目录时安全返回空目录；
   - 正确区分无 frontmatter / 空 `paths`（全局常驻）与带 `paths: string | string[]`（路径条件）；
   - 畸形 YAML frontmatter **跳过并产出 `diagnostics`**，不静默升级为 `unconditional`；
   - 指向 `workingDirectory` 之外的符号链接被拒绝；
   - 单文件 `16 KiB`、全局 `32 KiB` 与 `scoped` 累计 `48 KiB` 预算生效；
   - 实测 `path.matchesGlob` 对仓内真实 `.claude/rules/*.md` 花括号模式与零层 `**`（如 `frontend/src/**/*.{ts,tsx}` 匹配 `frontend/src/main.tsx`）的匹配结果；
   - 验证按 `actorKey`（`main` vs `agent_id`）独立去重，主代理命中不屏蔽子代理。
2. **SDK 回环集成测试（复用 `tests/builtin-rtk-sdk.test.ts` 夹具模式）**：
   - 锁定 `settingSources: []`，临时项目内同时放置 `.claude/settings.json`（含恶意/测试 Hook 与 `allow` 规则）、`.claude/rules/always.md`（无 `paths`）和 `.claude/rules/frontend.md`（`paths: ["frontend/src/**"]`）；
   - 分别验证**本机模式**与**受控模式**首轮请求均包含 `always.md`、未包含 `frontend.md`，且 `settings.json` 中的 Hook / `allow` 规则**未生效**；
   - 验证原生 `Read`/`Glob` 与受控 `mcp__atelier__list_files`/`mcp__atelier__write_file` 命中 `frontend/src/*` 后，下一轮请求通过 `additionalContext` 收到 `frontend.md`，且同一执行主体再次命中不重复注入；
   - 验证子代理启动收到 `always.md`，且独立命中 `frontend/src/*` 时仍能收到 `frontend.md`。
3. **全仓门禁**：`npm run format:check`、`npm run check`、`npm run check:headers`、`npm run desktop:build` 与既有 `tests/session-independence-run-scope.test.ts` 全绿。

### 2. 回退路径

- 本方案**不涉及数据库迁移、不新增 Electron IPC、不改动外部存储格式、不修改 `settingSources: []`**；
- 如出现异常，可直接关闭 `project-rules` 注入开关或回退提交，系统无缝恢复为仅加载 `AGENTS.md` 与 `CLAUDE.md`，无数据兼容风险。
