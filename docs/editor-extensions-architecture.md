# Code Explorer IDE 与宿主编辑器扩展体系架构设计（定稿版）

- **版本**：v3.0（M1–M4 已落地对齐 + M5–M7 声明式多语言 LSP/DAP 与分层插件生态升级版）
- **实施状态**：M1–M4、TypeScript 完整 Quick Fix/Refactor（`executeCommand`/`applyEdit`/`CreateFile`）及 11 个社区 LSP 已落地于 `feat/editor-extensions-m1`（@ `8fafebd7`）；M5–M7（声明式 Tool Registry、GitHub Release/`mason-registry` 按需安装、Tier 1 `hover-docs` 与通用 DAP）待按 TDD 分阶段推进
- **关联 ADR**：
  - `docs/decisions/2026-12-21-editor-extensions-architecture.md`（M1–M4 基线）
  - `docs/decisions/2026-12-22-declarative-lsp-dap-registry-and-hover-docs.md`（M5–M7 声明式升级）
- **适用范围**：`shared/editor-extensions/`、`shared/lsp/`、`shared/plugins/`、`server/modules/lsp/`、`server/modules/editor-extensions/`、`frontend/src/components/code/`、`frontend/src/app/editor-extensions/`、`examples/plugins/code-explorer-ide/`

---

## 1. 设计目标与边界原则

### 1.1 核心目标

1. **对齐 VS Code 高频编辑直觉**：在编辑 `.tsx` / `.ts` / `.css` / `.json` / `.html` / `.py` / `.go` / `.rs` 时，补齐智能补全（含自动导入 `additionalTextEdits`）、函数签名提示、Emmet 缩写展开、JSX 自动闭合标签、Tailwind CSS v3/v4 类名补全与色块预览、路径补全、保存自动格式化、快速修复（`Quick Fix`）与跨文件符号重命名。
2. **可视化、可按项目开关的扩展管理**：在 Code Explorer IDE 左侧 Activity Bar（`ide-sidebar`）提供 `Extensions` 面板，支持搜索、筛选、项目特征自动推荐、一键托管安装、全局/项目双层开关与参数配置。
3. **一次抽好底座、后续零改核心编辑器**：通过 5 类正交扩展点抽象，使后续新增 Prettier、Biome、ESLint、Vue Volar、Prisma、Inline Git Blame、TODO Highlight、JSON Schema 与外部插件片段包时，无需反复修改 `CodeEditorMonaco` 主体代码。

### 1.2 反臃肿与仓库红线原则

- **不引入 `.vsix` Extension Host 或 `@codingame/monaco-vscode-api`**：保持轻量离线打包（零 CDN 请求），守住“后端单一 LSP 事实源 → 编辑器 / 插件 / Agent MCP 共享消费”架构。
- **严格隔离数据根**：所有扩展配置、锁文件与托管安装包一律存放在 `$ATELIER_DATA_DIR/editor-extensions/`（由服务端 `options.data` 注入），**严禁硬编码 `~/.atelier`**。
- **兼容无 `npm` 的纯净发行环境**：桌面发行包仅内置 `bin/node`（`24.21.0`）而不含 `npm`，托管安装器必须以内置 Node `fetch` + `zlib` + SHA-512 校验直装白名单 Tarball 为主路径，并用 `process.execPath` 启动所有 JS 语言服务。
- **严守门禁与文件行数上限**：
  - `shared/` 零 Node / React 依赖；
  - `server/app.ts`（当前 `355 / 360` 行）零新增平铺装配，统一收口于 `server/runtime/lsp-runtime.ts` 与 `buildRuntimeRoutes`；
  - `frontend/src/` 严格遵守 `check:query`（命令式 API 统一收口于 `frontend/src/api/editor-extensions.ts` 并由 `store.ts` / `sdk.workbench.editorExtensions` 消费；后续若宿主 React 组件直接发起查询则入 `frontend/src/use-query/editor-extensions/use-*.ts` 单文件单请求）；
  - 全链路零 `any`、零 `as never`、零 `!`、零原生 `prompt/confirm/alert/<select>`、CSS 严格走 `--ui-*` / `--ce-*` 令牌兼容 6 套主题。

---

## 2. 总体分层与跨层通信架构

```mermaid
flowchart TB
  subgraph PluginLayer["插件层 (examples/plugins/code-explorer-ide)"]
    ExtSidebar["ExtensionsSidebar (ide-sidebar, order: 30)"]
    CodeSurface["CodeViewerSurface (ide-main)"]
  end

  subgraph HostFrontend["宿主前端层 (frontend/src/)"]
    HostBridge["sdk.workbench.editorExtensions Bridge"]
    ExtStore["EditorExtensionsClientStore + SSE Bus"]
    CodeEditor["CodeEditorMonaco + MonacoExtensionHost"]
    ModeCoord["MonacoModeCoordinator (css/html/json defaults)"]
    LspBridge["monaco-lsp-bridge (flushSyncNow + 分组 Provider)"]
  end

  subgraph SharedLayer["跨端纯契约层 (shared/)"]
    SharedExt["shared/editor-extensions/ (Catalog / Settings / Status)"]
    SharedLsp["shared/lsp/ (Completion / Signature / Format / CodeAction / Rename)"]
  end

  subgraph HostServer["宿主服务端层 (server/)"]
    ExtService["EditorExtensionService (Settings + Tarball Installer + Workspace Probe)"]
    LspMgr["LspManager (多适配器路由 + Server 分桶诊断 + Formatter 路由)"]
    DataDir["$ATELIER_DATA_DIR/editor-extensions/ (settings / projects / packages / locks)"]
  end

  ExtSidebar -->|"读取/开关/安装/配置"| HostBridge
  CodeSurface -->|"sdk.ui.components.CodeEditor"| CodeEditor
  HostBridge <--> ExtStore
  ExtStore -->|"激活/卸载 IDisposable (<16ms)"| CodeEditor
  CodeEditor --> ModeCoord
  CodeEditor --> LspBridge
  ExtStore <-->|"REST + ephemeral SSE (editor-extensions.updated)"| ExtService
  LspBridge <-->|"REST + ephemeral SSE (lsp.diagnostics)"| LspMgr
  ExtService <--> LspMgr
  ExtService --> DataDir
  SharedExt -.-> HostBridge
  SharedExt -.-> ExtService
  SharedLsp -.-> LspBridge
  SharedLsp -.-> LspMgr
```

### 2.1 为什么通过 `sdk.workbench.editorExtensions` 同步

`CodeEditorMonaco` 是宿主级通用组件（`sdk.ui.components.CodeEditor`），而后端 `LspManager` 也必须实时感知扩展启停与项目级配置。因此：

1. **权威状态在服务端 `EditorExtensionService`**：任何来自 `ExtensionsSidebar` 的启停、安装、卸载或配置修改，均经 `sdk.workbench.editorExtensions.*` 调用服务端 HTTP 接口落盘，由服务端同步通知 `LspManager`（按需停掉被禁用 LSP 进程并清理其诊断桶）并广播瞬态 SSE 事件 `editor-extensions.updated`。
2. **前端单一响应式 Store（`frontend/src/app/editor-extensions/store.ts`）**：订阅 `editor-extensions.updated` SSE，同时向两处分发：
   - 所有已挂载 `CodeEditorMonaco` 内的 `MonacoExtensionHost`（即时激活或 `dispose()` 前端特性、Snippets、Schema 与动态 LSP Provider）；
   - `sdk.workbench.editorExtensions.onDidChange`（驱动 `ExtensionsSidebar` 状态点、安装进度与开关 UI 刷新）。

---

## 3. 五类正交扩展点与共享契约设计

### 3.1 `shared/editor-extensions/types.ts` 核心结构

```ts
export const editorExtensionKinds = [
  'monaco-feature',
  'lsp-server',
  'formatter',
  'schema-catalog',
  'snippet-pack',
] as const;
export type EditorExtensionKind = (typeof editorExtensionKinds)[number];

export const editorExtensionScopes = ['global', 'project'] as const;
export type EditorExtensionScope = (typeof editorExtensionScopes)[number];

export const editorExtensionInstallStates = [
  'builtin',
  'not-installed',
  'installing',
  'installed',
  'workspace-local',
  'failed',
] as const;
export type EditorExtensionInstallState = (typeof editorExtensionInstallStates)[number];

export interface EditorExtensionSettingField {
  readonly key: string;
  readonly type: 'boolean' | 'string' | 'number' | 'enum' | 'string-array';
  readonly labelKey: string;
  readonly descriptionKey?: string;
  readonly defaultValue: boolean | string | number | readonly string[];
  readonly enumValues?: readonly string[];
  readonly min?: number;
  readonly max?: number;
}

export interface EditorExtensionManifest {
  readonly id: string; // 例如 'builtin.emmet', 'lsp.tailwindcss', 'fmt.prettier'
  readonly kind: EditorExtensionKind;
  readonly nameKey: string;
  readonly descriptionKey: string;
  readonly languages: readonly string[];
  readonly defaultEnabled: boolean;
  readonly installable: boolean;
  readonly sourcePluginId?: string; // M4 外部插件贡献来源
  /** 工作区自动推荐探测器声明（服务端执行只读文件/package.json 特征匹配） */
  readonly recommendWhen?: {
    readonly anyFiles?: readonly string[];
    readonly anyPackageDeps?: readonly string[];
  };
  readonly settingsSchema?: readonly EditorExtensionSettingField[];
}

export interface EditorExtensionRuntimeItem {
  readonly manifest: EditorExtensionManifest;
  readonly globalEnabled: boolean;
  /** null 表示继承全局开关；true/false 表示当前项目显式覆盖 */
  readonly projectOverride: boolean | null;
  readonly effectiveEnabled: boolean;
  readonly recommended: boolean;
  readonly installState: EditorExtensionInstallState;
  readonly resolvedVersion?: string;
  readonly resolvedSource?: 'builtin' | 'workspace' | 'managed' | 'system-path';
  readonly runtimeState?: 'idle' | 'starting' | 'ready' | 'unavailable' | 'broken';
  readonly lastError?: string;
  readonly effectiveSettings: Readonly<Record<string, unknown>>;
}
```

### 3.2 Host SDK 增量契约（`shared/plugins/host-sdk-contract.ts`）

在 `AtelierHostWorkbenchApi` 上新增只读属性 `readonly editorExtensions: Readonly<AtelierHostWorkbenchEditorExtensionsApi>`：

- `list(options?: { projectId?: string | null }): Promise<WorkbenchActionResult<EditorExtensionsSnapshot>>`
- `setEnabled(request: { extensionId: string; enabled: boolean | null; scope: 'global' | 'project'; projectId?: string | null }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>`
- `updateSettings(request: { extensionId: string; patch: Readonly<Record<string, unknown>>; scope: 'global' | 'project'; projectId?: string | null }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>`
- `install(request: { extensionId: string; projectId?: string | null }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>`
- `uninstall(request: { extensionId: string; projectId?: string | null }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>`
- `restart(request: { extensionId: string; projectId?: string | null }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>`
- `onDidChange(listener: (event: EditorExtensionsUpdatedEvent) => void, options?: { projectId?: string | null }): () => void`

> **图标白名单同步**：若 `ide-sidebar` 槽位使用 `icon: 'blocks'`，须同步在 `shared/plugins/types.ts` 的 `pluginIconNames` 与 `frontend/src/app/plugins/icons.ts`（映射 `lucide-react` 的 `Blocks`）补齐；或直接复用已注册的 `'puzzle'`。

### 3.3 前端 `MonacoClientExtension` 统一生命周期

```ts
export interface MonacoExtensionActivationContext {
  readonly monaco: typeof Monaco;
  readonly getActiveModelContext: (
    model: Monaco.editor.ITextModel,
  ) => MonacoModelLspContext | undefined;
  readonly getSettings: () => Readonly<Record<string, unknown>>;
  readonly onDidChangeSettings: (
    listener: (next: Readonly<Record<string, unknown>>) => void,
  ) => Monaco.IDisposable;
  /** 供编辑器实例级装饰器（如 Inline Git Blame / TODO Highlight）挂载单实例逻辑 */
  readonly onDidMountEditor: (
    cb: (editor: Monaco.editor.IStandaloneCodeEditor) => Monaco.IDisposable,
  ) => Monaco.IDisposable;
}

export interface MonacoClientExtension {
  readonly id: string;
  activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable;
}
```

`MonacoExtensionHost` 以单例维护全局语言级 Provider（Emmet、JSX Auto-Close、Snippets、JSON Schemas、Tailwind 辅助 Completion/Color Provider），避免多标签切换或分屏时重复注册 Provider，并通过 `onDidMountEditor` 管理实例级装饰器（`createDecorationsCollection`），停用时一键执行 `IDisposable.dispose()` 即时净空。

---

## 4. 核心底座一：多 LSP 并行聚合与竞态治理

### 4.1 `LspManager` 多适配器路由（M1 一步到位）

将 `server/modules/lsp/manager.ts` 从单适配器升级为多适配器集合调度：

1. **`findAdaptersForPath(filePath, projectId)`**：返回匹配当前文件后缀且在当前项目 `effectiveEnabled === true` 的全部 `LspServerAdapter`（按优先级排序：`primary-semantic` > `framework-style` > `linter`）。
2. **`syncDocument` / `notifySaved` / `closeDocument` 全扇出**：`Promise.allSettled` 并行同步到该文件已启动或应启动的所有活跃 client；`jsonrpc-client.ts` 对 `didChange` 维护单调递增 `version` 守卫（忽略过期低版本写入）。

### 4.2 补全前立即冲刷（`flushSyncNow`）消除 250ms 防抖错位

`frontend/src/components/code/monaco-lsp-bridge.ts` 当前对输入变更使用 `250ms` 防抖同步。在接入 `completion` 与 `signatureHelp` 时，**必须消除草稿滞后**：

- `AttachedModelLspHandle` 新增 `flushSyncNow(): Promise<void>`：
  - 若当前存在待触发的 `syncTimer`，立即清除定时器并发起 `syncLspDocument`，缓存该在途 `inflightSyncPromise`；
  - 若无未同步脏变更且无在途同步，直接返回 `Promise.resolve()`；
  - `provideCompletionItems`、`provideSignatureHelp`、`provideCodeActions`、`provideDocumentFormattingEdits`、`provideRenameEdits` 在发请求前统一先 `await ctx.flushSyncNow()`（绑定当前 Monaco `CancellationToken`），确保后端 LSP 看到的行列号与最新敲入的触发字符 100% 对齐。

### 4.3 分组 Monaco Provider + 词法预过滤（解决 `.tsx` 双 LSP 触发符风暴与慢节点拖累）

`.tsx` 同时启用 `typescript` 与 `tailwindcss` 时，采用 **前端双 Provider 分离注册 + 后端软硬双水位兜底**：

1. **主语义 Completion Provider（`group = 'semantic'`）**：
   - 触发字符：`['.', '"', "'", '/', '@', '<']`；
   - 路由至主语义 LSP（TS/JS、Python、Go、Rust、Vue 等）；输入 `user.` 时 `20–40ms` 直接返回，完全不受 Tailwind 冷启动影响。
2. **Tailwind / 样式辅助 Completion Provider（`serverId = 'tailwindcss'`，随扩展启停动态注册）**：
   - 触发字符：`['"', "'", '`', ' ', '-', ':', '/', '[']`；
   - **前端 `< 0.05ms` 词法预过滤**：当 `context.triggerKind === TriggerCharacter` 且触发符为 `' '`、`'-'`、`':'`、`'['` 时，快速扫描当前行光标前文本（最多向上回看 8 行有界窗口）：仅当光标处于 JSX `class` / `className` 属性值、`clsx` / `cn` / `cva` / `twMerge` / `tw` 调用字符串或 CSS `@apply` 语句内时才发起 `/lsp/completion?serverId=tailwindcss`，否则**同步返回 `null`（零 HTTP 开销）**。
   - **天然隔离 `resolveCompletionItem`**：Monaco 自动将选中项的 `resolveCompletionItem` 回调给产出该项的 Provider，无需脆弱的复合 ID 编解码；`LspCompletionItem` 完整携带 `additionalTextEdits`（点亮 TSX 组件自动 `import`）与 `documentation`。
3. **后端聚合查询策略（同组多 LSP / `hover` / `codeAction` / `diagnostics`）**：
   - **`diagnostics` 服务端按 `serverId` 分桶合并**：`LspManager` 维护 `diagnosticsBuckets: Map<projectId, Map<relPath, Map<serverId, readonly LspDiagnostic[]>>>`。任一 server 推送 `publishDiagnostics`（含空数组 `[]`）、进程 `onBroken` 或被用户停用时，仅更新/移除该 `serverId` 分桶，重新汇总该文件全部活跃分桶（自动补齐 `source: item.source ?? serverId` 与 `serverId` 字段）后再广播 `lsp.diagnostics` SSE。前端 `mapMonacoMarkersToLspDiagnostics` 同步过滤 `owner === 'atelier-lsp' || owner.startsWith('atelier-lsp:')`，彻底杜绝诊断互清与回流翻倍。
   - **`completion` 双水位超时（同请求多路聚合时）**：一旦至少一路返回非空项，其余慢路最多再等 `softTimeoutMs = 350ms`（超时将结果集标为 `isIncomplete: true` 并向慢子进程发送 `$/cancelRequest`）；全部未返回时硬超时 `hardTimeoutMs = 1500ms`。按 `(label, kind, insertText)` 去重。
   - **`hover`**：并行查询（`800ms` 超时），过滤空内容后按优先级以 `---` 拼接多段 Markdown（例如上方显示 TS 类型签名，下方显示 Tailwind 等效编译 CSS）。
   - **`formatting`**：**严禁多路聚合**，严格路由至该语言当前绑定的唯一默认 `formatter`（或唯一格式化 LSP）。

---

## 5. 核心底座二：`$ATELIER_DATA_DIR` 双层配置与零 `npm` 托管安装器

### 5.1 隔离存储布局

统一挂载于服务端 `dataDir`（`$ATELIER_DATA_DIR/editor-extensions/`，目录权限 `0o700`，文件权限 `0o600`）：

```text
$ATELIER_DATA_DIR/editor-extensions/
├── settings.json                          # 全局扩展开关、默认格式化器映射、镜像源设置与扩展全局参数
├── projects/
│   └── <safePrefix>-<sha256_16>.json      # 复用 normalizePluginDataProjectSegment(projectId) 消毒的项目覆盖配置
├── locks/
│   └── <ext-id>.lock                      # wx 原子锁（含 pid 与 startedAt，支持僵死锁回收）
└── packages/
    ├── .staging-<ext-id>-<uuid>/          # 临时下载与校验解压沙盒
    └── <ext-id>/
        ├── install-receipt.json           # 版本、SHA-512、平台架构、入口 JS/二进制相对路径、安装时间戳
        └── node_modules/...               # 零污染托管包实体
```

所有 JSON 写盘均采用「同目录写入临时文件 → `fsync` → `rename` 原子替换」，防止断电或崩溃产生半截 JSON。

### 5.2 白名单 Registry Tarball 直装引擎（无需系统 `npm`）

1. **受控白名单 Catalog**：仅允许安装内置 Catalog 明确登记的扩展包（如 `@tailwindcss/language-server`、`prettier`、`@biomejs/biome` 对应平台包 `@biomejs/cli-${platform}-${arch}`、`vscode-langservers-extracted`），拒绝任意外部包名注入。
2. **直拉 `.tgz` + SHA-512 强校验**：
   - 使用服务端 Node 24 原生 `fetch`（自动继承宿主 `applyRuntimeProxyEnvironment` 系统/网关代理）请求 Registry 元数据与 `.tgz` 包；
   - **镜像自动回退**：支持 `registryMode: 'auto' | 'npmjs' | 'npmmirror' | 'custom'`。`auto` 模式下优先请求 `https://registry.npmjs.org`，若连接超时（`4000ms`）或网络错误则自动回退 `https://registry.npmmirror.com`；
   - 流式计算 SHA-512 并核对 `dist.integrity`（或 Catalog 锁定哈希），不匹配立即中止并清理临时目录；
   - 通过 `node:zlib`（`createGunzip`）与内置受控 USTAR 解包器解压至 `.staging-<ext-id>-<uuid>`（强制拦截 `..` 路径穿越与越界软链，**全程零 `postinstall` 脚本执行**），校验入口文件可读后原子 `rename` 至 `packages/<ext-id>/`。
3. **跨平台启动统一走 `process.execPath`**：
   - 对于 JS 语言服务/格式化器（Tailwind、Prettier、ESLint LS），统一通过 `spawn(process.execPath, [resolvedEntryJsPath, ...args], { windowsHide: true })` 启动，直接复用桌面发行包内置的 `bin/node`（`24.21.0`），彻底规避 macOS/Linux GUI 启动丢失 `PATH` 以及 Windows `.cmd` 包装器在 Node 24 下的 `EINVAL` 问题。
   - 对于原生二进制（如 `@biomejs/biome`），在 POSIX 下校验并设置 `0o755` 可执行位，在 Windows 下直接调用 `.exe` 且开启 `windowsHide: true`。
4. **项目本地依赖优先复用与安全护栏**：
   - 对 `prettier` / `eslint` / `typescript` / `biome` 采用 **`workspace node_modules → managed package → system PATH`** 解析顺序，确保项目本地插件（如 `prettier-plugin-tailwindcss`）与规则生效；
   - **安全铁律**：严禁直接 `spawn` 工作区 `node_modules/.bin/*` 下的 Shell/批处理脚本！必须读取 `node_modules/<pkg>/package.json` 的 `"bin"` 字段定位目标 `.js`/`.mjs`/`.cjs` 文件，经 `realpath` + `isPathInside(projectRoot, target)` 校验后交由 `process.execPath` 执行；
   - 对 `@tailwindcss/language-server` 支持同时识别 **Tailwind v3**（`tailwind.config.{js,ts,mjs,cjs}`）与 **Tailwind v4**（`package.json` 含 `tailwindcss` / `@tailwindcss/vite` / `@tailwindcss/postcss` 或主样式含 `@import "tailwindcss"`）。
   - **离线兜底**：无网络时除自动复用工作区 `node_modules` 与系统 `PATH` 二进制外，允许用户在扩展高级设置中导入本地 `.tgz` 离线包或指定本机可执行文件绝对路径。

---

## 6. 核心底座三：Monaco `0.58.0` 内置 Worker 边界协调与格式化闭环

### 6.1 `monaco-editor@0.58.0` 顶层命名空间与 Worker 协调矩阵

> **编译规范**：`monaco-editor@0.58.0` 中 `monaco.languages.css/html/json` 已变为 `{ deprecated: true }`，代码中一律使用顶层 `monaco.css`、`monaco.html`、`monaco.json`、`monaco.typescript`。

| 语言 Worker                                                        | 默认保留能力                                                              | 扩展激活时的动态协调策略（`MonacoModeCoordinator`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :----------------------------------------------------------------- | :------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`css.worker`** (`cssDefaults` / `scssDefaults` / `lessDefaults`) | 标准 CSS 属性/选择器补全、悬停文档、语法校验、`#hex`/`rgb()` 原生色块预览 | 1. **Tailwind 启用时**：保持 `css.worker` 补全开启（与 Tailwind `@apply`/`theme()` 互补零重叠）；通过 `cssDefaults.setOptions({ data: { useDefaultDataProvider: true, dataProviders: { tailwindcss: TAILWIND_V3_V4_DATA } } })` 注入 v3（`@tailwind`/`@apply`/`@config`/`@screen`）与 v4（`@theme`/`@utility`/`@variant`/`@custom-variant`/`@source`/`@plugin`/`@reference`）指令，根除未知 `@` 规则假告警（注：0.58 无 `lint.unknownAtRules` 选项）。<br>2. **Prettier/Biome 接管 CSS 格式化时**：动态设置 `setModeConfiguration({ ...prev, documentFormattingEdits: false, documentRangeFormattingEdits: false })`。 |
| **`html.worker`** (`htmlDefaults`)                                 | HTML 标签/属性补全、折叠                                                  | Prettier 接管 HTML 格式化时动态关闭 `documentFormattingEdits` / `documentRangeFormattingEdits`。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **`json.worker`** (`jsonDefaults`)                                 | JSON/JSONC 语法校验与折叠                                                 | 强制锁定 `enableSchemaRequest: false`（严禁外网请求 `schemastore.org`）；`schema-catalog` 使用本地内置 Schema 对象按 `fileMatch: ['atelier://*/**/package.json', ...]` 注入；Prettier/Biome 接管格式化时动态关闭内置格式化。                                                                                                                                                                                                                                                                                                                                                                                           |
| **`ts.worker`** (`typescriptDefaults`)                             | 已在 `monaco-setup.ts` 永久关闭语义服务（仅保留 Monarch 词法高亮）        | 全量语义、补全、自动导入、重命名与代码动作统一由后端 TS LSP（外部 TS LS / 内置 TS7 `--lsp`）提供。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### 6.2 `Format on Save` 与 `409 FILE_CONFLICT` 乐观锁协同

`CodeViewerSurface` 保存文件依赖 `expectedMtimeMs` 乐观锁。为防止保存格式化引发二次写盘 `409` 自冲突或破坏 Monaco 撤销栈，保存管线严格按以下单次原子顺序执行：

1. 用户在 `CodeEditorMonaco` 按下 `Cmd/Ctrl+S`（或点击保存按钮）：
2. 若当前语言存在已启用默认 `formatter` 且开启了 `formatOnSave`：
   - 先调用 `flushSyncNow()`，再向 `/api/projects/:projectId/lsp/format` 请求 `TextEdit[]`（设 **`800ms` 硬超时**，超时记录轻量警告但不阻塞保存）；
   - 若返回非空 `TextEdit[]` 且编辑器在此期间未被用户继续敲键修改（`model.getVersionId()` 一致），通过 `editor.executeEdits('atelier.formatOnSave', edits)` 原地应用（完整保留光标位置与 `Cmd+Z` 撤销栈）。
3. 读取 `editor.getValue()` 调用 `onSave(finalValue)`，仅发起**一次** `PUT /api/projects/:projectId/files/content` 写盘与**一次** `lsp.notifySaved`。

### 6.3 跨文件 `Rename Symbol`（`F2`）与已打开多标签协同

M3 接入 `textDocument/rename` 返回结构化 `LspWorkspaceEdit`（按工作区相对路径分组的 `TextEdit[]`）：

- 对 `CodeExplorer` 当前已打开的 Tab（含脏草稿 Tab）：通过前端编辑器模型内存应用 `TextEdit[]` 并标记脏态（或按用户确认统一保存）；
- 对未打开的磁盘文件：通过服务端受控批处理接口校验路径护栏后原子写盘，杜绝磁盘直接改写导致已打开 Tab 后续保存报 `409 FILE_CONFLICT`。

---

## 7. 核心底座四：左侧 Activity Bar `Extensions` 面板与安全分级

### 7.1 `ExtensionsSidebar` 交互规范（`examples/plugins/code-explorer-ide`）

- **槽位注册**：在 `atelier-plugin.json` 与 `src/client/index.tsx` 的 `ide-sidebar` 注册 `id: 'editor-extensions'`、`icon: 'blocks'`（同步在宿主 `PluginIconName` 注册 `Blocks` 图标）、`order: 30`、`keepAlive: true`、`projectScoped: true`。
- **界面分区（遵循 `DESIGN.md` Operate 紧凑密度，全量中英双语 i18n）**：
  1. **顶部搜索与筛选栏**：使用 `sdk.ui.components.Input` 搜索扩展名/语言标签，紧凑分段胶囊筛选 `全部` / `已启用` / `推荐`（M2 启用项目特征推荐角标）。
  2. **扩展卡片列表**：展示名称、分类标签（`Feature` / `LSP` / `Formatter` / `Schema` / `Snippets`）、版本与来源徽标（`内置` / `工作区 vX.Y` / `托管 vX.Y`）、实时运行状态圆点（`ready` / `starting` / `unavailable` / `broken`）以及 `sdk.ui.components.Switch` 快捷开关。
  3. **详情与作用域配置抽屉/展开区**：
     - 作用域切换：`全局启用` vs `仅当前项目启用 / 停用 / 跟随全局`（不使用原生 `<select>`）；
     - 运维动作：LSP `重启服务`、托管包 `安装 / 卸载`（行内非阻塞确认条，严禁 `window.confirm`）；
     - 参数表单（M2）：依据 `manifest.settingsSchema` 自动渲染布尔开关、数字输入与枚举选项。

### 7.2 外部插件开放安全分级（M4 `contributes.editorExtensions`）

严格对齐 Phase 3 插件信任模型（`shared/plugins/types.ts`）：

- **Tier 1 `sandboxed` 外部插件**：仅允许声明纯静态 JSON 的 `snippet-pack` 与离线 `schema-catalog`（经服务端 Zod 严格校验大小与结构，零脚本执行、零外网 URL）。
- **Tier 2 `trusted-host` 受信插件**：经用户授权后可额外注册前端 `monaco-feature`；`lsp-server` 与 `formatter` 子进程执行能力在首版仅对宿主内置白名单 Catalog 开放，防止任意二进制命令提权。

---

## 8. 分阶段里程碑与 M1 实施清单

### 8.1 M1–M4 里程碑总览

| 阶段                                         | 核心交付范围                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 验收里程碑                                                                                                                                                |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M1**<br>智能补全闭环 + 扩展骨架            | • `LspManager` 多适配器路由 + 服务端按 `serverId` 分桶合并 `diagnostics`<br>• `monaco-lsp-bridge` `flushSyncNow()` + `completion` / `completionItem/resolve`（含 `additionalTextEdits` 自动导入）+ `signatureHelp`<br>• `shared/editor-extensions` 契约、`$ATELIER_DATA_DIR/editor-extensions` 双层配置读写、`sdk.workbench.editorExtensions` 桥接 + `editor-extensions.updated` SSE<br>• `MonacoExtensionHost` + 首批内置前端扩展：**Emmet**、**JSX Auto-Close Tag**、**React/TS Snippets**、非 TS 字符串 **Path IntelliSense**<br>• 左侧 `Extensions` 侧栏 v1（搜索、全部/已启用筛选、全局/项目作用域开关、LSP 状态点与重启按钮） | `.tsx` 具备完整组件/Props 补全与自动导入、函数签名提示、Emmet 与标签自动闭合；可在左侧栏实时按全局/项目开关任一扩展并即时生效。                           |
| **M2**<br>零 `npm` 托管安装 + Tailwind v3/v4 | • 白名单 Registry Tarball 直装器（内置 Node `fetch` + `zlib` + SHA-512 + 镜像自动回退 + `.lock` 文件锁 + 工作区 `node_modules` JS 入口安全复用）<br>• `@tailwindcss/language-server` 适配器（兼容 v3/v4、前端独立触发符 Provider + 词法预过滤、`monaco.css` `CSSDataV1` 指令注入、`DocumentColorProvider` 色块预览）<br>• `Extensions` 侧栏升级「当前项目推荐」自动扫描、一键安装/卸载进度与 `settingsSchema` 动态表单                                                                                                                                                                                                              | 在无系统 `npm` 的隔离环境中一键安装 Tailwind LSP，`.tsx` `className` 与 `.css` `@apply`/`@theme` 补全、悬停 CSS 预览与色块正常，且无未知 `@` 规则假告警。 |
| **M3**<br>受控格式化 + Quick Fix & Rename    | • `formatter` 管线（Prettier / Biome）+ `MonacoModeCoordinator` 动态让权内置格式化器<br>• `Format Document` 与保存前单次写盘 `Format on Save`（800ms 超时保护，零 409 自冲突）<br>• ESLint / Biome LSP 接入、`codeAction`（`Quick Fix` `Cmd+.`）与跨文件 `rename`（`F2` 兼顾已打开 Tab 内存草稿与未打开文件原子写盘）                                                                                                                                                                                                                                                                                                               | 保存自动按项目 Prettier/Biome 格式化且 Undo 栈完整；ESLint 波浪线一键 Quick Fix；跨文件 F2 重命名不触发脏标签冲突。                                       |
| **M4**<br>增强装饰与生态开放                 | • Inline Git Blame（行尾克制弱提示）、TODO/FIXME Highlight（严格走 `--ui-*` 语义色）、离线内置 `schema-catalog`（`package.json` / `tsconfig.json` / `atelier-plugin.json`）<br>• 开放外部插件分级 `contributes.editorExtensions`                                                                                                                                                                                                                                                                                                                                                                                                    | JSON 配置文件具备离线字段补全与校验；第三方插件可安全贡献代码片段包与 Schema。                                                                            |

---

### 8.2 M1 具体实施文件清单与行数预算

> **防超限核查**：完全不触碰 `frontend/src/app/workspace/workspace.tsx`（880 行红线）与 `server/infra/agent/agent.ts`（850 行红线）；`server/app.ts`（355/360 行）仅将第 71 行 `createLspRuntime(store)` 扩为传入 `options.data`（0 新增行），所有单文件严格控制在 `< 380` 行（低于 `SOFT_LINE_LIMIT = 400`）。

1. **共享契约层（`shared/`，零 Node/React 依赖）**
   - 新增 `shared/editor-extensions/types.ts`、`shared/editor-extensions/catalog.ts`、`shared/editor-extensions/index.ts`：定义 5 类扩展契约、首批内置 Catalog（TypeScript/Python/Go/Rust LSP 开关项 + Emmet / JSX Auto-Close / Path IntelliSense / React-TS Snippets）与 Zod Schema。
   - 修改 `shared/lsp/types.ts`：新增 `LspTextEdit`、`LspCompletionItem`（含 `serverId`、`additionalTextEdits`、`insertTextFormat`、`resolveData`）、`LspCompletionList`、`LspSignatureHelp` 与路径条目 Schema；`LspDiagnostic` 增加可选 `serverId`。
   - 修改 `shared/plugins/types.ts` & `shared/plugins/host-sdk-contract.ts`：`pluginIconNames` 增补 `'blocks'`；`AtelierHostWorkbenchApi` 增补 `editorExtensions` 接口（M1 面板双语词条完整收口于插件 `src/client/i18n.ts`，未改动 `shared/i18n/catalogs/`）。
2. **服务端层（`server/`）**
   - 新增 `server/modules/editor-extensions/`（`settings-store.ts`、`recommender.ts`、`service.ts`、`index.ts`）：基于 `$ATELIER_DATA_DIR/editor-extensions/` 与 `normalizePluginDataProjectSegment` 实现按文件队列串行化的全局+项目双层原子配置存储、项目特征推荐探测与状态快照组装。
   - 新增 `server/modules/lsp/aggregation.ts` & `server/modules/lsp/completion.ts`，修改 `server/modules/lsp/jsonrpc-client.ts`：补齐 `textDocument/completion`、`completionItem/resolve`、`textDocument/signatureHelp`、软/硬补全超时聚合、按 `(path, serverId)` 分桶诊断，并分离 LSP 协议 `version` 与 `lastClientVersion` 防止保存后误丢客户端编辑。
   - 修改 `server/modules/lsp/manager.ts`：升级为 `findAdaptersForPath()` 多适配器并行路由、按 `serverEpochs` 防重启期间 `spawning` 竞态、全局/项目级开关同步及并行 `getSignatureHelp`。
   - 修改 `server/runtime/lsp-runtime.ts`、`server/http/runtime-routes.ts` & `server/http/lsp/routes.ts`（及新增 `server/http/editor-extensions/routes.ts`）：暴露 `/api/projects/:projectId/lsp/{completion,completion-resolve,signature-help,path-entries}` 与 `/api/editor-extensions/*` 路由，广播 `editor-extensions.updated` 瞬态 SSE。
3. **宿主前端层（`frontend/src/`）**
   - 新增 `frontend/src/api/editor-extensions.ts` & 扩展 `frontend/src/api/lsp.ts`：强类型 Zod 校验 HTTP 客户端（内部相对导入 `./client`，合规通过 `check:query`；M1 由 `store.ts` 与 `sdk.workbench.editorExtensions` 直接消费，无需冗余 `use-query/editor-extensions/` 包装）。
   - 新增 `frontend/src/app/editor-extensions/`（`events-bus.ts`、`store.ts`、`monaco-extension-host.ts`）与内置特性目录 `frontend/src/components/code/extensions/`（`types.ts`、`emmet.ts`、`jsx-auto-close.ts`、`path-intellisense.ts`、`react-snippets.ts`）。其中 `builtin.emmet` 采用零外部依赖内置 `CompletionItemProvider` 实现（支持 HTML/JSX/TSX `className` 与 CSS 缩写展开，无 `Tab` 键冲突且可干净 `dispose()`，未引入 `emmet-monaco-es`）。
   - 新增 `frontend/src/app/plugins/host-sdk/editor-extensions-bridge.ts` 并接入 `trusted-loader.ts` 与 `icons.ts`（注册 `Blocks` 图标）。
   - 新增 `frontend/src/components/code/monaco-lsp-completion-mappers.ts`，修改 `monaco-lsp-bridge.ts` & `code-editor-monaco.tsx`：实现 `flushSyncNow()`（含失败状态回滚）、注册 `CompletionItemProvider` 与 `SignatureHelpProvider`、放宽 `atelier-lsp:*` marker owner 过滤并接入 `MonacoExtensionHost`。
4. **Code Explorer IDE 插件层（`examples/plugins/code-explorer-ide/`）**
   - 修改 `atelier-plugin.json`、`src/client/i18n.ts`、`src/client/index.tsx`、`src/client/styles.css`：在 `ide-sidebar` 注册 `editor-extensions`（`order: 30`、`icon: 'blocks'`）。
   - 新增 `src/client/ExtensionsSidebar.tsx`（及 `--ce-*` / `--ui-*` 语义令牌样式）：实现搜索、全部/已启用/推荐筛选、全局/项目三态作用域切换、LSP 状态指示与一键重启。

### 8.3 M1 验收方案

1. **自动化门禁与单测**：
   - `npm run format:check`
   - `npm run check`（验证架构边界、循环依赖、`check:query`、严格类型、双语词条与 UI 颜色令牌）
   - `npm run check:plugins`（重新构建并校验 `code-explorer-ide`）
   - `npm run check:headers -- --base c39fc4a9`
   - 新增后端单测 `tests/lsp-multi-aggregation-and-completion.test.ts` 与 `tests/editor-extensions-settings.test.ts`（临时 `$ATELIER_DATA_DIR`，覆盖双 mock stdio LSP 诊断分桶不互清、慢 LSP 350ms 软超时熔断、全局/项目双层开关覆盖与停用即时断连）
   - 新增前端单测 `frontend/src/components/code/monaco-extensions.test.ts`（覆盖 `flushSyncNow` 先同步后补全时序、Emmet/JSX 自动闭合开关即时挂载与 `dispose` 释放）。
2. **真实桌面隔离验收**：
   - 使用独立临时 `$ATELIER_DATA_DIR` 与独立 Electron `userData` 启动桌面端；
   - 在 `Code Explorer IDE` 打开含 `.tsx` 与 `.css` 的测试项目：验证输入组件名触发补全并自动插入 `import`、函数调用弹出参数签名、JSX 输入 `<div` + `>` 自动补齐 `</div>`、Emmet `div.card>span` 展开；
   - 在左侧 `Extensions` 面板分别测试全局停用与仅当前项目停用 Emmet / TypeScript LSP，确认编辑器能力在当前窗口毫秒级停用与恢复，并在中英文与明暗主题切换下核对无硬编码文案与颜色。


---

## 9. 架构演进（M5–M7）：声明式多语言 LSP/DAP 底座（A）与分层扩展口（C）

截至 `feat/editor-extensions-m1`（`8fafebd7`），M1–M4 与 11 个主流社区 LSP 均已落地并通过独立代码复审。为避免后续扩展到 20+ 语言与接入 DAP 调试协议时陷入“每增一门语言改 6 个文件”的维护瓶颈，v3.0 将底座升级为 **「A（声明式 Tool Registry + 通用运行时）+ C（安全分层插件扩展口）」** 统一架构，严格遵循 **Mature-Solution-First**（复用社区成熟元数据与库，绝不重造大而全包管理器，亦不引入 `.vsix` Extension Host）。

### 9.1 成熟方案复用矩阵

| 能力域 | 复用的社区成熟方案 / 仓库已有依赖 | 工程价值 |
| :--- | :--- | :--- |
| **多语言工具索引** | 开源 **`mason-org/mason-registry`** 每日构建产物（`registry.json.zip`） | 免费复用 400+ LSP / DAP / Formatter / Linter 的包名、语言映射与平台下载信息，零人工维护清单 |
| **归档解压与校验** | 仓库已有 **`yauzl@3.4.0`**（ZIP）+ 现有 `tarball-installer.ts`（USTAR/PAX/LongLink + SHA 校验 + 路径穿越/软链拦截） | 零手写 ZIP 解析器，统一安全护栏与原子目录切换 |
| **前端词法高亮（层 1）** | **`shiki` + `@shikijs/monaco`**（按打开文件懒加载 200+ TextMate 语法） | 补齐 Monaco 内置 Monarch 未覆盖的小众语言（Zig / Vue / Svelte / Prisma / Nix / TOML）高亮，与层 2 后端 LSP 语义分工清晰 |
| **LSP / DAP 协议层** | 仓库已有 `vscode-jsonrpc@10.0.2` / `vscode-languageserver-protocol@3.18.7`，M7 引入官方 **`@vscode/debugprotocol`** | 严格遵循标准 JSON-RPC 协议，一套客户端覆盖全语言 |
| **DAP 启动配置** | 官方 **`jsonc-parser`** 读写标准 **`.vscode/launch.json`** | 零私有配置发明，直接兼容 VS Code 项目生态 |

### 9.2 声明式契约扩展与「主干 + 具名 Hook」

1. **统一扩展分类（`shared/editor-extensions/types.ts`）**：
   - 在 `editorExtensionKinds` 中预留 `'dap-adapter'`，并在 `contributions.ts` 的 Tier 1 (`sandboxed`) 新增 `'hover-docs'`。
   - 为 `EditorExtensionManifest` 新增可选声明式字段 `launchSpec`（`rootMarkers`、`excludeMarkers`、`args`、`initializationOptions`、`defaultSettings`、`workspacePackageName`、`probeStrategy`）与 `fileExtensions`，使 `shared/lsp/languages.ts` 与前端语言映射可由单一数据源派生。
2. **通用 `GenericStdioLspAdapter` + 具名特例 Hook（覆盖 85% 零代码 + 15% 隔离特例）**：
   - `server/modules/lsp/generic-adapter.ts` 实现唯一通用适配器，承担 85% 标准语言的 `NearestRoot`、工作区安全解析（`resolveWorkspaceNodePackage`）、托管包解析、系统 `PATH`/`.venv` 回退与默认配置注入。
   - `server/modules/lsp/hooks/` 维护极小具名 Hook 表，仅开放 3 个正交钩子隔离 15% 复杂语言特例，不污染通用引擎：
     - `resolveRootOverride`：Go `go.work` 优先于内层 `go.mod`；
     - `prepareSpawn`：Java 按项目根哈希隔离 `-data <dataDir>/lsp-cache/jdtls/<hash>`、Rust 无 `Cargo.toml` 注入 `detachedFiles`、TypeScript 切换 `tsserver`/`ts7-native`；
     - `enrichInitOptions`：Vue Volar Hybrid Mode 向 `typescript-language-server` 注入 `@vue/typescript-plugin`。

### 9.3 四大边界情况的统一工程治理

1. **边界一：非自包含与多运行时工具安装 → 四级安装/探测通道**
   - **L1 零依赖托管直装（首选）**：自包含 npm 包走现有 `tarball-installer.ts`；原生预编译二进制（`ruff`、`clangd`、`rust-analyzer`、`zls`、`codelldb` 等）走新增轻量 `release-installer.ts`（GitHub Release `.tar.gz`/`.zip` + `yauzl` + SHA-256 校验 + 原子切换）。
   - **L2 本机工具链隔离安装（不污染全局）**：对带 10+ 依赖的 npm 包（`vscode-langservers-extracted`、`yaml-language-server`、`@vue/language-server`）或 Go/Python 包（`gopls`、`delve`、`debugpy`），当检测到本机存在 `npm` / `go` / `uv` / `python` 时，安装至隔离目录 `$ATELIER_DATA_DIR/editor-extensions/packages/<id>/`（`npm --prefix` / `GOBIN` / 独立 `venv`），写入统一 `install-receipt.json`。
   - **L3 工作区本地优先**：`resolveWorkspaceNodePackage`（严禁直接 `spawn node_modules/.bin/*`）与项目 `.venv` 始终优先。
   - **L4 优雅降级**：缺少重型前置依赖（如 JDK 17+ / Go）时不阻塞编辑，在扩展卡片展示缺失提示与按 OS 区分的一键复制安装命令，装完点击“重新检测”即热启。
2. **边界二：15% 复杂语言协议特例** → 统一收口于 §9.2 具名 Hook 表。
3. **边界三：前端高亮缺失与内置 Worker 容错**
   - **层 1（词法高亮）**：Monaco 内置语言 + `@shikijs/monaco` 懒加载补齐小众语言高亮；
   - **层 2（语义智能）**：`MonacoModeCoordinator` 已按后端 `lsp.html`/`lsp.css`/`lsp.json` 启用状态动态让权内置 `diagnostics`、`completionItems`、`hovers`、`documentSymbols`；后端禁用、未安装或进入 `broken` 冷却态时自动无缝回退 Monaco 内置 Worker。
4. **边界四：DAP 构建与启动配置**
   - 读写标准 **`.vscode/launch.json`**（`jsonc-parser`），项目缺失时按特征文件（`package.json` / `pyproject.toml` / `go.mod` / `Cargo.toml`）一键生成最小标准模板；
   - `preLaunchTask`（如 `cargo build`、`cmake --build`）复用宿主受控终端/任务通道，编译就绪后再拉起调试器；
   - 基于 `@vscode/debugprotocol` 实现通用 `DapSessionManager`，统一支持 `stdio` 与本机回环随机端口 `TCP` 双传输。

### 9.4 路线 C 安全分层扩展（含 Tier 1 `hover-docs`）

- **Tier 1 `sandboxed` 新增 `hover-docs` 贡献点**（`shared/editor-extensions/contributions.ts`）：
  - 纯静态 JSON，零脚本执行风险：声明 `languages`、`matchDeps`（如 `['react']`）与符号映射表 `{ summary, details, example, docUrl }`；
  - 安全校验：条数与总字节数封顶，`docUrl` 严格校验 `https://` 协议（拦截 `javascript:`、`data:`、`file:` 与内网地址）；
  - 前端新增 `contributedHoverDocsExtension`，在 Monaco Hover 时将中文精解、避坑示例与精准官方文档链接（如 `react.dev`）追加到悬停卡片，内置一份 React 18/19 官方文档增强示例包。
- **Tier 2 `trusted-host`**：沿用现有受审信任门禁，允许受信任插件注册自定义 `monaco-feature`（自定义 Hover / CodeAction / CodeLens / 专属可视化面板）与经用户显式确认的私有工具链。

### 9.5 M5–M7 演进里程碑（严格 TDD 推进）

| 阶段 | 核心交付范围 | 验收标准 |
| :--- | :--- | :--- |
| **M5**<br>声明式 LSP 底座 + 懒加载高亮 | • `EditorExtensionManifest.launchSpec` Schema 与 `dap-adapter` 分类预留<br>• `server/modules/lsp/generic-adapter.ts` + `hooks/`（收敛现有 11 个适配器为声明式配置 + 3 个具名 Hook）<br>• 前端按需接入 `@shikijs/monaco` 补齐小众语言词法高亮 | 新增一门标准语言（如 Zig / TOML）仅需加 1 条 JSON 配置即可完成根目录探测、LSP 启动与前端高亮；现有 71+ LSP 后端与 28+ Monaco 前端测试全绿。 |
| **M6**<br>`mason-registry` + 多源安装 + Tier 1 `hover-docs` | • `release-installer.ts`（GitHub Release `.tar.gz`/`.zip` + `yauzl` + SHA-256 + 路径防穿越）与 L2 隔离安装通道<br>• `scripts/sync-mason-registry.mts` 消费 `mason-registry` 索引并按项目特征动态推荐<br>• Tier 1 `hover-docs` 契约与 `contributedHoverDocsExtension`（附 React 18/19 官方文档增强示例包） | 打开新语言项目自动推荐并一键隔离安装原生 LSP（如 `ruff`/`zls`）；在 `.tsx` 悬停 `useEffect` 等 React API 时展示中文精解与 `react.dev` 官方文档直达链接。 |
| **M7**<br>通用 DAP 调试运行时 | • 基于 `@vscode/debugprotocol` 的通用 `DapSessionManager`（`stdio` + 本地回环 `TCP`）<br>• `.vscode/launch.json`（`jsonc-parser`）读取与模板生成 + `preLaunchTask` 联动<br>• Monaco 断点 Gutter、变量树、调用栈与调试控制条（复用 M6 安装器拉取 `debugpy`/`delve`/`codelldb`/`js-debug-adapter`） | 在 Python / Go / Rust / TS 项目中通过标准 `launch.json` 设置断点、单步调试并查看调用栈与变量，零手写单语言调试器。 |
