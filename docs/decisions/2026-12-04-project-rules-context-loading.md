# 项目 `.claude/rules/` 上下文加载与执行面隔离对齐方案

> 状态：待实施（设计方案已确认，建议在新特性分支实现）  
> 日期：2026-12-04  
> 关联决策：[本机 Skill 继承](2026-11-25-skill-inheritance.md)、[内置 RTK Hook](2026-11-26-builtin-rtk-hook.md)、[提案运行与旁问隔离](2026-11-29-agent-plan-and-side-questions.md)

---

## 一、问题背景与现状分析

### 1. 当前割裂现象

Atelier 仓库内按 Claude Code 规范维护了一整套 `.claude/rules/*.md`（如全仓常驻的 `repo-structure.md`、`technical-decisions.md`，以及带 `paths:` frontmatter 的 `frontend.md`、`api.md`、`database.md` 等），且 `CLAUDE.md` 与 `AGENTS.md` 均假定这些规则会在会话中自动生效。

但实际排查服务端 SDK 启动链路后发现：
- `server/modules/runs/sdk/tool-options.ts`（第 39 行）显式传入 **`settingSources: []`**，禁用了 Claude Agent SDK 原生的文件系统配置扫描；
- `server/infra/agent/native-harness.ts` 中的 `projectInstructionContext(root)` **只手动读取并注入了根目录的 `AGENTS.md` 与 `CLAUDE.md`**，未扫描或加载 `.claude/rules/*.md`。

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
2. **上下文面完整对齐 Claude Code 规则协议**：在 Atelier 自己的上下文加载层补齐 `.claude/rules/**/*.md` 的完整支持——既包含启动时的**全局常驻规则**，也包含读写文件时的 **`paths:` 按需动态注入**，让开发者在 Atelier 桌面端获得与原生 Claude Code 一致的上下文管理体验，同时天然兼容多模型后端与受控/本机双模式。

---

## 三、详细技术方案

### 1. 规则发现与解析模块（新建 `server/infra/agent/project-rules.ts`）

负责从绑定项目根目录发现并解析 `.claude/rules/**/*.md`：

- **安全扫描约束**：
  - 仅扫描 `<projectRoot>/.claude/rules/` 目录下的 `.md` 文件（递归支持子目录，按相对路径字典序稳定排序）。
  - 复用 `realpath` / 根目录边界校验，**拒绝任何指向项目根之外的符号链接**。
  - 使用 `O_RDONLY | O_NONBLOCK` 有界读取，遵循单文件字节上限（如 `16 KiB`）与全局常驻规则总预算（如 `32 KiB`，超限时截断并附截断提示 `完整规则可用 Read 读取`）。
- **Frontmatter 解析**：
  - 使用仓库已有的 `yaml` 包解析文件开头 `--- ... ---` frontmatter（无 frontmatter 或 YAML 非法时按普通无条件规则安全降级，不抛异常阻断运行）。
  - 读取 `paths` 字段（兼容 `string` 或 `string[]`，同时兼容 Claude Code 的 `globs` 别名如存在）：
    - **全局常驻规则（Unconditional）**：未声明 `paths` 或 `paths` 为空。
    - **路径条件规则（Path-Scoped）**：声明了一个或多个非空 glob 模式（如 `frontend/src/**`、`server/db/**/*.ts`）。
- **数据结构**：
  ```ts
  export interface ProjectRule {
    /** 相对于项目根的路径，如 `.claude/rules/frontend.md` */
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
  }
  ```

### 2. 启动期注入：扩展 `projectInstructionContext(root)`

修改 `server/infra/agent/native-harness.ts` 中的 `projectInstructionContext(root)`：
- 保留现有 `AGENTS.md` 与 `CLAUDE.md` 读取和去重逻辑；
- 紧随其后追加 `catalog.unconditional` 中的所有全局常驻规则，每条规则标注来源路径（例如 `.claude/rules/repo-structure.md`）；
- **仅对已绑定真实项目目录的主运行生效**；`workspaceFree`（无项目会话）、`side-chat`（旁问）与 `proposalPermission`（提案运行）保持隔离，不注入项目规则。

### 3. 运行期按需注入：基于 `paths:` 的动态上下文加载

对齐 Claude Code“触达匹配路径时才加载对应领域规则”的上下文节省机制：

- **拦截点**：复用 `server/modules/runs/tools/hooks.ts` 现有的程序化 `PreToolUse` / `PostToolUse` 钩子（不新增进程或外部依赖）。
- **触发工具集合**：
  - 原生模式：`Read`、`Edit`、`Write`、`NotebookEdit`（从 `tool_input.file_path` / `tool_input.notebook_path` 提取目标路径）；
  - 受控模式：工作台提供的受控文件读写 MCP 工具（按其路径参数提取）。
- **匹配与去重**：
  1. 将提取出的文件路径解析为相对于 `projectRoot` 的 POSIX 相对路径（落在项目根之外的路径直接跳过）。
  2. 使用 Node 24 内建 `matchesGlob(relPath, pattern)`（与 `scripts/checks/architecture.mts` 保持一致）匹配 `catalog.scoped`。
  3. 在单次运行/会话作用域内维护 `injectedRuleIds: Set<string>`，过滤掉已经注入过的规则，**确保每条规则在同一次会话中最多注入一次**（在 `PreToolUse` 阶段或 `PostToolUse` 阶段通过 SDK Hook 的 `hookSpecificOutput.additionalContext` 返回命中规则正文）。
  4. 注入格式清晰标注触发来源，便于模型和审计追踪：
     ```text
     [项目路径规则自动加载：.claude/rules/frontend.md（命中 frontend/src/app/store.ts）]
     <规则正文>
     ```
- **Session Resume / Fork 兼容**：
  - 恢复已有会话时，若不持久化 `injectedRuleIds`，最坏情况只是在恢复后的首次命中重新注入一次（幂等、安全）；后续如有需要可轻量化记录在运行元数据中。

### 4. 子代理（Subagent）策略

- `atelier-explore` / `atelier-worker` 子代理共享同一个项目根的 `ProjectRuleCatalog`；
- 子代理在 `PreToolUse` / `PostToolUse` 读写匹配文件时同样按 `paths:` 命中按需注入，避免主代理遵守规则而子代理“裸奔”改坏目录或边界。

### 5. 与现有机械门禁的互补（建议同步补齐的 3 条硬守卫）

规则上下文负责**让 Agent 在写代码前就知道约束**，机械门禁负责**在提交与构建时兜底拦错**。建议配套补齐：
1. **前端构建守卫**（`frontend/vite.config.ts` / 构建校验脚本）：将 `INEFFECTIVE_DYNAMIC_IMPORT` 升级为构建失败，并为 `index`（≤ 480 kB）和 `workspace`（≤ 300 kB）主包设硬上限；
2. **零 `any` 逃逸守卫**（`scripts/checks/import-boundaries.mts`）：禁止生产代码新增 `: any`、`as any`、`@ts-ignore`、`@ts-expect-error`；
3. **新文件硬上限**：对非声明式、非历史豁免的新建业务源文件启用 500 行硬上限。

---

## 四、验收计划与回退路径

### 1. 自动化验证
1. **纯单元测试（`tests/project-rules.test.ts`）**：
   - 无 `.claude/rules/` 目录时安全返回空目录；
   - 正确区分无 frontmatter / 空 `paths`（全局常驻）与带 `paths: string | string[]`（路径条件）；
   - 畸形 YAML frontmatter 降级为普通规则不崩溃；
   - 指向项目根外的符号链接被拒绝；
   - 超大文件按字节预算截断并保留提示；
   - `matchesGlob` 多模式匹配与同会话去重逻辑准确。
2. **SDK 回环集成测试（复用 `tests/builtin-rtk-sdk.test.ts` 夹具模式）**：
   - 锁定 `settingSources: []`，临时项目内同时放置 `.claude/settings.json`（含恶意/测试 Hook 与 `allow` 规则）、`.claude/rules/always.md`（无 `paths`）和 `.claude/rules/frontend.md`（`paths: ["frontend/src/**"]`）；
   - 验证首轮请求已包含 `always.md`，未包含 `frontend.md`，且 `settings.json` 中的 Hook / `allow` 规则**未生效**；
   - 替身模型发出 `Read("frontend/src/a.ts")` 后，验证下一轮请求通过 `additionalContext` 收到 `frontend.md`；
   - 替身模型再发出 `Read("frontend/src/b.ts")` 后，验证 `frontend.md` **不再重复注入**。
3. **全仓门禁**：`npm run format:check`、`npm run check`、`npm run check:headers`、`npm run desktop:build` 与既有 `tests/session-independence-run-scope.test.ts` 全绿。

### 2. 回退路径
- 本方案**不涉及数据库迁移、不新增 Electron IPC、不改动外部存储格式、不修改 `settingSources: []`**；
- 如出现异常，可直接关闭 `project-rules` 注入开关或回退提交，系统无缝恢复为仅加载 `AGENTS.md` 与 `CLAUDE.md`，无数据兼容风险。
