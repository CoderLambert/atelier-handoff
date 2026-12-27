# Atelier AST 规则引擎与无状态行内修复架构设计（工程规格终审版）

> **状态**：已吸收三轮独立架构与源码级复审（含 `@ast-grep/cli@0.51.4` 实包结构、Tree-sitter CST 实测与全仓门禁交叉核验），可直接按 PR 1A 启动实施  
> **日期**：2026-12-28  
> **配套任务拆分**：`docs/superpowers/plans/2026-12-27-ast-grep-rules-and-inline-fix.md`  
> **配套交互原型**：`docs/assets/ast-rules-ux-prototype.html`

## 1. 背景与问题定义

### 1.1 仓内现有基线（实测锚点）

- **静态门禁（4,423 行）**：`scripts/checks/` 依赖 `@babel/parser`、`postcss`、`dependency-cruiser`、`tsc`，除绑定三份存量棘轮/豁免表外，还在 `import-boundaries` 内置零容忍类型逃逸检查：
  - `scripts/checks/import-boundaries/evaluators.mts:72-107`：零容忍拦截 `any`、`as any`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck` 与 `export *`，并在 `evaluators.mts:137,210` 强制 `server/http/` 单文件 ≤ 350 行与禁止 `*-and-*` 复合文件名；`scripts/checks/import-boundaries/rules.mts:73` 硬锁死 `server/app.ts` ≤ 280 行（当前 269 行）。
  - `scripts/checks/ui-legacy.json`：`rawCheckbox`、`rawRadio`、`rawFile`、`focusOutlineNone`、`pluginRawSelect`、`arbitraryFontSize`、`buttonMissingType`（当前全部 `{}` 零容忍）。
  - `scripts/checks/type-safety-legacy.json`：`nonNullAssertions`（`{}`）、`doubleAssertions`（2 处豁免）、`apiLegacy`（`{}`）。
  - `scripts/checks/plugin-ratchet.json`：`largeFiles`、`hardcodedHexColors`。
  - `scripts/checks/database-boundaries.mts:20-52`：强制所有 `server/db/migrations/apply-*.ts` 必须在 `MIGRATION_TESTS` 登记对应单测。
- **LSP 与编辑器诊断**：
  - 声明式 LSP 目录位于 `shared/editor-extensions/catalog-lsp.ts:26`（`BUILTIN_LSP_EXTENSIONS`），具名特例 Hook 枚举位于 `shared/editor-extensions/types.ts:116`（`lspHookIds`）与 `server/modules/lsp/hooks/index.ts:17`（`HOOKS_BY_ID`），由 `server/modules/lsp/registry.ts:7,62,106` 经 `createGenericLspAdapter`（`server/modules/lsp/generic-adapter.ts:24`）驱动；空闲回收池在 `server/modules/lsp/manager/process-lifecycle.ts:31,46`（默认 `DEFAULT_IDLE_TIMEOUT_MS = 10 * 60 * 1000`）。
  - 跨端诊断与文本编辑契约位于 `shared/lsp/types.ts:12-50`（`lspDiagnosticSchema`、`lspRangeSchema`、`lspTextEditSchema`，**全仓统一 UTF-16 1-based 行列号 + 工作区相对 POSIX 路径**）。
  - Monaco 自动修复与版本保护已有现成实现：`frontend/src/components/code/monaco-autofix.ts:21-44`（`getVersionId()` + `pushUndoStop()` + `executeEdits()`）与 `monaco-mode-coordinator.ts`。
- **Agent 运行时钩子**：
  - `server/modules/runs/tools/hooks.ts:46-58,395-442`（当前 513 行，软上限 550 行）提供 `postTool: HookCallback`，通过 `hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput?, additionalContext? }` 向模型同步注入上下文；`dispatchAfterToolCall`（`server/modules/plugins/external/agent-hooks.ts:52-61,406`）为 `void` 旁路审计，不回喂模型。
- **侧聊与三端打包约束**：
  - `server/modules/runs/side-chat/policy.ts:98-113` 锁死 `routeKey` 为模型网关指纹，且 `mode === 'project' && wantsWrite` 强制要求独占 `linked` git worktree（否则 409 `SIDE_CHAT_WORKTREE_REQUIRED`）。
  - `scripts/linux/package.mts:163,501-511,829-895`、`scripts/windows/package-helpers.mts:75,204-234`、`scripts/windows/install.mts:417,486`、`scripts/package-platform-preview.mts:262-286` 与 `scripts/linux/release-manifest.mts:46-80`（`RUNTIME_MIGRATIONS`）对每个运行时文件扩展名、可执行权限、原生二进制架构、SQLite 迁移清单与第三方许可证实行严格白名单校验。

### 1.2 核心架构裁决（三轮评审全闭环）

1. **不复用 `SideChatMode`**：独立新建无状态服务 `server/modules/code-actions/`，经 `server/http/runtime-routes.ts` 挂载（不挤占 `server/app.ts` 280 行配额），不写 `sessions` 表、不碰 worktree；后端仅返回 UTF-16 1-based `LspTextEdit[]`，由宿主 Monaco `executeEdits` 写入当前缓冲区，天然接入 `Ctrl+Z`。
2. **不污染 `agent-guard`**：Agent 写后自愈封装为独立 `server/modules/ast-rules/post-edit-inspector.ts`，在 `server/modules/runs/tools/hooks.ts` 以薄委托接入原生 `PostToolUse`（`Write` 与 `Edit` 统一缓存写前快照并由 `diff` 算变更行，≤80ms 超时 fail-open，仅报新增 `error`）。
3. **单一 `ast-grep` 原生二进制（弃用 `sg` 别名，禁引 `@ast-grep/napi`）**：`@ast-grep/cli@0.51.4` 中 `sg` 已官方标记弃用（每次向 `stderr` 打印弃用警告），且在 Debian/Ubuntu 等 Linux 发行版与系统 `/usr/bin/sg`（`shadow` 切组工具）同名冲突；同时 Windows 包内 `sg.exe` 与 `ast-grep.exe` 各占 57.6 MB。全仓统一只打包并调用单一 `ast-grep`（Windows 为 `ast-grep.exe`）二进制，由 `resolveBundledAstGrepBinary()` 单源定位，零系统 `PATH` 误撞。
4. **SSOT 严禁双轨重叠**：所有进入 `scripts/checks/ast-rules/` 的规则均经全仓实扫与现有门禁交叉查重（已剔除与 `ui-legacy.json` 重叠的 `no-native-select` 及与 `import-boundaries/evaluators.mts:102-107` 重叠的 `no-ts-ignore-directive`）。
5. **修复策略互斥 + 规则元数据索引接口**：因 `ast-grep lsp` 与 `ast-grep scan --json` 均剥离 YAML 自定义 `metadata`，后端由 `rule-catalog.ts` 解析 YAML 建立 `Map<ruleId, AstRuleSummary>` 并暴露 `GET /api/projects/:id/ast-rules`；`deterministic` 仅展示 0 Token 秒修，`ai-assisted` 仅展示行内 Diff 预览。
6. **Dry-Run 虚拟兄弟 URI 隔离与脏缓冲保护**：内存复检严禁调用共享 TS LSP 覆写原 `filePath`（防止向前端误推残次报错闪烁及版本号竞态），统一使用同目录虚拟兄弟 URI `.__atelier_ast_dryrun_${uuid}.tsx` 并在 `finally` 关闭且静默过滤其诊断广播；前端推理返回若 `versionId` 变更则禁用 `Accept`，仅允许重新生成。
7. **诊断按 `(filePath, source)` 分桶**：同步修复 `diagnostics-tree-counts.ts:20-28`、`diagnostics-channel.ts:17-36` 与 `diagnostics-dispatch.ts:69-79`，避免与 TypeScript LSP 互相清空。
8. **砍掉第五种常驻侧边抽屉与词块点选 `$VAR`**：编辑器内收敛为 Monaco 行内 Inline Diff + 折叠步骤弹层 + 原位单行微调（严格锁死最多 1 轮，微调 1 次后收起输入框）；造规则 UI 延后至 Phase 3，仅保留 Before/After + AI 生成 + Blast Radius（>50 处预警）。
9. **团队规则与个人偏好物理隔离**：团队规则存 `.atelier/ast-rules/`（Git 共享），个人偏好存本机 SQLite（Phase 3 Migration `0034`，同步登记 `RUNTIME_MIGRATIONS` 与 `MIGRATION_TESTS`）；外部仓库 `note` 进 Prompt 强制加 `<untrusted_repo_rule_hint>` 围栏并复用敏感路径黑名单。

## 2. 跨端共享契约（TypeScript / Zod / SSE / 错误码）

### 2.1 `shared/ast-rules/types.ts`（零 Node/React 依赖）

```ts
import { z } from 'zod';
import { lspDiagnosticSchema, lspSeveritySchema, lspTextEditSchema } from '#shared/lsp/types.js';

export const astFixStrategySchema = z.enum(['deterministic', 'ai-assisted']);
export type AstFixStrategy = z.infer<typeof astFixStrategySchema>;

export const astRuleLanguageSchema = z.enum([
  'typescript',
  'tsx',
  'javascript',
  'jsx',
  'css',
  'html',
]);
export type AstRuleLanguage = z.infer<typeof astRuleLanguageSchema>;

export const astRuleMetadataSchema = z.strictObject({
  fixStrategy: astFixStrategySchema,
  referenceFiles: z.array(z.string().min(1).max(260)).max(6).default([]),
  category: z.enum(['security', 'correctness', 'ui', 'hygiene']).default('correctness'),
});

export const astRuleSummarySchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  canonicalId: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u), // 归一去除多文档 -tsx 后缀的逻辑规则 ID
  language: astRuleLanguageSchema, // 注意：从 YAML 小写解析，禁止直接塞入 ast-grep JSON 首字母大写的 "Tsx"/"TypeScript"
  severity: lspSeveritySchema,
  message: z.string().min(1).max(300),
  note: z.string().max(2000).optional(),
  fixStrategy: astFixStrategySchema,
  referenceFiles: z.array(z.string()).default([]),
  ignores: z.array(z.string()).default([]),
  sourcePath: z.string(),
});
export type AstRuleSummary = z.infer<typeof astRuleSummarySchema>;

export const astRulesCatalogResponseSchema = z.strictObject({
  projectId: z.string().min(1),
  configSource: z.enum(['workspace-root', 'atelier-dir', 'builtin']),
  rules: z.array(astRuleSummarySchema),
});
export type AstRulesCatalogResponse = z.infer<typeof astRulesCatalogResponseSchema>;

export const astScanMatchSchema = z.strictObject({
  ruleId: z.string(),
  canonicalRuleId: z.string(),
  diagnostic: lspDiagnosticSchema, // 强制 UTF-16 1-based 行列号 + POSIX 相对路径 + source: 'ast-grep'
  fixStrategy: astFixStrategySchema,
  deterministicEdit: lspTextEditSchema.optional(),
  note: z.string().optional(),
  referenceFiles: z.array(z.string()).default([]),
});
export type AstScanMatch = z.infer<typeof astScanMatchSchema>;
```

**UTF-16 坐标系单源换算铁律（修复 Emoji / 辅助平面字符偏移陷阱）**：
实测 `ast-grep 0.51.4` 的 `scan --json` 输出中，`range.start.line` 为 0-based 行号，但 **`range.start.column` 为 0-based Unicode 标量码点数（Rust `chars().count()`），并非 UTF-16 码元偏移**（例如同行前置 `"中文🚀"` 时，`🚀` 占 1 个 Unicode 码点但占 **2 个 UTF-16 码元**，直接 `column + 1` 会左偏截断源码或劈开代理对）。
因此 `server/modules/ast-rules/runner.ts` 的唯一转换纯函数签名固定为 `toOneBasedLspRange(sgRange, sourceLines)`：

- `line = sgRange.start.line + 1`；
- `column = Array.from(sourceLines[sgRange.start.line] ?? '').slice(0, sgRange.start.column).join('').length + 1`（`endLine` / `endColumn` 同理）；
- 下游所有服务、SSE、Host SDK 与 Monaco 统一消费换算后的 UTF-16 1-based `LspRange` / `LspTextEdit`，严禁二次加减 1。

### 2.2 `shared/code-actions/ast-fix.ts`（`POST /api/projects/:id/ast-fix`）

```ts
import { z } from 'zod';
import { lspDiagnosticSchema, lspTextEditSchema } from '#shared/lsp/types.js';

export const astFixRequestSchema = z
  .strictObject({
    filePath: z.string().min(1).max(500), // 工作区相对 POSIX 路径，禁止 .. 与绝对路径
    documentVersion: z.number().int().min(1),
    content: z.string().max(262_144), // 硬上限 256 KB
    diagnostic: lspDiagnosticSchema,
    refineInstruction: z.string().trim().min(1).max(400).optional(),
    previousProposal: z.string().max(32_768).optional(),
    refineRound: z.union([z.literal(0), z.literal(1)]).default(0), // 严格锁死原位微调最多 1 轮
  })
  .refine((val) => (val.refineInstruction ? val.refineRound === 1 : val.refineRound === 0), {
    message: 'Inline refinement is limited to at most 1 round.',
  });
export type AstFixRequest = z.infer<typeof astFixRequestSchema>;

export const astFixStepSchema = z.strictObject({
  id: z.string(),
  label: z.string(),
  durationMs: z.number().int().min(0),
  status: z.enum(['ok', 'retry', 'failed']),
});
export type AstFixStep = z.infer<typeof astFixStepSchema>;

export const astFixSseEventSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('status'),
    stage: z.enum(['context', 'generate', 'dry-run', 'retry']),
    message: z.string(),
  }),
  z.strictObject({ type: z.literal('step'), step: astFixStepSchema }),
  z.strictObject({
    type: z.literal('proposal'),
    documentVersion: z.number().int().min(1),
    refineRound: z.union([z.literal(0), z.literal(1)]),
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

| `AppError` Code                | HTTP                 | 触发场景                                                                                                                         | 前端处理                                                                   |
| :----------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------- |
| `AST_FIX_INVALID_PATH`         | 400                  | 路径含 `..`、绝对路径、符号链接逃出 `projectRoot`、`.__atelier_ast_dryrun_` 保留前缀或命中敏感路径黑名单（`.env`、`*.pem` 等） | 拒绝请求并提示路径非法                                                     |
| `AST_FIX_REFINE_LIMIT_REACHED` | 400                  | 超过 1 轮原位微调限制再次提交微调请求                                                                                            | 前端在 `refineRound === 1` 后隐藏微调框，仅保留 Accept / Reject / 转主会话 |
| `AST_FIX_FILE_TOO_LARGE`       | 413                  | `content` UTF-8 字节数超过 256 KB 硬上限                                                                                         | 提示文件过大，建议改用主会话处理                                           |
| `AST_FIX_VERSION_CONFLICT`     | 409                  | 客户端在预览或点击应用时检测到 `model.getVersionId() !== proposal.documentVersion`                                               | 禁用 `Accept`，展示冲突横幅与「基于最新代码重新生成」按钮                  |
| `AST_FIX_DRY_RUN_FAILED`       | 422 / SSE `degraded` | 经 1 次自动重试后仍残留原 AST 违规或新增 TS Error > 0                                                                            | 禁止写入，降级展示报错明细与「转主会话」                                   |
| `AST_FIX_MAX_TURNS_EXCEEDED`   | 422 / SSE `degraded` | 超过 `maxTurns = 3` 预算上限                                                                                                     | 终止推理并提示「转主会话」                                                 |
| `AST_RULES_BINARY_UNAVAILABLE` | 503                  | 当前环境缺少可执行 `ast-grep` 二进制                                                                                             | 提示降级（编辑器仅保留 TS LSP）                                            |
| `AST_FIX_TIMEOUT`              | 504                  | 整次行内修复超过 25s 超时上限                                                                                                    | 中止流并保留原缓冲区不动                                                   |

## 3. 首批 8 条实测零冲突规则清单（`ast-grep 0.51.4` 实跑验证）

- **双语法与 `.mts/.cts` 覆盖**：`scripts/checks/ast-rules/sgconfig.yml` 显式声明 `languageGlobs: { typescript: ['*.ts', '*.mts', '*.cts'] }`；跨 TS 与 TSX 的规则采用 YAML 多文档（`---`）同时定义 `<id>`（`language: typescript`）与 `<id>-tsx`（`language: tsx`），避免把 `.ts` 强映射为 `tsx` 误解析 `<T>(x: T) => x` 泛型箭头函数。
- **统一公共排除（`COMMON_IGNORES`）**：每条规则均排除 `**/node_modules/**`、`**/dist/**`、`examples/plugins/*/worker/**`、`prototype/**`、`openwiki/**`、`tests/**`、`**/*.test.*`、`**/*.spec.*`、`**/*.stories.*`（防止误扫前端/插件同目录单测与已提交插件构建 bundle）。
- **全仓实测结果**：8 条规则在 `ast-grep 0.51.4` 下 `ast-grep test --skip-snapshot-tests` **8/8 全绿**，全仓扫描 **`error` 0 命中（退出码 `0`）**，且与 `import-boundaries` / `ui` / `type-safety` **100% 零重叠**（文件名均遵守无 `-and-` 单一职责命名）：

| #   | Rule ID（文件名 `<id>.yml`）         | 语言     | 级别    | `fixStrategy`                                                                                       | 经 CST 实测的 AST 规则与安全 `fix`                                                                   | 额外 `ignores`                                                                           | SSOT 零重叠与语法安全说明                                                                                                                                              |
| :-- | :----------------------------------- | :------- | :------ | :-------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `no-window-dialog`                   | ts + tsx | error   | `ai-assisted`                                                                                       | `window.alert($$$A)` / `window.confirm($$$A)` / `window.prompt($$$A)`                                | `scripts/**`                                                                             | `ui/tsx-checks.mts` 未检查阻塞弹窗；因 `if (window.confirm(...))` 需异步受控 Dialog 改写，归入 `ai-assisted`                                                           |
| 2   | `no-dangerously-set-inner-html`      | tsx      | error   | `ai-assisted` (`referenceFiles`: `packages/markdown/src/index.tsx`（`MarkdownProps.text: string`）) | `kind: jsx_attribute` + `has: { kind: property_identifier, regex: '^dangerouslySetInnerHTML$' }`     | `frontend/src/features/extensions/components.tsx`（唯一存量 `markdown-it` 受控渲染基线） | 同时覆盖自闭合与开闭 JSX 标签；`note` 明确区分 Markdown 源文本改用 `<Markdown text={...} />` 与富文本 HTML 白名单消毒                                                  |
| 3   | `no-dynamic-code-eval`               | ts + tsx | error   | `ai-assisted`                                                                                       | `eval($$$A)` / `window.eval($$$A)` / `globalThis.eval($$$A)` / `new Function($$$A)`                  | 无                                                                                       | 现有门禁无动态代码执行拦截；命名不含 `-and-`                                                                                                                           |
| 4   | `no-document-write`                  | ts + tsx | error   | `ai-assisted`                                                                                       | `document.write($$$A)` / `document.writeln($$$A)`                                                    | 无                                                                                       | 现有门禁无 `document.write` 检查；需结合上下文改写 DOM/React 渲染                                                                                                      |
| 5   | `no-debugger-statement`              | ts + tsx | error   | `deterministic`（`fix: ''`）                                                                        | `kind: debugger_statement`                                                                           | 无                                                                                       | 语句级节点整句移除（含末尾分号，不留孤立 `;`），且不误报 `desktop/browser/` 中的 `wc.debugger` 属性访问                                                                |
| 6   | `no-target-blank-without-noreferrer` | tsx      | error   | `deterministic`（`fix: 'target="_blank" rel="noopener noreferrer"'`）                               | `kind: jsx_attribute`（`target` 为 `"_blank"` / `'_blank'`，且父开标签无 `rel` `jsx_attribute`）     | 无                                                                                       | 替换原重叠的 `no-ts-ignore-directive`（`@ts-ignore` / `@ts-expect-error` 已由 `import-boundaries/evaluators.mts:102-107` 零容忍拦截）；精准改写单属性，保留全部子元素与缩进 |
| 7   | `no-empty-catch-block`               | ts + tsx | warning | `ai-assisted`                                                                                       | `kind: catch_clause` + `has: { field: body, kind: statement_block, regex: '^\{\s*\}$' }`             | 无                                                                                       | 允许带说明注释的 `catch { /* expected */ }`，仅提示完全空白吞错的 `catch {}`                                                                                           |
| 8   | `no-console-debug-in-runtime`        | ts + tsx | warning | `deterministic`（`fix: ''`）                                                                        | `kind: expression_statement`（`inside: statement_block \| program`，直接包裹 `console.debug($$$A)`） | `scripts/**`                                                                             | 限定块级独立语句才允许空串删除，绝不破坏 `() => console.debug(x)` 或无大括号 `if (x) console.debug(x)` 语法                                                            |

## 4. 关键子系统精准接入设计

### 4.1 单一 `ast-grep` 原生二进制与三端打包接入

- **依赖与运行时裁剪**：
  - `package.json` 的 `dependencies` 引入 `@ast-grep/cli`（锁定版本，利用其 `optionalDependencies` 解析 4 个平台原生二进制包：`@ast-grep/cli-linux-x64-gnu`、`@ast-grep/cli-win32-x64-msvc`、`@ast-grep/cli-darwin-arm64`、`@ast-grep/cli-darwin-x64`），**严禁**引入 `@ast-grep/napi`。
  - **运行时仅打平台原生子包**：`runtimeRoots`（`scripts/linux/package.mts:114`）与 `WINDOWS_RUNTIME_ROOTS`（`scripts/windows/package-helpers.mts:20`）**仅加入当前平台原生包 `astGrepNativeTargets[target].name`，不加入 `@ast-grep/cli` JS 包装包**——彻底规避 `postinstall.js` 硬链进主包的 58.2 MB 无扩展名 Linux ELF 混入跨平台预览产物，同时省去 `detect-libc` 依赖。
- **打包清单分离**：新建 `scripts/desktop-ast-grep-release.mts`（参照 `scripts/desktop-credential-release.mts` 模式），导出 `astGrepCliPackage`、`astGrepNativeTargets`（显式声明各平台唯一二进制名：Unix 为 `'ast-grep'`，Windows 为 `'ast-grep.exe'`）与 `astGrepLicenseFile`（`'docs/licenses/ast-grep-cli-MIT.txt'`）。
- **三端白名单与许可证精准接入**：
  - `scripts/linux/package.mts:501-511,802-895`：在 `packageFiles()` 特批放行 `(value.name === astGrepNativeTargets['linux-x64'].name && name === 'ast-grep')`（**显式跳过同包内已弃用的 `sg`**），落盘时赋予 `0o755` 可执行权限；在 `licenseInventory` 补充白名单中为 `@ast-grep/cli` 与 `@ast-grep/cli-linux-x64-gnu` 挂载 `docs/licenses/ast-grep-cli-MIT.txt`，确保 `missingLicenseText: false`。
  - `scripts/windows/package-helpers.mts:204-234` & `scripts/windows/install.mts:486`：特批放行 `(value.name === astGrepNativeTargets['win32-x64'].name && name === 'ast-grep.exe')`（**显式丢弃重复的 57.6 MB `sg.exe`**，直接节省一半体积），并在 `install.mts` 执行 `verifyPeFile(..., 'ast-grep.exe')` 与 `--version` 校验。
  - `scripts/package-platform-preview.mts:262-286`：拷贝 Linux 共享产物时跳过 `astGrepNativeTargets['linux-x64'].name`，按目标平台 `npm pack` 提取 `package.json` + `ast-grep` / `ast-grep.exe`（`0o755`），通过 `verifyBinary` 校验 PE32+ / Mach-O 架构并同步写入 `resources/licenses/`。
  - `scripts/smoke/linux.mts`：执行 `resources/runtime/node_modules/@ast-grep/cli-linux-x64-gnu/ast-grep --version` 并断言退出码 `0`。
- **单源二进制解析器（`server/modules/ast-rules/binary.ts`）**：导出 `resolveBundledAstGrepBinary()`，固定按「打包运行态 `resources/runtime/node_modules/@ast-grep/cli-<target>/ast-grep(.exe)` → 开发态仓根 `node_modules/@ast-grep/cli-<target>/ast-grep(.exe)`」定位，**绝不回退探测系统 `/usr/bin/sg`**。
- **门禁脚本（`package.json`）**：新增 `"check:ast": "<node 调用内置 ast-grep 二进制> test --skip-snapshot-tests -c scripts/checks/ast-rules/sgconfig.yml && <ast-grep> scan -c scripts/checks/ast-rules/sgconfig.yml"`（用薄脚本 `tsx scripts/checks/ast-rules.mts` 调 `resolveBundledAstGrepBinary()`，杜绝开发者全局 `PATH` 命中 `/usr/bin/sg`），插入 `npm run check` 的 `npm run check:ui && npm run check:ast && tsc --noEmit` 位置；`format:check` 不扫描 `docs/assets/*.html` 与 `scripts/checks/ast-rules/**/*.yml`。

### 4.2 Agent 写后 80ms 增量自愈（`server/modules/runs/tools/hooks.ts`）

- **文件行数保护与职责解耦**：鉴于 `server/modules/runs/tools/hooks.ts` 已达 **513 行**（接近 550 行软上限），将写前快照缓存、80ms 子进程调用与结果格式化全部封装在 `server/modules/ast-rules/post-edit-inspector.ts`（`createAstPostEditInspector`），`hooks.ts` 仅在 `RunToolHooksDeps` 新增可选 `astPostEdit?: AstPostEditInspector` 并做 ≤10 行薄委托。
- **子代理过滤**：沿用 `hooks.ts:412` 约定，`if (event.agent_id)` 直接跳过。
- **`Write` 与 `Edit` 统一写前快照 + `diff` 变更行计算**：
  - 废除脆弱的 `afterText.indexOf(tool_input.new_string)` 字符串反查（在删除文本、重复语句或 `replace_all: true` 下会失灵）；
  - 在 `preTool` 中，当 `(event.tool_name === 'Write' || event.tool_name === 'Edit') && !event.agent_id` 且目标文件已存在且 ≤ 256 KB 时，统一读取写前文本存入有界 `Map<string, string>`（键 `event.tool_use_id`，上限 16 条，在 `postTool` 与 `postToolFailure` 的 `finally` 中必清）。
  - 在 `postTool`（`hooks.ts:426-441`）中读取写后文件：若有写前快照则统一用仓内 `diff` 包 `computeChangedLineSpans(beforeText, afterText)` 计算变更行区间，若为新建文件则视为全文件新增；以 `AbortSignal.timeout(80)` 调用 `ast-grep scan --json`（超时静默返回 `undefined` fail-open），仅保留 `severity === 'error'` 且与变更行相交的命中项，包裹 `<untrusted_repo_rule_hint>` 后拼入 `hooks.ts:431` 的 `[feedbackFor(id), replacement?.context, logNote, scopedRules, astPostEditNote]`。

### 4.3 托管 `ast-grep lsp`、规则目录 API 与按 `(filePath, source)` 分桶归并

- **LSP 注册与专用 Hook**：
  - `shared/editor-extensions/types.ts:116` 的 `lspHookIds` 新增 `'ast-grep'`；
  - `shared/editor-extensions/catalog-lsp.ts:26` 的 `BUILTIN_LSP_EXTENSIONS` 新增 `id: 'lsp.ast-grep'`、`lspServerId: 'ast-grep'`、`launchSpec: { binary: 'ast-grep', args: ['lsp'], rootMarkers: ['sgconfig.yml', 'sgconfig.yaml', '.atelier/ast-rules/sgconfig.yml'], requireRootMarker: true, hookId: 'ast-grep' }`，并在 `examples/plugins/code-explorer-ide/src/client/i18n/{en,zh}-panels.ts` 同步补齐双语词条；
  - 新增 `server/modules/lsp/hooks/ast-grep.ts` 并注册到 `server/modules/lsp/hooks/index.ts:17`：
    1. `replacesDefaultProbe: true`，强制使用 `resolveBundledAstGrepBinary()` 启动内置 `ast-grep`；
    2. 动态配置文件参数：当项目根不存在 `sgconfig.yml`/`sgconfig.yaml` 但存在 `.atelier/ast-rules/sgconfig.yml` 时，自动将启动参数设为 `['lsp', '-c', '.atelier/ast-rules/sgconfig.yml']`（解决 `ast-grep lsp` 默认只读根目录配置的问题）。
  - 生命周期直接沿用 `server/modules/lsp/manager/process-lifecycle.ts:31,46` 的 10 分钟空闲回收池。
- **规则元数据目录接口（补齐 LSP 不透传 `metadata` 缺口）**：
  - `server/modules/ast-rules/rule-catalog.ts` 解析项目生效的规则 YAML，将 `<id>` 与多文档 `<id>-tsx` 同时索引进 `Map<string, AstRuleSummary>`；
  - 经 `server/http/ast-rules/routes.ts`（挂载于 `server/http/runtime-routes.ts`）暴露只读 `GET /api/projects/:id/ast-rules`，返回 `AstRulesCatalogResponse`，供编辑器 Hover 卡片按 `diagnostic.code` O(1) 查询 `fixStrategy` 与 `referenceFiles`。
- **服务端与客户端诊断分桶修复**：
  1. `server/modules/lsp/manager/diagnostics-dispatch.ts:69-79`：项目级全量查询（`!query.path`）改为经 `pool.diagnosticBuckets.getMergedForProject(projectId)` 聚合，避免跨客户端重复项，并在诊断广播层忽略 `.__atelier_ast_dryrun_` 虚拟路径。
  2. `examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.ts:20-28`：`mergeFileDiagnostics(prev, eventPath, nextForPath, eventSource?)` 在传入 `eventSource` 时仅替换同 `(path, source)` 条目，禁止单方 LSP 清空同文件其他 LSP 的诊断。
  3. `examples/plugins/code-explorer-ide/src/client/runtime/diagnostics-channel.ts:17-36`：去重键升级为 `${d.path}:${d.line}:${d.column}:${d.severity}:${d.source ?? ''}:${d.code ?? ''}:${d.message}`。

### 4.4 Host SDK 边界与 Monaco 行内 Diff（复用 `monaco-autofix.ts`）

- **职责边界**：插件 `examples/plugins/code-explorer-ide/` 不直接调用 Monaco 私有 API（`changeViewZones` / `executeEdits`），且宿主 `frontend/src/components/code/code-editor-monaco.tsx`（当前 563 行）仅通过独立组件/Hook `monaco-inline-diff.tsx` 轻量挂载。
- **Host SDK 扩展（`shared/plugins/host-sdk/ui-primitives.ts` 并在 `shared/plugins/host-sdk/index.ts` 具名重导出）**：在 `AtelierHostCodeEditorProps` 新增受控只读属性与回调：
  - `inlineDiffPreview?: { readonly range: LspRange; readonly previewBefore: string; readonly previewAfter: string; readonly edits: readonly LspTextEdit[]; readonly documentVersion: number; readonly refineRound: 0 | 1; readonly conflict: boolean; readonly steps: readonly AstFixStep[]; readonly statusMessage?: string; }`
  - `onAcceptInlineDiff?: () => void`、`onRejectInlineDiff?: () => void`、`onRefineInlineDiff?: (instruction: string) => void`、`onEscalateInlineDiff?: () => void`
- **宿主实现**：
  - `Accept` 复用 `frontend/src/components/code/monaco-autofix.ts:21-44` 的 `getVersionId()` 校验 + `pushUndoStop()` + `executeEdits('atelier.ast-fix', ops)`；若 `model.getVersionId() !== inlineDiffPreview.documentVersion` 则拒绝写入并切换为冲突禁用态；
  - 当 `inlineDiffPreview.refineRound === 1` 时自动隐藏原位微调输入框，仅保留 `Accept / Reject / 转主会话`。

### 4.5 无状态 `server/modules/code-actions/`、逆序补丁与虚拟 URI Dry-Run 门禁

- **完全隔离于 `SideChat`**：独立模块 `server/modules/code-actions/`，不写 `sessions` 表，显式置空 `mcp_servers/skills/plugins/slash_commands/agents`。
- **上下文组装（`context-builder.ts`）**：
  - 提取当前文件顶层完整 `import` 声明块（跳过顶部 `@file/@implementation/@updated` 维护注释头，上限前 120 行或 4 KB，避免截断多行导入）+ 违规行前后 ±40 行窗口；
  - 若规则声明了 `referenceFiles`，通过后端 LSP（或限 `projectRoot` 内的安全只读）提取目标导出符号签名摘要（≤ 2 KB）；
  - 仓库规则的 `message` 与 `note` 强制包裹 `<untrusted_repo_rule_hint>` 不可信引用围栏，并复用敏感路径黑名单。
- **零污染内存 Dry-Run 门禁（`dry-run-gate.ts`）**：
  1. **非重叠逆序打补丁**：校验候选 `LspTextEdit[]` 区间互不重叠，按 `(endLine, endColumn)` **从后往前逆序**应用到 `request.content` 生成 `candidateContent`（防止多处编辑行号移位）；
  2. **AST 复检**：调用 `ast-grep scan --stdin` 验证原违规归零且无新增 `error` 级 AST 违规；
  3. **虚拟兄弟 URI 类型复检（零前端闪烁）**：在共享 TS LSP 客户端上，使用同目录内存虚拟路径 `${dir}/.__atelier_ast_dryrun_${uuid}.${ext}` 执行 `syncDocument` → `waitForDiagnostics` → `finally { closeDocument }`（严禁覆写原 `filePath` 的打开文档缓冲，且 `LspManager` 静默丢弃 `.__atelier_ast_dryrun_` 前缀的 SSE 广播），断言相对原文件新增 TS Error 数 `=== 0`；
  4. 未通过则回喂报错自动重试最多 **1 次**（总预算 `maxTurns = 3`，总超时 25s）；仍失败则推送 SSE `degraded` 事件。

### 4.6 Phase 3 本地偏好 SQLite 迁移（Backlog 预留）

- **迁移号与门禁同步清单**：当前最新为 `server/db/connection.ts:78` `LATEST_SCHEMA_VERSION = 33`，Phase 3 启动时：
  1. 新增 `server/db/migrations/0034-ast-rule-preferences.sql` 与 `server/db/migrations/apply-ast-rule-preferences.ts`，推进 `LATEST_SCHEMA_VERSION = 34`；
  2. 同步新增 Drizzle Schema `server/db/schema/ast-rule-preferences.ts` 与 `server/db/repositories/ast-rule-preferences.ts`；
  3. 同步追加 `scripts/linux/release-manifest.mts:46-80` 的 `RUNTIME_MIGRATIONS` 与 `scripts/checks/database-boundaries.mts:20-52` 的 `MIGRATION_TESTS`：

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
