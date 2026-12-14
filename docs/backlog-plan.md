# Atelier 待办功能与演进任务规划

> 生成日期：2026-12-13  
> 基线分支：`feat/chat-json-render`（`1ddd7989`）  
> 目的：盘点仓库既有设计文档、ADR 决策记录与代码实现之间的未完成项与遗留演进项，按投入产出比和依赖关系排定优先级与执行波次。

---

## 1. 优先级分级标准

| 级别   | 定义                                                                 | 建议节奏         |
| ------ | -------------------------------------------------------------------- | ---------------- |
| **P0** | 后端/基础设施已就绪但前端或配套差最后一步，或存在明显体验短板/文档漂移 | 优先清债（波次 1） |
| **P1** | 当前主线（快捷入口、专家顾问、GenUI）的直接延续，用户体感收益高      | 核心推进（波次 2） |
| **P2** | 协议/交互高阶能力或架构收口，收益明确但设计边界更重                  | 稳步推进（波次 3） |
| **P3** | 跨平台二期或超大规模场景专项，当前已有安全的 fail-closed / 降级方案  | 按需排期（波次 4） |

---

## 2. 全量待办总览

| 编号 | 优先级 | 任务名称 | 当前状态 | 预估规模 | 来源依据 |
| ---- | ------ | -------- | -------- | -------- | -------- |
| **B01** | **P0** | Provider 设置页补齐 `fastModel` / `subagentModel` UI | ✅ 已完成（`89ac59d5`，2026-12-13） | S（0.5 天） | `shared/providers/providers.ts`、`run-environment.ts` |
| **B02** | **P0** | Utility LLM 迁移「流式 + 空闲超时」 | ✅ 已完成（`a3567cb8`，2026-12-13） | S（0.5–1 天） | `docs/decisions/2026-12-03-utility-idle-timeout.md` |
| **B03** | **P0** | 同步 `openspec` 任务看板状态 | ✅ 已完成（`70b8d667`，2026-12-13） | XS（0.1 天） | `openspec/roadmaps/build-atelier-desktop/task-board.md` |
| **B04** | **P1** | 快捷入口（Command-First）扩展至其他工作台面板 | ✅ 已完成（`3b8afffe`，2026-12-13） | M（1–2 天） | `shared/actions/types.ts`、`panel-action-runtime.ts` |
| **B05** | **P1** | 专家顾问 Phase 2：常用只读审查组合 | ✅ 已完成（2026-12-13，`f40adbfa`） | M（1–2 天） | `docs/expert-advisors-design.md` |
| **B06** | **P1** | GenUI Phase 2：高频 Fixed Schema 模板与工作台 Action | ✅ 已完成（2026-12-13，`9165acbb`） | M（2 天） | `docs/generative-ui-best-practices.md` |
| **B07** | **P2** | GenUI Phase 3：局部增量 Patch 与客户端级联 Watchers | ✅ 已完成（2026-12-14，`ef9b2ad1`） | L（2–3 天） | `docs/generative-ui-best-practices.md` |
| **B08** | **P2** | Desktop Typed RPC 剩余 4 条主进程推送事件收口 | ✅ 已完成（2026-12-14，`ecadc9ae`） | M（1 天） | `docs/decisions/2026-12-03-desktop-typed-rpc.md` |
| **B09** | **P2** | T21：评估并适配 SDK 官方内置 Tasks DAG 依赖图 | 当前固定 `CLAUDE_CODE_ENABLE_TASKS=0` | L（2–3 天） | `docs/development-tasks.md` |
| **B10** | **P3** | Windows 受控命令沙盒二期（WSL2 / Job Object） | 首版 fail-closed 降级 | XL（3–5 天） | `docs/decisions/2026-12-04-cross-platform-macos-windows.md` |
| **B11** | **P3** | HTML/PDF 自动视觉验收跨平台化 | 强依赖 Linux `bwrap`/`pdftoppm` | M（1–2 天） | `docs/decisions/2026-12-04-cross-platform-macos-windows.md` |

---

## 3. 分优先级详细拆解

### P0 · 快速清债（高确定性、立刻闭环）

#### B01 · Provider 设置页补齐 `fastModel` / `subagentModel` 配置
- **现状与差距**：`shared/providers/providers.ts`、`server/modules/providers/resolver.ts` 与 `server/modules/runs/run-environment.ts` 已完整支持 `fastModel`（映射至 `ANTHROPIC_DEFAULT_HAIKU_MODEL` / `ANTHROPIC_SMALL_FAST_MODEL`）与 `subagentModel`（映射至 `CLAUDE_CODE_SUBAGENT_MODEL`），但 `frontend/src/` 无任何表单字段与展示。
- **涉及文件**：
  - `frontend/src/features/inspector/settings/provider-dialog.tsx`
  - `frontend/src/features/inspector/settings/provider-draft-helpers.ts`
  - `frontend/src/features/inspector/settings/providers-card.tsx`
  - `shared/i18n/catalogs/`（中英文词条）
- **交付范围**：在 Provider 编辑弹窗中提供可选的「快速模型（fastModel）」与「子代理模型（subagentModel）」输入/下拉选择（留空沿用主模型），提交校验复用 `shared/providers/providers.ts` 规则，并在卡片概要中展示已配置档位。
- **验收标准**：保存、刷新重开后值持久化一致；留空时正确清除字段不发送空串；`npm run check` 与设置页测试通过。

#### B02 · Utility LLM 调用统一迁移「流式 + 空闲超时」
- **现状与差距**：`docs/decisions/2026-12-03-utility-idle-timeout.md` 已在传输层沉淀了流式空闲超时能力，目前仅提示词增强接入；`server/modules/git/commit-planner.ts`（30s 固定总超时）、`server/modules/git/commit-suggestion.ts` 与 `server/modules/schedules/script-generator.ts` 在大 diff 或慢速推理模型下仍易触发硬超时失败。
- **涉及文件**：
  - `server/modules/git/commit-planner.ts`
  - `server/modules/git/commit-suggestion.ts`
  - `server/modules/schedules/script-generator.ts`
- **交付范围**：将上述 3 处 utility 调用切换至流式 + 空闲超时机制，保留合理的总时长上限作为兜底，并确保取消信号（`AbortSignal`）透传无泄漏。
- **验收标准**：慢速流式响应持续产出 token 时不再在 30s 被误杀；真正静默卡死时按空闲超时及时中止；补齐对应单测。

#### B03 · 同步 `openspec` 任务看板状态
- **现状与差距**：`scripts/linux/update-local.mts` 与 `package.json` 中的 `desktop:update-local` 已实现，但 `openspec/roadmaps/build-atelier-desktop/task-board.md` 的 4 条对应复选框仍为未勾选状态。
- **涉及文件**：`openspec/roadmaps/build-atelier-desktop/task-board.md`
- **交付范围**：核对实际实现与验收证据，勾选已完成项并标注剩余真机验证边界（如有）。

---

### P1 · 核心主线体验升级

#### B04 · 快捷入口（Command-First）扩展至其他工作台面板
- **现状与差距**：`shared/actions/types.ts` 中 `PanelActionMap` 当前仅声明了 `'atelier.git'`，全仓只有 `git/board.tsx` 和 `git/sync-button.tsx` 接入了 `usePanelActionHandlers`。其余 5 个面板（`atelier.terminal`、`atelier.browser`、`atelier.plan`、`atelier.side-chat`、`atelier.schedule`）尚未接入统一动作契约。
- **涉及文件**：
  - `shared/actions/types.ts`、`shared/actions/panels.ts`（及按领域拆分的新动作定义文件）
  - `frontend/src/app/quick-actions/`
  - 对应面板工具栏组件（优先：`atelier.terminal` 新建终端/清屏、`atelier.schedule` 新建任务/刷新、`atelier.browser` 新建标签页/刷新、`atelier.side-chat` 新建侧聊）
- **交付范围**：遵循 `.claude/rules/` 中 Command-First 约束，补齐高频面板动作的声明、就绪条件与 `usePanelActionHandlers` 消费，保证按钮点击与快捷入口走同一份执行器。
- **验收标准**：面板未打开时从快捷入口触发能自动展开面板并执行动作；项目隔离与就绪态门控有单测覆盖。

#### B05 · 专家顾问 Phase 2：常用只读审查组合
- **现状与差距**：`docs/expert-advisors-design.md` Phase 1 与 GitHub 外部顾问导入/中文化已完成，但 Phase 2 规划的「1–2 个常用只读审查组合」尚未落地。
- **涉及文件**：
  - `shared/advisors/`、`server/modules/advisors/`
  - `frontend/src/features/advisors/`
- **交付范围**：复用现有 Subagent 并行机制（不另造编排引擎），提供 1–2 个高复用只读审查组合（如「代码 + 安全双审」「架构 + 性能双审」），统一汇总分级缺陷报告，并保持零 System Prompt 缓存击穿。
- **验收标准**：组合审查严格受 `readonly` 权限边界约束；并行子任务可中途取消且历史快照可回放。

#### B06 · GenUI Phase 2：高频 Fixed Schema 预置模板与工作台安全 Action
- **现状与差距**：`docs/generative-ui-best-practices.md` 已完成 24 个基础组件、流式渲染与表单校验，但每次复杂卡片仍需模型从头拼装完整组件树，Token 耗时偏高，且交互动作仅限 `send_reply` / `copy_text` / `open_url` / `open_file`。
- **涉及文件**：
  - `shared/ui-catalog/`
  - `server/modules/runs/mcp-tools/ui-tools.ts`
  - `frontend/src/features/chat/genui/`
- **交付范围**：
  1. 封装 2–3 个高频 Fixed Schema 预置模板（如「多方案对比确认单」「风险检查/审批清单」「Git 变更审核摘要卡」），模型仅填结构化数据即可渲染。
  2. 扩展工作台白名单 Action（如触发快捷面板动作 / 创建 Ticket 草案），严格遵循「前端派发命名意图 → 后端/主进程做权限校验与确认拦截」边界。
- **验收标准**：预置模板有 Storybook 样例与 DOM 交互测试；越权或非法 Action 参数被白名单静默拦截并记录。

---

### P2 · 高阶能力与架构收口

#### B07 · GenUI Phase 3：局部增量 JSON Patch 与客户端级联 Watchers
- **现状与差距**：用户围绕已渲染卡片要求微调（如「加一列」「过滤失败项」）时需整卡重绘；表单字段联动需往返 LLM。
- **交付范围**：支持基于既有卡片 Spec 的 JSON Patch 增量更新（SpecStream），并为表单组件补充声明式客户端级联规则（Watchers）。
- **验收标准**：局部更新不丢失未受影响字段的用户输入状态；流式增量与刷新回放结果一致。

#### B08 · Desktop Typed RPC 剩余 4 条主进程推送事件收口
- **现状与差距**：`docs/decisions/2026-12-03-desktop-typed-rpc.md` 已完成 50/54 条请求-响应通道迁移，但 `browser:state`、`atelier-shortcuts:command`、`channels:status-changed`、`channels:pairing-requested` 4 条 Main → Renderer 事件推送仍走独立手写桥接。
- **涉及文件**：`shared/desktop-rpc/`、`desktop/preload.cts`、`desktop/host/`、`frontend/src/desktop-rpc/`
- **交付范围**：抽象轻量的类型化事件订阅契约（含 Zod 校验与统一取消订阅句柄），收口剩余 4 条推送通道，消除 `preload.cts` 残留的定制事件样板代码。
- **验收标准**：Electron 主进程与渲染进程类型全链路推导一致；`npm run check:desktop` 与 IPC 测试通过。

#### B09 · T21：评估并按需适配 SDK 官方内置 Tasks DAG 依赖图
- **现状与差距**：`server/infra/agent/agent.ts` 当前固定 `CLAUDE_CODE_ENABLE_TASKS=0` 走单表 `TodoWrite`（上限 30 项），在超大型多子代理协作下缺少 `blockedBy` / `blocks` 依赖图与跨子代理认领能力。
- **交付范围**：先做小规模可控评估（明确单代理扁平清单 vs 多子代理 DAG 的切换边界），若决定接入，设计任务图到 `Run.plan` 的增量同步、持久化与历史扁平清单兼容回放方案。
- **验收标准**：仍受工作台三档任务规划策略与 `plan` 权限门控约束；简单任务不增加额外回合与 Token 消耗。

---

### P3 · 跨平台二期与专项基础设施

#### B10 · Windows 受控命令沙盒二期（WSL2 / Win32 Job Object）
- **现状与差距**：Windows 受控命令沙盒首版为 fail-closed 降级（不退回无限制 shell）。
- **交付范围**：优先探测可用 WSL2 发行版复用 Linux `bwrap`；无 WSL2 时以 Win32 Job Object（进程树 + 资源限额）配合 Restricted Token 兜底。
- **验收标准**：在 Windows x64 真机验证进程树清理、超时中止与网络/目录隔离语义。

#### B11 · HTML/PDF 自动视觉验收跨平台化
- **现状与差距**：`server/modules/runs/acceptance/html.ts` 强依赖 Linux 下的 `/usr/bin/bwrap`、`/usr/bin/pdftoppm`、`/usr/bin/pdfinfo`。
- **交付范围**：按需以 Playwright 内置 PDF + `pdfjs-dist` 替代 `pdftoppm` / `pdfinfo`，解除非 Linux 环境的视觉验收降级限制。

---

## 4. 建议执行波次与合并门禁

1. **波次 1（1–2 天，快速清债）**：`B01` → `B02` → `B03`  
   先把“后端已通、前端缺口”的 `fastModel`/`subagentModel` 和工具类空闲超时补齐，收益立竿见影、风险极低。
2. **波次 2（3–5 天，主线体验闭环）**：`B04` → `B05` → `B06`  
   完成快捷入口全工作台覆盖、专家顾问组合审查以及 GenUI 高频模板，形成当前分支的完整交付面并准备合入 `main`。
3. **波次 3（按需，架构与高阶能力）**：`B08` → `B07` → `B09`  
   在主线稳定后推进 Typed RPC 推送收口、GenUI 增量 Patch 与 T21 Tasks DAG 评估。
4. **波次 4（专项排期）**：`B10`、`B11`  
   结合 Windows / macOS 真机验收窗口集中推进。

**统一合并门禁**：每个任务合入前须通过 `npm run check`（`check:architecture`、`check:deps`、`check:query`、`check:i18n`、`check:ui`、4 组 `tsc`）、`npm run check:headers`、`npm run build` 及新增单测/交互测试。
