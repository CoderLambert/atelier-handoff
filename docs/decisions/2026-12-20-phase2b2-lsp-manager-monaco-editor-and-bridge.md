# ADR: Phase 2B-2 宿主统一 LSP 引擎、Monaco 可编辑 CodeEditor 与三端诊断/跳转桥接

- **日期**: 2026-12-20
- **状态**: 已修订（待确认后实施）
- **前置 ADR**:
  - `docs/decisions/2026-12-20-phase2a-plugin-mcp-permission-governance.md`
  - `docs/decisions/2026-12-20-phase2b1-plugin-mcp-tool-matrix-and-guardrails.md`
- **目标平台**: Electron 桌面端（本地加载，不以移动端带宽为瓶颈）

## 1. 背景与核心目标

当前 Atelier Handoff 的代码浏览体验依赖自研轻量只读组件 `CodeViewer`（`frontend/src/components/code/code-viewer.tsx`），具备 0ms 渲染与 `JsonTreeView` 能力，非常适合聊天代码块和 `API Studio` 的 JSON/Schema 预览；但在源码阅读、编辑与 IDE 协作场景（`code-explorer-ide`、文件视图与 Agent 代码分析）中，缺少四项核心能力：

1. **真实语义诊断**：无法展示编译/类型错误波浪线与工作区级 Problems 问题列表；
2. **语义导航**：无法 `Cmd/Ctrl+Click` 跳转定义（Go to Definition）、查引用（Find References）或 Hover 查看类型签名；
3. **可编辑与安全保存**：无法在代码视图中直接修改源码、实时看到诊断变化并安全保存回工作区；
4. **Agent 语义感知**：Agent 修改代码后需反复执行全量 `tsc` 或靠 `grep` 盲搜同名符号，token 与耗时开销高。

本阶段目标是**全盘采用社区最成熟、经过大规模生产验证的组件**，首批语言严格聚焦**前端 / Electron 项目语言栈（TypeScript / TSX / JavaScript / JSX / JSON / CSS / HTML）**，建立一套 **“后端单一 LSP 事实源 → 三端共享消费（Monaco 可编辑编辑器 / `sdk.workbench.diagnostics` / Agent 只读 MCP 工具）”** 的桌面端架构。

## 2. 技术选型与显式排除

### 2.1 采纳的黄金组合

| 层级 | 采用方案 | 参考范式 | 选型理由 |
| :--- | :--- | :--- | :--- |
| **LSP 协议与传输** | 微软官方 `vscode-jsonrpc` + `vscode-languageserver-protocol` | OpenCode `src/lsp/` | 纯 Node.js/TS、零 VS Code 宿主依赖；直接接管 stdio `Content-Length` 帧编解码、请求/响应匹配、取消令牌（`CancellationToken`）与 LSP 3.18 强类型定义 |
| **进程治理与前端语言适配** | 宿主 `server/modules/lsp/` 单例管理器 | OpenCode `src/lsp/client.ts` + `server.ts` | `(root, serverID)` 单例复用、`NearestRoot` monorepo 子包识别、`spawning` 并发去重锁、`broken` 熔断集、`150ms` 防抖 + `3s` 超时、10 分钟空闲回收 |
| **桌面端源码编辑器** | 微软官方原版 `monaco-editor` + `@monaco-editor/react`（动态懒加载，开启可编辑保存） | VS Code / Monaco 官方 Provider 范式 | Electron 本地加载无带宽压力；开箱自带波浪线诊断（`setModelMarkers`）、Hover 浮窗、Go to / Peek Definition、Find References、代码折叠、Minimap、内置 `DiffEditor`，且原生内置 `json`/`css`/`html` 语言 Worker |
| **轻量 JSON / 代码块查看** | 保留现有 `CodeViewer` + `JsonTreeView` | 现有宿主原语 | 聊天代码块、`API Studio` 响应体与 Schema 预览继续保持 0ms 渲染与多实例零内存压力，零回归风险 |

### 2.2 显式排除的方案

1. **不引入 `monaco-languageclient` + `@codingame/monaco-vscode-api`**：
   - 该全家桶需将前端 Monaco 替换为魔改版 VS Code 服务容器，对 Vite/Electron 构建与主题系统侵入极深；
   - 且其默认架构为前端直连 Language Server，会导致前端编辑器与后端 Agent 各自拉起独立语言服务进程，诊断不同步且双倍内存开销。
2. **不引入 `@codemirror/lsp-client`**：官方仓库已于 2026 年 4 月归档，且 CodeMirror 6 缺少开箱即用的 Peek Definition / Minimap / DiffEditor 体验。
3. **首批不包含非前端语言外部 Server（Python / Rust / Go）**：`registry.ts` 保留通用多语言 Adapter 扩展接口，但 Phase 2B-2 首批仅打磨透前端 / Electron 项目语言，避免分散测试与环境适配精力。

## 3. 首批语言支持矩阵（聚焦前端 / Electron 项目）

| 语言 / 文件类型 | 负责引擎 | 提供能力 |
| :--- | :--- | :--- |
| **TypeScript / TSX / JavaScript / JSX**（`.ts/.tsx/.mts/.cts/.js/.jsx/.mjs/.cjs`） | 后端 `server/modules/lsp/`（优先项目本地/全局 `typescript-language-server --stdio` 或 `vtsls --stdio`；未安装时自动降级为内置 `ts-native` 只读 `ts.createLanguageService`） | 跨文件类型诊断、Go to Definition、Find References、Hover 类型签名、实时编辑 `didChange`/`didSave` 诊断、Agent 只读 MCP 工具 |
| **JSON / JSONC**（`.json/.jsonc`） | Monaco 原生内置 `json.worker` | 语法高亮、结构/Schema 校验波浪线、格式化、折叠、可编辑保存 |
| **CSS / SCSS / Less**（`.css/.scss/.less`） | Monaco 原生内置 `css.worker` | 语法高亮、属性校验波浪线、补全、颜色预览、可编辑保存 |
| **HTML**（`.html/.htm`） | Monaco 原生内置 `html.worker` | 语法高亮、标签匹配/补全、折叠、可编辑保存 |

## 4. 新增依赖清单

- **根工作区（服务端 `package.json`）**：
  - `vscode-jsonrpc`（MIT，微软官方 JSON-RPC 2.0 stdio/stream 通道）
  - `vscode-languageserver-protocol`（MIT，微软官方 LSP 3.18 协议类型与请求定义）
- **前端工作区（`frontend/package.json`）**：
  - `monaco-editor`（MIT，微软官方原版编辑器，按需动态 `import()` 懒加载）
  - `@monaco-editor/react`（MIT，React 包装层；必须通过 `loader.config({ monaco })` 绑定本地打包实例，**禁止从公网 CDN 拉取脚本**，保证 Electron 离线可用与 CSP 合规）

> 注：前端 Vite 构建显式配置 Monaco 本地 Worker（`editor.worker`、`json.worker`、`css.worker`、`html.worker`），TS/JS 语义能力统一走宿主后端 LSP，不重复开启前端 `ts.worker` 避免双份类型检查冲突。

## 5. 架构设计

### 5.1 后端：`server/modules/lsp/`（唯一事实源）

遵循 `.claude/rules/repo-structure.md` 分域规范，新增独立模块 `server/modules/lsp/`（确保 `server/app.ts` 不突破 `<= 360` 行硬红线，通过单一装配入口接入路由与 `createAppLifecycle` 停机清理）：

1. **`types.ts`**：统一对外契约类型（与 `shared/lsp/types.ts` 对齐）：
   - `LspDiagnostic`：`{ path, line, column, endLine, endColumn, severity: 'error' | 'warning' | 'info' | 'hint', code?, source?, message }`（全部标准化为**工作区相对路径 + 1-based 行列号**）
   - `LspLocation`：`{ path, line, column, endLine, endColumn, preview? }`
   - `LspHoverResult`：`{ contents: string; range?: { line, column, endLine, endColumn } } | null`
   - `LspServerStatus`：`{ serverId, languageIds, root, state: 'idle' | 'starting' | 'ready' | 'unavailable' | 'broken', errorCount, warningCount, lastError? }`
2. **`registry.ts`（语言服务适配器表）**：
   - 采用 OpenCode 的 `NearestRoot(includeMarkers, excludeMarkers)` 算法，按目标文件向上查找最近的 `tsconfig.json` / `jsconfig.json` / `package.json`（天然支持当前仓库根目录 + `frontend/` + `examples/plugins/` 多 `tsconfig` 结构），排除 `deno.json` / `deno.jsonc`；
   - 优先使用项目本地 `node_modules/.bin/typescript-language-server` 或全局 `typescript-language-server --stdio`（或 `vtsls --stdio`）；
   - 未安装外部 Server 时自动降级到 `ts-native`（复用项目已安装的 `typescript` Compiler API 提供诊断、定义、引用、Hover 与内存文档覆盖），保证 Electron/TS 项目 100% 开箱即用；
   - 保留通用 `LspServerAdapter` 接口，后续可零重构扩展其他语言。
3. **`client.ts`（单实例 JSON-RPC 客户端）**：
   - 使用 `vscode-jsonrpc/node` 的 `createMessageConnection(new StreamMessageReader(proc.stdout), new StreamMessageWriter(proc.stdin))`；
   - 执行标准 `initialize` → `initialized` 握手；
   - 维护打开文档表 `openDocuments: Map<relativePath, { version, mtimeMs, dirty }>`，支持 `didOpen`、`didChange`（编辑器实时草稿同步）、`didSave`、`didClose`；
   - 监听 `textDocument/publishDiagnostics`，写入 `diagnostics: Map<relativePath, LspDiagnostic[]>`（单文件上限 200 条、单实例上限 2000 条），`150ms` 防抖推送更新；
   - 实现 `waitForDiagnostics(path, timeoutMs = 3000)` 供保存或 Agent 查错后短暂等待最新诊断；
   - 优雅停机：`shutdown` + `exit`，超时 2s 后 `SIGKILL`。
4. **`manager.ts`（跨项目生命周期与安全治理）**：
   - 缓存键 `key = "${projectId}:${serverId}:${nearestRoot}"`；
   - **`spawning: Map<string, Promise<LspClient>>`** 并发去重锁；
   - **`broken: Map<string, { failedAt: number; reason: string }>`** 60s 冷却熔断；
   - **空闲回收**：空闲 10 分钟自动回收；项目删除或应用退出时在 `createAppLifecycle.shutdownTasks` 统一关闭；
   - **路径安全边界**：所有入参 `path` 强制经工作区根目录规范化与 `realpath` 校验（拒绝越界与符号链接逃逸）。
5. **`routes.ts`（REST API + 受控文件保存 + WS 诊断推送）**：
   - `GET /api/projects/:projectId/lsp/status`
   - `GET /api/projects/:projectId/lsp/diagnostics?path=&severity=&limit=`
   - `POST /api/projects/:projectId/lsp/definition`（`{ path, line, column }`）
   - `POST /api/projects/:projectId/lsp/references`（`{ path, line, column, includeDeclaration? }`，上限 100 条）
   - `POST /api/projects/:projectId/lsp/hover`（`{ path, line, column }`）
   - `POST /api/projects/:projectId/lsp/sync`（编辑器输入防抖 250ms 同步草稿内容到 LSP `didChange`，单次上限 2 MiB）
   - `POST /api/projects/:projectId/lsp/close`（关闭编辑标签页时释放未保存草稿并恢复磁盘版本诊断）
   - **受控保存接口（乐观锁防冲突）**：`PUT /api/projects/:projectId/files/content`（或复用/扩展现有文件路由），接收 `{ path, content, expectedMtimeMs? }`：
     - 走工作区路径安全护栏（拒绝越界、拒绝 `.git/`、拒绝符号链接逃逸、单文件上限 2 MiB）；
     - 校验当前磁盘 `mtimeMs` 与 `expectedMtimeMs`：若 Agent 或外部工具刚刚修改了该文件，返回 **`409 FILE_CONFLICT`**（附带最新磁盘 `mtimeMs`），前端弹出冲突提示让用户选择「重新加载」或「强制覆盖」，绝不静默丢代码；
     - 原子写入（同目录临时文件 + `rename`）成功后自动触发 LSP `didSave`，并返回最新 `{ mtimeMs, bytesWritten }`。
   - 诊断增量更新通过现有应用 WS 事件流推送 `lsp.diagnostics`。

### 5.2 前端：可编辑 `CodeEditor` 原语与 `sdk.workbench.diagnostics` 桥接

1. **宿主共享 `CodeEditor` 原语（`frontend/src/components/code/code-editor.tsx`）**：
   - 通过 `React.lazy` 动态加载原版 Monaco，冷启动零开销；
   - **可编辑与保存闭环**：
     - 默认支持受控编辑（`readOnly?: boolean`，默认可编辑，亦支持只读模式）；
     - 内置 `Cmd/Ctrl+S` 快捷键绑定 `onSave(content)`；
     - 编辑变更 250ms 防抖推送至 `/api/projects/:projectId/lsp/sync`，实时更新波浪线诊断；
     - 暴露 `dirty` 状态供外层标签页展示未保存圆点，并在关闭未保存标签页或遇到 `409 FILE_CONFLICT` 时提供明确恢复操作。
   - **6 套内置主题自动同步**：监听 `document.documentElement` 的 `data-theme` / `class` 变化，读取 `--ui-background`、`--ui-card`、`--ui-foreground`、`--ui-muted-foreground`、`--ui-border`、`--ui-primary`、`--ui-destructive` 动态生成 `monaco.editor.defineTheme('atelier-active', ...)`，确保全部 6 套内置明暗主题无缝一致；
   - **薄 LSP Provider 适配（`monaco-lsp-bridge.ts`，~150 行）**：
     - `lsp.diagnostics` → `monaco.editor.setModelMarkers(model, 'atelier-lsp', markers)`；
     - `registerDefinitionProvider`、`registerReferenceProvider`、`registerHoverProvider` 直接调用 `/api/projects/:projectId/lsp/*`；
     - 配套提供基于 Monaco `DiffEditor` 的只读/对比支持，同时保留现有 `CodeViewer` 100% 向后兼容。
   - 经 `shared/plugins/host-sdk-contract.ts` 与 `frontend/src/app/plugins/host-sdk/ui-primitives.tsx` 暴露 `sdk.ui.components.CodeEditor`。
2. **`sdk.workbench.diagnostics` 契约（`shared/plugins/host-sdk-contract.ts`）**：
   - 复用 `workspace-fs:read` 权限：
     - `getStatus()`
     - `list(options?: { path?: string; severity?: 'error' | 'warning' | 'all'; limit?: number })`
     - `subscribe(listener)`
     - `goToDefinition({ path, line, column })`
     - `findReferences({ path, line, column, includeDeclaration? })`
     - `getHover({ path, line, column })`
3. **`code-explorer-ide` 升级**：
   - 权限补充 `workspace-fs:write`（用于编辑器保存写盘，受宿主 Tier 2 权限确认与 `fs` 安全护栏约束）；
   - `code-viewer` Surface 升级为使用 `sdk.ui.components.CodeEditor`：支持**源码编辑 + `Cmd/Ctrl+S` 保存 + 脏标记 + 409 冲突提示 + 波浪线诊断 + Hover + `Cmd/Ctrl+Click` 跳转定义**；
   - 新增「问题（Problems）」底部抽屉/面板视图：按文件分组显示 Error / Warning，点击直接定位到对应文件与行列；
   - 状态栏补充实时 `E / W` 诊断计数。

### 5.3 Agent 只读 MCP 工具（共享后端 LSP 事实源）

在宿主内置工具集（`server/modules/runs/mcp-tools/`）中新增 3 个只读工具，全部携带 `{ annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false } }` 与 64 KiB 有界输出封顶（约新增 ~350 tokens 上下文）：

| 工具名 | 参数 | 行为与收益 |
| :--- | :--- | :--- |
| `lsp_diagnostics` | `path?`, `severity?` (`all`/`error`/`warning`), `limit?` (默认 50, 上限 200) | 修改代码后秒级读取单文件或项目 TS/JS 编译与类型错误，无需每次跑全量 `tsc` |
| `lsp_definition` | `path`, `line`, `column` | 精确跳转符号定义位置（含目标行上下文片段） |
| `lsp_references` | `path`, `line`, `column`, `includeDeclaration?` | 精确列出所有语义引用点（上限 100 条），替代 `grep` 盲搜同名符号 |

## 6. 分批实施里程碑

- **Batch 1 — 后端前端语言 LSP 引擎、受控保存 API 与单测**：
  - 引入 `vscode-jsonrpc`、`vscode-languageserver-protocol`；
  - 实现 `server/modules/lsp/`（`registry.ts` 聚焦 TS/JS + `ts-native` 兜底、`client.ts`、`manager.ts`、`routes.ts`）与带 `expectedMtimeMs` 乐观锁的受控文件保存接口；
  - 接入应用停机生命周期与完整单测（mock stdio LSP、TS 内置兜底、并发锁、熔断、路径越界、409 乐观锁冲突）。
- **Batch 2 — Agent 只读 LSP MCP 工具 + 前端 `sdk.workbench.diagnostics` 桥接**：
  - 注册 `lsp_diagnostics` / `lsp_definition` / `lsp_references`（带 `readOnlyHint: true` 与有界输出）；
  - 实现 `shared/plugins/host-sdk-contract.ts` 与前端 `sdk.workbench.diagnostics` 桥接 + WS 订阅。
- **Batch 3 — 原版 Monaco 可编辑 `CodeEditor` + `code-explorer-ide` 升级 + 视觉与代码复审**：
  - 引入 `monaco-editor` + `@monaco-editor/react`（纯本地 Worker，零 CDN）；
  - 实现懒加载可编辑 `CodeEditor`（`Cmd/Ctrl+S` 保存、脏状态、409 冲突提示、6 主题自动同步、`monaco-lsp-bridge.ts`）；
  - 升级 `code-explorer-ide`（编辑保存 + 波浪线/Hover/跳转定义 + Problems 面板 + 状态栏计数）；
  - 运行全量门禁、明暗双主题 headless Chromium 实拍验收与独立只读代码复审。

## 7. 风险与缓解

1. **Agent 与用户同时编辑同一文件**：通过 `expectedMtimeMs` 乐观锁返回 `409 FILE_CONFLICT`，由用户明确选择重新加载或覆盖，绝不静默覆盖 Agent 的改动。
2. **Electron 离线与 CSP 限制**：`@monaco-editor/react` 必须调用 `loader.config({ monaco })` 绑定本地打包模块并配置本地 Vite Worker，零外部 CDN 请求；且不启用 Monaco 内置 `ts.worker`，避免与后端 TS LSP 冲突。
3. **`server/app.ts` 行数红线（当前 358 / 360 行）**：LSP 模块通过现有装配层或单行入口接入，严禁突破 360 行上限。
4. **类型安全红线**：全链路零 `any`、零 `as never`、零非空断言 `!`，所有前端 API 响应经 Zod `z.looseObject` 校验解码。
