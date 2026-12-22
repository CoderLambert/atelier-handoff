# ADR: 宿主编辑器扩展体系（5 类正交扩展点、多 LSP 聚合与零 npm 托管安装器）

- **日期**：2026-12-21
- **状态**：M1–M4 已落地（`feat/editor-extensions-m1` @ `8fafebd7`）；M5–M6 声明式多语言 LSP 底座演进及远期 DAP/插件扩展红线见后续 ADR `docs/decisions/2026-12-22-declarative-lsp-dap-registry-and-hover-docs.md`
- **关联设计规范**：`docs/editor-extensions-architecture.md`
- **前置 ADR**：
  - `docs/decisions/2026-12-16-workbench-plugin-system.md`
  - `docs/decisions/2026-12-20-phase2b2-lsp-manager-monaco-editor-and-bridge.md`
  - `docs/decisions/2026-12-20-phase2b3-multilang-lsp-and-ide-workbench.md`
  - `docs/decisions/2026-12-20-workbench-slot-composition.md`

---

## 1. 问题与范围

### 1.1 用户目标与可观察缺口

Phase 2B-2 / 2B-3 已落地离线本地打包的 `monaco-editor@0.58.0`（`CodeEditorMonaco`）与后端 `LspManager`（支持 TS/JS、Python、Go、Rust 的 `diagnostics` / `definition` / `references` / `hover` / `documentSymbol`）。但在实际编辑前端与全栈项目（`.tsx` / `.css` / `.json`）时，仍存在三项明显缺口：

1. **高频智能编辑链路缺失**：尚未接通 `completion`、`completionItem/resolve`（含自动导入 `additionalTextEdits`）与 `signatureHelp`；缺少 Emmet 展开、JSX 标签自动闭合、Tailwind CSS v3/v4 类名补全与色块预览、路径补全及受控格式化（`Format Document` / `Format on Save`）。
2. **单文件单适配器路由瓶颈**：`server/modules/lsp/manager.ts` 的 `findAdapterForPath()` 目前仅返回首个匹配的 `LspServerAdapter`；`frontend/src/components/code/monaco-lsp-bridge.ts` 对草稿同步采用 `250ms` 防抖且未在补全请求前冲刷；`CodeViewerSurface.tsx` 与插件诊断通道按整文件覆盖 `diagnostics`。一旦单文件需要同时运行 `typescript` + `tailwindcss` + `eslint`/`biome`，会产生路由互斥、诊断互相清空与输入瞬间补全滞后。
3. **缺少可视化扩展管理与零污染安装机制**：用户期望在 IDE 左侧栏（`ide-sidebar`）像 VS Code 一样浏览、按需一键安装、按全局或项目作用域启用/停用并配置编辑器扩展，同时不污染目标项目 `package.json` / `node_modules`，且能在无系统开发用 `Node/npm` 的独立桌面发行包中可靠工作。

### 1.2 现有硬性边界（已核实源码事实）

- **发行态运行时事实**：桌面发行包（`desktop/host/lifecycle/runtime.mts`、`scripts/linux/package.mts`）仅内置独立 `bin/node`（`24.21.0`），**不包含 `npm` / `npx`**；P1 验收要求在无开发用 `Node/npm/tsx` 的纯净用户环境启动。
- **数据根隔离事实**：所有持久化状态必须位于 `options.data`（`ATELIER_DATA_DIR`）下，严禁硬编码 `~/.atelier`，项目级子路径须经哈希消毒（参考 `server/modules/plugins/external/plugin-data-paths.ts` 的 `normalizePluginDataProjectSegment`）。
- **门禁与文件行数事实**：`server/app.ts` 当前 `355 / 360` 行（仅剩 5 行余量）；`shared/` 严禁依赖 Node 或 React；`frontend/src/` 内组件/Hook 请求受 `scripts/checks/query-boundaries.mts` 零豁免约束；`monaco-editor@0.58.0` 已废弃 `monaco.languages.css/html/json`，统一迁至顶层 `monaco.css` / `monaco.html` / `monaco.json`，且 `monaco.css.Options['lint']` 无 `unknownAtRules` 字段（须走 `CSSDataV1` `dataProviders`）。

---

## 2. 查阅来源与代表性实现对比

1. **本项目锁定依赖定义**：
   - `monaco-editor@0.58.0`（`node_modules/monaco-editor/monaco.d.ts` L9143–L9332、L10290–L10309）：核实 `monaco.css.cssDefaults.setOptions({ data: { dataProviders } })`、`setModeConfiguration` 与 `CompletionItemProvider` 多实例并行调度契约。
   - `vscode-languageserver-protocol@3.18.7` & `vscode-jsonrpc@10.0.2`：核实 `CompletionRequest`、`CompletionResolveRequest`、`SignatureHelpRequest`、`DocumentFormattingRequest`、`CodeActionRequest`、`RenameRequest` 及 `$/cancelRequest` 协议结构。
2. **开源代表实现 A — `sst/opencode`**（`packages/opencode/src/lsp/index.ts`、`client.ts`、`server.ts`）：
   - **可借鉴做法**：按文件匹配**全部**已激活 `LSPServer.Info`（`getClients(file)` 返回数组而非单实例），按 `(root, serverID)` 池化复用 stdio 连接，并在管理器层汇总各 client 的 `diagnostics` Map。
   - **差异与取舍**：OpenCode 主要服务 CLI Agent 诊断查询，未处理交互式毫秒级补全触发符风暴，且依赖运行机器自带 `npm`/`bun` 安装语言服务；Atelier 需补充前端触发符分流、同步冲刷与零 `npm` Tarball 直装器。
3. **开源代表实现 B — `zed-industries/zed`**（`crates/project/src/lsp_store.rs`、`crates/editor/src/completions.rs`、`crates/languages/src/tailwind.rs`）：
   - **可借鉴做法**：区分主语义 LSP 与辅助 LSP（Tailwind / ESLint），按 `serverId` 独立命名空间维护诊断并在变更时重算文件合集；按语言绑定**唯一主格式化器**防编辑冲突；在保存管线内先应用格式化 `TextEdit` 再单次写盘。
   - **差异与取舍**：Zed 运行在原生 Rust 进程，而 Atelier 采用「Electron 渲染层 Monaco + 本地 Node 运行时 sidecar」双层结构，需通过 `sdk.workbench.editorExtensions` 与瞬态 SSE 保持前后端扩展状态单源同步。
4. **上游语言服务参考 — `tailwindlabs/tailwindcss-intellisense`**（`@tailwindcss/language-server`）：
   - **核实要点**：Tailwind v4 默认无 `tailwind.config.*`（改用 CSS `@import "tailwindcss"`、`@theme`、`@utility` 等指令），项目识别与 `CSSDataV1` 必须同时覆盖 v3 与 v4。

---

## 3. 候选方案对比

### 3.1 扩展宿主模型

| 候选方案                                                                                                            | 包体与复杂度                                          | 架构兼容性                                                                      | 结论     |
| :------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------- | :------------------------------------------------------------------------------ | :------- |
| **方案 A：引入 `@codingame/monaco-vscode-api` + `.vsix` Extension Host**                                            | 极重（数十 MB 额外包体，接管全局 Workbench Service）  | 与 Atelier 自有 6 套主题、Tier 1/2 插件沙箱及后端 Agent 共享 LSP 事实源严重冲突 | **排除** |
| **方案 B：5 类正交轻量扩展点（`monaco-feature` / `lsp-server` / `formatter` / `schema-catalog` / `snippet-pack`）** | 极轻（按需激活 `IDisposable`，复用后端 `LspManager`） | 覆盖 95% 高频 VS Code 编辑体验，前后端共享单一 LSP 事实源，零侵入宿主主题与构建 | **采纳** |

### 3.2 跨层通信边界（`ExtensionsSidebar` vs `CodeEditorMonaco` vs `LspManager`）

| 候选方案                                                                             | 依赖方向                                             | 弊端 / 优势                                                                              | 结论     |
| :----------------------------------------------------------------------------------- | :--------------------------------------------------- | :--------------------------------------------------------------------------------------- | :------- |
| **方案 A：插件私有 `sdk.storage` + `sdk.events` 广播**                               | 宿主编辑器与后端反向依赖外部插件 `code-explorer-ide` | 插件未激活或其他插件复用 `CodeEditor` 时扩展失效；后端 `LspManager` 无法直接读取权威状态 | **排除** |
| **方案 B：宿主 `sdk.workbench.editorExtensions` + 服务端权威状态 + `ephemeral` SSE** | 单向收敛至 `shared/editor-extensions` 与宿主运行时   | 与 `sdk.workbench.diagnostics` 完全同构；前后端多编辑器实例、分屏与插件侧栏毫秒级一致    | **采纳** |

### 3.3 托管包安装机制

| 候选方案                                                                                                            | 纯净桌面发行包可用性                         | 安全性与跨平台稳定性                                                                                       | 结论             |
| :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------- | :--------------------------------------------------------------------------------------------------------- | :--------------- |
| **方案 A：`execFile('npm', ['install', '--prefix', ...])`**                                                         | **不可用**（发行包仅含 `bin/node` 无 `npm`） | Windows `.cmd` 受 Node 24 `EINVAL` 限制；GUI 启动易丢失 `nvm`/`homebrew` `PATH`；存在 `postinstall` 执行面 | **排除为主路径** |
| **方案 B：白名单 Registry Tarball 直装引擎（Node 内置 `fetch` + `zlib` + SHA-512 校验 + `process.execPath` 启动）** | **100% 可用**（零外部 `npm` 依赖）           | 自动复用宿主代理与 `npmjs`/`npmmirror` 镜像回退；零 `postinstall` 脚本；统一用内置 Node 24 启动 JS 入口    | **采纳**         |

---

## 4. 核心决策结论

1. **五类正交扩展契约**：在 `shared/editor-extensions/` 定义纯序列化 Catalog、配置 Schema 与运行时状态类型，支持全局默认 + 项目覆盖双层配置，统一落盘于 `$ATELIER_DATA_DIR/editor-extensions/`（项目文件名经 `normalizePluginDataProjectSegment` 消毒，原子临时文件 `rename` 写盘）。
2. **后端多 LSP 聚合与同步冲刷**：
   - **前移至 M1**：`LspManager` 一步升级为多适配器并行路由（`findAdaptersForPath()`）与服务端按 `(relPath, serverId)` 分桶合并 `diagnostics`，从根源杜绝多 LSP 诊断互相覆盖与前端 marker 回流重复。
   - **即时同步冲刷**：`monaco-lsp-bridge.ts` 增加 `flushSyncNow()` 单飞冲刷，确保 `completion` / `signatureHelp` / `codeAction` / `formatting` / `rename` 查询前后端草稿版本严格一致。
   - **前端分组 Provider + 词法预过滤**：主语义 LSP 与 Tailwind 辅助 LSP 在 Monaco 层分离注册 `CompletionItemProvider`；Tailwind Provider 对空格/`-`/`:`/`[` 触发符执行 `< 0.05ms` 字符串/样式上下文判定，非匹配上下文零 HTTP 请求返回 `null`。
3. **零 `npm` 托管安装与安全本地复用**：
   - 白名单扩展包通过锁定版本与 SHA-512 清单直拉 `.tgz` 解压至 `$ATELIER_DATA_DIR/editor-extensions/packages/<ext-id>/`（含进程内单飞锁 + `.lock` 文件锁 + `.staging` 原子切换）。
   - `prettier` / `eslint` / `typescript` / `biome` 优先解析项目 `node_modules/<pkg>/package.json` 的 `bin` JS 入口并以 `process.execPath` 启动（严禁直接执行 `node_modules/.bin/*` 任意 Shell 脚本），未安装时回退托管目录。
4. **Monaco `0.58.0` 内置 Worker 协调**：
   - 统一使用 `monaco.css` / `monaco.html` / `monaco.json` 顶层命名空间；
   - 通过 `monaco.css.cssDefaults.setOptions({ data: { dataProviders: { tailwindcss } } })` 注入 Tailwind v3 + v4 `@` 指令定义，保留 `css.worker` 原生属性补全与校验；
   - `MonacoModeCoordinator` 在外部 Formatter 激活时动态关闭对应语言内置 `documentFormattingEdits`；`jsonDefaults` 锁定 `enableSchemaRequest: false` 注入离线 Schema。
5. **保存前单次格式化与外部插件分级开放**：
   - `Format on Save` 在前端 `Cmd/Ctrl+S` 调用 `onSave` 落盘前以 `800ms` 超时请求 `TextEdit[]` 并经 `editor.executeEdits` 应用，随后单次保存写盘，避免触发 `expectedMtimeMs` `409 FILE_CONFLICT` 自冲突并保留撤销栈。
   - M4 外部插件 `contributes.editorExtensions` 按信任等级授权：Tier 1 `sandboxed` 仅限纯声明式 `snippet-pack` / `schema-catalog`；`monaco-feature` 仅限已获批 Tier 2 `trusted-host` 插件。
6. **装配零膨胀**：服务端扩展管理与多 LSP 装配内聚在 `server/runtime/lsp-runtime.ts` 与 `server/http/lsp/` 子路由内，保持 `server/app.ts <= 360` 行红线。

---

## 5. 验证计划与回退条件

- **验证标准**：
  1. 静态门禁全绿：`npm run format:check`、`npm run check`（含 `check:architecture`、`check:deps`、`check:query`、`check:type-safety`、`check:i18n`、`check:ui`、`check:desktop`、`check:tools`）、`npm run check:plugins`、`npm run check:headers -- --base origin/main`。
  2. 隔离单元与集成测试：使用临时 `$ATELIER_DATA_DIR` 验证多 LSP 并行补全/超时降级、分桶诊断合并与停用清理、250ms 未到期时的 `flushSyncNow` 补全一致性、无系统 `npm` 环境下的本地 mock registry `.tgz` SHA-512 校验安装与回滚、以及 `Format on Save` 乐观锁无冲突保存。
  3. 真实窗口双语与多主题验收：在隔离 `$ATELIER_DATA_DIR` 与独立 Electron `userData` 下验证 `Extensions` 侧栏开关、`.tsx`/`.css` 编辑补全及 6 套明暗主题下无硬编码颜色泄漏。
- **回退路径**：
  - 任一单个编辑器扩展在项目或全局停用后，`MonacoExtensionHost` 立即 `dispose()` 前端注册句柄，`LspManager` 立即关闭对应 `serverId` 子进程并清空该桶诊断；
  - 整个编辑器扩展子系统不涉及 SQLite 破坏性迁移（配置与托管包均隔离在 `$ATELIER_DATA_DIR/editor-extensions/` 下），极端故障时删除该子目录或回退特性分支即可恢复至纯内置默认 LSP 行为。

---

## 6. M1 实施对齐记录（2026-12-21）

- **`builtin.emmet` 零依赖内置实现**：由于仓库未引入 `emmet-monaco-es`，M1 在 `frontend/src/components/code/extensions/emmet.ts` 落地零依赖内置 `CompletionItemProvider`，支持 HTML / JSX / TSX（`className`）与 CSS 缩写展开，无 `Tab` 键冲突且支持热启停 `dispose()`；后续如需完整 Emmet 语法集可按需替换。
- **并发与版本隔离加固**：`jsonrpc-client.ts` 分离 LSP 协议 `version` 与 `lastClientVersion`（避免保存后版本自增丢弃后续编辑）；`manager.ts` 增加 per-`(projectId, serverId)` `serverEpochs` 防止重启期间 `spawning` 竞态，并按项目重算全局开关；`settings-store.ts` 通过按文件写入队列串行化并发持久化；`monaco-lsp-bridge.ts` 在同步失败时回滚 `lastSyncedContent`。
- **数据与词条收敛**：M1 侧栏通过 `sdk.workbench.editorExtensions` 直接消费 `store.ts` 与 SSE 推送，插件双语词条收口于 `examples/plugins/code-explorer-ide/src/client/i18n.ts`，未额外拆分 `frontend/src/use-query/editor-extensions/` 或修改 `shared/i18n/catalogs/`。
