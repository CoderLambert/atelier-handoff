# ADR: Phase 2B-3 多语言 LSP 适配器（Python / Go / Rust）与 IDE 多标签 / 引用面板深化

- **日期**：2026-12-20
- **状态**：已通过独立方案预审并修订，实施中
- **前置基线**：Phase 2B-2（`feat/lsp-manager-and-monaco-editor`，commit `08ac800c`）
- **目标分支**：`feat/lsp-multilang-and-ide-workbench`

## 1. 背景与目标

Phase 2B-2 已建成宿主统一的 `LspManager`、`JsonRpcLspClient`、受控文件保存接口、Agent 只读 LSP MCP 工具、前端 `sdk.workbench.diagnostics` 桥接，以及离线懒加载 Monaco `CodeEditor` 与 `code-explorer-ide` 基础编辑/诊断体验。

本阶段（Phase 2B-3）聚焦两项高价值深化，不引入重型外部运行时或破坏既有契约：

1. **后端多语言 LSP 零重构扩展**：利用既有 `LspServerAdapter` 接口扩展 Python、Go、Rust 三个高频后端/系统语言适配器，并与前端 Monaco 共享语言路由常量，消除前后端语言白名单漂移。
2. **`code-explorer-ide` IDE 工作台体验深化**：将 `code-viewer` 升级为单实例 IDE 编辑器工作台（避免与宿主 `PluginSurfaceTabs` 产生嵌套双标签栏），提供内部多标签页与脏草稿保留/非阻塞关闭确认、底部 `Problems | References` 双视图抽屉（配合 `CodeEditor` `Shift+F12` / 上下文菜单查找引用）、以及共享诊断 Store 驱动的文件树实时错误/警告角标。

## 2. 架构设计

### 2.1 前后端共享 LSP 语言映射（`shared/lsp/languages.ts`）

- 新增 `shared/lsp/languages.ts`（并从 `shared/lsp/index.ts` 重导出），作为后端 `registry.ts` 与前端 `monaco-lsp-bridge.ts` 的唯一语言契约来源：
  - `BACKEND_LSP_LANGUAGE_IDS`：`typescript`, `typescriptreact`, `javascript`, `javascriptreact`, `python`, `go`, `rust`
  - `MONACO_BACKEND_LSP_LANGUAGES`：`typescript`, `javascript`, `python`, `go`, `rust`
  - `resolveLspLanguageId(filePath: string): string | null`（精确映射 `.ts/.tsx/.mts/.cts/.js/.jsx/.mjs/.cjs/.py/.pyi/.go/.rs`，未匹配返回 `null`）
  - `isBackendLspSupported(filePath?: string, monacoLanguage?: string): boolean`
- `server/modules/lsp/jsonrpc-client.ts`：显式处理 `resolveLspLanguageId(filePath)` 返回 `null` 的情况，回退到 `this.spec.languageIds[0] ?? 'plaintext'`，彻底消除未知后缀静默回落 `'typescript'` 的隐患。

### 2.2 多语言 LSP 适配器（`server/modules/lsp/registry.ts`）

保留现有 `createTypeScriptServerAdapter()` 不变，新增 3 个标准 stdio 适配器并纳入 `createDefaultLspAdapters()`：

| 适配器 ID | 扩展名 | `languageIds` | `NearestRoot` 策略 | 二进制探测顺序 |
| --- | --- | --- | --- | --- |
| `python` | `.py`, `.pyi` | `['python']` | `pyproject.toml`, `pyrightconfig.json`, `setup.py`, `setup.cfg`, `requirements.txt` | 包根/项目根 `.venv` / `venv`（POSIX `bin` & Win `Scripts`）→ `PATH`：`basedpyright-langserver --stdio` → `pyright-langserver --stdio` → `pylsp`（无参 stdio） |
| `go` | `.go` | `['go']` | 两阶段向上扫描：先在 `projectRoot` 内向上找 `go.work`（Go 多模块工作区优先），未命中再找最近 `go.mod` | `PATH` → `$GOPATH`（按 `path.delimiter` 拆分每项拼 `bin`）→ `~/go/bin`：`gopls`（无参 stdio） |
| `rust` | `.rs` | `['rust']` | `Cargo.toml` | `PATH` → `~/.cargo/bin`：`rust-analyzer`（无参 stdio） |

- **跨平台可执行文件探测加固**：
  - `executableExists` 在 POSIX 下同时检查 `stat().isFile()` 与 `access(X_OK)`，避免误命中同名可执行目录。
  - Windows 下按 `['.exe', '.cmd', '.bat', '']` 依次探测，完整覆盖 `gopls.exe`、`rust-analyzer.exe`、`Scripts\*.exe` 与 npm `.cmd` 包装器。
- **优雅降级与多语言隔离**：未安装语言服务器时 `resolveSpawn` 返回 `null`（上报 `unavailable`）；`LspManager` 实例键 `${projectId}:${adapter.id}:${root}` 保障同项目多语言独立运行、独立熔断与独立 10 分钟空闲回收。

### 2.3 `CodeEditor` 多语言桥接与 `onFindReferences`

- `frontend/src/components/code/monaco-lsp-bridge.ts`：
  - 使用 `@shared/lsp` 的 `MONACO_BACKEND_LSP_LANGUAGES` 与 `isBackendLspSupported`，为 `typescript` / `javascript` / `python` / `go` / `rust` 统一注册 Definition / References / Hover Provider（Monaco 已内置 `python`/`go`/`rust` 离线词法高亮，复用 `editorWorker` 零额外 Worker）。
  - `mapFilePathToMonacoLanguage` 同步补充 `.pyi` -> `'python'`。
- `shared/plugins/host-sdk-contract.ts` & `frontend/src/components/code/code-editor-monaco.tsx`：
  - `AtelierHostCodeEditorProps` 追加可选属性 `onFindReferences?: (request: { readonly path: string; readonly line: number; readonly column: number }) => void`（严格向后兼容）。
  - `CodeEditorMonaco` 使用 `onFindReferencesRef` 与 `filePathRef` 避免 `handleMount` 闭包陈旧；注册 `atelier.findReferences` Action（`Shift+F12` 及 `navigation` 上下文菜单）：有回调时调用 `onFindReferencesRef.current`，无回调时调用 `editor.trigger('atelier', 'editor.action.referenceSearch.trigger', null)`。

### 2.4 `code-explorer-ide` IDE 工作台深化（遵循 `DESIGN.md` Operate 模式）

1. **单实例 IDE Surface + 多标签页与脏草稿保留（`EditorTabBar.tsx` + `editor-tabs-store.ts`）**：
   - 将 `code-viewer` 注册改为 `singleton: true`（固定 `resourceKey: 'code-editor'`），由插件内部 `EditorTabBar` 统一管理多文件标签，**彻底避免与宿主 `PluginSurfaceTabs` 产生嵌套双标签栏**。
   - `editor-tabs-store.ts`（纯逻辑状态模块，可单测）按项目作用域维护打开的标签列表、当前激活标签、未保存草稿内容（`draftContent`）、`expectedMtimeMs` 与目标跳转位置（`revealLine`/`revealColumn`/`revealSeq`）。点击文件树或 Problems/References 跳转已打开的脏文件时仅切换并定位，**绝不触发磁盘重载冲刷未保存改动**。
   - 标签栏遵循 `DESIGN.md`：`white-space: nowrap; flex-shrink: 0`、横向滚动 `min-width: 0; overflow-x: auto`、脏状态圆点、中键关闭与键盘关闭按钮。
   - **非阻塞未保存关闭保护**：关闭脏标签时绝不使用 `window.confirm`，在编辑器顶部展示紧凑行内确认条（`保存并关闭` / `放弃改动并关闭` / `取消`，支持 `Escape` 取消）。
2. **底部 `Problems | References` 双视图抽屉（扩展 `ProblemsDrawer.tsx`）**：
   - 抽屉头部采用 `role="tablist"` + `role="tab"`（支持左右方向键切换）：
     - `Problems` 标签：沿用全项目/当前文件严重度筛选与跳转。
     - `References` 标签：由编辑器 `Shift+F12`、工具栏「查找引用」按钮或右键菜单触发，调用 `sdk.workbench.diagnostics.getReferences`，按文件分组展示引用位置（带文件路径与 `tabular-nums` 行列号），点击即打开目标文件并定位。
3. **共享项目诊断 Store + 文件树实时诊断角标（`diagnostics-tree-counts.ts` + `FileTreeSidebar.tsx`）**：
   - 在插件层维护项目级共享诊断 Store（复用 `usePinnedFiles` 模式），每个项目仅发起一次 `sdk.workbench.diagnostics.list({ limit: 200 })`（严格对齐服务端 `MAX_DIAGNOSTICS_LIMIT = 200`，并保留 `truncated` 标记）与一次 `sdk.workbench.diagnostics.onDidChange` 订阅；按单文件替换语义（仅替换 `event.path` 对应条目）增量合并，切换 `projectId` 时清空旧项目数据。
   - `diagnostics-tree-counts.ts` 将文件诊断聚合到文件节点与所有祖先目录的 `{ errors, warnings }`，在 `FileTreeSidebar` 中以紧凑红/黄 `tabular-nums` 角标渲染（满足 light/dark >= 4.5:1 对比度）。

## 3. 分批实施里程碑

- **Batch 1 — 共享语言契约 + 后端 Python / Go / Rust LSP 适配器与单测**
  - 新增 `shared/lsp/languages.ts`，升级 `server/modules/lsp/registry.ts` 与 `jsonrpc-client.ts`。
  - 新增 `tests/lsp-multilang-adapters.test.ts`。
- **Batch 2 — 前端 Monaco 多语言路由 + `onFindReferences` + `code-explorer-ide` 多标签/引用面板/文件树诊断角标**
  - 升级 `shared/plugins/host-sdk-contract.ts`、`frontend/src/components/code/monaco-lsp-bridge.ts`、`code-editor-monaco.tsx`。
  - 新增 `editor-tabs-store.ts`、`EditorTabBar.tsx`、`diagnostics-tree-counts.ts`，升级 `index.tsx`、`CodeViewerSurface.tsx`、`ProblemsDrawer.tsx`、`FileTreeSidebar.tsx`、`styles.css`，重新构建插件并补全单测。
- **Batch 3 — 全量门禁、明暗双主题 Headless Chromium 实拍验收与独立复审**
  - 全量静态门禁、单测、Vite 打包检查、1440×900 2x DPR 明暗双主题实拍验收与独立只读复审。

## 4. 红线与非目标

- **红线**：`server/app.ts <= 360`、`server/infra/agent/agent.ts <= 850`、零 `any`、零 `as never`、零 `!`、零双重断言、零循环依赖、有效 `@updated` 文件头、零原版 `<select>`/`window.confirm`、零 Monaco CDN 请求。
- **非目标**：本阶段不自动下载/安装 `pyright`/`gopls`/`rust-analyzer` 二进制，不引入重型分屏编辑器布局引擎。
