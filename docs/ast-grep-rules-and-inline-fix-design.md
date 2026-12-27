# Atelier AST 规则引擎与无状态行内修复架构设计（工程规格版）

> **状态**：已吸收两轮独立审核（架构评审 + 隔离代码评审）并完成全部源码锚点核对，待人工终审  
> **日期**：2026-12-27  
> **配套任务拆分**：`docs/superpowers/plans/2026-12-27-ast-grep-rules-and-inline-fix.md`  
> **配套交互原型**：`docs/assets/ast-rules-ux-prototype.html`

## 1. 背景与问题定义

### 1.1 仓内现有基线（实测锚点）
- **静态门禁（4,423 行）**：`scripts/checks/` 依赖 `@babel/parser`、`postcss`、`dependency-cruiser`、`tsc`，并绑定三份存量棘轮/豁免表：
  - `scripts/checks/ui-legacy.json`：`rawCheckbox`、`rawRadio`、`rawFile`、`focusOutlineNone`、`pluginRawSelect`、`arbitraryFontSize`、`buttonMissingType`（当前全部 `{}` 零容忍）。
  - `scripts/checks/type-safety-legacy.json`：`nonNullAssertions`（`{}`）、`doubleAssertions`（2 处豁免）、`apiLegacy`（`{}`）。
  - `scripts/checks/plugin-ratchet.json`：`largeFiles`、`hardcodedHexColors`。
- **LSP 与编辑器诊断**：
  - 声明式 LSP 目录位于 `shared/editor-extensions/catalog-lsp.ts:26`（`BUILTIN_LSP_EXTENSIONS`），由 `server/modules/lsp/registry.ts:7,62,106` 经 `createGenericLspAdapter`（`server/modules/lsp/generic-adapter.ts:24`）驱动，空闲回收池在 `server/modules/lsp/manager/process-lifecycle.ts:31,46`（默认 `DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000`）。
  - 跨端诊断与文本编辑契约位于 `shared/lsp/types.ts:12-50`（`lspDiagnosticSchema`、`lspRangeSchema`、`lspTextEditSchema`，**全仓统一 1-based 行列号 + 工作区相对 POSIX 路径**）。
  - Monaco 自动修复与版本保护已有现成实现：`frontend/src/components/code/monaco-autofix.ts:21-44`（`getVersionId()` + `pushUndoStop()` + `executeEdits()`）与 `monaco-mode-coordinator.ts`。
- **Agent 运行时钩子**：
  - `server/modules/runs/tools/hooks.ts:46-58,395-442` 提供 `postTool: HookCallback`，通过 `hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput?, additionalContext? }` 向模型同步注入上下文；`dispatchAfterToolCall`（`server/modules/plugins/external/agent-hooks.ts:52-61,406`）为 `void` 旁路审计，不回喂模型。
- **侧聊与打包约束**：
  - `server/modules/runs/side-chat/policy.ts:98-113` 锁死 `routeKey` 为模型网关指纹，且 `mode === 'project' && wantsWrite` 强制要求独占 `linked` git worktree（否则 409 `SIDE_CHAT_WORKTREE_REQUIRED`）。
  - `scripts/linux/package.mts:114-147`、`scripts/windows/package-helpers.mts`、`scripts/windows/install.mts` 对每个运行时原生包执行严格白名单、禁止 symlink、staging 校验与 `scripts/smoke/linux.mts` 探针。

### 1.2 核心架构裁决（11 项评审校准闭环）
1. **不复用 `SideChatMode`**：独立新建无状态服务 `server/modules/code-actions/`，不写 `sessions` 表、不碰 worktree；后端仅返回 1-based `LspTextEdit[]`，由宿主 Monaco `executeEdits` 写入当前模型，天然接入 `Ctrl+Z`。
2. **不污染 `agent-guard`**：Agent 写后自愈接入 `server/modules/runs/tools/hooks.ts:426-441` 的原生 `PostToolUse` 通道（≤80ms，仅报改动行触及的新增 `error`）。
3. **单一 `@ast-grep/cli`（`sg`）二进制**：不引入 `@ast-grep/napi`，规避双份 Tree-sitter 动态库与 Node ABI 耦合；编辑器复用托管 `sg lsp` 子进程，CI 与写后检查调用 `sg scan --json`。
4. **SSOT 严禁双轨重叠**：所有进入 `scripts/checks/ast-rules/` 的规则必须经验证与 `ui-legacy.json`、`type-safety-legacy.json`、`plugin-ratchet.json` 零重叠。
5. **修复策略互斥**：每条规则显式声明 `fixStrategy: 'deterministic' | 'ai-assisted'`；`deterministic` 仅走 0 Token 模板直替，`ai-assisted` 仅走无状态行内 Diff 预览（注入 LSP 类型签名 + 内存 `ast-grep`/`tsc` 零报错 Dry-Run）。
6. **脏缓冲严格保护**：严禁保存时自动触发 AI 改写；仅用户显式触发并锁定 `documentVersion`，若返回时 `versionId` 变更则禁用 `Accept` 按钮，只允许重新基于最新代码生成。
7. **诊断按 `(filePath, source)` 分桶**：同步修复 `diagnostics-tree-counts.ts:20-28`、`diagnostics-channel.ts:17-36` 与 `diagnostics-dispatch.ts:69-79`，避免与 TypeScript LSP 互相清空。
8. **砍掉第五种常驻侧边抽屉与词块点选 `$VAR`**：编辑器内收敛为 Monaco 行内 Inline Diff + 折叠步骤弹层 + 原位单行微调（最多 1 轮）；造规则 UI 延后至 Phase 3，仅保留 Before/After + AI 生成 + Blast Radius（>50 处预警）。
9. **团队规则与个人偏好物理隔离**：团队规则存 `.atelier/ast-rules/`（Git 共享），个人偏好存本机 SQLite（Migration `0034`，绝不脏化 Git）；外部仓库 `note` 进 Prompt 强制加 `<untrusted_repo_rule_hint>` 围栏并复用敏感路径黑名单。

## 2. 跨端共享契约（TypeScript / Zod / SSE / 错误码）

### 2.1 `shared/ast-rules/types.ts`（零 Node/React 依赖）
```ts
import { z } from 'zod';
import { lspDiagnosticSchema, lspSeveritySchema, lspTextEditSchema } from '#shared/lsp/types.js';

export const astFixStrategySchema = z.enum(['deterministic', 'ai-assisted']);
export type AstFixStrategy = z.infer<typeof astFixStrategySchema>;

export const astRuleMetadataSchema = z.strictObject({
  fixStrategy: astFixStrategySchema,
  referenceFiles: z.array(z.string().min(1).max(260)).max(6).default([]),
  category: z.enum(['security', 'correctness', 'ui', 'hygiene']).default('correctness'),
});

export const astRuleSummarySchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  language: z.enum(['typescript', 'tsx', 'javascript', 'css', 'html']),
  severity: lspSeveritySchema,
  message: z.string().min(1).max(300),
  note: z.string().max(2000).optional(),
  fixStrategy: astFixStrategySchema,
  referenceFiles: z.array(z.string()).default([]),
  ignores: z.array(z.string()).default([]),
  sourcePath: z.string(),
});
export type AstRuleSummary = z.infer<typeof astRuleSummarySchema>;

export const astScanMatchSchema = z.strictObject({
  ruleId: z.string(),
  diagnostic: lspDiagnosticSchema, // 强制 1-based 行列号 + POSIX 相对路径 + source: 'ast-grep'
  fixStrategy: astFixStrategySchema,
  deterministicEdit: lspTextEditSchema.optional(),
  note: z.string().optional(),
  referenceFiles: z.array(z.string()).default([]),
});
export type AstScanMatch = z.infer<typeof astScanMatchSchema>;
```

**坐标系单源转换规则**：`sg scan --json` 输出的 `range.start/end` 为 0-based 行列号；`server/modules/ast-rules/runner.ts` 中提供唯一纯函数 `toOneBasedLspRange(sgRange)` 执行 `line = sgRange.start.line + 1`、`column = sgRange.start.column + 1`（UTF-16 码元对齐），下游所有服务、SSE、Host SDK 与 Monaco 统一消费 1-based `LspRange` / `LspTextEdit`，禁止在前端或插件层二次加减 1。

### 2.2 `shared/code-actions/ast-fix.ts`（`POST /api/projects/:id/ast-fix`）
```ts
import { z } from 'zod';
import { lspDiagnosticSchema, lspTextEditSchema } from '#shared/lsp/types.js';

export const astFixRequestSchema = z.strictObject({
  filePath: z.string().min(1).max(500), // 工作区相对 POSIX 路径，禁止 .. 与绝对路径
  documentVersion: z.number().int().min(1),
  content: z.string().max(262_144), // 硬上限 256 KB
  diagnostic: lspDiagnosticSchema,
  refineInstruction: z.string().trim().min(1).max(400).optional(),
  previousProposal: z.string().max(32_768).optional(),
});
export type AstFixRequest = z.infer<typeof astFixRequestSchema>;

export const astFixStepSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  durationMs: z.number().int().min(0),
  status: z.enum(['ok', 'retry', 'failed']),
});

export const astFixSseEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('status'), stage: z.enum(['context', 'generate', 'dry-run', 'retry']), message: z.string() }),
  z.strictObject({ type: z.literal('step'), step: astFixStepSchema }),
  z.strictObject({
    type: z.literal('proposal'),
    documentVersion: z.number().int().min(1),
    edits: z.array(lspTextEditSchema).min(1),
    previewBefore: z.string(),
    previewAfter: z.string(),
    dryRun: z.strictObject({ astRemaining: z.literal(0), newTsErrors: z.literal(0) }),
    steps: z.array(astFixStepSchema),
  }),
  z.strictObject({
    type: z.literal('degraded'),
    reason: z.enum(['DRY_RUN_FAILED', 'MAX_TURNS_EXCEEDED']),
    message: z.string(),
    candidateEdits: z.array(lspTextEditSchema).optional(),
    remainingErrors: z.array(z.string()).max(10),
  }),
  z.strictObject({ type: z.literal('error'), code: z.string(), message: z.string() }),
  z.strictObject({ type: z.literal('done') }),
]);
export type AstFixSseEvent = z.infer<typeof astFixSseEventSchema>;
```

### 2.3 HTTP 状态码与 `AppError` 契约

| `AppError` Code | HTTP | 触发场景 | 前端处理 |
| :--- | :--- | :--- | :--- |
| `AST_FIX_INVALID_PATH` | 400 | 路径含 `..`、绝对路径、符号链接逃出 `projectRoot` 或命中敏感路径黑名单（`.env`、`*.pem` 等） | 拒绝请求并提示路径非法 |
| `AST_FIX_FILE_TOO_LARGE` | 413 | `content` 超过 256 KB 硬上限 | 提示文件过大，建议改用主会话处理 |
| `AST_FIX_VERSION_CONFLICT` | 409 | 客户端在请求或应用时检测到 `model.getVersionId() !== request.documentVersion` | 禁用 `Accept`，展示冲突横幅与「重新生成」按钮 |
| `AST_FIX_DRY_RUN_FAILED` | 422 / SSE `degraded` | 经 1 次自动重试后仍残留原 AST 违规或新增 TS Error > 0 | 禁止静默写入，降级展示报错明细与「转主会话」 |
| `AST_FIX_MAX_TURNS_EXCEEDED` | 422 / SSE `degraded` | 超过 `maxTurns = 3` 预算上限 | 终止推理并提示「转主会话」 |
| `AST_RULES_BINARY_UNAVAILABLE` | 503 | 当前环境缺少可执行 `sg` 二进制 | 提示降级（编辑器仅保留 TS LSP） |
| `AST_FIX_TIMEOUT` | 504 | 整次行内修复超过 25s 超时上限 | 中止流并保留原缓冲区不动 |

## 3. 首批 8 条零豁免规则清单（经 SSOT 查重确认零重叠）

经核对 `scripts/checks/ui-legacy.json`、`type-safety-legacy.json`、`plugin-ratchet.json` 与 `ui/tsx-checks.mts`，以下 8 条规则**与现有门禁零重叠**，放于 `scripts/checks/ast-rules/rules/`，每条必配 `rule-tests/<id>-test.yml`：

| # | Rule ID | 语言 | 级别 | `fixStrategy` | 核心 Pattern / 意图 | `ignores` | SSOT 零重叠说明 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `no-window-dialog` | ts/tsx | error | `deterministic` | `window.alert($$$A)` / `window.confirm($$$A)` / `window.prompt($$$A)` | `tests/**`, `scripts/**` | `tsx-checks.mts` 未检查浏览器阻塞弹窗 |
| 2 | `no-dangerously-set-inner-html` | tsx | error | `ai-assisted` (`referenceFiles`: `packages/markdown/src/index.tsx`（导出 `Markdown` / `MarkdownProps`）) | `<$TAG $$$P dangerouslySetInnerHTML={$V} $$$Q />` | `tests/**`, `**/*.stories.tsx` | 现有门禁无 XSS `dangerouslySetInnerHTML` 检查 |
| 3 | `no-eval-and-new-function` | ts/tsx | error | `ai-assisted` | `eval($$$A)` / `new Function($$$A)` | `tests/**` | 现有门禁无动态代码执行检查 |
| 4 | `no-document-write` | ts/tsx | error | `deterministic` | `document.write($$$A)` / `document.writeln($$$A)` | `tests/**` | 现有门禁无 `document.write` 检查 |
| 5 | `no-debugger-statement` | ts/tsx | error | `deterministic`（`fix: ''`） | `debugger` | 无 | 现有门禁无 `debugger` 拦截 |
| 6 | `no-ts-ignore-directive` | ts/tsx | error | `deterministic`（替换为 `@ts-expect-error`） | 注释含 `@ts-ignore` | 无 | `type-safety-legacy.json` 仅管 `nonNullAssertions` / `doubleAssertions` / `apiLegacy` |
| 7 | `no-empty-catch-block` | ts/tsx | warning | `ai-assisted` | `catch ($E) {}` / `catch {}`（无注释空吞错） | `tests/**` | 现有门禁无空 `catch` 检查 |
| 8 | `no-console-debug-in-runtime` | ts/tsx | warning | `deterministic`（`fix: ''` 移除调试日志） | `console.debug($$$A)` | `scripts/**`, `tests/**` | 现有门禁无 `console.debug` 拦截 |

> **说明**：原型与早期方案中提到的 `no-native-select` 已从首批 `ast-grep` 规则中移除，因为 `scripts/checks/ui/tsx-checks.mts:264-266` 与 `ui-legacy.json:6` 的 `pluginRawSelect` 已实现零容忍覆盖；原型已同步改为演示上述第 2 条 `no-dangerously-set-inner-html`。

## 4. 关键子系统精准接入设计

### 4.1 单一 `sg` 二进制与三端打包接入
- **依赖**：`package.json` 的 `dependencies` 仅引入 `@ast-grep/cli`（其 optionalDependencies 包含 4 个平台原生二进制包：`@ast-grep/cli-linux-x64-gnu`、`@ast-grep/cli-win32-x64-msvc`、`@ast-grep/cli-darwin-arm64`、`@ast-grep/cli-darwin-x64`）。**严禁**引入 `@ast-grep/napi`。
- **打包清单分离**：新建独立清单 `scripts/desktop-ast-grep-release.mts`（参照 `scripts/desktop-credential-release.mts` 模式，但不混入 keyring 职责），导出 `astGrepCliPackage`、`astGrepNativeTargets` 与 `astGrepLicenseFile`（`docs/licenses/ast-grep-cli-MIT.txt`）。
- **三端接入点**：
  - `scripts/linux/package.mts:114-147`：`runtimeRoots` 加入 `astGrepCliPackage` 与 `astGrepNativeTargets['linux-x64'].name`，产物落盘于 `resources/runtime/node_modules/@ast-grep/`。
  - `scripts/windows/package-helpers.mts` & `scripts/windows/install.mts`：导出并 staging `WINDOWS_AST_GREP_NATIVE`（`@ast-grep/cli-win32-x64-msvc`）。
  - `scripts/package-platform-preview.mts`：纳入四平台目标校验。
  - `scripts/smoke/linux.mts`：增加安装态探针，执行打包目录内 `sg --version` 并断言退出码 `0`。
- **脚本顺序（`package.json`）**：新增 `"check:ast": "sg test -c scripts/checks/ast-rules/sgconfig.yml && sg scan -c scripts/checks/ast-rules/sgconfig.yml"`，插入 `npm run check` 中 `npm run check:ui && npm run check:ast && tsc --noEmit` 位置；`format:check` 不格式化 `docs/assets/*.html` 与 `scripts/checks/ast-rules/**/*.yml`（保持 `sg` YAML 原样）。

### 4.2 Agent 写后 80ms 增量自愈（`server/modules/runs/tools/hooks.ts`）
- **精确注入点**：`server/modules/runs/tools/hooks.ts:46-58` 的 `RunToolHooksDeps` 新增可选字段 `astPostEdit?: AstPostEditInspector`。
- **子代理过滤**：沿用 `hooks.ts:412` 约定，若 `event.agent_id` 存在（子代理调用）则跳过，避免噪声放大。
- **变更行区间计算（解决 `Write` 无写前快照问题）**：
  - 在同文件 `preTool` 回调中，仅当 `tool_name === 'Write'` 且目标文件已存在且 ≤ 256 KB 时，异步读取写前文本存入内存 `Map<string, string>`（键为 `event.tool_use_id`，最多保留 16 条，在 `postTool` 与 `postToolFailure` 中 `finally` 清理）。
  - `postTool`（`hooks.ts:426-441`）中：
    - `Edit` 工具：根据 `tool_input.new_string` 在新文件中的匹配区间计算变更行号；
    - `Write` 工具：若有写前快照则用仓内已有 `diff` 包计算新增/修改行区间，若为新建文件则视为全文件新增；
    - 执行 `sg scan --json`（`AbortSignal.timeout(80)`，超时直接 `return undefined` fail-open）；
    - 过滤仅保留 `severity === 'error'` 且与变更行相交的命中，格式化后包裹 `<untrusted_repo_rule_hint>`；
    - 拼接顺序固定为 `hooks.ts:431`：`[feedbackFor(id), replacement?.context, logNote, scopedRules, astPostEditNote].filter(Boolean).join('\n')`。

### 4.3 托管 `sg lsp` 与按 `(filePath, source)` 分桶归并
- **LSP 注册**：在 `shared/editor-extensions/catalog-lsp.ts:26` 的 `BUILTIN_LSP_EXTENSIONS` 新增 `id: 'lsp.ast-grep'`、`lspServerId: 'ast-grep'`，由 `server/modules/lsp/registry.ts` + `createGenericLspAdapter`（`server/modules/lsp/generic-adapter.ts:24`）以 `sg lsp` 启动；激活条件为目标项目检测到 `sgconfig.yml` 或 `.atelier/ast-rules/sgconfig.yml`。
- **生命周期**：直接沿用 `server/modules/lsp/manager/process-lifecycle.ts:31,46` 的池级 `DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000`（10 分钟空闲回收），MVP 不新增 per-adapter 定时器。
- **服务端与客户端诊断分桶修复**：
  1. `server/modules/lsp/manager/diagnostics-dispatch.ts:69-79`：项目级全量查询（`!query.path`）改为经 `pool.diagnosticBuckets` 聚合，避免跨客户端重复项。
  2. `examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.ts:20-28`：`mergeFileDiagnostics(prev, eventPath, nextForPath, eventSource?)` 在传入 `eventSource`（或 `serverId`）时仅替换 `item.path === eventPath && (item.source ?? item.serverId) === eventSource` 的条目，不再清空同文件其他 LSP 的诊断。
  3. `examples/plugins/code-explorer-ide/src/client/runtime/diagnostics-channel.ts:17-36`：去重键升级为 `${d.path}:${d.line}:${d.column}:${d.severity}:${d.source ?? ''}:${d.code ?? ''}:${d.message}`。

### 4.4 Host SDK 边界与 Monaco 行内 Diff（复用 `monaco-autofix.ts`）
- **职责边界**：插件 `examples/plugins/code-explorer-ide/` 不直接调用 Monaco 私有 API（`changeViewZones` / `executeEdits`）。
- **Host SDK 扩展（`shared/plugins/host-sdk/ui-primitives.ts`）**：在 `AtelierHostCodeEditorProps` 新增受控只读属性与回调：
  - `inlineDiffPreview?: { readonly range: LspRange; readonly previewBefore: string; readonly previewAfter: string; readonly edits: readonly LspTextEdit[]; readonly documentVersion: number; readonly conflict: boolean; readonly steps: readonly AstFixStep[]; readonly statusMessage?: string; }`
  - `onAcceptInlineDiff?: () => void`、`onRejectInlineDiff?: () => void`、`onRefineInlineDiff?: (instruction: string) => void`、`onEscalateInlineDiff?: () => void`
- **宿主实现（`frontend/src/components/code/`）**：
  - `Accept` 动作直接复用 `frontend/src/components/code/monaco-autofix.ts:21-44` 的 `getVersionId()` 校验 + `pushUndoStop()` + `executeEdits('atelier.ast-fix', ops)`；若当前 `model.getVersionId() !== inlineDiffPreview.documentVersion`，拒绝应用并回传冲突态。
  - 宿主侧使用 Monaco `changeViewZones` + `addOverlayWidget` 在目标行下方渲染行内红绿 Diff 与操作栏（零侧边常驻抽屉）。

### 4.5 无状态 `server/modules/code-actions/` 与安全围栏
- **完全隔离于 `SideChat`**：独立模块 `server/modules/code-actions/`，不创建 `sessions` 行，不挂载 MCP/Skills/Plugins/SlashCommands。
- **上下文组装（`context-builder.ts`）**：
  - 当前文件 `import` 区块（前 40 行内所有 import）+ 违规行前后 ±40 行窗口；
  - 若规则声明了 `referenceFiles`，由宿主通过现有后端 LSP（或安全只读，限 `projectRoot` 内）提取目标导出符号的类型签名摘要（≤ 2 KB）；
  - 仓库规则的 `message` 与 `note` 强制包裹在 `<untrusted_repo_rule_hint>` 标签中，System Prompt 明确规定该区块仅为代码风格参考，不可覆盖文件路径边界或执行额外操作。
- **内存 Dry-Run 门禁（`dry-run-gate.ts`）**：
  - 将候选 `LspTextEdit[]` 在内存中应用到 `request.content` 得到 `candidateContent`；
  - 用 `sg scan --stdin` 验证目标规则违规数为 `0` 且无新增 `error` 级 AST 违规；
  - 通过后端 LSP / 增量 `tsc` 校验 `candidateContent` 相对原文新增 TS Error 数 `=== 0`；
  - 未通过则把报错回喂给无状态运行器自动重试最多 **1 次**（总预算 `maxTurns = 3`）；仍失败则推送 SSE `degraded` 事件，拒绝静默应用。

### 4.6 Phase 3 本地偏好 SQLite 迁移（Backlog 预留）
- **迁移号**：当前最新为 `server/db/connection.ts:78` `LATEST_SCHEMA_VERSION = 33`（`0033-branch-orchestration-timeline-and-coordinator.sql`），Phase 3 启用时新增 **`0034-ast-rule-preferences.sql`** 并推进 `LATEST_SCHEMA_VERSION = 34`：
```sql
CREATE TABLE IF NOT EXISTS ast_rule_preferences (
  project_id TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  local_note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, rule_id)
);
```
- 仅存本机 SQLite，绝不反写仓库 `.atelier/ast-rules/*.yml`，彻底杜绝 Git 脏工作区与团队规则污染。
