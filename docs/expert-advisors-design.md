# Atelier 专家顾问（Expert Advisors）轻量架构与落地设计

本文档是经过行业主流 Agent（Claude Code、OpenCode、Roo Code、Cursor）实践对标、Prompt Cache 损耗审计与 Atelier 真实代码链路核对后的**轻量落地版设计**。

核心目标：**不做重型平行系统**，复用 Atelier 现有的 `resolvedInput` 注入链路、`readonly/edit` 权限边界、`queuedIntent` 队列机制与 Subagent 能力，以最小工程量实现**专业领域问答 + 结构化任务处理**，同时保证**零缓存击穿**与**放文件即扩展**。

---

## 1. 设计收敛：为什么采用「轻量版」

结合 Claude Code（渐进式 Skills 优先于多 Subagent）、Roo Code（极简 `.roomodes`）与 Atelier 现有代码（`prepare-run-scope.ts`、`message-input.ts`），本方案明确做以下减法与坚守：

| 维度             | 砍掉的过度设计                                                                | 保留的轻量核心                                                                                                         |
| ---------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **缓存友好性**   | ❌ 改写顶层 System Prompt / 增删 `tools` 数组（会打穿 Prefix Cache）          | ✅ 保持 `tools` 与基础 `System Prompt` 逐字节不变，复用 `prepare-run-scope.ts` 的 `resolvedInput` 在**本轮消息层注入** |
| **权限模型**     | ❌ 另建一套细粒度 `AgentCapability` 矩阵与交集引擎                            | ✅ 直接复用现有 `mode: 'readonly'                                                                                      | 'edit'`（`advisory`强制走只读拦截，不改`tools` 定义） |
| **持久化与快照** | ❌ 新建数据库表存储每轮专家快照                                               | ✅ 仅在 `sessionMessageInput` 新增 `advisorId?: string`，自动复用 `queuedIntent` 与 `fingerprint(...)`                 |
| **治理与扩展**   | ❌ 先造双栏管理后台、哈希同步账本（Ledger）、插件化导入器、独立 Pack 编排引擎 | ✅ 极简 Markdown 文件即注册（`builtin` / `user` / `project` 三层覆盖）；多视角重度审查按需复用现有 Subagent            |

---

## 2. 概念边界划分（与现有体系零重叠）

| 概念               | 所在位置                                        | 职责边界                                                             | 与专家顾问的关系                                                              |
| ------------------ | ----------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Rules**          | `.claude/rules/*.md`                            | 仓库级常驻硬约束                                                     | 始终生效，专家顾问不替代项目底线规范                                          |
| **Skills**         | `server/modules/skills/`                        | 可复用的具体操作步骤与工具流（How）                                  | 专家顾问只提供领域视角、红线与检查清单，需要时可引导调用已有 Skill            |
| **AgentProfile**   | `shared/agents.ts` / `features/agents/`         | 绑定整段会话的持久化智能体（含独立版本、MCP、启动词）                | 与专家顾问**互斥**：绑定了 `session.agentRevisionId` 的会话不可叠加专家顾问   |
| **Expert Advisor** | `shared/advisors/` & `server/modules/advisors/` | **按轮次即挂即卸的领域专家契约**（红线 + Checklist + 只读/执行模式） | 轻量叠加在普通会话或 `workspace_free` 无项目助手上，卸下即恢复普通对话        |
| **Subagent**       | `shared/run/subagents.ts`                       | 运行时隔离上下文子任务                                               | 常规问答与单专家任务留在主会话保缓存；仅重度多视角审查时按需派发只读 Subagent |

---

## 3. 核心契约与扩展机制（放一个 `.md` 即扩展）

### 3.1 极简文件格式（Markdown + YAML Frontmatter）

单个专家就是一个独立 `.md` 文件，建议控制在 **400–800 Tokens**（超过 1,200 Tokens 在加载日志输出告警，防止膨胀）：

```markdown
---
id: code-reviewer
name: 代码审查顾问
domain: engineering
mode: advisory # advisory (强制只读) | execution (允许编辑)
summary: 聚焦正确性、安全性、可维护性与性能的建设性代码审查，不纠结格式风格。
triggers:
  - 代码审查
  - PR Review
  - Diff 检查
uiTemplate: review-checklist # 可选，弱引用 render_ui 模板，缺失自动回退 Markdown
---

## Mission

提供可执行、定位到具体文件与行号的代码审查意见，优先拦截逻辑缺陷、安全漏洞与回归风险。

## Critical Rules

- 每条问题必须指明具体文件/符号与触发原因，禁止泛泛评价。
- 区分 Blocker / Suggestion / Nit 三级优先级，先给结论再列细节。
- 不重复 Prettier/ESLint/tsc 已覆盖的纯格式问题。
- 只基于实际读取的代码给出判断，未验证路径必须明确标注。

## Checklist

- [Blocker] 边界条件、空值/异常路径、并发竞态与数据一致性
- [Blocker] 注入风险、越权检查、敏感信息泄露与输入校验
- [Suggestion] 模块职责边界、跨层耦合、明显 N+1 或重复计算
- [Nit] 命名清晰度、注释与测试可读性
```

### 3.2 三层发现与覆盖优先级（零代码新增）

目录扫描按从高到低优先级合并（同 `id` 高优先级覆盖低优先级）：

1. **`project`（项目级）**：`<repo>/.atelier/advisors/*.md`（团队专属规范，随 Git 管理）
2. **`user`（用户全局级）**：`~/.atelier/advisors/*.md`（跨项目个人常用专家）
3. **`builtin`（内置精选）**：`server/modules/advisors/builtins/*.md`（开箱即用）

- **容错隔离**：单个 `.md` 解析或 Zod 校验失败时，仅记录到 `issues[]` 并在选择器尾部折叠提示，**绝不阻塞其余专家加载**。
- **领域扩展**：新增任意 `domain` 字段值即可在选择器自动分组，无需改前端硬编码枚举（内置 `domains.json` 仅提供中文显示名与 Lucide 图标映射，未知 domain 自动回退默认图标）。

---

## 4. 运行时架构与 Prefix Cache 保护策略

### 4.1 为什么零缓存损耗（对齐现有 `prepare-run-scope.ts`）

主流大模型（Claude / OpenAI）的 Prompt Cache 严格按前缀匹配：`Tools 定义` → `System Prompt` → `历史 Messages`。

Atelier 的 `server/modules/runs/prepare-run-scope.ts` 已经采用了**消息层前置注入**模式（`resolvedInput = profilePrompt + (bundle?.prompt ?? request.text)`）。专家顾问直接沿用同一机制：

1. **不动 `tools` 定义列表，不动顶层 `System Prompt`**：跨轮次挂上、切换或卸下专家时，历史对话前缀 **100% 命中缓存**。
2. **本轮消息层注入 `<advisor_overlay>`**：将编译后的专家契约（约 400–800 Tokens）拼接到 `resolvedInput` 最前面，仅作为本轮增量输入：
   ```text
   <advisor_overlay id="code-reviewer" mode="advisory" hash="c42d8e1">
   当前轮次激活专家：代码审查顾问（只读咨询模式，禁止修改文件或执行写入命令）
   [Mission / Critical Rules / Checklist]
   </advisor_overlay>

   <原始用户输入>
   ```
3. **硬安全边界由运行时兜底**：当专家为 `mode: 'advisory'` 时，在服务端将本轮生效模式收敛为 `readonly`（配合现有工具权限拦截层硬拒绝写入与执行类调用），不依赖模型自觉遵守提示词。

### 4.2 会话形态与权限兼容矩阵

| 会话形态                                        | 允许来源                                 | 允许模式                 | 运行时行为                                                                                                                   |
| ----------------------------------------------- | ---------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| **普通项目会话（Workspace）**                   | `builtin` / `user` / `project`           | `advisory` / `execution` | `advisory` 强制收敛为 `readonly`；与 Linux 本机信任执行（`assertNativeExecution`）冲突时拦截并提示                           |
| **无项目独立助手（`workspace_free`）**          | `builtin` / `user`（**过滤 `project`**） | **仅 `advisory`**        | 独立于项目扩展链路（不触发 `EXTENSION_SLASH_MISMATCH`），仅注入 `<advisor_overlay>`，保持 `workspaceFreeToolPolicy` 安全边界 |
| **绑定智能体会话（`session.agentRevisionId`）** | —                                        | **互斥禁用**             | 服务端返回 `403 ADVISOR_AGENT_CONFLICT`，前端工具栏置灰提示                                                                  |

### 4.3 每轮快照、排队与重试（复用现有契约）

- 在 `server/modules/runs/message-input.ts` 的 `sessionMessageInput` 中仅新增 1 个可选字段：
  ```ts
  advisorId: z.string().min(1).max(100).optional(),
  ```
- `queuedIntent` 直接包裹 `request: sessionMessageInput`，因此消息排队、失败重试（`retryOf`）自动携带该轮的 `advisorId`。
- 在 `prepare-run-scope.ts` 的 `fingerprint(...)` 中追加 `advisor: resolvedAdvisor ? [resolvedAdvisor.id, resolvedAdvisor.hash] : undefined`，排队期间若专家文件被修改，`recheckScope` 自动感知。
- 项目级 `execution` 专家安全门禁：首次挂载来自 `.atelier/advisors/*.md` 且 `mode: 'execution'` 的专家时，前端按 `projectId + advisorId + hash` 弹出一次性信任确认弹窗，文件哈希变更时重新确认。

---

## 5. 模块边界与依赖架构（严格对齐 `.dependency-cruiser.cjs`）

整个功能收口在 4 个清晰、体量极小的边界内：

```mermaid
flowchart TD
  subgraph Shared["shared/advisors/（纯契约，零 I/O，~150 行）"]
    SA["schema.ts · parse.ts · compile.ts · index.ts"]
  end

  subgraph Server["server/（服务端）"]
    ModAdv["server/modules/advisors/（唯一出口 index.ts）<br/>builtins/ · loader.ts · registry.ts · resolver.ts"]
    PrepScope["server/modules/runs/prepare-run-scope.ts<br/>(+20 行：解析、只读收敛、拼 resolvedInput 与指纹)"]
    MsgInput["server/modules/runs/message-input.ts<br/>(+1 字段：advisorId)"]
    Http["server/http/advisors/index.ts<br/>(GET /api/advisors)"]
    Http --> ModAdv
    PrepScope --> ModAdv
    PrepScope --> MsgInput
    ModAdv --> SA
  end

  subgraph Frontend["frontend/src/features/advisors/（唯一出口 index.ts）"]
    FeatAdv["AdvisorTrigger · AdvisorPopover · ActiveAdvisorChip · AdvisorTrustDialog"]
    FeatChat["frontend/src/features/chat/composer/composer.tsx<br/>(左侧工具栏新增「顾问」按钮 + 顶部 Chip)"]
    FeatChat --> FeatAdv
    FeatAdv --> SA
  end
```

### 各模块职责红线

- **`shared/advisors/`**：只做 Zod 校验、Frontmatter 解析、Prompt 片段编译与 Token 估算（严禁引入 `fs` / `server/` / `frontend/`）。
- **`server/modules/advisors/`**：只做三层目录发现（按目录 mtime 缓存避免每次请求扫盘）、按 `RunScope` 过滤、以及把 `advisorId` 解析为 `{ id, name, mode, hash, promptOverlay }`；**唯一对外出口 `index.ts`**。
- **`server/modules/runs/`**：未传 `advisorId` 时逻辑完全短路，对现有主链路零侵入。
- **`frontend/src/features/advisors/`**：独立域，仅通过 `index.ts` 向 `chat` 暴露触发按钮、Active Chip、单轮快照胶囊与信任确认弹窗。

---

## 6. 前端 UI 落地规范（最小增量融入现有 Composer）

完全基于现有 `frontend/src/features/chat/composer/composer.tsx` 布局做增量接入（遵循 `.claude/rules/component-ui.md` 与 `frontend/DESIGN.md`）：

1. **底部工具栏新增 1 个「顾问」入口**：
   - 保留原有左侧工具栏的 `+`（命令/附件）、文本润色、旁路对话按钮，用一条细分隔线隔出新增的 **「顾问」按钮**（`UserCheck` 图标 + 文字，激活时带小圆点提示）。
   - 同时支持在输入框行首键入 `/advisor` 唤起同一选择器，不抢占 `@` 文件引用。
   - `workspace_free` 模式下隐藏 `+` 与执行模式选择器，保留「无项目只读」标签与「顾问」按钮。
2. **输入区顶部 Active Advisor Chip**：
   - 选中后在 `.composer-box` 顶部展示单行紧凑 Chip：`[图标] 专家名 · [只读/执行 徽标] + 查看清单 + × 移除`。
   - Chip 仅作「下一轮发送的默认选择」，移除不影响已发送或排队中的消息。
   - 冲突反馈：绑定智能体会话置灰禁用；只读专家与「本机信任执行」同时开启时，顶部展示内联警告并提供一键「切回受控模式」或「移除只读专家」。
3. **轻量 Popover 选择器（宽 `440px`）**：
   - 顶部搜索（支持名称/领域/`triggers`、`↑↓/Enter/Esc`）+ 领域筛选胶囊 + 扁平列表（含模式徽标、来源标签与悬停预览完整红线/Checklist）+ 尾部折叠异常文件提示。
4. **消息流单轮快照胶囊**：
   - 携带 `advisorId` 发出的消息展示只读胶囊（如 `代码审查顾问 · 只读 #c42d8e1`），点击可查该轮实际生效模式与哈希，点击重试（`retryOf`）自动沿用原快照。

---

## 7. 首批内置精选清单与分期路线

### 7.1 首批 8–10 个高频内置专家

| ID                        | 名称             | 领域          | 模式        | 核心用途                                           |
| ------------------------- | ---------------- | ------------- | ----------- | -------------------------------------------------- |
| `architecture-advisor`    | 架构顾问         | `engineering` | `advisory`  | 系统边界、数据模型、技术选型与演进权衡             |
| `code-reviewer`           | 代码审查顾问     | `engineering` | `advisory`  | 分级缺陷拦截（Blocker/Suggestion/Nit）             |
| `security-auditor`        | 安全审计顾问     | `security`    | `advisory`  | 鉴权边界、注入、隐私与权限核查                     |
| `db-perf-advisor`         | 性能与数据库顾问 | `engineering` | `advisory`  | 慢查询、索引、锁竞争与迁移风险                     |
| `ui-finish-reviewer`      | 前端 UI 终审顾问 | `design`      | `advisory`  | 交互一致性、可访问性与反模板化审查                 |
| `product-spec-advisor`    | 产品方案顾问     | `product`     | `advisory`  | 需求拆解、PRD 漏洞与用户路径评审（适合无项目问答） |
| `data-analysis-advisor`   | 数据分析顾问     | `analytics`   | `advisory`  | 指标口径、实验归因与图表结论审视（适合无项目问答） |
| `minimal-change-engineer` | 最小改动修复专家 | `engineering` | `execution` | 严格限定 diff 范围修 Bug，禁止顺手重构             |
| `test-architect`          | 测试补齐专家     | `testing`     | `execution` | 关键路径单测/回归测试与边界用例                    |
| `tech-writer`             | 技术文档专家     | `engineering` | `execution` | 设计文档、API 说明与迁移指南                       |

### 7.2 分期交付计划（极简优先）

- **Phase 1（轻量闭环 MVP — 约 1/3 原方案工作量）**：
  - `shared/advisors/`（Schema、解析、Prompt 编译、Token 估算）+ 单测。
  - `server/modules/advisors/`（三层目录加载、mtime 缓存、10 个内置 `.md` 专家）+ `GET /api/advisors`。
  - `message-input.ts` 加 `advisorId`，`prepare-run-scope.ts` 接入 `resolvedInput` 注入、只读收敛、指纹计算、`workspace_free` 与 `agentRevisionId` 边界。
  - `frontend/src/features/advisors/`（底部工具栏「顾问」按钮、Popover 选择器、Active Chip、信任确认弹窗、消息快照胶囊）。
  - **验收门禁**：`npm run check`（含 `dependency-cruiser`、`check:ui`、`tsc`）全绿；验证挂载/切换/卸载专家前后 `tools` 与基础 `System Prompt` 逐字节不变（零缓存击穿）。
- **Phase 2（按需增强，不提前透支复杂度）**：
  - 按需增加 1–2 个常用只读审查组合（复用现有 Subagent 并行跑，不另造复杂编排引擎）。
  - 按需支持通过内置命令/脚本将外部 `agency-agents` 文件一键瘦身转换为标准 `.atelier/advisors/*.md`。
