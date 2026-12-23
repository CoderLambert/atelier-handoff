# 长尾语言高亮与自定义本地 stdio LSP 架构决策

- **日期**：2026-12-22
- **状态**：Accepted（分支 `feat/ide-unknown-languages`）
- **相关模块**：`shared/lsp/`、`shared/editor-extensions/`、`server/modules/lsp/`、`server/modules/editor-extensions/`、`server/http/`、`frontend/src/components/code/`、`examples/plugins/code-explorer-ide/`

## 背景与问题

1. **长尾高亮覆盖不足**：`monaco-editor@0.58.0` 已内置并打包 84 种 Monarch 语言，但此前 `resolveMonacoLanguageId` 仅检查 `LANGUAGE_DESCRIPTORS` 的有限条目，未命中即显式传入 `language="plaintext"` 覆盖了 Monaco 内置识别；同时 `shiki/langs` 含 361 个 `.mjs`（8.59 MB），全量动态导入会造成 Rolldown 产生 250+ 碎片 chunk。
2. **自定义本地 stdio LSP 缺失**：内置 LSP 需逐一在 `catalog-lsp.ts` 预置 `EditorExtensionManifest`，小众语言或内部 DSL 即使用户本机已装好 stdio LSP 也无法接入。
3. **既有链路 5 处断链**：
   - `monaco-lsp-bridge.ts` 仅一次性静态注册内置语言 Provider，且 `syncLspCompletionTriggerCharacters` 忽略动态语言、`code-editor-monaco.tsx` 未订阅扩展快照变化；
   - `jsonrpc-client.ts` 未实现标准 LSP `textDocument/formatting`，`POST /api/projects/:id/lsp/format` 仅支持 7 个硬编码外部 CLI；
   - `generic-adapter.ts` / `jsonrpc-client.ts` 未支持自定义后缀注入、`requireRootMarker` 与按扩展名覆盖 `didOpen.languageId`，`lsp-runtime.ts` 未对 `custom.*` 透传 `extensionId`；
   - 桌面 GUI 启动下 `resolver.ts` 的 PATH 探测与 `toolchain-paths.ts` 脱节，且 `cli-probe` 对不支持 `--version` 的 stdio LSP 存在误杀风险。

## 核心决策

### 1. 四级词法识别与高亮体系（零 WASM、零自维护 Grammar）
- **Level 0**：当前 Buffer 语言模式切换（会话记忆）+ 可选全局/项目 `fileAssociations` 关联覆盖。
- **Level 1**：`shared/lsp/language-descriptors.ts` 静态单源，保留最高优先级。
- **Level 2**：新增 `shared/lsp/monaco-builtin-languages.ts`，映射 `monaco-editor@0.58.0` 已打包但未在 Level 1 列出的 Monarch 语言（0 新增构建 chunk）。
- **Level 3**：在 `LANGUAGE_DESCRIPTORS`（`shikiFallback: true`）与 `shiki-monaco/index.ts` 中显式补充精选研发长尾 Shiki 语言（纯 JS 引擎，保留双层熔断，不降级 `plaintext`），严禁全量动态导入 `shiki/langs/*`。
- **Level 4**：新增 `shared/lsp/shebang.ts`（`resolveShebangLanguageId`）在路径未命中时检查首行 `#!`，仍未命中则优雅降级为 `plaintext` 且不触发后端 LSP。

### 2. 用户自定义本地 stdio LSP（复刻既有通用底座 + 安全隔离）
- **单向依赖**：`shared/lsp` 仅定义纯类型 `DynamicLspLanguageRule`；完整 Zod Schema 与 15 个零体积预设模板置于 `shared/editor-extensions/custom-lsp.ts` 与 `custom-lsp-presets.ts`。
- **存储与安全边界**：仅存用户全局 `$ATELIER_DATA_DIR/editor-extensions/custom-lsp.json`（`0o700`/`0o600` 原子写），绝不自动读取或执行仓库内 `.atelier/lsp.json`；禁用相对路径命令、禁用高危动态注入环境变量（`LD_PRELOAD`、`NODE_OPTIONS` 等）、强制 `shell: false`（Windows `.cmd`/`.bat` 参数消毒封装）、默认不纳入宿主机跨目录只读白名单、不向 Agent 暴露免审批增删改工具。
- **热替换与并存**：自定义 ID 强制 `custom.*` 前缀，默认 `priority: 150` 与内置 LSP（`100`）并存；`LspManager` 维护不可变内置表 + 可变 `customAdaptersMap`，配置变更后按指纹 diff 并执行世代 `disposeServer` 彻底清理进程与残留诊断。
- **可观测与兜底**：补齐标准 LSP `textDocument/formatting` 兜底、5 秒真实 `initialize` 握手测试接口（`POST /api/editor-extensions/custom-lsp/test`）、100 行 / 16 KB 内存环形日志缓冲（`GET /api/projects/:id/lsp/logs`），并将桌面工具链 PATH 统一收口至 `resolveToolchainProbeDirs`。

## 回退路径

- **高亮层回退**：移除 `monaco-builtin-languages.ts` 与 `shebang.ts` 的调用及新增 `SHIKI_GRAMMAR_LOADERS` 条目，即无损回退到仅 Level 1 静态描述符识别。
- **自定义 LSP 回退**：删除或清空 `$ATELIER_DATA_DIR/editor-extensions/custom-lsp.json` 并在 `LspManager` 中跳过 `setCustomAdapters` 注入，内置 `BUILTIN_LSP_EXTENSIONS` 行为与既有协议完全不受影响。
- **格式化兜底回退**：在 `server/http/lsp/routes.ts` 中移除外部 CLI 未命中后的 `lsp.formatDocument` 回退分支，即可恢复仅使用外部 CLI 格式化器的原行为。

## 补充说明（Level 0 持久化关联闭环）

- **Level 0 `fileAssociations` 完整闭环**：已在底部状态栏 `LanguagePickerPopover` 中补齐“将 `*.<ext>` 默认关联为此语言 / 清除默认关联”的持久化入口，经 `POST /api/editor-extensions/file-associations` 原子落盘至 `EditorExtensionGlobalSettingsFile` / `ProjectOverridesFile`，随 `EditorExtensionsSnapshot.fileAssociations` 实时同步至宿主 `CodeEditorMonaco` 与插件编辑器视图。
