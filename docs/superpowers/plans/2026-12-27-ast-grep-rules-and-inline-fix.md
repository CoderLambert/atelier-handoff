# ast-grep 规则引擎与无状态行内修复 — 工程任务拆分与验收计划

> **关联设计文档**：`docs/ast-grep-rules-and-inline-fix-design.md`  
> **配套交互原型**：`docs/assets/ast-rules-ux-prototype.html`  
> **日期**：2026-12-27  
> **执行铁律**：严格 TDD（RED → GREEN → REFACTOR）、单文件单一职责、每 PR 独立可合并，合并前必过 `npm run format:check && npm run check && npm run check:headers -- --base main && npm test`。

## 1. Wave 依赖图（DAG）与独占文件边界

```text
[Wave 1: PR 1A (单一 sg 底座 + 打包 + 8条零豁免规则)]
          │
          ├──────────────────────────┐
          ▼                          ▼
[Wave 1B: PR 1B]            [Wave 2A: PR 2A]
(PostToolUse 80ms 自愈)     (托管 sg lsp + 分桶 + 0 Token 秒修)
                                     │
                                     ▼
                            [Wave 2B: PR 2B]
                            (无状态 code-actions + Monaco Inline Diff)
                                     │
                           (第 2 周留存验证通过后)
                                     ▼
                            [Backlog: PR 3A]
                            (Before/After 造规则 UI + SQLite 0034 偏好)
```

| PR | 独占新增/修改路径边界（`exclusivePaths`） | 共享追加路径（`sharedAppendPaths`） | 核心验收门禁 |
| :--- | :--- | :--- | :--- |
| **PR 1A** | `scripts/checks/ast-rules/**`, `scripts/desktop-ast-grep-release.mts`, `shared/ast-rules/**`, `server/modules/ast-rules/**`, `docs/licenses/ast-grep-cli-MIT.txt`, `tests/ast-rules-runner.test.ts` | `package.json`, `scripts/linux/package.mts`, `scripts/windows/package-helpers.mts`, `scripts/windows/install.mts`, `scripts/package-platform-preview.mts`, `scripts/smoke/linux.mts` | `npm run check:ast`, `tests/ast-rules-runner.test.ts`, 打包预览脚本 |
| **PR 1B** | `server/modules/ast-rules/delta-filter.ts`, `tests/ast-rules-delta-filter.test.ts`, `tests/run-tools-ast-post-edit.test.ts` | `server/modules/runs/tools/hooks.ts` | `tests/run-tools-ast-post-edit.test.ts`, 全量 `npm test` |
| **PR 2A** | `tests/lsp-ast-grep-bucketing.test.ts` | `shared/editor-extensions/catalog-lsp.ts`, `server/modules/lsp/registry.ts`, `server/modules/lsp/manager/diagnostics-dispatch.ts`, `examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.ts`, `examples/plugins/code-explorer-ide/src/client/runtime/diagnostics-channel.ts` | `npm run check:plugins`, `npm run test:frontend`, `npm run test:plugins` |
| **PR 2B** | `shared/code-actions/ast-fix.ts`, `server/modules/code-actions/**`, `server/http/code-actions/ast-fix-routes.ts`, `frontend/src/components/code/monaco-inline-diff.tsx`, `tests/code-actions-ast-fix.test.ts` | `shared/plugins/host-sdk/ui-primitives.ts`, `frontend/src/components/code/code-editor-monaco.tsx`, `examples/plugins/code-explorer-ide/src/client/**` | `npm run check:ui`, `npm run check:plugins`, `tests/code-actions-ast-fix.test.ts`, 双主题截图 |
| **PR 3A** | `server/db/migrations/0034-ast-rule-preferences.sql`, `server/db/migrations/apply-ast-rule-preferences.ts`, `server/db/repositories/ast-rule-preferences.ts`, `examples/plugins/code-explorer-ide/src/client/ast-rules/**` | `server/db/connection.ts` (`LATEST_SCHEMA_VERSION = 34`) | `npm run check:ui`, `npm run check:plugins`, `npm test`, 双主题截图 |

## 2. MVP Phase 1：单一 `sg` 引擎底座与 Agent 写后自愈

### PR 1A：单一 `@ast-grep/cli`、三端打包接入与首批 8 条零豁免规则

#### Step 1A.1 — 依赖引入与跨平台打包白名单
- **源码锚点**：
  - `scripts/desktop-credential-release.mts`（参照模式，但不混入 keyring 逻辑）
  - `scripts/linux/package.mts:114-147`（`runtimeRoots`）
  - `scripts/windows/package-helpers.mts` & `scripts/windows/install.mts`
  - `scripts/package-platform-preview.mts` & `scripts/smoke/linux.mts:451`
- **实施步骤**：
  1. 在 `package.json` 的 `dependencies` 引入 `@ast-grep/cli`（禁止引入 `@ast-grep/napi`）。
  2. 新增 `scripts/desktop-ast-grep-release.mts`，声明 4 平台可选原生包（`@ast-grep/cli-linux-x64-gnu`、`@ast-grep/cli-win32-x64-msvc`、`@ast-grep/cli-darwin-arm64`、`@ast-grep/cli-darwin-x64`）与许可证路径 `docs/licenses/ast-grep-cli-MIT.txt`。
  3. 更新 `scripts/linux/package.mts`、`scripts/windows/package-helpers.mts`、`scripts/windows/install.mts`、`scripts/package-platform-preview.mts`，将对应平台二进制落盘至 `resources/runtime/node_modules/@ast-grep/`。
  4. 在 `scripts/smoke/linux.mts` 增加安装态 `sg --version` 探针，断言退出码为 `0`。

#### Step 1A.2 — 8 条零豁免规则与 `check:ast` 接入
- **源码锚点**：`scripts/checks/ui-legacy.json`、`scripts/checks/type-safety-legacy.json`、`scripts/checks/plugin-ratchet.json`、`package.json:19,58`。
- **实施步骤**：
  1. 新增 `scripts/checks/ast-rules/sgconfig.yml`，配置 `ruleDirs: [rules]` 与 `testConfigs: [{ testDir: rule-tests }]`。
  2. 落地设计文档第 3 节的 8 条零重叠规则与 8 份 `rule-tests/<id>-test.yml`（每份至少包含 2 条 `valid` 反例与 2 条 `invalid` 正例）：
     `no-window-dialog`、`no-dangerously-set-inner-html`、`no-eval-and-new-function`、`no-document-write`、`no-debugger-statement`、`no-ts-ignore-directive`、`no-empty-catch-block`、`no-console-debug-in-runtime`。
  3. 在 `package.json` 新增 `"check:ast": "sg test -c scripts/checks/ast-rules/sgconfig.yml && sg scan -c scripts/checks/ast-rules/sgconfig.yml"`，并插入 `npm run check` 中 `npm run check:ui && npm run check:ast && tsc --noEmit` 位置；确认 `format:check` 不误扫 `scripts/checks/ast-rules/**/*.yml` 与 `docs/assets/*.html`。

#### Step 1A.3 — 共享契约与 `sg` 扫描封装（TDD）
- **目标文件**：`shared/ast-rules/types.ts`、`server/modules/ast-rules/config-discovery.ts`、`server/modules/ast-rules/runner.ts`、`tests/ast-rules-runner.test.ts`。
- **实施步骤**：
  1. 按设计文档第 2.1 节实现 `shared/ast-rules/types.ts` 的 Zod Schema。
  2. 在 `config-discovery.ts` 实现目标仓库规则配置发现（优先目标仓 `sgconfig.yml` → 其次 `.atelier/ast-rules/sgconfig.yml` → 兜底内置规则，绝不写入目标仓根目录）。
  3. 在 `runner.ts` 封装 `scanFileWithAstGrep` 与 `scanStdinWithAstGrep`：统一调用 `toOneBasedLspRange()` 将 0-based 转为 1-based `LspRange`；硬限制文件 ≤ 256 KB、超时熔断、路径必须位于 `projectRoot` 内且禁止符号链接逃逸。
  4. **测试矩阵（`tests/ast-rules-runner.test.ts`）**：① 正常命中与 1-based 坐标转换准确性（含中文字符）；② 反例 0 命中；③ 超时 fail-open 返回空；④ >256 KB 文件跳过；⑤ `../` 路径穿越抛 `AST_FIX_INVALID_PATH`。

---

### PR 1B：宿主 `PostToolUse` 80ms 增量写后自愈

#### Step 1B.1 — 增量行号过滤纯函数（TDD）
- **目标文件**：`server/modules/ast-rules/delta-filter.ts`、`tests/ast-rules-delta-filter.test.ts`。
- **实施步骤**：
  1. 复用仓内已有 `diff` 包实现 `computeChangedLineSpans(beforeText, afterText)` 与 `filterMatchesByChangedSpans(matches, spans)`。
  2. 仅保留 `severity === 'error'` 且 `[diagnostic.line, diagnostic.endLine]` 与改动区间相交的命中项。
  3. **测试矩阵**：① 新增行违规命中；② 同文件旧行老债被过滤；③ 新建文件全量命中；④ `warning` 级别不打扰主会话。

#### Step 1B.2 — 接入 `server/modules/runs/tools/hooks.ts`
- **源码锚点**：`server/modules/runs/tools/hooks.ts:46-58`（`RunToolHooksDeps`）、`hooks.ts:412`（`!event.agent_id` 过滤）、`hooks.ts:426-441`（`postTool` 拼接 `additionalContext`）。
- **实施步骤**：
  1. 在 `RunToolHooksDeps` 新增可选字段 `astPostEdit?: AstPostEditInspector`（不动 `examples/plugins/agent-guard/`）。
  2. 在 `preTool` 为 `Write` 缓存写前内容（键 `event.tool_use_id`，上限 256 KB，最多 16 条，在 `postTool` 与 `postToolFailure` 清理）；`Edit` 直接根据 `tool_input.new_string` 定位变更行。
  3. 在 `postTool`（跳过 `event.agent_id` 子代理）以 `AbortSignal.timeout(80)` 调用增量扫描，命中结果包裹 `<untrusted_repo_rule_hint>` 后拼接在 `hooks.ts:431` 的 `[feedbackFor(id), replacement?.context, logNote, scopedRules, astPostEditNote]` 末尾。
  4. **测试矩阵（`tests/run-tools-ast-post-edit.test.ts`）**：① `Edit` 写入违规触发 `additionalContext`；② `Write` 覆盖旧文件仅报新改动行；③ 超过 80ms 自动 fail-open 不阻塞；④ `event.agent_id` 子代理不触发；⑤ 敏感路径与超时错误不抛出未捕获异常。

## 3. MVP Phase 2：`sg lsp` 实时诊断与无状态行内 AI 修复

### PR 2A：托管 `sg lsp`、`(filePath, source)` 分桶与 0 Token 确定性修复

#### Step 2A.1 — 注册内置托管 `sg lsp`
- **源码锚点**：`shared/editor-extensions/catalog-lsp.ts:26`（`BUILTIN_LSP_EXTENSIONS`）、`server/modules/lsp/registry.ts:7,62,106`、`server/modules/lsp/generic-adapter.ts:24`、`server/modules/lsp/manager/process-lifecycle.ts:31,46`。
- **实施步骤**：
  1. 在 `BUILTIN_LSP_EXTENSIONS` 新增 `lsp.ast-grep`（`lspServerId: 'ast-grep'`，语言 `['typescript', 'typescriptreact', 'javascript', 'javascriptreact']`，`recommendWhen.anyFiles: ['sgconfig.yml', '.atelier/ast-rules/sgconfig.yml']`），启动参数 `['lsp']`。
  2. 沿用 `process-lifecycle.ts:31` 现有池级 10 分钟空闲回收，不新增额外定时器。

#### Step 2A.2 — 修复服务端与客户端按 `(filePath, source)` 分桶归并
- **源码锚点**：
  - `server/modules/lsp/manager/diagnostics-dispatch.ts:69-79`
  - `examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.ts:20-28`
  - `examples/plugins/code-explorer-ide/src/client/runtime/diagnostics-channel.ts:17-36`
- **实施步骤**：
  1. 修复 `diagnostics-dispatch.ts:69-79`，项目级全量拉取时经 `pool.diagnosticBuckets` 归并去重。
  2. 升级 `diagnostics-tree-counts.ts:20-28` 的 `mergeFileDiagnostics(prev, eventPath, nextForPath, eventSource?)`，按 `(path, source)` 增量替换，禁止单方 LSP 推送清空同文件其他 LSP 诊断。
  3. 升级 `diagnostics-channel.ts:24,28` 去重键，加入 `${d.source ?? ''}:${d.code ?? ''}`。
  4. **测试矩阵（`tests/lsp-ast-grep-bucketing.test.ts`）**：① `typescript` 与 `ast-grep` 同文件诊断共存不互相覆盖；② 单方清零仅移除对应 `source`；③ 未保存缓冲区 `didChange` 实时消警。

#### Step 2A.3 — 三段式 Hover 卡片与 0 Token 确定性 QuickFix
- **源码锚点**：`frontend/src/components/code/monaco-autofix.ts:21-44`。
- **实施步骤**：
  1. Hover 诊断卡按 `fixStrategy` 互斥展示动作：`deterministic` 仅显示「0 Token 秒修」（走 `sg lsp` CodeAction + `monaco-autofix.ts` `executeEdits`），`ai-assisted` 仅显示「AI 行内修复（预览 Diff）」。
  2. 通过 `npm run check:plugins`、`npm run test:frontend`、`npm run test:plugins` 与双主题截图验收。

---

### PR 2B：独立无状态 `code-actions` 运行器与 Monaco 行内 Inline Diff

#### Step 2B.1 — 后端无状态 `server/modules/code-actions/` 与路由（TDD）
- **目标文件**：`shared/code-actions/ast-fix.ts`、`server/modules/code-actions/context-builder.ts`、`server/modules/code-actions/dry-run-gate.ts`、`server/modules/code-actions/ast-fix-runner.ts`、`server/http/code-actions/ast-fix-routes.ts`、`tests/code-actions-ast-fix.test.ts`。
- **实施步骤**：
  1. 按设计文档第 2.2–2.3 节实现 `shared/code-actions/ast-fix.ts` 与全部 `AppError` 错误码。
  2. 实现 `context-builder.ts`：抽取当前文件 `import` 头 + 违规前后 ±40 行 + 通过后端 LSP 抓取 `referenceFiles` 目标符号类型签名（≤ 2 KB）+ `<untrusted_repo_rule_hint>` 围栏；复用仓内敏感路径黑名单与 `projectRoot` 越界检查。
  3. 实现 `dry-run-gate.ts`：内存应用 `LspTextEdit[]` 后执行 `sg scan --stdin`（目标违规 === 0 且无新增 error）+ LSP/增量 `tsc` 校验（新增 TS Error === 0）。
  4. 实现 `ast-fix-runner.ts`：显式置空 `mcp_servers/skills/plugins/slash_commands/agents`、`maxTurns = 3`、超时 25s、Dry-Run 失败最多重试 1 次，仍失败推送 `degraded` 事件。
  5. 注册 `POST /api/projects/:id/ast-fix` SSE 路由。
  6. **测试矩阵（`tests/code-actions-ast-fix.test.ts`）**：① 路径穿越/敏感文件返回 400 `AST_FIX_INVALID_PATH`；② 超 256 KB 返回 413；③ 确认调用模型时零 MCP/Skill；④ Dry-Run 捕获 TS Error 并触发 1 次自愈；⑤ 自愈仍失败返回 `degraded` 不生成自动应用指令；⑥ 超时返回 504。

#### Step 2B.2 — Host SDK 边界与 Monaco Inline Diff Zone
- **源码锚点**：`shared/plugins/host-sdk/ui-primitives.ts:106-118`、`frontend/src/components/code/monaco-autofix.ts:21-44`、`frontend/src/components/code/code-editor-monaco.tsx`。
- **实施步骤**：
  1. 在 `shared/plugins/host-sdk/ui-primitives.ts` 扩展 `AtelierHostCodeEditorProps` 的 `inlineDiffPreview` 与回调契约，保持插件层零直接 Monaco 私有 API 调用。
  2. 新增 `frontend/src/components/code/monaco-inline-diff.tsx`，在宿主侧基于 `changeViewZones` 渲染行内红绿 Diff、可折叠步骤弹层、原位单行微调框与「转主会话」按钮；`Accept` 复用 `monaco-autofix.ts` 的 `getVersionId()` + `pushUndoStop()` + `executeEdits()`。
  3. 当 `model.getVersionId() !== inlineDiffPreview.documentVersion` 时，禁用 `Accept` 并展示冲突横幅与「重新生成」按钮。
  4. **验收**：`npm run check:ui`、`npm run check:plugins`、`npm test` 全绿 + 明暗双主题真 DOM 截图验收（正常 Diff、折叠步骤弹层、`versionId` 冲突禁用态）。

## 4. Phase 3（Backlog：第 2 周留存验证后再启动）

### PR 3A：本地 SQLite 偏好（Migration `0034`）与精简版 Before/After 造规则界面
- **Task 3A.1**：新增 `server/db/migrations/0034-ast-rule-preferences.sql`（按设计文档第 4.6 节 DDL）、`apply-ast-rule-preferences.ts`、`server/db/repositories/ast-rule-preferences.ts`，将 `server/db/connection.ts:78` 的 `LATEST_SCHEMA_VERSION` 推进至 `34`。
- **Task 3A.2**：在 `code-explorer-ide` 落地按需打开的极简规则管理界面（仅支持 Before/After + AI 生成 + `sg test` 正反例 + Blast Radius > 50 处亮黄灯预警，严禁引入词块点选 `$VAR`），个人偏好读写走本机 SQLite，绝不改写仓库 `.atelier/ast-rules/*.yml`。
