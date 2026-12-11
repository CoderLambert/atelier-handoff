# Atelier 专家顾问（Expert Advisors）产品与架构设计文档

本文档定义 Atelier 工作台 **专家顾问（Expert Advisors）** 功能的 PRD、概念边界、数据契约、模块依赖边界与可扩展架构。目标是在不与现有 Rules、Skills、AgentProfile、Subagents 体系冲突的前提下，提供一套**面向专业领域问答与结构化任务处理、且便于持续扩展**的专家能力底座。

---

## 1. 背景与产品定位

### 1.1 解决的问题

通用对话助手在面对高专业度场景（如系统架构权衡、PR 安全与性能审查、慢查询定位、产品方案评审、数据分析、最小改动修 Bug）时，往往存在三类痛点：

1. **视角发散、标准不稳**：缺少明确的领域红线（Critical Rules）和分级检查清单（Checklist），容易遗漏关键风险或泛泛而谈。
2. **咨询与执行边界模糊**：用户只想做「只读评估/方案权衡」时，模型可能直接改文件；用户需要「按规范落地任务」时，模型又可能只输出空泛建议。
3. **静态提示词难以治理**：如果像 `agency-agents` 那样一次性平铺上百个角色文件，会导致上下文膨胀、选人困难、工具权限不可控，以及本地自定义后无法平滑升级。

### 1.2 核心定位与设计原则

- **服务两类核心场景**：
  - **专业领域问答与评审（`advisory`）**：只读分析、方案权衡、代码/架构/安全/性能/产品/数据审查与专业知识答疑（同时支持项目内会话与 `workspace_free` 无项目助手）。
  - **结构化任务处理（`execution`）**：在明确工具权限和红线约束下，按 Checklist 推进实施并输出可验证交付物。
- **四条架构原则**：
  1. **克制与高信号**：内置只保留高频精选专家（首批 10 个，覆盖工程与通用专业领域），单个专家提示词控制在 **400–800 Tokens**，聚焦职责、红线、检查清单与输出契约，拒绝冗长角色扮演修辞。
  2. **权限收敛优先**：专家能力只能**收紧或显式声明**所需范围，绝不可突破会话原有安全边界。
  3. **数据驱动、零侵入扩展**：新增专家、领域、场景组合包（Pack）、外部导入源或 UI 输出模板，均通过声明式配置或注册表接入，无需修改核心运行链路。
  4. **严格模块边界**：完全对齐仓库 `.dependency-cruiser.cjs` 依赖规则，保持 `shared/` 纯净，跨模块调用只走根 `index.ts`。

---

## 2. 概念边界划分（与现有体系的关系）

为防止功能重叠和职责混乱，明确以下 5 个核心概念的边界：

| 概念               | 所在位置                                        | 关注维度                                     | 生命周期与作用范围                       | 职责边界                                                                                 |
| ------------------ | ----------------------------------------------- | -------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Rules**          | `.claude/rules/*.md`                            | 仓库级硬约束（What must hold）               | 项目内常驻生效                           | 规定项目规范、依赖边界、编码红线；无角色视角、不可按轮次切换                             |
| **Skills**         | `server/modules/skills/`                        | 可复用工作法（How to do）                    | 按需加载                                 | 封装具体操作步骤、脚本与领域流程；可被普通会话或任意专家复用                             |
| **AgentProfile**   | `shared/agents.ts` / `features/agents/`         | 持久化智能体配置（Long-lived persona）       | 项目级版本化实体，**整段会话持久化绑定** | 面向固定配置的专属智能体（含版本快照、MCP 绑定、启动词等）                               |
| **Expert Advisor** | `shared/advisors/` & `server/modules/advisors/` | **轻量专家契约（Who + Checklist + Policy）** | **按轮次/随时挂载卸载，不绑定整段会话**  | 面向专业问答与任务处理的领域视角、红线、分级清单、权限策略与输出契约                     |
| **Subagent**       | `shared/run/subagents.ts`                       | 运行时隔离执行体（Execution isolation）      | 单次 Run 内的子任务                      | 负责隔离上下文并执行具体探索（`explore`）或实施（`worker`）；多专家会诊时由 Advisor 驱动 |

### 协作关系总览

```mermaid
flowchart LR
  User["用户请求 / 选择专家"] --> Session["主会话 (Main Run)"]
  Advisor["Expert Advisor / Pack<br/>(契约: 职责·红线·清单·权限)"] --> Resolver["Advisor Resolver<br/>(解析与权限交集收敛)"]
  Rules["项目 Rules<br/>(常驻硬约束)"] --> Scope["Run Execution Scope"]
  Skills["Skills<br/>(按需工作法)"] --> Scope
  Resolver --> Scope
  Scope -->|"单专家会话"| MainAgent["主 Agent 执行 / 答疑"]
  Scope -->|"多专家会诊 (Pack)"| Subagents["并行只读 Subagents<br/>(独立上下文)"]
  Subagents --> MainAgent
  MainAgent -->|"可选结构化展示"| GenUI["render_ui<br/>(弱引用模板, 可降级 Markdown)"]
```

**边界铁律**：

- **Advisor 不替代 Rules**：项目级底线规范继续留在 `.claude/rules/`，Advisor 只承载领域专业判断与任务工作流。
- **Advisor 不重复造 Skills**：具体工具链操作（如发布流程、PDF 处理、数据库迁移步骤）留在 Skills，Advisor 仅通过 `recommendedSkills` 引用。
- **Advisor 不内置执行引擎**：单专家直接作为 `RunOverlay` 注入主会话；多专家并行会诊直接复用现有 Subagent 运行机制。
- **Advisor 复用现有能力枚举**：`mode` 与 `capabilities` 直接复用 `shared/agents.ts` 中的 `Mode`（`'readonly' | 'edit'`）与 `AgentCapability`，不另建平行权限模型。

---

## 3. 产品功能设计（PRD）

### 3.1 运行模式（Phase 1 聚焦二元模式）

| 模式                        | `mode` 映射                                                | 默认能力边界                                       | 典型场景                                                                    | 阶段    |
| --------------------------- | ---------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------- | ------- |
| **`advisory`（专业咨询）**  | `readonly`                                                 | `read`, `search`, `context`, `attachments`         | 架构评审、技术选型、代码审查、安全审计、慢查询诊断、产品/数据分析与领域问答 | Phase 1 |
| **`execution`（任务处理）** | `edit`                                                     | 按需声明 `write`, `command`, `plan`, `artifact` 等 | 最小改动修 Bug、补齐测试、SQL/性能优化实施、前端 UI 精修、文档编写          | Phase 1 |
| **`hybrid`（先诊后治）**    | 两阶段显式编排（诊断 `readonly` → 用户确认 → 执行 `edit`） | 首阶段只读，经显式确认后切换为执行阶段 Run         | 复杂故障排查并修复、重构方案评审后落地                                      | Phase 2 |

> **为什么不在 Phase 1 直接做隐式 `hybrid`**：单一静态 `effectiveMode` 无法表达「诊断期 → 确认 → 执行期」的状态流转。Phase 1 保持 `advisory` 与 `execution` 严格二元边界（用户可在 Active Chip 上手动切换或解除），Phase 2 再通过显式两阶段编排或确认动作承载 `hybrid`。

### 3.2 会话模式兼容矩阵

明确专家顾问与 Atelier 现有三种会话形态及本机信任执行的边界，避免运行时冲突：

| 会话形态                                        | 允许的专家来源                           | 允许的专家模式                        | 能力收敛规则与冲突策略                                                                                                                                    |
| ----------------------------------------------- | ---------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **普通项目会话（Workspace）**                   | `builtin` / `user` / `project`           | `advisory` / `execution`              | `sessionCapabilities ∩ advisorCapabilities`；若选 `advisory`（只读），不可同时开启 Linux 本机信任执行（`assertNativeExecution` 拦截并给出明确提示）       |
| **无项目独立助手（`workspace_free`）**          | `builtin` / `user`（**禁止 `project`**） | **仅 `advisory`**（禁止 `execution`） | 不走项目扩展/斜杠技能链路，避免触发 `EXTENSION_SLASH_MISMATCH`；仅注入 System Prompt 片段，能力收敛为 `workspaceFreeToolPolicy` 允许的安全只读/纯文本范围 |
| **绑定智能体会话（`session.agentRevisionId`）** | —                                        | **Phase 1 互斥禁用**                  | 绑定智能体须保留其独立工具与权限范围（与 `execution-policy.ts` 保持一致），UI 层置灰并提示「当前会话已绑定专属智能体」                                    |

### 3.3 交互入口与每轮快照机制

1. **无冲突入口设计（不抢占现有 `@` 文件引用）**
   - 现有 Composer 中 `/` 已用于行首斜杠命令与 Skill（`use-composer-command-input.ts`），`@` 用于文件/上下文引用。
   - 专家顾问采用 **Composer 工具栏独立「顾问」选择按钮 + 行首 `/advisor` 快捷命令**，不与通用 `@` 文件补全冲突。
   - 在 UI 文案上明确区分现有 `features/agents/`：**智能体**（整段会话持久化绑定）vs **专家顾问**（按轮次随时挂载/卸载）。
2. **Active Advisor Chip 与「每轮快照」**
   - 挂载后在输入区上方显示 **Active Advisor Chip**（展示专家名称、只读/执行标签与一键卸载按钮）。
   - **关键约束**：前端 Chip 只代表「**下一轮发送时的默认选择**」；每次提交消息时，将 `advisorSelection?: { kind: 'advisor' | 'pack'; id: string }` 写入 `SessionMessageInput`，并在服务端把解析后的 `advisorIds` 与 `contentHash` **固化到该 `Run` 的持久化快照**中。
   - 这样即使第 1 条消息仍在排队（`message-queue.ts`）时用户卸载了 Chip 再发第 2 条，或者后续点击重试（`retryOf`）与回放历史记录，每轮 Run 的专家上下文与权限都完全可复现、不串台。
3. **多专家并行会诊（Advisor Pack，Phase 2）**
   - 用户可选择预设 Pack（2–3 个互补只读专家）。主会话并行派发独立 Subagent，各专家只基于自身 Checklist 输出结构化意见，主会话负责去重、冲突标注与最终汇总。
4. **轻量意图推荐（不强制接管）**
   - 当检测到强领域信号（如贴入长段 SQL、Diff 或方案草稿）且当前未挂载专家时，仅展示非侵入式建议按钮，由用户决定是否启用。
5. **与 `render_ui` 的松耦合联动**
   - 专家可在契约中弱引用可选的 `outputContract.uiTemplate`（如 `review-checklist`、`option-comparison`、`risk-summary`）。主会话支持 `render_ui` 时按模板结构渲染交互卡片；子 Agent 或不支持 UI 的通道自动降级为标准 Markdown。

### 3.4 三层来源与优先级

专家定义支持三层来源，同 `id` 时按从高到低优先级覆盖（`workspace_free` 会话忽略 `project` 层）：

1. **`project`（项目级）**：`<repo>/.atelier/advisors/*.md`（随代码库版本演进，承载团队专属专家）。
2. **`user`（用户全局级）**：用户配置目录下的自定义与导入专家（跨项目复用）。
3. **`builtin`（内置精选）**：随 Atelier 发布的高频核心专家与默认 Pack。

---

## 4. 领域模型与契约设计

### 4.1 标准文件格式（Markdown + YAML Frontmatter）

采用人类可读、Git 友好的 Markdown 格式作为统一存储与交换格式：

```markdown
---
schemaVersion: 1
id: code-reviewer
name: 代码审查顾问
domain: engineering
mode: advisory
summary: 聚焦正确性、安全性、可维护性与性能的建设性代码审查，不纠结代码风格。
triggers:
  - 代码审查
  - PR Review
  - Diff 检查
capabilities:
  - read
  - search
  - context
recommendedSkills: []
outputContract:
  format: markdown
  uiTemplate: review-checklist
  sections:
    - 审查结论
    - 阻断项（Blocker）
    - 改进建议（Suggestion）
    - 次要提示（Nit）
tags:
  - review
  - quality
---

## Mission

提供可执行、定位到具体文件与行号的代码审查意见，优先拦截逻辑缺陷、安全漏洞与回归风险。

## Critical Rules

- 每条问题必须指明具体文件/符号与触发原因，禁止泛泛评价。
- 区分 Blocker / Suggestion / Nit 三级优先级，先给结论再列细节。
- 不重复静态检查器（Prettier/ESLint/tsc）已覆盖的纯格式问题。
- 只基于实际读取的代码给出判断，未验证路径必须明确标注。

## Checklist

- [Blocker] 边界条件、空值/异常路径、并发竞态与数据一致性
- [Blocker] 注入风险、越权检查、敏感信息泄露与输入校验
- [Suggestion] 模块职责边界、跨层耦合、明显 N+1 或重复计算
- [Nit] 命名清晰度、注释与测试可读性
```

### 4.2 核心 TypeScript / Zod 契约（`shared/advisors/`）

`shared/advisors/` 保持纯逻辑（遵循 `shared-must-be-pure`），核心契约如下：

- **`AdvisorDefinition`**：单个专家的完整静态定义（`schemaVersion`、`id`、`name`、`domain`、`mode`、`summary`、`triggers`、`capabilities`、`recommendedSkills`、`outputContract`、`sections`（`mission` / `criticalRules` / `checklist` / `extra`）、`tags`、`extensions?: Record<string, unknown>`）。
  - 预留 `schemaVersion` 便于无痛演进；预留 `extensions` 命名空间承载插件或导入溯源元数据。
- **`AdvisorPackDefinition`**：场景组合包定义：
  - `id`、`name`、`domain`、`summary`
  - `strategy`: `'parallel-review' | 'sequential-handoff'`
  - `advisors`: `string[]`（仅存 `advisorId` 引用，上限建议 4 个）
  - `synthesisContract`: 主会话汇总规则（去重、冲突高亮、输出格式）
- **`AdvisorCatalogEntry`**：带来源元信息的运行时索引项（`source: 'builtin' | 'project' | 'user' | 'imported'`、`sourcePath`、`contentHash`、`overrideOf?`、`issues: string[]`）。
- **`AdvisorSelection`**：随 `SessionMessageInput` 提交并持久化到 `Run` 的每轮选择快照（`kind: 'advisor' | 'pack'`、`id`、`resolvedHashes?: Record<string, string>`）。
- **`AdvisorRunOverlay`**：编译后的运行时注入契约（供 `server/modules/runs/` 消费）：
  - `advisorIds: string[]`
  - `fingerprintKey: string`（基于 `advisorIds + contentHash`，供 `prepare-run-scope.ts` 纳入授权指纹）
  - `effectiveMode: Mode`
  - `capabilityWhitelist: AgentCapability[]`
  - `systemPromptFragment: string`（受 Token 预算限制）
  - `recommendedSkillIds: string[]`
  - `dispatchPlan?: SubagentDispatchSpec[]`（仅多专家会诊 Pack 生成）

---

## 5. 模块边界与依赖架构

严格遵循 `.dependency-cruiser.cjs` 的全部约束（`no-circular`、`shared-must-be-pure`、`no-cross-server-module-internals`、`no-cross-feature-internals`、`no-http-to-server-module-internals`、`no-app-to-feature-internals`）：

```mermaid
flowchart TD
  subgraph Shared["shared/（纯契约层，零外部依赖）"]
    SA["shared/advisors/<br/>schema.ts · prompt-compiler.ts · policy.ts · index.ts"]
    Agents["shared/agents.ts<br/>(Mode · AgentCapability)"]
    SA --> Agents
  end

  subgraph Server["server/（服务端模块层）"]
    ModAdv["server/modules/advisors/<br/>index.ts（唯一对外出口）<br/>registry · loader · ledger · resolver · importers/"]
    PrepScope["server/modules/runs/prepare-run-scope.ts<br/>(解析 Overlay · 权限收敛 · 指纹计算)"]
    ExecScope["server/modules/runs/run-execution-scope.ts<br/>(systemPromptForRun 注入片段)"]
    ExecPolicy["server/modules/runs/execution-policy.ts<br/>(本机信任执行只读冲突拦截)"]
    Http["server/http/advisors/<br/>(REST/RPC 适配层)"]
    Http --> ModAdv
    PrepScope --> ModAdv
    PrepScope --> ExecScope
    PrepScope --> ExecPolicy
    ModAdv --> SA
  end

  subgraph Frontend["frontend/（前端特性层）"]
    FeatAdv["frontend/src/features/advisors/<br/>index.ts（唯一对外出口）<br/>AdvisorPicker · ActiveAdvisorChip · AdvisorDrawer"]
    FeatChat["frontend/src/features/chat/<br/>(仅通过 index.ts 接入 Chip 与每轮快照)"]
    FeatChat --> FeatAdv
    FeatAdv --> SA
  end
```

### 各层职责边界与精确集成点

1. **`shared/advisors/`（纯契约与纯计算）**
   - 负责：Zod Schema 校验、Frontmatter/正文解析（纯字符串输入）、Prompt 片段编译与 Token 估算、权限交集计算纯函数（`resolveEffectiveCapabilities`）。
   - 禁止：访问文件系统、环境变量、数据库或任何 `server/` / `frontend/` 模块。
2. **`server/modules/advisors/`（目录发现、治理与解析）**
   - 内部文件划分：
     - `index.ts`：**唯一对外导出入口**（供 `server/http/advisors/` 与 `server/modules/runs/` 调用）。
     - `builtins/`：内置专家 Markdown 资产与默认 `domains.json` / `packs.json`。
     - `loader.ts`：扫描 `builtin` / `project` / `user` 目录，调用 `shared/advisors` 校验；**单文件解析失败仅记入 `issues[]`，绝不阻塞其余专家加载**。
     - `registry.ts`：合并三层来源、处理覆盖优先级、提供按 `id` / `domain` / `mode` / `runScope` 过滤查询。
     - `ledger.ts`：本地哈希账本（借鉴 `agency-agents-app`），记录内置模板写入哈希，检测用户本地漂移（drift），升级前自动备份或提示 Diff。
     - `resolver.ts`：结合 `RunScope`（普通项目 vs `workspace_free`）与 `session.agentRevisionId` 校验合法性，将选中的 `AdvisorSelection` 编译为 `AdvisorRunOverlay`。
     - `importers/`：外部格式导入适配器目录（详见第 6 节）。
   - 禁止：直接操作会话消息队列、直接启动 SDK 进程或直接拼装前端 UI 组件。
3. **`server/modules/runs/`（三处精确运行时集成点）**
   - **`prepare-run-scope.ts`**：
     - 校验 `session.agentRevisionId` 互斥规则与 `workspace_free` 准入规则（放行 `builtin`/`user` 只读专家，拒绝 `project` 与 `execution`）。
     - 调用 `advisors.resolveOverlay(...)` 并执行权限收敛：
       - `effectiveCapabilities = sessionCapabilities ∩ overlay.capabilityWhitelist`
       - `effectiveMode = (sessionMode === 'readonly' || overlay.effectiveMode === 'readonly') ? 'readonly' : 'edit'`
     - 将 `overlay.fingerprintKey` 写入 `fingerprint(...)`，确保排队期间专家内容被修改时 `recheckScope` 能准确感知。
   - **`run-execution-scope.ts`**：
     - 在 `systemPromptForRun` 与 `workspaceFreeSystemPrompt` 中按统一位置注入 `overlay.systemPromptFragment`。
   - **`execution-policy.ts`**：
     - `assertNativeExecution` 在检测到 `effectiveMode !== 'edit'` 时继续拦截本机信任执行，并针对「已挂载只读专家顾问」给出清晰提示文案。
   - 未挂载任何专家时，`resolveOverlay` 返回 `null`，主运行链路与现状完全一致（零侵入）。
4. **`frontend/src/features/advisors/`（前端交互独立域）**
   - 内部封装顾问列表缓存、工具栏选择器、`/advisor` 补全源、详情预览抽屉、Active Chip、导入向导。
   - `frontend/src/features/chat/` 仅通过 `features/advisors/index.ts` 消费 `ActiveAdvisorChip`、工具栏入口与 `advisorSelection` 快照，不直接访问内部 store 或子组件。

---

## 6. 核心扩展点设计（面向未来零改核心代码）

为了让后续新增能力尽可能做到「只加文件/注册项，不动主干代码」，预先定义 5 个标准扩展点：

| 扩展点                   | 扩展方式                                                                                         | 需改动核心代码？    | 约束与防错机制                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **1. 新增单个专家**      | 在 `builtins/`、`.atelier/advisors/` 或用户目录新增 `.md` 文件                                   | **不需要**          | 自动扫描 + Zod 校验 + Token 预算告警（超 1,000 Tokens 提示精简）                                                                         |
| **2. 新增领域 / 场景包** | 在 `domains.json` / `packs.json`（或项目级 `.atelier/advisors/packs.json`）声明条目              | **不需要**          | 启动/加载时校验 Pack 内所有 `advisorId` 存在性，缺失项标红不崩溃                                                                         |
| **3. 新增权限策略预设**  | 在 `shared/advisors/policy.ts` 的 `TOOL_POLICY_PRESETS` 映射表追加命名策略                       | 仅追加声明          | 统一基于 `AgentCapability` 枚举，运行时强制与会话权限求交集                                                                              |
| **4. 新增外部导入源**    | 在 `server/modules/advisors/importers/` 新增实现 `AdvisorImporter` 接口的文件并注册              | **不改加载器与 UI** | 统一接口：`{ id, label, detect(input), parse(raw), normalize(parsed) }`；可依次扩展 `agency-agents`、`.claude/agents/*.md`、Cursor Rules |
| **5. 新增 UI 输出模板**  | 在 `shared/ui-catalog/` 注册模板名，专家 Frontmatter 通过 `outputContract.uiTemplate` 字符串引用 | **双边解耦**        | 弱引用校验：模板不存在或处于子 Agent 时自动回退 Markdown                                                                                 |

### 外部导入器「自动瘦身」约定（针对 `agency-agents` 等长文件）

社区 Persona 文件动辄 2,000–4,000 Tokens，直接灌入会严重浪费上下文。`AdvisorImporter.normalize()` 应遵循统一瘦身管线：

1. **结构映射**：将源文件的 `Identity` 压缩为 1–2 句 `summary` + `Mission`；完整保留 `Critical Rules`、`Checklist` 与 `Output Format`。
2. **默认降权**：外部导入的专家默认设为 `mode: 'advisory'` 与只读能力集，必须由用户在预览界面显式确认后才可升级为 `execution`。
3. **来源溯源**：在 `extensions.importedFrom` 记录源仓库/路径与原始哈希，便于后续同步更新。

---

## 7. 安全、上下文与治理红线

1. **只收敛、不提权**：任何专家（包括项目级 `.atelier/advisors/` 下的不可信仓库文件）都无法绕过会话本身的权限模式或安全审批策略。
2. **项目级专家首次信任提示**：当首次加载某个外部 Git 仓库自带的 `.atelier/advisors/*.md` 时，若其声明了 `execution` 模式或 `command`/`write` 能力，应与项目 MCP/Hooks 一样提示用户确认，防止恶意仓库通过 Prompt 注入诱导越权操作。
3. **上下文预算保护**：
   - 单次会话同时最多挂载 **1 个执行型专家**，或最多 **3 个只读会诊专家**（且多专家走 Subagent 隔离上下文，不拼接在同一 System Prompt 里）。
   - 单个专家编译后的 Prompt 片段默认建议 ≤ 800 Tokens，超过硬上限（如 1,500 Tokens）在加载校验中给出 warning。
4. **会诊型 Subagent 隔离**：由 Advisor Pack 派发的子 Agent 强制 `readonly` 且禁用 `mcp__atelier__render_ui`，避免多个子任务争抢 UI 卡片输出；统一由主会话汇总后决定是否呈现交互界面。

---

## 8. 分期实施路线与首批精选清单

### 8.1 首批内置专家清单（10 个高频高质，验证跨领域分组）

| ID                        | 名称             | 领域          | 默认模式    | 核心价值                                                     |
| ------------------------- | ---------------- | ------------- | ----------- | ------------------------------------------------------------ |
| `architecture-advisor`    | 架构顾问         | `engineering` | `advisory`  | 系统边界、数据模型、技术选型与演进权衡                       |
| `code-reviewer`           | 代码审查顾问     | `engineering` | `advisory`  | 分级缺陷拦截（Blocker/Suggestion/Nit），聚焦正确性与安全     |
| `security-auditor`        | 安全审计顾问     | `security`    | `advisory`  | 鉴权、注入、密钥/隐私泄露与权限边界核查                      |
| `db-perf-advisor`         | 性能与数据库顾问 | `engineering` | `advisory`  | 索引设计、慢查询、锁竞争、N+1 与迁移风险评估                 |
| `ui-finish-reviewer`      | 前端 UI 终审顾问 | `design`      | `advisory`  | 交互一致性、可访问性、状态边界与反模板化审查                 |
| `product-spec-advisor`    | 产品方案顾问     | `product`     | `advisory`  | 需求拆解、边界场景、PRD 漏洞与用户路径评审（适合无项目问答） |
| `data-analysis-advisor`   | 数据分析顾问     | `analytics`   | `advisory`  | 指标口径校验、实验归因、SQL/图表结论审视（适合无项目问答）   |
| `minimal-change-engineer` | 最小改动修复专家 | `engineering` | `execution` | 严格限定 diff 范围修 Bug，禁止顺手重构引发回归               |
| `test-architect`          | 测试补齐专家     | `testing`     | `execution` | 关键路径单测/回归测试设计、边界用例与可测性改造              |
| `tech-writer`             | 技术文档专家     | `engineering` | `execution` | 设计文档、API 说明、迁移指南与变更摘要起草                   |

**首批内置场景包（Advisor Packs，Phase 2 启用）**：

- `pre-merge-review`（上线前评审团）：`code-reviewer` + `security-auditor` + `db-perf-advisor`（`parallel-review`）
- `feature-kickoff`（需求方案评审组）：`product-spec-advisor` + `architecture-advisor` + `ui-finish-reviewer`（`parallel-review`）

### 8.2 分期交付计划

- **Phase 1：底座与单专家闭环（MVP）**
  - 完成 `shared/advisors/` Schema、校验器、Prompt 编译器与权限交集函数。
  - 完成 `server/modules/advisors/`（`loader` / `registry` / `resolver` + 10 个内置专家 + `domains.json`）。
  - 接入 `prepare-run-scope.ts`（权限收敛 + 指纹 + `workspace_free` / `agentRevisionId` 边界）、`run-execution-scope.ts`（Prompt 注入）与 `SessionMessageInput`/`Run` 每轮快照。
  - 完成 `frontend/src/features/advisors/` 工具栏选择器、`/advisor` 命令源与输入区 `ActiveAdvisorChip`。
  - **验收标准**：通过 `dependency-cruiser` 边界检查、Schema/权限收敛/指纹失效单测、`workspace_free` 只读专家可用、绑定智能体会话互斥、单专家只读模式下无法触发写入类工具。
- **Phase 2：多专家并行会诊、`hybrid` 两阶段编排与 `render_ui` 联动**
  - 支持 `AdvisorPack` 解析为并行只读 Subagent 派发计划，主会话汇总去重。
  - 引入显式两阶段 `hybrid` 流转（诊断 Run → 用户确认 → 执行 Run）。
  - 为 `review-checklist`、`option-comparison` 等高频输出契约对接 `render_ui` 模板，并验证无 UI 通道的 Markdown 优雅降级。
- **Phase 3：治理面板与外部生态导入**
  - 上线专家管理抽屉（查看、新建、覆盖编辑、按领域筛选）。
  - 实现 `ledger.ts` 哈希账本与内置模板升级 Drift 检测。
  - 落地 `importers/` 插件机制，首批提供 `agency-agents` 与 `.claude/agents/*.md` 导入及自动瘦身。

---

## 9. 前端 UI 与交互设计规范

本节遵循仓库 `.claude/rules/component-ui.md` 规范：以中、大屏 PC 桌面工作台（`1280×800`、`1440×900`、`1920×1080`）为基准，沿用 `shadcn`（`new-york` + CSS variables）、Radix 弹窗/浮层与 Lucide 具名图标，避免卡片套卡片，保证键盘可达与对比度 ≥ 4.5:1。

### 9.1 核心交互全景与视觉区分

- **与「智能体（`features/agents/`）」的视觉边界**：
  - **智能体**：位于会话创建/侧栏级别，整段会话顶部展示绑定身份，强调「专属长期助手」。
  - **专家顾问**：位于 **Composer 输入区**，随选随用、随手可卸，强调「本轮附加的专业透镜/审查标准」。
- **五大核心触点**：
  1. **Composer 挂载入口 + Active Advisor Chip**（高频主路径，Phase 1）
  2. **顾问快速选择器 Popover**（不打断输入流，Phase 1）
  3. **消息流中的每轮专家快照标签**（可回溯、可重试，Phase 1；多专家会诊态，Phase 2）
  4. **项目级执行专家首次信任确认 Dialog**（安全门禁，Phase 1）
  5. **专家管理与导入双栏面板**（左列表 + 右详情/编辑，Phase 3）

### 9.2 界面 1：Composer 入口与 Active Advisor Chip

挂载在现有 `frontend/src/features/chat/composer/composer.tsx` 的既定槽位中，不破坏现有附件条与模式选择器布局：

- **触发入口（双入口，零冲突）**：
  - **工具栏入口**：在 `.composer-toolbar-left`（紧邻 `.composer-command-launcher`）新增「顾问」图标文字按钮（Lucide `UserCheck` / `Sparkles`，`type="button"`）。
  - **键盘快捷入口**：行首输入 `/advisor` 时唤起同一选择器浮层，不抢占通用 `@` 文件/上下文补全。
- **Active Advisor Chip（位于 `.composer-box` 顶部，与附件条分离成单行紧凑条）**：
  - 展示内容：`[领域图标] 专家名称 · [只读咨询 / 任务执行 徽标]` + `查看清单`（点击展开轻量预览）+ 独立 `×` 卸载按钮（`type="button"` + `aria-label="移除专家顾问"`）。
  - 状态视觉：模式徽标必须同时使用**图标 + 文字 + 语义色**（如只读用 `Eye` + 中性/蓝灰徽标，执行用 `Wrench` + 强调徽标），不纯靠颜色区分。
  - **语义提示**：鼠标悬停或次级说明清楚传达「仅对接下来发送的轮次生效，移除不影响已发出或排队中的消息」。
- **禁用与冲突反馈**：
  - **绑定智能体会话（`session.agentRevisionId`）**：工具栏「顾问」按钮置灰禁用，Tooltip 提示「当前会话已绑定专属智能体，无法叠加专家顾问」。
  - **`workspace_free` 无项目助手**：按钮可用，但选择器自动过滤仅展示 `builtin` / `user` 的 `advisory` 只读专家，顶部以单行弱提示说明「无项目助手仅支持只读咨询专家」。
  - **本机信任执行冲突**：已挂载只读专家时若切换到本机信任执行（或反之），在模式选择器旁显示内联冲突提示，并提供一键「切回受控模式」或「卸载只读专家」。

### 9.3 界面 2：顾问快速选择器（Advisor Picker Popover）

使用 Radix `Popover` 锚定在 Composer 工具栏上方（宽 `440px`，最大高 `420px`），保持轻快不切页：

1. **顶部搜索栏**：自动聚焦，支持按名称、领域、`triggers` 关键词实时过滤；支持 `↑` / `↓` 切换、`Enter` 选中、`Esc` 关闭并将焦点归还 `.composer-editor`。
2. **领域筛选条**：横向单行过滤标签（`全部`、`工程`、`安全`、`设计`、`产品`、`数据`、`测试`，Phase 2 增加 `场景包`），由 `domains.json` 数据驱动生成。
3. **专家列表区（滚动容器，扁平列表项，不做卡片套卡片）**：
   - 每行结构：左侧 Lucide 图标 → 主标题（专家名 + `只读`/`执行` 徽标 + 非内置来源标签 `项目`/`个人`）→ 副标题单行 `summary`（超长截断）→ 右侧悬停显示的 `Info` 图标（点击展开内联或侧边预览完整红线、Checklist 与声明的能力集）。
   - **异常文件可见**：若某个本地 `.atelier/advisors/*.md` 校验失败（`issues.length > 0`），列表尾部折叠展示「异常项」与具体报错，不可选中，但可直接点击定位排查。
4. **远端/异步四态**：明确提供加载骨架、无匹配空态（附「清除筛选」按钮）、加载失败态（附「重试」按钮）与正常列表态。
5. **底部操作条**：左侧显示当前选中状态，右侧提供「管理与导入专家 →」入口（Phase 3 启用）。

### 9.4 界面 3：消息流中的专家快照与多专家会诊

- **单轮快照标签（Phase 1）**：
  - 凡是携带 `AdvisorSelection` 提交的轮次，在用户消息元信息栏或 Run 标题行显示紧凑只读胶囊（例如 `代码审查顾问 · 只读`）。
  - 点击胶囊弹出轻量只读 Popover，展示该轮实际生效的专家 ID、来源、内容哈希短码、生效 `mode` 与能力交集摘要，便于排查与审计。
  - 点击该轮的「重试（`retryOf`）」时，自动沿用该轮快照，无需重新手动挂载。
- **多专家会诊视图（Phase 2）**：
  - 派发 `AdvisorPack` 时，直接复用现有 Subagent 进度区按专家名展示并行状态（`安全审计顾问 · 检查中` / `性能与数据库顾问 · 已完成`）。
  - 主会话汇总结果时，若命中 `outputContract.uiTemplate` 且当前通道支持 `render_ui`，以结构化评审卡/对比表呈现；否则直接渲染标准 Markdown。

### 9.5 界面 4：项目级执行专家首次信任确认（Security Gate）

当用户首次选中来自外部项目 `.atelier/advisors/*.md` 且声明了 `execution` 模式或 `write`/`command` 能力的专家时，弹出标准 `Dialog`（含 `DialogContent`、`DialogTitle`、`DialogDescription`）：

- **展示信息**：专家名称、仓库内相对路径、内容哈希、声明的能力白名单（高亮 `write` / `command`）以及完整 `Critical Rules` 预览（可滚动）。
- **操作区**：次操作「取消」、主操作「信任并挂载」（确认后按 `projectId + advisorId + contentHash` 记录信任；若仓库内文件后续被修改导致哈希变化，下次使用时重新触发确认）。

### 9.6 界面 5：专家管理与外部导入面板（Phase 3）

遵循 `component-ui.md`「多条记录采用列表选择再编辑、草稿随记录保留」原则，使用宽屏友好的双栏 `Dialog`（桌面端 `min-w-[880px]` / `max-w-[1080px]`，高度 `80vh`）：

- **左栏（约 `280px`）**：搜索框 + 来源筛选（全部 / 内置 / 项目 / 个人）+ 专家列表 + 底部「新建专家」「导入外部角色」按钮。
- **右栏（自适应滚动区）**：
  - **内置专家视图**：只读展示完整契约、Token 估算值与引用情况，顶部主操作为「复制为项目/个人自定义」。
  - **自定义专家编辑器**：上半区结构化表单（名称、领域、模式、能力勾选、`triggers`、`uiTemplate`，每个字段带可见 label 与错误关联），下半区 Markdown 正文编辑（Mission / Critical Rules / Checklist），右侧/底部实时展示 Zod 校验结果与 **Token 预算条**（≤ 800 正常、800–1,000 提示精简、> 1,500 告警）。切换列表项时保留未保存草稿并显示未保存标记。
  - **外部导入向导**：支持粘贴 `agency-agents` 等 Markdown 文本或选择本地文件 → 自动运行 `AdvisorImporter.normalize()` 瘦身并默认降权为 `advisory` → 展示「原始内容 vs 瘦身后契约」摘要对比 → 用户确认后保存至用户或项目目录。
  - **内置升级 Drift 提示**：当 `ledger.ts` 检测到内置模板更新且用户修改过本地副本时，右栏顶部给出非阻塞横幅，支持查看 Diff 并选择「保留本地」或「备份后更新」。

### 9.7 前端模块目录与导出边界（`frontend/src/features/advisors/`）

严格遵循 `no-cross-feature-internals` 与 `no-app-to-feature-internals`：

```text
frontend/src/features/advisors/
├── index.ts                      # 唯一对外出口（供 chat / app 引用）
├── components/
│   ├── advisor-picker-popover.tsx
│   ├── active-advisor-chip.tsx
│   ├── advisor-snapshot-badge.tsx
│   ├── advisor-trust-dialog.tsx
│   └── advisor-manager-dialog.tsx  # Phase 3
├── hooks/
│   ├── use-advisor-catalog.ts      # 调用 use-query/advisors/
│   └── use-advisor-selection.ts    # 管理当前草稿选择与冲突推导
└── advisor-ui-model.ts             # 纯展示派生与筛选逻辑（可单测）
```

**`index.ts` 对外最小导出集合**：

- 组件：`AdvisorPickerTrigger`、`ActiveAdvisorChip`、`AdvisorSnapshotBadge`、`AdvisorTrustDialog`
- Hook / 类型：`useAdvisorSelection`、`type AdvisorSelection`
- 约束：`features/chat/` 不得直接 import `features/advisors/components/*` 或内部 hook，所有网络请求统一由 `use-query/advisors/` 管理。
