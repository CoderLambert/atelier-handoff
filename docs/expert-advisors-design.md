# Atelier 专家顾问（Expert Advisors）产品与架构设计文档

本文档定义 Atelier 工作台 **专家顾问（Expert Advisors）** 功能的 PRD、概念边界、数据契约、模块依赖边界与可扩展架构。目标是在不与现有 Rules、Skills、AgentProfile、Subagents 体系冲突的前提下，提供一套**面向专业领域问答与结构化任务处理、且便于持续扩展**的专家能力底座。

---

## 1. 背景与产品定位

### 1.1 解决的问题

通用对话助手在面对高专业度场景（如系统架构权衡、PR 安全与性能审查、慢查询定位、最小改动修 Bug）时，往往存在三类痛点：

1. **视角发散、标准不稳**：缺少明确的领域红线（Critical Rules）和分级检查清单（Checklist），容易遗漏关键风险或泛泛而谈。
2. **咨询与执行边界模糊**：用户只想做「只读评估/方案权衡」时，模型可能直接改文件；用户需要「按规范落地任务」时，模型又可能只输出空泛建议。
3. **静态提示词难以治理**：如果像 `agency-agents` 那样一次性平铺上百个角色文件，会导致上下文膨胀、选人困难、工具权限不可控，以及本地自定义后无法平滑升级。

### 1.2 核心定位与设计原则

- **服务两类核心场景**：
  - **专业领域问答与评审（`advisory`）**：只读分析、方案权衡、代码/架构/安全/性能审查、专业知识答疑。
  - **结构化任务处理（`execution` / `hybrid`）**：在明确工具权限和红线约束下，按 Checklist 推进实施并输出可验证交付物。
- **四条架构原则**：
  1. **克制与高信号**：内置只保留高频精选专家（首批 8 个），单个专家提示词控制在 **400–800 Tokens**，聚焦职责、红线、检查清单与输出契约，拒绝冗长角色扮演修辞。
  2. **权限收敛优先**：专家能力只能**收紧或显式声明**所需范围，绝不可突破会话原有安全边界。
  3. **数据驱动、零侵入扩展**：新增专家、领域、场景组合包（Pack）、外部导入源或 UI 输出模板，均通过声明式配置或注册表接入，无需修改核心运行链路。
  4. **严格模块边界**：完全对齐仓库 `.dependency-cruiser.cjs` 依赖规则，保持 `shared/` 纯净，跨模块调用只走根 `index.ts`。

---

## 2. 概念边界划分（与现有体系的关系）

为防止功能重叠和职责混乱，明确以下 5 个核心概念的边界：

| 概念               | 所在位置                                        | 关注维度                                     | 生命周期与作用范围                        | 职责边界                                                                                 |
| ------------------ | ----------------------------------------------- | -------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Rules**          | `.claude/rules/*.md`                            | 仓库级硬约束（What must hold）               | 项目内常驻生效                            | 规定项目规范、依赖边界、编码红线；无角色视角、不可按轮次切换                             |
| **Skills**         | `server/modules/skills/`                        | 可复用工作法（How to do）                    | 按需加载                                  | 封装具体操作步骤、脚本与领域流程；可被普通会话或任意专家复用                             |
| **AgentProfile**   | `shared/agents.ts`                              | 持久化智能体配置（Long-lived persona）       | 项目级版本化实体，绑定长期会话            | 面向固定配置的专属智能体（含版本快照、MCP 绑定、启动词等）                               |
| **Expert Advisor** | `shared/advisors/` & `server/modules/advisors/` | **轻量专家契约（Who + Checklist + Policy）** | **会话内随时挂载/卸载，或按任务单次派发** | 面向专业问答与任务处理的领域视角、红线、分级清单、权限策略与输出契约                     |
| **Subagent**       | `shared/run/subagents.ts`                       | 运行时隔离执行体（Execution isolation）      | 单次 Run 内的子任务                       | 负责隔离上下文并执行具体探索（`explore`）或实施（`worker`）；多专家会诊时由 Advisor 驱动 |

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

### 3.1 三种运行模式

| 模式                        | `mode` 映射                            | 默认能力边界                                       | 典型场景                                                           |
| --------------------------- | -------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------ |
| **`advisory`（专业咨询）**  | `readonly`                             | `read`, `search`, `context`, `attachments`         | 架构评审、技术选型、代码审查、安全审计、慢查询诊断、领域问答       |
| **`execution`（任务处理）** | `edit`                                 | 按需声明 `write`, `command`, `plan`, `artifact` 等 | 最小改动修 Bug、补齐测试、SQL/性能优化实施、前端 UI 精修、文档编写 |
| **`hybrid`（先诊后治）**    | 首阶段 `readonly`，用户确认后切 `edit` | 诊断期只读，实施期放开声明的编辑能力               | 复杂故障排查并修复、重构方案评审后落地                             |

### 3.2 交互与触发方式

1. **显式点将（MVP 核心路径）**
   - 在会话输入框支持通过 `/` 命令或 `@` 选择单个专家（如 `@架构顾问`、`@代码审查`）或场景顾问组（如 `@上线前评审团`）。
   - 挂载后在输入区上方以 **Active Advisor Chip** 展示当前专家名称、模式标签（只读/执行）和一键卸载按钮；卸载后后续对话恢复普通模式，不残留旧视角。
2. **多专家并行会诊（Advisor Pack）**
   - 针对复杂问题或 PR 评审，用户可挂载预设 Pack（2–3 个互补只读专家）。
   - 主会话并行派发独立 Subagent，各专家只基于自己的 Checklist 输出结构化意见，主会话负责去重、冲突标注与最终汇总。
3. **轻量意图推荐（不强制接管）**
   - 当检测到强领域信号（如用户贴入长段 SQL、Diff 或架构设计稿）且当前未挂载专家时，仅在界面提供非侵入式建议按钮，由用户决定是否启用。
4. **与 `render_ui` 的松耦合联动**
   - 专家可在契约中声明可选的 `outputContract.uiTemplate`（例如 `review-checklist`、`option-comparison`、`risk-summary`）。
   - 主会话支持 `render_ui` 时按对应结构渲染交互卡片；在子 Agent 或不支持 UI 的通道中自动降级为标准 Markdown 表格/列表。

### 3.3 三层来源与优先级

专家定义支持三层来源，按从高到低优先级覆盖（同 `id` 时高优先级覆盖低优先级）：

1. **`project`（项目级）**：`<repo>/.atelier/advisors/*.md`（与代码库同版本演进，承载团队专属专家）。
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

`shared/advisors/` 必须保持纯逻辑（遵循 `shared-must-be-pure`），核心契约如下：

- **`AdvisorDefinition`**：单个专家的完整静态定义（含 `schemaVersion`、`id`、`name`、`domain`、`mode`、`summary`、`triggers`、`capabilities`、`recommendedSkills`、`outputContract`、`sections`（`mission` / `criticalRules` / `checklist` / `extra`）、`tags`、`extensions?: Record<string, unknown>`）。
  - 预留 `schemaVersion` 便于未来无痛升级；预留 `extensions` 命名空间供插件或未来特性挂载元数据，避免频繁破坏主 Schema。
- **`AdvisorPackDefinition`**：场景组合包定义：
  - `id`、`name`、`domain`、`summary`
  - `strategy`: `'parallel-review' | 'sequential-handoff'`
  - `advisors`: `string[]`（仅存 `advisorId` 引用，上限建议 4 个）
  - `synthesisContract`: 主会话汇总规则（去重、冲突高亮、输出格式）
- **`AdvisorCatalogEntry`**：带来源元信息的运行时索引项（`source: 'builtin' | 'project' | 'user' | 'imported'`、`sourcePath`、`contentHash`、`overrideOf?`、`issues: string[]`）。
- **`AdvisorRunOverlay`**：编译后的运行时注入契约（供 `server/modules/runs/` 消费）：
  - `advisorIds: string[]`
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
    ModRuns["server/modules/runs/<br/>prepare-run-scope · execution-policy"]
    Http["server/http/advisors.ts<br/>(REST/RPC 适配层)"]
    Http --> ModAdv
    ModRuns --> ModAdv
    ModAdv --> SA
  end

  subgraph Frontend["frontend/（前端特性层）"]
    FeatAdv["frontend/src/features/advisors/<br/>index.ts（唯一对外出口）<br/>AdvisorPicker · ActiveAdvisorChip · AdvisorDrawer"]
    FeatChat["frontend/src/features/chat/<br/>(仅通过 index.ts 接入 Chip 与选择事件)"]
    FeatChat --> FeatAdv
    FeatAdv --> SA
  end
```

### 各层职责边界清单

1. **`shared/advisors/`（纯契约与纯计算）**
   - 负责：Zod Schema 校验、Frontmatter/正文解析（纯字符串输入）、Prompt 片段编译与 Token 估算、权限交集计算纯函数（`resolveEffectiveCapabilities`）。
   - 禁止：访问文件系统、环境变量、数据库或任何 `server/` / `frontend/` 模块。
2. **`server/modules/advisors/`（目录发现、治理与解析）**
   - 内部文件划分：
     - `index.ts`：**唯一对外导出入口**（供 `server/http/` 与 `server/modules/runs/` 调用）。
     - `builtins/`：内置专家 Markdown 资产与默认 `domains.json` / `packs.json`。
     - `loader.ts`：扫描 `builtin` / `project` / `user` 目录，调用 `shared/advisors` 校验；**单文件解析失败仅记入 `issues[]`，绝不阻塞其余专家加载**。
     - `registry.ts`：合并三层来源、处理覆盖优先级、提供按 `id` / `domain` / `mode` 查询。
     - `ledger.ts`：本地哈希账本（借鉴 `agency-agents-app`），记录内置模板写入哈希，检测用户本地漂移（drift），升级前自动备份或提示 Diff。
     - `resolver.ts`：将单专家或 Pack 编译为 `AdvisorRunOverlay`。
     - `importers/`：外部格式导入适配器目录（详见第 6 节）。
   - 禁止：直接操作会话消息队列、直接启动 SDK 进程或直接拼装前端 UI 组件。
3. **`server/modules/runs/`（运行时集成点）**
   - 仅在 `prepare-run-scope.ts` 与 `execution-policy.ts` 中调用 `advisors.resolveOverlay(...)`。
   - **安全收敛公式**：
     - `effectiveCapabilities = sessionCapabilities ∩ overlay.capabilityWhitelist`
     - `effectiveMode = (sessionMode === 'readonly' || overlay.effectiveMode === 'readonly') ? 'readonly' : 'edit'`
   - 保证专家系统对主运行链路**零侵入**：未挂载任何专家时，`resolveOverlay` 返回 `null`，运行路径与现状完全一致。
4. **`frontend/src/features/advisors/`（前端交互独立域）**
   - 内部封装顾问列表缓存、选择器、详情预览抽屉、Active Chip、导入向导。
   - `frontend/src/features/chat/` 仅通过 `features/advisors/index.ts` 消费 `ActiveAdvisorChip` 与选中回调，不直接访问内部 store 或子组件。

---

## 6. 核心扩展点设计（面向未来零改核心代码）

为了让后续新增能力尽可能做到「只加文件/注册项，不动主干代码」，预先定义 5 个标准扩展点：

| 扩展点                   | 扩展方式                                                                                         | 需改动核心代码？    | 约束与防错机制                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **1. 新增单个专家**      | 在 `builtins/`、`.atelier/advisors/` 或用户目录新增 `.md` 文件                                   | **不需要**          | 自动扫描 + Zod 校验 + Token 预算告警（超 1000 Tokens 提示精简）                                                                          |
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

### 8.1 首批内置专家清单（8 个高频高质）

| ID                        | 名称             | 领域          | 默认模式    | 核心价值                                                 |
| ------------------------- | ---------------- | ------------- | ----------- | -------------------------------------------------------- |
| `architecture-advisor`    | 架构顾问         | `engineering` | `advisory`  | 系统边界、数据模型、技术选型与演进权衡                   |
| `code-reviewer`           | 代码审查顾问     | `engineering` | `advisory`  | 分级缺陷拦截（Blocker/Suggestion/Nit），聚焦正确性与安全 |
| `security-auditor`        | 安全审计顾问     | `security`    | `advisory`  | 鉴权、注入、密钥/隐私泄露与权限边界核查                  |
| `db-perf-advisor`         | 性能与数据库顾问 | `engineering` | `advisory`  | 索引设计、慢查询、锁竞争、N+1 与迁移风险评估             |
| `ui-finish-reviewer`      | 前端 UI 终审顾问 | `design`      | `advisory`  | 交互一致性、可访问性、状态边界与反模板化审查             |
| `minimal-change-engineer` | 最小改动修复专家 | `engineering` | `execution` | 严格限定 diff 范围修 Bug，禁止顺手重构引发回归           |
| `test-architect`          | 测试补齐专家     | `testing`     | `execution` | 关键路径单测/回归测试设计、边界用例与可测性改造          |
| `tech-writer`             | 技术文档专家     | `engineering` | `execution` | 设计文档、API 说明、迁移指南与变更摘要起草               |

**首批内置场景包（Advisor Packs）**：

- `pre-merge-review`（上线前评审团）：`code-reviewer` + `security-auditor` + `db-perf-advisor`（`parallel-review`）
- `feature-kickoff`（需求方案评审组）：`architecture-advisor` + `ui-finish-reviewer`（`parallel-review`）

### 8.2 分期交付计划

- **Phase 1：底座与单专家闭环（MVP）**
  - 完成 `shared/advisors/` Schema、校验器、Prompt 编译器与权限交集函数。
  - 完成 `server/modules/advisors/`（`loader` / `registry` / `resolver` + 8 个内置专家）。
  - 接入 `server/modules/runs/` 单专家 `AdvisorRunOverlay` 注入与权限收敛。
  - 完成 `frontend/src/features/advisors/` 选择器与输入区 `ActiveAdvisorChip`。
  - **验收标准**：通过 `dependency-cruiser` 边界检查、Schema 与权限收敛单测、单专家只读模式下确认无法触发写入类工具。
- **Phase 2：多专家并行会诊与 `render_ui` 联动**
  - 支持 `AdvisorPack` 解析为并行只读 Subagent 派发计划，主会话汇总去重。
  - 为 `review-checklist`、`option-comparison` 等高频输出契约对接 `render_ui` 模板，并验证无 UI 通道的 Markdown 优雅降级。
- **Phase 3：治理面板与外部生态导入**
  - 上线专家管理抽屉（查看、新建、覆盖编辑、按领域筛选）。
  - 实现 `ledger.ts` 哈希账本与内置模板升级 Drift 检测。
  - 落地 `importers/` 插件机制，首批提供 `agency-agents` 与 `.claude/agents/*.md` 导入及自动瘦身。
