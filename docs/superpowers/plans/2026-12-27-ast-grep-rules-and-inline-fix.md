# ast-grep 规则引擎与无状态行内修复 — 分阶段任务拆分计划

> **关联设计文档**：`docs/ast-grep-rules-and-inline-fix-design.md`  
> **配套交互原型**：`docs/assets/ast-rules-ux-prototype.html`  
> **日期**：2026-12-27  
> **执行原则**：严格遵循 TDD（RED → GREEN → REFACTOR）、单一职责文件拆分、每 PR 独立可合并且必过全量验证门禁（`npm run format:check && npm run check && npm run check:headers -- --base main && npm test`）。

## 总体排期概览

| 阶段 | PR 切分 | 核心交付价值 | 预计工期 |
| :--- | :--- | :--- | :--- |
| **MVP Phase 1** | PR 1A + PR 1B | 单一 `sg` 引擎 + 三端打包接入 + SSOT 规则底座 + Agent 写后 80ms 增量自愈（最高 ROI） | 3–5 天 |
| **MVP Phase 2** | PR 2A + PR 2B | 托管 `sg lsp` 实时诊断（按 `source` 分桶 + Dirty Buffer）+ 0 Token 秒修 + 无状态行内 AI Diff 修复 | 4–6 天 |
| **Phase 3（Backlog）** | PR 3A | 待第 2 周误报率与留存数据跑稳后落地：Before/After 造规则 UI + Blast Radius 预警 + 本地 SQLite 偏好 | 按需排期 |

## MVP Phase 1：单一 `sg` 引擎底座、打包适配与 Agent 写后自愈

### PR 1A：引入 `@ast-grep/cli`、三端打包白名单与 SSOT 规则底座

**目标**：在不引入 `@ast-grep/napi` 的前提下打通单一 `sg` 二进制的跨平台打包与 CI 门禁，落地首批零豁免高质量规则。

- **Task 1A.1 — 依赖与三端打包适配**
  - 目标文件：`package.json`、`scripts/desktop-credential-release.mts`（或共享二进制资产清单）、`scripts/linux/package.mts`、`scripts/windows/install.mts`、`scripts/package-platform-preview.mts`、`docs/licenses/`。
  - 要求：
    - 仅引入 `@ast-grep/cli`（禁止同时装 `@ast-grep/napi`）；
    - 将对应平台 `sg` 二进制纳入打包 staging 白名单，补齐许可证文件与安装态 `sg --version` smoke probe。
- **Task 1A.2 — SSOT 边界与首批 8–10 条零豁免规则**
  - 目标文件：`scripts/checks/ast-rules/sgconfig.yml`、`scripts/checks/ast-rules/rules/*.yml`、`scripts/checks/ast-rules/rule-tests/*-test.yml`。
  - 要求：
    - 严禁与 `scripts/checks/*-legacy.json` 中仍有存量豁免的规则重复；
    - 每条规则显式标注 `metadata.fixStrategy`（`deterministic` 或 `ai-assisted`）及 `ignores`（跳过 `*.stories.tsx`、`tests/**` 等）；
    - 每条规则必须配有正例（必命中）与反例（不误报）的 `sg test` 用例；
    - `package.json` 新增 `check:ast`（`sg test -c scripts/checks/ast-rules/sgconfig.yml && sg scan -c scripts/checks/ast-rules/sgconfig.yml`）并接入 `npm run check`。
- **Task 1A.3 — 宿主 `sg` 进程封装服务（单一职责）**
  - 目标文件：
    - `shared/ast-rules/types.ts`（规则元数据、诊断、补丁与配置路径契约）；
    - `server/modules/ast-rules/runner.ts`（安全调用 `sg scan --json`，带超时熔断、单文件大小上限 >256KB 跳过与 cwd 路径边界校验）；
    - `server/modules/ast-rules/config-discovery.ts`（兼容发现目标仓库 `sgconfig.yml` 或 `.atelier/ast-rules/`，绝不强行污染用户仓库根目录）；
    - `tests/ast-rules-runner.test.ts`（TDD 覆盖命中、放行、超时 fail-open、超大文件跳过与路径穿越拒绝）。
- **PR 1A 验收标准**：`npm run check:ast`、`npm run check`、`tests/ast-rules-runner.test.ts` 与打包预览脚本全绿。

### PR 1B：宿主文件写工具层 / SDK `PostToolUse` 写后 80ms 增量自愈

**目标**：让主会话 Agent 写完违规代码时，在当轮推理内自动拿到本次改动触及的增量 `error` 级诊断并自行修好，不污染 `agent-guard`。

- **Task 1B.1 — 增量行范围过滤器**
  - 目标文件：`server/modules/ast-rules/delta-filter.ts`、`tests/ast-rules-delta-filter.test.ts`。
  - 要求：对比写入前后 diff 行号区间，仅保留与本次改动行相交的 `error` 级 AST 违规，彻底过滤文件既有老债。
- **Task 1B.2 — 接入宿主写工具结果层 / SDK `PostToolUse`**
  - 目标文件：宿主文件编辑工具返回包装层 / Claude Agent SDK `PostToolUse` 注入点（不动 `examples/plugins/agent-guard/`）。
  - 要求：
    - 限时 **≤ 80ms**（超时直接 fail-open，不阻塞主会话）；
    - 仅在有新增 `error` 级违规时，把精简诊断（`ruleId + line + message + fixHint`，仓库来源内容包裹 `<untrusted_repo_rule_hint>`）附加到 `tool_result` 的 `additionalContext`。
- **PR 1B 验收标准**：新增端到端单测验证写入违规代码时 `tool_result` 收到增量诊断、老债行不误报、超时自动跳过、`agent-guard` 无回归。

## MVP Phase 2：`sg lsp` 实时诊断汇流与无状态行内 AI 修复

### PR 2A：托管 `sg lsp` 子进程、`(filePath, source)` 分桶与 0 Token 确定性修复

**目标**：在 `code-explorer-ide` 中实现未保存缓冲区的实时 AST 波浪线、问题面板聚合与确定性 `fix:` 模板 0 Token 秒修。

- **Task 2A.1 — 托管 `sg lsp` 子进程生命周期**
  - 目标文件：`server/modules/lsp/`（新增 `ast-grep` 内置托管 LSP 配置，遵循现有 `declarative-lsp` 注册表模式）。
  - 要求：项目存在可用规则配置时按需拉起 `sg lsp`，空闲 5 分钟自动回收，支持 `didOpen` / `didChange`（250ms 防抖）与标准 `CodeAction`。
- **Task 2A.2 — 诊断按 `(filePath, source)` 分桶归并**
  - 目标文件：`examples/plugins/code-explorer-ide/src/client/runtime/diagnostics-channel.ts`、`frontend/src/components/code/code-editor-monaco.tsx` 及对应前端单测。
  - 要求：
    - 升级归并逻辑按 `(filePath, source)` 二元组增量更新，防止 `ast-grep` 与 `typescript` LSP 互相清空覆盖；
    - 未保存 Dirty Buffer 修改后实时消警，无需先按 `Ctrl+S`。
- **Task 2A.3 — 三段式 Hover 卡片与 0 Token 确定性 QuickFix**
  - 目标文件：`examples/plugins/code-explorer-ide/src/client/`（Hover 诊断展示与 QuickFix 动作）。
  - 要求：展示「发生了什么 / 原因 / 修复策略」，对 `deterministic` 规则直接走 Monaco `executeEdits` 应用 `sg lsp` 补丁，天然接入原生 `Ctrl+Z`。
- **PR 2A 验收标准**：`npm run check:plugins`、`npm run test:frontend`、`npm run test:plugins` 通过，双主题截图验证波浪线、Problems 面板按 `source` 共存与 0 Token 修复。

### PR 2B：独立无状态 `code-actions` AI 修复接口与 Monaco 行内 Inline Diff

**目标**：彻底绕开 `SideChat` 与 Worktree 限制，交付极简、零 MCP/Skill、带类型签名与内存 Dry-Run 门禁的行内 AI 修复体验。

- **Task 2B.1 — 后端无状态 `server/modules/code-actions/` 运行器**
  - 目标文件：
    - `shared/code-actions/ast-fix.ts`（请求/响应与 SSE 事件 Zod Schema，含 `filePath`、`documentVersion`、`content`、`diagnostic`、`refineInstruction?`）；
    - `server/modules/code-actions/context-builder.ts`（组装文件 `import` 头 + 违规前后 ±40 行 + 规则 `referenceFiles` 或后端 LSP 抓取的目标组件类型签名 ≤ 2KB + `<untrusted_repo_rule_hint>` 围栏）；
    - `server/modules/code-actions/dry-run-gate.ts`（内存运行 `sg scan --json` + LSP/增量 `tsc` 校验，要求目标违规清零且新增 TS Error === 0）；
    - `server/modules/code-actions/ast-fix-runner.ts`（零 MCP / 零 Skill / 零插件运行器，`maxTurns = 3`，只读路径锁死 `projectRoot` + 敏感路径黑名单，Dry-Run 失败最多自愈 1 次，最终只产出 `TextEdit[]`）；
    - `server/http/` 注册 `POST /api/projects/:id/ast-fix` 路由；
    - `tests/code-actions-ast-fix.test.ts`（TDD 覆盖零 MCP/Skill 验证、LSP 签名注入、Dry-Run 拦截编译错误、越权路径拒绝与 Prompt 注入围栏）。
- **Task 2B.2 — 前端 Monaco Inline Diff Zone + 折叠步骤弹层 + `versionId` 保护**
  - 目标文件：`examples/plugins/code-explorer-ide/src/client/`（行内 Diff 控件，复用宿主 UI 原语与 `--ui-*` 令牌，严禁新增右侧常驻抽屉）。
  - 要求：
    - 仅用户显式点击触发，请求时记录 `model.getVersionId()`；
    - 推理期间在目标行展示轻量行内 Spinner；
    - 返回后在 Monaco 展开行内红绿 Diff：`Accept (Enter)` 经 `executeEdits` 写入并入 `Ctrl+Z` 栈、`Reject (Esc)` 关闭、`查看步骤` 展开折叠步骤弹层、原位单行微调（最多 1 轮）、`转主会话` 携带诊断上下文发往主聊天；
    - 若期间用户继续敲字导致 `versionId` 变更，显示顶部冲突警示条并阻止自动覆写。
- **PR 2B 验收标准**：`npm run check`、`npm run check:ui`、`npm run check:plugins`、`npm test` 全绿；明暗双主题真 DOM 截图验证 Inline Diff、步骤弹层与 `versionId` 冲突态。

## Phase 3（Backlog：第 2 周留存验证通过后再启动）

> **准入条件**：MVP Phase 1–2 上线满 1–2 周后，确认内置规则误报率低、用户高频使用行内修复且明确需要自定义规则 GUI 时再启动。

### PR 3A：极简规则管理界面与本地 SQLite 个人偏好
- **Task 3A.1 — 本地个人偏好存储（物理隔离于 Git）**
  - 目标文件：本机 SQLite 新增 `ast_rule_preferences` 表（按 `projectId + ruleId` 存储开关与个人附加提示），绝不自动改写仓库 `.atelier/ast-rules/*.yml`。
- **Task 3A.2 — Before / After 造规则向导 + Blast Radius 预警**
  - 目标文件：`code-explorer-ide` 按需打开的规则管理面板（严格遵循 `docs/assets/ast-rules-ux-prototype.html` 校准版）：
    - 仅支持「一句话描述 / Before-After 代码对 → AI 生成 YAML 与 `rule-tests` → 宿主实跑 `sg test` + 全仓命中数统计（> 50 处亮黄灯警告）」；
    - 严禁引入易失效的「任意词块点选 `$VAR`」交互。
