# ast-grep 规则引擎与无状态行内修复 — 工程任务拆分与验收计划（终审可执行版）

> **关联设计文档**：`docs/ast-grep-rules-and-inline-fix-design.md`  
> **配套交互原型**：`docs/assets/ast-rules-ux-prototype.html`  
> **日期**：2026-12-28  
> **执行铁律**：严格 TDD（RED → GREEN → REFACTOR）、单文件单一职责（禁 `*-and-*` 文件名、`server/http/` ≤ 350 行、不挤占 `server/app.ts` 280 行上限）、每 PR 独立可合并；合并前必过 `npm run format:check && npm run check && npm run check:headers -- --base main && npm test`（涉及插件源码变更必跑 `npm run build:plugins && npm run check:plugins`）。

## 1. Wave 依赖图（DAG）、分支命名与完整文件边界

```text
[Wave 1: PR 1A · feat/ast-w1/t01-ast-grep-foundation]
(单一 ast-grep 原生二进制 + 三端打包白名单 + 8 条实测零冲突规则 + UTF-16 扫描器 + 规则目录索引)
          │
          ├────────────────────────────────────────┐
          ▼                                        ▼
[Wave 2: PR 1B · feat/ast-w2/t02-post-tool-heal]  [Wave 2: PR 2A · feat/ast-w2/t03-lsp-bucketing-quickfix]
(PostToolUse 80ms 统一快照增量自愈)                (托管 ast-grep lsp Hook + 规则目录 API + 分桶 + 0 Token 秒修)
                                                   │
                                                   ▼
                                         [Wave 3: PR 2B · feat/ast-w3/t04-stateless-inline-fix]
                                         (无状态 code-actions + 虚拟 URI Dry-Run + Monaco Inline Diff)
                                                   │
                                         (第 2 周留存验证通过后)
                                                   ▼
                                         [Backlog: PR 3A · feat/ast-w4/t05-rule-builder-sqlite-prefs]
                                         (Before/After 造规则 UI + SQLite 0034 本地偏好)
```

> **并行正交校验**：Wave 2 中 `PR 1B` 与 `PR 2A` 的 `exclusivePaths` 与 `sharedAppendPaths` **100% 零交集**，可在双 Worktree 中完全并行开发。

| PR（推荐分支名）                                         | 独占新增/修改路径边界（`exclusivePaths`）                                                                                                                                                                                                                                                                                                                                                                         | 共享追加/构建产物路径（`sharedAppendPaths`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 核心验收门禁                                                                                                       |
| :------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------- |
| **PR 1A**<br>`feat/ast-w1/t01-ast-grep-foundation`       | `scripts/checks/ast-rules.mts`, `scripts/checks/ast-rules/**`, `scripts/desktop-ast-grep-release.mts`, `shared/ast-rules/**`, `server/modules/ast-rules/binary.ts`, `server/modules/ast-rules/config-discovery.ts`, `server/modules/ast-rules/rule-catalog.ts`, `server/modules/ast-rules/runner.ts`, `server/modules/ast-rules/index.ts`, `docs/licenses/ast-grep-cli-MIT.txt`, `tests/ast-rules-runner.test.ts` | `package.json`, `package-lock.json`, `scripts/linux/package.mts`, `scripts/windows/package-helpers.mts`, `scripts/windows/install.mts`, `scripts/package-platform-preview.mts`, `scripts/smoke/linux.mts`                                                                                                                                                                                                                                                                                                                                                                | `npm run check:ast`, `npm run check`, `tests/ast-rules-runner.test.ts`, Linux stage/打包校验                       |
| **PR 1B**<br>`feat/ast-w2/t02-post-tool-heal`            | `server/modules/ast-rules/delta-filter.ts`, `server/modules/ast-rules/post-edit-inspector.ts`, `tests/ast-rules-delta-filter.test.ts`, `tests/run-tools-ast-post-edit.test.ts`                                                                                                                                                                                                                                    | `server/modules/ast-rules/index.ts`, `server/modules/runs/tools/hooks.ts`（仅 ≤10 行薄委托，总行数保持 <530）                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `tests/ast-rules-delta-filter.test.ts`, `tests/run-tools-ast-post-edit.test.ts`, `npm run check`, `npm test`       |
| **PR 2A**<br>`feat/ast-w2/t03-lsp-bucketing-quickfix`    | `server/modules/lsp/hooks/ast-grep.ts`, `server/http/ast-rules/routes.ts`, `tests/lsp-ast-grep-bucketing.test.ts`                                                                                                                                                                                                                                                                                                 | `shared/editor-extensions/types.ts`, `shared/editor-extensions/catalog-lsp.ts`, `server/modules/lsp/hooks/index.ts`, `server/modules/lsp/manager/diagnostics-dispatch.ts`, `server/http/runtime-routes.ts`, `examples/plugins/code-explorer-ide/src/client/i18n/en-panels.ts`, `examples/plugins/code-explorer-ide/src/client/i18n/zh-panels.ts`, `examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.ts`, `examples/plugins/code-explorer-ide/src/client/runtime/diagnostics-channel.ts`, `examples/plugins/code-explorer-ide/dist/client/index.mjs` | `npm run build:plugins`, `npm run check:plugins`, `npm run check`, `npm run test:frontend`, `npm run test:plugins` |
| **PR 2B**<br>`feat/ast-w3/t04-stateless-inline-fix`      | `shared/code-actions/ast-fix.ts`, `server/modules/code-actions/**`, `server/http/code-actions/ast-fix-routes.ts`（≤350 行）, `frontend/src/components/code/monaco-inline-diff.tsx`, `tests/code-actions-ast-fix.test.ts`                                                                                                                                                                                          | `shared/plugins/host-sdk/ui-primitives.ts`, `shared/plugins/host-sdk/index.ts`, `server/modules/lsp/manager/process-lifecycle.ts`, `server/http/runtime-routes.ts`, `frontend/src/components/code/code-editor-monaco.tsx`, `examples/plugins/code-explorer-ide/src/client/**`, `examples/plugins/code-explorer-ide/dist/client/index.mjs`                                                                                                                                                                                                                                | `npm run build:plugins`, `npm run check`, `tests/code-actions-ast-fix.test.ts`, 无头 Chrome 明暗双主题截图         |
| **PR 3A**<br>`feat/ast-w4/t05-rule-builder-sqlite-prefs` | `server/db/migrations/0034-ast-rule-preferences.sql`, `server/db/migrations/apply-ast-rule-preferences.ts`, `server/db/schema/ast-rule-preferences.ts`, `server/db/repositories/ast-rule-preferences.ts`, `examples/plugins/code-explorer-ide/src/client/ast-rules/**`, `tests/ast-rule-preferences.test.ts`                                                                                                      | `server/db/connection.ts` (`LATEST_SCHEMA_VERSION = 34`), `scripts/linux/release-manifest.mts` (`RUNTIME_MIGRATIONS`), `scripts/checks/database-boundaries.mts` (`MIGRATION_TESTS`), `examples/plugins/code-explorer-ide/dist/client/index.mjs`                                                                                                                                                                                                                                                                                                                          | `npm run build:plugins`, `npm run check`, `npm test`, 无头 Chrome 明暗双主题截图                                   |

## 2. MVP Phase 1：单一 `ast-grep` 引擎底座与 Agent 写后自愈

### PR 1A：单一 `ast-grep` 原生二进制、三端打包白名单、UTF-16 扫描器与 8 条实测规则

#### Step 1A.1 — 依赖引入、弃用 `sg` 隔离与跨平台打包白名单

- **源码锚点**：
  - `scripts/desktop-credential-release.mts`（参照模式，独立成文件不混入 keyring）
  - `scripts/linux/package.mts:114-164,501-511,829-895`
  - `scripts/windows/package-helpers.mts:20-76,204-234` & `scripts/windows/install.mts:486`
  - `scripts/package-platform-preview.mts:262-286` & `scripts/smoke/linux.mts:243-315`
- **实施步骤**：
  1. 在 `package.json` 的 `dependencies` 引入固定版本 `@ast-grep/cli`（禁止引入 `@ast-grep/napi`）。
  2. 新增 `scripts/desktop-ast-grep-release.mts`，声明 4 平台原生子包（`@ast-grep/cli-linux-x64-gnu` → `'ast-grep'`、`@ast-grep/cli-win32-x64-msvc` → `'ast-grep.exe'`、`@ast-grep/cli-darwin-arm64` → `'ast-grep'`、`@ast-grep/cli-darwin-x64` → `'ast-grep'`）与许可证 `docs/licenses/ast-grep-cli-MIT.txt`。
  3. **仅将目标平台原生子包纳入 `runtimeRoots` / `WINDOWS_RUNTIME_ROOTS`**（不打包 `@ast-grep/cli` JS 包装包，防止 `postinstall.js` 硬链的 58.2 MB Linux ELF 跨平台泄露）：
     - `scripts/linux/package.mts`：在 `packageFiles()` 放行 `ast-grep`（显式跳过已弃用的 `sg`）并以 `0o755` 落盘，在 `licenseInventory` 为 `@ast-grep/cli*` 绑定 `docs/licenses/ast-grep-cli-MIT.txt`；
     - `scripts/windows/package-helpers.mts` & `install.mts`：仅放行 `ast-grep.exe`（显式跳过重复的 57.6 MB `sg.exe`）并执行 `verifyPeFile`；
     - `scripts/package-platform-preview.mts`：过滤 Linux `@ast-grep/cli-linux-x64-gnu` 并按目标平台 `npm pack` 提取对应 `ast-grep(.exe)`（`0o755`）+ `verifyBinary` + 许可证；
     - `scripts/smoke/linux.mts`：增加安装态 `resources/runtime/node_modules/@ast-grep/cli-linux-x64-gnu/ast-grep --version` 探针，断言退出码 `0`。
  4. 新增 `server/modules/ast-rules/binary.ts` 导出 `resolveBundledAstGrepBinary()`，单源定位内置 `ast-grep(.exe)`，绝不回退探测系统 `/usr/bin/sg`。

#### Step 1A.2 — 8 条经 CST 实测的零冲突规则与 `check:ast` 门禁

- **源码锚点**：`scripts/checks/import-boundaries/evaluators.mts:97-102,210`、`scripts/checks/ui-legacy.json`、`package.json:19,58`。
- **实施步骤**：
  1. 新增 `scripts/checks/ast-rules/sgconfig.yml`，声明 `ruleDirs: [rules]`、`testConfigs: [{ testDir: rule-tests }]` 与 `languageGlobs: { typescript: ['*.ts', '*.mts', '*.cts'] }`。
  2. 落地设计文档第 3 节全部 8 条规则（跨 TS/TSX 规则使用 YAML 多文档 `---` 同时覆盖 `typescript` 与 `tsx`，统一包含 `COMMON_IGNORES` 排除 `**/dist/**`、`examples/plugins/*/worker/**`、`prototype/**`、`openwiki/**`、`tests/**`、`**/*.test.*`、`**/*.spec.*`、`**/*.stories.*`，且 `no-dangerously-set-inner-html` 显式登记唯一受控基线 `frontend/src/features/extensions/components.tsx`）及 8 份 `rule-tests/<id>-test.yml`：
     `no-window-dialog`、`no-dangerously-set-inner-html`、`no-dynamic-code-eval`、`no-document-write`、`no-debugger-statement`、`no-target-blank-without-noreferrer`、`no-empty-catch-block`、`no-console-debug-in-runtime`。
  3. 新增薄驱动 `scripts/checks/ast-rules.mts`（通过 `resolveBundledAstGrepBinary()` 依次执行 `test --skip-snapshot-tests -c scripts/checks/ast-rules/sgconfig.yml` 与 `scan -c scripts/checks/ast-rules/sgconfig.yml`），在 `package.json` 注册 `"check:ast": "tsx scripts/checks/ast-rules.mts"` 并插入 `npm run check` 的 `npm run check:ui && npm run check:ast && tsc --noEmit` 位置；确认 `format:check` 不扫描 `scripts/checks/ast-rules/**/*.yml` 与 `docs/assets/*.html`。

#### Step 1A.3 — 共享契约、YAML 元数据目录与 UTF-16 扫描封装（TDD）

- **目标文件**：`shared/ast-rules/types.ts`、`server/modules/ast-rules/config-discovery.ts`、`server/modules/ast-rules/rule-catalog.ts`、`server/modules/ast-rules/runner.ts`、`tests/ast-rules-runner.test.ts`。
- **实施步骤**：
  1. 按设计文档第 2.1 节实现 `shared/ast-rules/types.ts`。
  2. 在 `config-discovery.ts` 实现规则配置发现（目标仓根 `sgconfig.yml`/`sgconfig.yaml` → `.atelier/ast-rules/sgconfig.yml` → 兜底内置规则，绝不污染目标仓根目录）。
  3. 在 `rule-catalog.ts` 解析 YAML 规则文件构建 `Map<ruleId, AstRuleSummary>`（同时索引 `<id>` 与 `<id>-tsx`，从小写 YAML 解析 `language` 与 `metadata.fixStrategy` / `referenceFiles`）。
  4. 在 `runner.ts` 实现 `toOneBasedLspRange(sgRange, sourceLines)`（将 `ast-grep` 的 0-based Unicode 码点列号精确换算为 UTF-16 1-based 列号）、`scanFileWithAstGrep` 与 `scanStdinWithAstGrep`（硬限制 ≤ 256 KB、超时熔断、`projectRoot` 真实路径防逃逸）。
  5. **测试矩阵（`tests/ast-rules-runner.test.ts`）**：① 同行前置中文 + Emoji 代理对（如 `"中文🚀"`）的 UTF-16 1-based 列号精确换算；② `rule-catalog` 正确提取 `fixStrategy`、`referenceFiles` 与 `-tsx` 多文档映射；③ 反例 0 命中；④ 超时 fail-open 返回空；⑤ >256 KB 文件跳过；⑥ `../` 与软链越界抛 `AST_FIX_INVALID_PATH`。

---

### PR 1B：宿主 `PostToolUse` 80ms 统一快照增量写后自愈

#### Step 1B.1 — 增量行号过滤纯函数（TDD）

- **目标文件**：`server/modules/ast-rules/delta-filter.ts`、`tests/ast-rules-delta-filter.test.ts`。
- **实施步骤**：
  1. 复用仓内已有 `diff` 包实现 `computeChangedLineSpans(beforeText, afterText)` 与 `filterMatchesByChangedSpans(matches, spans)`。
  2. 仅保留 `severity === 'error'` 且 `[diagnostic.line, diagnostic.endLine]` 与改动区间相交的命中项。
  3. **测试矩阵**：① 新增行违规命中；② 同文件旧行老债、删除行与重复片段不误报；③ 新建文件全量命中；④ `warning` 级别不打扰主会话。

#### Step 1B.2 — 独立检查器封装并薄接入 `server/modules/runs/tools/hooks.ts`

- **源码锚点**：`server/modules/runs/tools/hooks.ts:46-58`（`RunToolHooksDeps`，当前 513 行）、`hooks.ts:242-248`（`Write`/`Edit` 分支）、`hooks.ts:412,426-441`（`postTool`）。
- **实施步骤**：
  1. 新增 `server/modules/ast-rules/post-edit-inspector.ts`：统一在写前对 **`Write` 与 `Edit`**（非子代理 `!event.agent_id`、已存在且 ≤ 256 KB）按 `tool_use_id` 缓存快照（上限 16 条，`postTool` / `postToolFailure` 必清），写后统一用 `computeChangedLineSpans` + `AbortSignal.timeout(80)` 执行增量扫描并包裹 `<untrusted_repo_rule_hint>`。
  2. 在 `hooks.ts` 的 `RunToolHooksDeps` 新增可选 `astPostEdit?: AstPostEditInspector`，以 ≤10 行薄委托接入 `preTool`、`postTool`（拼接在 `[feedbackFor(id), replacement?.context, logNote, scopedRules, astPostEditNote]` 末尾）与 `postToolFailure`。
  3. **测试矩阵（`tests/run-tools-ast-post-edit.test.ts`）**：① `Edit`（含重复文本行与 `replace_all`）仅报实际改动行新增 `error`；② `Write` 覆盖旧文件不报未改动行老债；③ 超过 80ms 自动 fail-open 不阻塞；④ `event.agent_id` 子代理不触发；⑤ 敏感路径与异常不向外抛出。

## 3. MVP Phase 2：`ast-grep lsp` 实时诊断与无状态行内 AI 修复

### PR 2A：托管 `ast-grep lsp` Hook、规则目录 API、`(filePath, source)` 分桶与 0 Token 秒修

#### Step 2A.1 — 注册内置托管 `ast-grep lsp` 与动态配置 Hook

- **源码锚点**：`shared/editor-extensions/types.ts:116`、`shared/editor-extensions/catalog-lsp.ts:26`、`server/modules/lsp/hooks/index.ts:17`、`server/modules/lsp/manager/process-lifecycle.ts:31,46`、`examples/plugins/code-explorer-ide/src/client/i18n/{en,zh}-panels.ts`。
- **实施步骤**：
  1. 在 `lspHookIds` 新增 `'ast-grep'`；新增 `server/modules/lsp/hooks/ast-grep.ts`（`replacesDefaultProbe: true`，强制使用 `resolveBundledAstGrepBinary()`；当项目根无 `sgconfig.yml`/`sgconfig.yaml` 而存在 `.atelier/ast-rules/sgconfig.yml` 时动态传入 `['lsp', '-c', '.atelier/ast-rules/sgconfig.yml']`）并注册到 `HOOKS_BY_ID`。
  2. 在 `BUILTIN_LSP_EXTENSIONS` 新增 `lsp.ast-grep`（`lspServerId: 'ast-grep'`，`requireRootMarker: true`，`rootMarkers: ['sgconfig.yml', 'sgconfig.yaml', '.atelier/ast-rules/sgconfig.yml']`），并在 `code-explorer-ide` 的 `en-panels.ts` / `zh-panels.ts` 补齐双语名称与描述。
  3. 新增 `server/http/ast-rules/routes.ts`（`GET /api/projects/:id/ast-rules`）挂载至 `server/http/runtime-routes.ts`，向前端提供当前项目规则的 `fixStrategy` / `referenceFiles` 目录。

#### Step 2A.2 — 修复服务端与客户端按 `(filePath, source)` 分桶归并

- **源码锚点**：
  - `server/modules/lsp/manager/diagnostics-dispatch.ts:69-79`
  - `examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.ts:20-28`
  - `examples/plugins/code-explorer-ide/src/client/runtime/diagnostics-channel.ts:17-36`
- **实施步骤**：
  1. 修复 `diagnostics-dispatch.ts:69-79`，全项目拉取（`!query.path`）改为调用 `pool.diagnosticBuckets.getMergedForProject(projectId)`。
  2. 升级 `diagnostics-tree-counts.ts:20-28` 的 `mergeFileDiagnostics(prev, eventPath, nextForPath, eventSource?)`，按 `(path, source)` 增量替换。
  3. 升级 `diagnostics-channel.ts:24,28` 去重键，加入 `${d.source ?? ''}:${d.code ?? ''}`。
  4. **测试矩阵（`tests/lsp-ast-grep-bucketing.test.ts`）**：① `typescript` 与 `ast-grep` 同文件诊断共存不互相覆盖；② 单方清零仅移除对应 `source`；③ `.atelier/ast-rules/sgconfig.yml` 项目正确注入 `-c` 参数拉起 `ast-grep lsp`。

#### Step 2A.3 — 0 Token 确定性 QuickFix 闭环与插件产物同步

- **源码锚点**：`frontend/src/components/code/monaco-autofix.ts:21-44`。
- **实施步骤**：
  1. 对 `fixStrategy === 'deterministic'` 且带原生 LSP `CodeAction` 的 `ast-grep` 诊断展示「0 Token 秒修」（走 `monaco-autofix.ts` `executeEdits`）；PR 2A 不提前渲染悬空的 AI 修复按钮（留至 PR 2B 随后端同步点亮）。
  2. 执行 `npm run build:plugins && npm run check:plugins` 同步更新 `examples/plugins/code-explorer-ide/dist/client/index.mjs`。

---

### PR 2B：独立无状态 `code-actions`、虚拟 URI Dry-Run 与 Monaco 行内 Inline Diff

#### Step 2B.1 — 后端无状态 `server/modules/code-actions/` 与虚拟 URI Dry-Run（TDD）

- **目标文件**：`shared/code-actions/ast-fix.ts`、`server/modules/code-actions/context-builder.ts`、`server/modules/code-actions/dry-run-gate.ts`、`server/modules/code-actions/ast-fix-runner.ts`、`server/http/code-actions/ast-fix-routes.ts`（≤350 行）、`server/http/runtime-routes.ts`、`tests/code-actions-ast-fix.test.ts`。
- **实施步骤**：
  1. 按设计文档第 2.2–2.3 节实现 `shared/code-actions/ast-fix.ts`（含 `refineRound: 0 | 1` 约束与全部 `AppError` 错误码）。
  2. 实现 `context-builder.ts`：抽取文件顶层完整 `import` 声明块（上限前 120 行或 4 KB）+ 违规前后 ±40 行 + 后端 LSP 提取 `referenceFiles` 导出符号类型签名（≤ 2 KB）+ `<untrusted_repo_rule_hint>` 围栏；校验 `projectRoot` 边界与敏感路径黑名单。
  3. 实现 `dry-run-gate.ts`：校验 `LspTextEdit[]` 非重叠并**按 `(endLine, endColumn)` 逆序**应用到内存文本；先跑 `ast-grep scan --stdin`（原违规 === 0 且无新增 error），再用同目录虚拟兄弟路径 `${dir}/.__atelier_ast_dryrun_${uuid}.${ext}` 在 TS LSP 执行 `syncDocument` → `waitForDiagnostics` → `finally { closeDocument }`（在 `process-lifecycle.ts` 屏蔽 `.__atelier_ast_dryrun_` 的 SSE 广播，杜绝污染前端当前打开文件）。
  4. 实现 `ast-fix-runner.ts`：置空 `mcp_servers/skills/plugins/slash_commands/agents`、`maxTurns = 3`、总超时 25s、Dry-Run 失败最多自动重试 1 次，仍失败推送 `degraded` 事件；经 `server/http/runtime-routes.ts` 挂载 `POST /api/projects/:id/ast-fix`（不触碰 `server/app.ts`）。
  5. **测试矩阵（`tests/code-actions-ast-fix.test.ts`）**：① 路径穿越/敏感文件/保留前缀返回 400 `AST_FIX_INVALID_PATH`；② 二次微调超限返回 400 `AST_FIX_REFINE_LIMIT_REACHED`；③ 超 256 KB 返回 413；④ 逆序多处 `LspTextEdit[]` 坐标不漂移；⑤ Dry-Run 使用虚拟兄弟 URI 不触发原文件诊断 SSE 广播，捕获 TS Error 自动自愈 1 次；⑥ 自愈仍失败返回 `degraded`；⑦ 超时返回 504。

#### Step 2B.2 — Host SDK 边界与 Monaco Inline Diff Zone

- **源码锚点**：`shared/plugins/host-sdk/ui-primitives.ts:80-124`、`shared/plugins/host-sdk/index.ts:73-96`、`frontend/src/components/code/monaco-autofix.ts:21-44`、`frontend/src/components/code/code-editor-monaco.tsx`（当前 563 行）。
- **实施步骤**：
  1. 在 `ui-primitives.ts` 扩展 `AtelierHostCodeEditorProps` 并在 `shared/plugins/host-sdk/index.ts` 具名重导出。
  2. 新增独立组件 `frontend/src/components/code/monaco-inline-diff.tsx`（在 `code-editor-monaco.tsx` 仅做轻量 Hook 挂载）：支持行内红绿 Diff、折叠步骤弹层、互斥点亮 `ai-assisted` 入口、1 轮原位微调（`refineRound === 1` 后隐藏微调输入框）与「转主会话」；`Accept` 复用 `monaco-autofix.ts` 版本校验与单次 Undo Stop；`versionId` 不一致时禁用 `Accept` 仅允许重新生成。
  3. **验收**：`npm run build:plugins && npm run check && npm test` 全绿 + 无头 Chrome 明暗双主题真 DOM 截图验收（正常 Diff、1 轮微调后收起态、`versionId` 冲突禁用态）。

## 4. Phase 3（Backlog：第 2 周留存验证后再启动）

### PR 3A：本地 SQLite 偏好（Migration `0034`）与精简版 Before/After 造规则界面

- **Task 3A.1**：新增 `server/db/migrations/0034-ast-rule-preferences.sql`、`apply-ast-rule-preferences.ts`、Drizzle Schema `server/db/schema/ast-rule-preferences.ts`、`server/db/repositories/ast-rule-preferences.ts` 与 `tests/ast-rule-preferences.test.ts`；推进 `server/db/connection.ts:78` `LATEST_SCHEMA_VERSION = 34`，并同步登记 `scripts/linux/release-manifest.mts`（`RUNTIME_MIGRATIONS`）与 `scripts/checks/database-boundaries.mts`（`MIGRATION_TESTS`）。
- **Task 3A.2**：在 `code-explorer-ide` 落地按需打开的极简规则管理界面（仅支持 Before/After + AI 生成 + `ast-grep test` 正反例 + Blast Radius > 50 处亮黄灯预警，严禁引入词块点选 `$VAR`），个人偏好读写走本机 SQLite，绝不改写仓库 `.atelier/ast-rules/*.yml`；同步执行 `npm run build:plugins` 更新插件产物并完成双主题截图验收。
