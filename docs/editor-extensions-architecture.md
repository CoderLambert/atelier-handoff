# Code Explorer IDE 与宿主编辑器扩展体系架构设计（定稿版）

- **版本**：v3.1（M1–M4 已落地对齐 + M5–M6 纯多语言 LSP 声明式底座与安全直装可实施 Spec + 远期 DAP/`hover-docs` 预留红线）
- **实施状态**：M1–M4、TypeScript 完整 Quick Fix/Refactor（`executeCommand`/`applyEdit`/`CreateFile`）及 11 个社区 LSP 已落地于 `feat/editor-extensions-m1`（@ `8fafebd7`）；当前聚焦推进 **M5–M6 纯多语言 LSP 底座收敛与精品工具直装**（DAP 调试与 Tier 1 `hover-docs` 已剥离归档至第 11 节远期预留红线）
- **关联 ADR**：
  - `docs/decisions/2026-12-21-editor-extensions-architecture.md`（M1–M4 基线）
  - `docs/decisions/2026-12-22-declarative-lsp-dap-registry-and-hover-docs.md`（v3.1 M5–M6 收敛决策与远期红线）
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

## 9. 架构演进（M5–M6）：纯多语言 LSP 声明式底座与安全直装规范

截至 `feat/editor-extensions-m1`（`8fafebd7`），M1–M4 与 11 个社区 LSP 已落地。按“**先聚焦把纯多语言 LSP 底座做扎实、砍掉过度设计**”的原则，v3.1 将演进主线收敛为 **M5（LSP 底座收敛、存量缺陷清零与受控 Shiki 高亮）** 与 **M6（编译期精品工具锁文件与流式安全直装器）**，并将 DAP 调试与 Tier 1 `hover-docs` 剥离至第 11 节作为远期预留红线。

### 9.1 契约单源化与前后端关注点物理分离

为彻底消除“每新增一门语言同步改 6 个文件”的线性成本，同时**不撑爆前端首屏分包预算**（`frontend/vite.config.ts` 硬门禁：`index <= 480 kB`、`workspace <= 300 kB`），元数据严格拆为跨端轻量契约与服务端专属锁文件两层：

1. **跨端轻量声明契约（`shared/editor-extensions/types.ts`）**：
   ```ts
   export interface LspLaunchSpec {
     /** 可执行文件名（如 'zls', 'taplo', 'yaml-language-server'） */
     readonly binary: string;
     /** 默认 stdio 启动参数（如 ['--stdio'], ['server'], ['lsp']） */
     readonly args: readonly string[];
     /** 向上探测工作区根的标志文件（按优先级排序） */
     readonly rootMarkers: readonly string[];
     /** 命中即排除当前适配器的互斥标志（如 TS 排除 deno.json） */
     readonly excludeMarkers?: readonly string[];
     /** 工作区本地优先解析的 npm 包描述（强制走 resolveWorkspaceNodePackage） */
     readonly workspacePackage?: {
       readonly packageName: string;
       readonly binName: string;
       readonly defaultEntryRelativePath?: string;
     };
     /** 工具链目录探测策略 */
     readonly probeStrategy?: 'node' | 'python' | 'go' | 'rust' | 'jvm' | 'c-cpp' | 'system';
     /** initialize 握手超时（默认 15_000ms；jdtls/rust-analyzer/kotlin 等重型服务可设 45_000-60_000ms） */
     readonly initializeTimeoutMs?: number;
     /** 静态 initializationOptions */
     readonly initializationOptions?: Readonly<Record<string, unknown>>;
     /** 默认 workspace/configuration 配置树（与用户 effectiveSettings 深度合并） */
     readonly defaultSettings?: Readonly<Record<string, unknown>>;
     /** 绑定 server/modules/lsp/hooks/ 中的具名特例 Hook ID */
     readonly hookId?: 'typescript' | 'go' | 'rust' | 'java' | 'vue' | 'json-yaml';
     /** 启用且已安装该扩展时，动态附加给宿主其他 LSP 的后缀映射（如 Volar 就绪时才让 TS LSP 协同接纳 .vue，未安装时不注入以防语法误报） */
     readonly hostExtensions?: Readonly<Record<string, readonly string[]>>;
   }
   ```
   **单向无环拓扑（防 `shared/` 循环依赖）**：`scripts/checks/import-boundaries.mts` 对 `shared/` 强制零环。因此**严格保持 `shared/lsp` 为最底层（禁止导入 `shared/editor-extensions`），由 `shared/editor-extensions` 单向导入 `shared/lsp`**：
   - 新增纯声明表 `shared/lsp/language-descriptors.ts`（定义各语言的 `lspLanguageId`、`monacoLanguageId`、`extensions`、**无后缀精确文件名 `filenames?: readonly string[]`** 如 `['Dockerfile', 'Containerfile', 'Makefile', 'CMakeLists.txt']`、`triggerCharacters`、`formattable` 以及小众语言的轻量 `comments` / `brackets` 配置；`LspManager.findAdaptersForPath` 同步支持 `extname` + `basename` 双匹配）；
   - `shared/lsp/languages.ts`、`frontend/src/components/code/monaco-lsp-bridge.ts`（消除原有的 `LSP_LANGUAGE_TO_MONACO`、`MONACO_FORMATTABLE_LANGUAGES`、`DEFAULT_TRIGGER_CHARACTERS_BY_LANGUAGE` 三处硬编码表）、`monaco-mode-coordinator.ts`（消除 `inferExtensionLanguageFromPath` 硬编码后缀链）与 `CodeViewerSurface.tsx` 统一从 `@shared/lsp` 单源派生；并在同一提交中将 `shared/lsp/language-descriptors.ts` 与 `curated-tools-lock.ts` 补入 `scripts/checks/import-boundaries.mts` 的 `DECLARATIVE_LINE_LIMIT_EXEMPTIONS`。
2. **服务端专属编译期 TypeScript 锁模块（`server/modules/editor-extensions/curated-tools-lock.ts`）**：
   - **为什么必须是 `.ts` 而非 `.json`，且严禁放入 `shared/`**：
     1. `scripts/linux/package.mts`（L710–L728）在构建发行运行时仅编译 `server/**/*.ts` 与 `shared/**/*.ts`（`bundle: false`），**不拷贝 `server/` 下的 `.json` 文件**；写成 `curated-tools-lock.ts`（`export const CURATED_TOOLS_LOCK = { ... } as const satisfies CuratedToolsLock`）既能被 esbuild 原生编译进发行包、获得编译期类型校验，又完全不进入前端 Vite Bundle（**0 字节膨胀**）；
     2. 若该纯声明锁模块超过 400 行，同步在 `scripts/checks/import-boundaries.mts` 的 `DECLARATIVE_LINE_LIMIT_EXEMPTIONS` 中登记精确路径正则；
     3. **绝对禁止在 `server/` 或 `shared/` 导入 `shiki`**：使 `shiki` 仅经前端 Vite 打包为纯 `.js` 分片（兼容 `package.mts` L760 对 `dist/client` 不含 `.wasm` 的后缀白名单，且无需加入服务端 `runtimeRoots`）。
   - **编译期策展（20–30 个精品工具，放弃运行时拉取 400+ `mason-registry`）**：由维护期脚本 `scripts/sync-curated-tools.mts` 对齐 `mason-registry` 版本号与 `nvim-lspconfig` 启动参数，过滤掉 `.tar.xz` 与 `.vsix` 条目，在脚本侧实测下载 `linux-x64/arm64`、`darwin-x64/arm64`、`win32-x64/arm64` 产物计算 **SHA-256** 后生成 `curated-tools-lock.ts`。客户端运行时 **100% 离线可推荐、100% 强哈希校验、双语词条完整通过 `check:i18n`**。

### 9.2 `GenericStdioLspAdapter` 与 4 个正交具名 Hook

`server/modules/lsp/generic-adapter.ts` 实现唯一通用适配器工厂 `createGenericLspAdapter(manifest, context)`，统一封装：`NearestRoot` 发现、`L3 workspace → L1/L2 managed → system toolchain PATH` 探测链、`defaultSettings` 与用户 `effectiveSettings` 深度合并。

针对 15% 复杂语言特例，在 `server/modules/lsp/hooks/` 仅开放 **4 个正交具名钩子**，杜绝特例污染通用主干：

| Hook 名称                 | 触发时机                     | 典型承载场景                                                                                                                                                                                                                                                                                                 |
| :------------------------ | :--------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`resolveRootOverride`** | 计算 `nearestRoot` 时        | Go 双遍向上扫描：`go.work` 工作区根优先于子模块内层 `go.mod`                                                                                                                                                                                                                                                 |
| **`prepareSpawn`**        | 生成 `LspServerSpawnSpec` 前 | • Java `jdtls` 注入 `-data <dataDir>/lsp-cache/jdtls/<sha256_16>`<br>• Rust 无 `Cargo.toml` 单文件模式注入 `detachedFiles`<br>• TypeScript 按用户设置切换外部 `tsserver`/`vtsls`（强制经 `resolveWorkspaceNodePackage`，彻底移除旧 `.bin` 直接 `spawn`）与内置 `ts7-native`                                  |
| **`enrichInitOptions`**   | 发送 `initialize` 请求前     | 动态解析并注入工作区/托管 `tsserver.js` 路径；**M6 Vue 锁定 `@vue/language-server@2.2.x` 单进程模式**（注入 `vue: { hybridMode: false }` + `typescript: { tsdk }`，禁止在 M6 编写跨进程 `tsserver/request` 转发；注：`@vue/language-server` v3.0+ 已移除 `hybridMode: false`，未来升 v3 时再启用跨实例转发） |
| **`attachSessionBridge`** | JSON-RPC 连接建立后、握手前  | 响应非标客户端请求（如 `yaml`/`json` LS 的 `vscode/content` 离线 Schema 请求），并为远期跨实例协同/虚拟文档预留受控接入点                                                                                                                                                                                    |

### 9.3 项目外只读依赖与标准库 `Go to Definition` 安全闭环（`@external/` 虚拟路径协议）

核查现有跳转链路（`monaco-lsp-bridge.ts` `toMonacoLocations` → `Monaco.Uri` → `registerEditorOpener` → 外部插件 `CodeViewerSurface` `sdk.workbench.files.readContent` → `CodeEditorMonaco` `attachModelToBackendLsp`），若仅在 `LspLocation` 上附加额外 JSON 字段会在穿过 `Monaco.Uri` 时丢失，且外部插件无法直接调用宿主内部 `@/api/lsp`。为此采用统一的 **`@external/` 受控虚拟路径协议** 打通全链路：

1. **虚拟路径编码与统一 `Monaco.Uri.from` 契约（`shared/lsp/` & 前端桥接）**：
   - 当定义/引用目标位于 `projectRoot` 外部且命中服务端白名单时，`normalizeLocations` 将 `LspLocation.path` 编码为 **`@external/<normalizedPosixAbsPath>`**（Windows 盘符强制归一化为小写无编码形式，如 `@external/c:/go/src/fmt/print.go`，POSIX 如 `@external/usr/lib/go/src/fmt/print.go`），同时填充 `displayPath` 与 `readOnly: true`；
   - **彻底根除 `Monaco.Uri.parse` 特殊字符截断**：抽出单一辅助函数 `buildAtelierModelUri(monaco, projectId, filePath)`（强制使用 `monaco.Uri.from({ scheme: 'atelier', authority: encodeURIComponent(projectId), path: '/' + normalized })`），全面替换 `code-editor-monaco.tsx`（L85–91、L138、L165）与 `monaco-lsp-bridge.ts`（L525、L922）中的 `Uri.parse` 字符串拼接，防止路径含空格、`#`、`?`、`%` 时截断 `uri.path`。
2. **服务端前置窄拦截与会话级白名单守卫（`server/modules/lsp/external-locations.ts` & `server/http/lsp/routes.ts`）**：
   - `LspManager` 按活跃适配器动态登记当前项目允许只读访问的外部工具链根目录集合 `AllowedExternalReadRoots`（例如 Go `GOROOT`/`GOPATH/pkg/mod`/`GOMODCACHE`、Rust `~/.cargo/registry`/`~/.rustup/toolchains`、Python `venv`/`sys.prefix` `site-packages`、C/C++ `/usr/include`、`/Library/Developer/CommandLineTools/SDKs`）；
   - **强制安全过滤**：目标路径必须经 `realpath` 解析后命中 `AllowedExternalReadRoots`，**无条件拦截** `credentialNames`（`.ssh`、`.aws`、`.gnupg`、`.config`、`.npmrc`、`.netrc`、`.pypirc`、`.env*`、`*.pem`/`*.key`）以及宿主 `$ATELIER_DATA_DIR`；单文件体积上限 `1 MB` 且拒绝二进制文件；
   - **路由零侵入接线**：真实 `GET /api/projects/:projectId/file` 位于 `server/http/projects/routes.ts`，而 `server/http/runtime-routes.ts`（L204 vs L210）已将 `createLspRoutes` 挂载在 `deps.projectRoute` **之前**。因此在 `server/http/lsp/routes.ts` 新增前置窄拦截：**仅当 `method === 'GET'`、路径匹配 `/api/projects/:projectId/file` 且 `url.searchParams.get('path')?.startsWith('@external/')` 时**由 `lsp` 路由直接校验 `projectId`（**静默忽略 `sessionId` 参数**，固定按 `projectId` 校验该项目白名单——切勿因存在 `sessionId` 返回 400/403，以保证 worktree/sideChat 会话内调用 `readContent` 仍可正常跳转标准库且不越权）并返回 `{ path, text, mtimeMs: 0, readOnly: true }`；其余普通文件请求返回 `false` 原样透传给 `projectRoute`（`server/app.ts` 保持 0 行改动；保存路由对 `@external/` 一律返回 `403 PATH_DENIED`）。
3. **前端零 403 只读态与会话瞬态标签（不跨重启持久化）**：
   - `CodeViewerSurface` 收到 `res.data.readOnly === true` 自动锁定只读并拦截保存，并在面包屑与 Tab 标题上将 `@external/` 格式化为友好只读路径展示；
   - **全链路短路二次 LSP 请求**：`CodeEditorMonaco`（L112）对 `filePath.startsWith('@external/')` 跳过 `attachModelToBackendLsp`，且 `monaco-lsp-bridge.ts` 的 `resolveModelProjectAndPath` 对 `@external/` **直接返回 `null`**（M5 阶段外部只读文件仅提供浏览与词法高亮，不发起 Hover/Definition/Format 等二次后端请求，彻底杜绝 `403 PATH_DENIED` 噪音）；
   - **瞬态标签防重启死锁**：在 `examples/plugins/code-explorer-ide/src/client/editor-tabs-store.ts` 的 `serializeEditorTabs` 与 `parsePersistedEditorTabs` 中过滤掉 `path.startsWith('@external/')`，避免应用重启后 LSP 尚未拉起、`AllowedExternalReadRoots` 为空时水合旧标签触发 `403`。

### 9.4 冷启动超时分级与动态配置热推（`didChangeConfiguration`）

1. **握手超时分级**：`createStdioLspClient` 读取 `spec.initializeTimeoutMs ?? 15_000` 控制 `initialize` 阶段超时（`jdtls`/`rust-analyzer`/`kotlin` 设为 `45_000–60_000ms`），避免首次构建索引被原 `10_000ms` 硬超时误杀打入 `broken` 冷却池；常规交互请求保持紧凑超时（补全 `350ms/1500ms`、悬停 `800ms`、定义/引用 `10_000ms`）。
2. **设置热更新闭环**：用户在 `ExtensionsSidebar` 修改扩展参数触发 `EditorExtensionService.updateSettings` 时，调用 `LspManager.syncServerSettings(projectId, serverId)`：重新深度合并 `manifest.launchSpec.defaultSettings` 与最新 `effectiveSettings`，更新活跃 client 内存中的 `currentSettings`，并立即发送 `workspace/didChangeConfiguration` 通知；当 Server 反向发起 `workspace/configuration` pull 请求时，按 `scopeUri` 返回最新合并配置。

### 9.5 前端层 1 小众语言词法高亮（受控 `shiki/core` + 纯 JS 引擎 + 原生主题零侵入）

1. **严禁 `@shikijs/monaco` 全局劫持**：不使用 `shikiToMonaco()`，绝不 monkey-patch `monaco.editor.setTheme`，绝不覆盖 Monaco 已内置高质量 Monarch 语法的语言（TS/JS/HTML/CSS/SCSS/LESS/JSON/Markdown/Python/Go/Rust/C/C++/Java/YAML/Shell）。
2. **小众语言同步注册 + 零 WASM 按需懒加载（`frontend/src/components/code/shiki-monaco/`）**：
   - **前置同步语言点注册（保障 `Ctrl+/` 注释、括号闭合与 LSP Provider 挂载）**：Monaco `0.58.0` 未内置 `zig`、`toml`、`prisma`、`nix`、`vue`、`svelte`、`astro` 的语言扩展点。在 `ensureMonacoConfigured()` 中依据 `shared/lsp/language-descriptors.ts` 同步调用轻量的 `monaco.languages.register({ id, extensions, filenames })` 与 `monaco.languages.setLanguageConfiguration(id, { comments, brackets, autoClosingPairs })`，确保模型在创建瞬间即拥有正确 `languageId`（不掉回 `'plaintext'`）且行注释/括号配对立即可用；
   - **按需动态加载分词引擎**：使用 `shiki/core` + `createJavaScriptRegexEngine()`（`shiki/engine/javascript`，基于原生 V8 `RegExp`，**0 KB WASM**，彻底规避 Electron CSP `'wasm-unsafe-eval'` 限制及 `scripts/linux/package.mts` L760 拒绝 `.wasm` 静态资源的打包红线）；仅当打开的文件 `languageId` 命中 `SHIKI_FALLBACK_LANGUAGES` 时才首次动态 `import()` 核心与对应单语言语法包 `@shikijs/langs/<lang>`；打开常规语言时 **0 字节加载**。
3. **原生 Monaco `ITokensProvider` + 跨行 `IState` 封装 + 6 套主题无缝协同**：
   - 通过 `monaco.languages.setTokensProvider(langId, provider)` 执行行级状态分词，自定义 `ShikiMonacoState` 包装 `@shikijs/vscode-textmate` 不可变 `StateStack`（精确实现 `clone()` 与基于 `ruleStack.equals()` 的 `equals()`，杜绝多行注释/模板字符串跨行重绘闪烁，并为 `tokenizeLine` 传入 `50ms` `timeLimit` 防正则灾难回溯）；
   - **对齐 Monaco `vs` / `vs-dark` 既有基础 Token 表**：将 TextMate Scope 前缀精确归一化为 Monaco 内置 `vs`/`vs-dark` 已定义配色的基础 Token 类型（`comment`、`string`、`number`、`regexp`、`keyword`、`type.identifier`、`identifier`、`delimiter`、`tag`、`attribute.name`），并在 `monaco-theme-sync.ts` `buildMonacoThemeData(palette)` 中按需补齐缺失的语义色，使 6 套动态主题零 Shiki Theme JSON 即可完整着色；当异步 grammar 加载并完成 `setTokensProvider` 注册后，巡检 `monaco.editor.getModels()` 对已打开的同语言模型确认 `getLanguageId()` 绑定并触发即时重染色。
4. **主线程双层大文件熔断护栏（严禁将 `model` 降级为 `'plaintext'`）**：
   - **关键红线**：`monaco-lsp-bridge.ts` 的 `Hover`/`Definition`/`Completion`/`CodeAction` Provider 均按 `model.getLanguageId()` 匹配，因此大文件熔断时**绝不可把 `model` 语言改为 `'plaintext'`**（否则后端 LSP 语义功能会全部静默失效）！
   - 由于 Monaco `TokensProvider.tokenize(line, state)` 签名不含 `model` 参数，熔断分两层无损实施：(a) **加载触发层**：打开文件时若 `model.getLineCount() > 5_000` 或 `model.getValueLength() > 300_000`（300 KB）且该语言尚未加载 Shiki，直接跳过加载（Monaco 对已 `register` 但无 `TokensProvider` 的语言天然零开销纯色显示，且 100% 保留该语言全部 LSP 能力）；(b) **分词状态层**：在 `ShikiMonacoState` 中累计 `lineDepth`，当 `lineDepth >= 5_000` 或单行 `line.length > 1_000` 字符时立即 O(1) 短路返回单段默认 Token 并透传冻结状态，确保大文件绝不卡顿 UI。

### 9.6 三级安装与探测策略（砍掉 L2 `npm`）、SSRF 防护与流式解包

1. **收敛后的三级安装/探测通道**：
   - **L3 工作区本地优先（最高优先级）**：Node 语言服务严格走 `resolveWorkspaceNodePackage`（`package.json#bin` → `realpath` → `isPathInside` → `process.execPath`）；Python 优先探测工作区 `.venv`。
   - **L1 托管零污染直装（首选安装通道）**：
     - **纯 JS 语言服务（含多依赖包）**：彻底砍掉依赖本机 `npm` 的安装通道！单包或带配套包的 JS 服务（如 `typescript-language-server`、`pyright`、`@tailwindcss/language-server`、`vscode-langservers-extracted`、`yaml-language-server`）统一通过 `curated-tools-lock.ts` 锁定的 `companionPackages` 或预构建自包含 tarball 走 `tarball-installer.ts` 直装，并用桌面内置 `bin/node`（`process.execPath`）启动，确保无系统 `npm` 的纯净发行环境 100% 可用且零 `postinstall` 脚本执行。
     - **原生预编译二进制**：新增 `server/modules/editor-extensions/release-installer.ts`（覆盖 `ruff`、`clangd`、`rust-analyzer`、`zls`、`taplo`、`lua-language-server` 等），按锁文件 URL 与 SHA-256 流式下载解包。
   - **L2 极薄系统工具链隔离兜底（仅限 `uv` / `go`，外加 L4 优雅降级）**：
     - 仅对无官方跨平台单二进制发布的 Go/Python 工具，在 `ToolchainPathResolver`（兼容桌面图标启动时补齐 `~/.local/bin`、`~/.cargo/bin`、`~/go/bin`、`/opt/homebrew/bin`、`mise`/`volta`）探测到本机 `go` 或 `uv` 时，隔离安装至 `$ATELIER_DATA_DIR/editor-extensions/packages/<id>/`（`GOBIN` 注入 `GOTOOLCHAIN=auto` 与国内 `GOPROXY` 自动回退；`uv` 虚拟环境增加悬空软链健康自检）；
     - 缺失重型运行时（如 Java `jdtls` 缺 JDK 17+）时进入 L4 优雅降级：不阻塞编辑，扩展卡片展示缺失依赖与当前 OS 一键复制安装命令，装完点“重启/重新检测”热启。
2. **SSRF 逐跳、DNS 绑定防护与宿主系统代理协同（`server/modules/editor-extensions/network-guard.ts`）**：
   - 所有远程下载统一禁用自动重定向，采用手动逐跳循环（最多 5 跳）：每一跳收到 `301/302/303/307/308` 的 `Location` 头时，**必须先以 `new URL(location, currentUrl)` 解析归一化相对路径**，再重跑 `assertSafeExternalHttpsUrl`（强制 `https:`、禁内嵌凭据、禁回环/私网字面量与 `.local`/`.internal`），统一返回 Node `Readable` 流对接下游解包器（保留 `fetchImpl` 可选注入以兼容离线单测）；
   - **双通道严格边界与代理信任模型**：
     - **内置官方白名单源**（`registry.npmjs.org`、`registry.npmmirror.com`、`github.com`、`objects.githubusercontent.com`、`release-assets.githubusercontent.com`）：走 Node 24 原生 `fetch(..., { redirect: 'manual' })` + `Readable.fromWeb(res.body)` 以继承 `NODE_USE_ENV_PROXY=1` 系统代理；**若任一跳 `302` 重定向目标域名离开上述官方白名单，立即中止并拒绝请求**（严防白名单通道被重定向降级绕过 DNS-pinning）；
     - **用户自定义 `customRegistryUrl`**：(1) 无 `HTTPS_PROXY`/`HTTP_PROXY` 直连时，走原生 `node:https` + 自定义 `lookup`（兼容 Node 24 `options.all === true` 数组回调与显式 `servername` TLS SNI），拦截含 `198.18.0.0/15` 在内的全部私网/保留段并将已验 IP 直绑 Socket；(2) 当环境显式配置了企业/系统代理（`HTTPS_PROXY`）时，允许走代理 `fetch(..., { redirect: 'manual' })` 通道以保障企业内网可用性，同时维持全跳 HTTPS、字面量私网/内网后缀拦截与落盘前强 SHA-256/512 完整性校验（此时出口 DNS 解析信任边界显式归属用户所配代理服务器）。
3. **流式磁盘解包与 Windows 进程句柄先停后换（`release-installer.ts` & `service.ts`）**：
   - 采用流式边读取边累加 `crypto.createHash('sha256')` 与字节计数（压缩流上限 `250 MB`，解压总字节上限 `600 MB`，常驻堆内存 `< 16 MB`）；支持 `.tar.gz`（流式 USTAR/PAX/LongLink + `stripComponents`）、单文件 `.gz`、`.zip`（`yauzl@3.4.0` 流式落盘），拦截 `..` 与软硬链接，哈希校验通过后才赋予目标二进制 `0o755` 并原子切换目录；
   - **修复 `EditorExtensionService` 现有顺序反置缺陷（防 Windows `EBUSY`）**：现有 `server/modules/editor-extensions/service.ts` 在 `uninstall`（L407–415）与覆盖 `install`（L361–373）中均是“先动磁盘、后停进程”，在 Windows 下必报 `EBUSY`/`EPERM`。必须反转为：**触碰磁盘前先执行 `await lspBridge.disposeServer(null, manifest.lspServerId)` 等待进程彻底退出释放文件锁**，安装完成后再按需拉起；同时升级 `service.ts` `buildRuntimeItem`（L125–150），使其在无 `manifest.packageSpec` 时亦能根据 `curated-tools-lock.ts` 与 `readInstallReceipt` 正确识别 `entryKind: 'native-binary'` 的托管安装状态。

### 9.7 UI 交互规范与远期能力槽位视觉基准（防实现偏移参考）

为避免跨会话实施时前端交互与视觉偏离既有定稿方案，本节固化与交互原型 [`docs/assets/editor-extensions-ux-prototype.html`](assets/editor-extensions-ux-prototype.html) 对齐的界面结构与状态契约。**M5–M6 仅落地 LSP/高亮/格式化相关交互逻辑，Linter/DAP 仅遵循下方统一槽位命名与排版规范，不提前实现其后端运行时**：

1. **左侧扩展侧栏（`ExtensionsSidebar`）统一能力分组与卡片信息密度**：
   - **顶部筛选胶囊**：按 `全部` / `推荐` / `LSP` / `Linter` / `Formatter` / `DAP` / `编辑器` 统一枚举（M5–M6 仅渲染已有分类或将未启用远期分类隐藏/标注规划中，确保 M7+ 接入时无需重排顶栏结构），并展示「服务端离线策展清单 + SHA-256 锁定校验」状态说明；
   - **扩展卡片固定要素**：能力类型徽章（`LSP` / `Formatter` / `Linter` / `DAP`）、安装通道标签（`L3 工作区` / `L1 托管直装` / `L2 工具链` / `L4 需本地运行时`）、实时运行态圆点（`ready` / `starting` / `broken` / `idle` / `not-installed`）、主操作区（一键安装 + 流式进度 / 启用开关 / L4 复制当前 OS 安装命令 + `重新检测`）；
   - **Activity Bar 预留位**：左侧活动栏维持「资源管理器 → 编辑器扩展 → 运行与调试（M7 DAP 预留位）」的稳定顺序，不打断既有工作台导航肌肉记忆。
2. **编辑器标签栏与面包屑（`@external/` 只读标准库视觉反馈）**：
   - 外部只读标准库 Tab 必须带只读锁图标与简洁文件名，严禁出现未保存脏点；面包屑将 `@external/<absPath>` 格式化为 `外部标准库（只读） › <friendlyPath>`，并提示为会话级瞬态只读视图（不跨重启持久化）。
3. **非阻塞上下文提示条（Contextual Banner，按需出现、可手动关闭、零模态打断）**：
   - **未装 LSP 的小众语言态**：打开 `.zig` / `.toml` 等文件时主画布立刻呈现 `shiki/core` 词法高亮，顶部仅显单行轻量提示条（说明已启用语法高亮，提供 `一键安装` 对应 L1 LSP 与 SHA-256 渠道摘要）；
   - **L4 缺失重型运行时态**：如 Java 缺 JDK 17+，单行展示缺失运行时与按当前 OS 生成的一键复制命令 + `重新检测`；
   - **后端崩溃回退态（`broken`）**：如 `lsp.css` 进入冷却，轻提示“已自动回退 Monaco 内置引擎”并提供 `查看日志` / `重启` 按钮。
4. **底部状态栏统一 6 槽位契约（兼容 LSP / Linter / Formatter / DAP 演进）**：
   - **左区**：`Problems` 错误/警告计数按钮（点击展开/收起底部抽屉） + 当前文件语言 ID（`@external/` 附带只读徽标）；
   - **中区双层状态**：**层 1 词法引擎槽**（`Monaco 内置` / `Shiki JS` / `大文件熔断`） + **层 2 语义 LSP 槽**（如 `gopls · Ready` / `vtsls · Starting` / `Broken（已回退）`）；
   - **右区工具与安全槽**：**Formatter 槽**（点击切换 Format on Save 或触发格式化，体现 Prettier/Biome 让权状态） + **DAP 预留槽**（M5–M6 不激活，M7 复用同一位置展示调试会话/断点控制） + **LSP 日志入口** + **安全校验徽章**。
5. **底部可折叠抽屉与 6 套宿主题约束**：
   - 底部抽屉提供 `问题（Problems）` 与 `LSP 日志` 两个 Tab（未来 M7 直接追加 `调试控制台` Tab 而不改外框布局）；
   - 所有新增 UI 元素严格复用宿主 `--ui-*` 语义 CSS 变量与共享组件库（零硬编码颜色、零原生未包装 `<select>`），确保 Classic / Parchment / Nordic / Rose / Obsidian / Midnight 6 套明暗主题下对比度与视觉一致。

---

## 10. M5–M6 可实施任务拆分、注意事项与验收标准（Implementation Spec）

### 10.1 实施前强制注意事项（防踩坑与门禁红线）

1. **存量巨型文件“零膨胀”与发行打包白名单铁律（受 `SOFT_LINE_LIMIT = 400`、`FILE_LINE_LIMITS` 与 `package.mts` 约束）**：
   - `server/app.ts`（当前 `355 / 360` 行）：**严禁增加任何装配行**；`@external/` 只读读取利用 `runtime-routes.ts` 既有顺序在 `server/http/lsp/routes.ts` 前置窄拦截 `GET /api/projects/:id/file?path=@external/...`；
   - **后端与前端超限大文件严禁继续堆砌**：`server/modules/lsp/jsonrpc-client.ts`（`1,609` 行）、`server/modules/lsp/manager.ts`（`919` 行）、`frontend/src/components/code/monaco-lsp-bridge.ts`（`1,179` 行）、`code-editor-monaco.tsx`（`466` 行）与插件 `CodeViewerSurface.tsx`（`1,153` 行）均已超 400 行软告警线——所有新逻辑必须拆为下方规划的 `< 350` 行独立子模块，原文件只减不增（如删除 `monaco-lsp-bridge.ts` 内 3 张硬编码语言表）；
   - `shared/editor-extensions/catalog.ts`（当前 `750` 行）：在 M5 按职责拆分为 `catalog-features.ts` 与 `catalog-lsp.ts`（`catalog.ts` 薄聚合复导出），单文件全部回到 `< 400` 行；
   - **发行态运行时依赖对齐**：必须在 T5.1 同步把 `'vscode-jsonrpc'` 与 `'vscode-languageserver-protocol'` 补入 `scripts/linux/package.mts` 的 `runtimeRoots` 与 `scripts/windows/package-helpers.mts` 的 `WINDOWS_RUNTIME_ROOTS`（修复安装态缺包崩溃）；`shiki` 严格仅在 `frontend/` 导入，严禁被 `server/` 或 `shared/` 引用。
2. **路径别名与零循环依赖红线（`npm run check:deps` & `check:architecture`）**：
   - 服务端/共享层统一用 `#server/*`、`#shared/*`（带 `.js` 后缀），前端统一用 `@shared/*`、`@components/*`、`@/*`；严禁出现 `../../` 深层相对导入；
   - **`shared/` 单向拓扑铁律**：`shared/lsp` 处于最底层，**绝对禁止从 `shared/lsp` 反向导入 `shared/editor-extensions`**；语言描述符统一放在 `shared/lsp/language-descriptors.ts`，由 `shared/editor-extensions` 单向消费；
   - **严禁同模块内部导入 `./index.js` 或 `./`**（例如 `server/modules/lsp/hooks/*` 只能 `import type ... from '../types.js'`，绝不可反向导入 `../index.js`）。
3. **前端分包预算与测试兼容红线（`npm run desktop:build` & `npm run test:frontend`）**：
   - `frontend/src/app/` 及 `monaco-setup.ts` **严禁静态值导入** `shiki`；Shiki 适配器必须通过异步 `import()` 懒加载，构建后核验 `index < 480 kB`、`workspace < 300 kB` 且无 `INEFFECTIVE_DYNAMIC_IMPORT` 报错；
   - `MonacoModeCoordinator` 回退条件必须同时覆盖 `installState` 与 `runtimeState`（`'broken' | 'unavailable'`）。

### 10.2 M5 原子任务拆分（LSP 底座收敛、存量缺陷清零与受控 Shiki）

| 任务编号                                                           | 目标与职责                                                                                                                                         | 新增 / 修改文件（单文件目标 `< 350` 行）                                                                                                                                                                                                                                                                                                                                                                           | 关键实现契约与 TDD 必测用例                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :----------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T5.1**<br>存量安全、容错、句柄顺序与发行依赖清零                 | 1. 清除 TS `.bin` 直接执行漏洞<br>2. 修复前端 `broken`/`unavailable` 回退内置 Worker<br>3. 修复 `service.ts` 卸载/重装进程释放顺序与桌面发行包依赖 | • 修改 `server/modules/lsp/registry.ts`<br>• 修改 `frontend/src/components/code/monaco-mode-coordinator.ts`<br>• 修改 `server/modules/editor-extensions/service.ts`<br>• 修改 `scripts/linux/package.mts` & `scripts/windows/package-helpers.mts`                                                                                                                                                                  | • 删除 `registry.ts` 扫描 `node_modules/.bin` 分支，改调 `resolveWorkspaceNodePackage`<br>• `isBackendLspExtensionActive` 增加 `runtimeState !== 'broken' && !== 'unavailable'`（`lsp-runtime.ts` 已接通 SSE）<br>• 反转 `service.ts` `install`/`uninstall` 为**先 `await disposeServer` 后动磁盘**（防 Windows `EBUSY`）<br>• 将 `'vscode-jsonrpc'` 与 `'vscode-languageserver-protocol'` 补入 Linux/Windows 打包 `runtimeRoots`<br>• **单测**：恶意 `.bin` 不被执行；`lsp.css` `broken` 时 `cssDefaults` 恢复；卸载时 `disposeServer` 先于删目录触发。                                      |
| **T5.2**<br>无环单源语言表（含无后缀 `filenames`）与 `launchSpec`  | 在 `shared/lsp` 建立最底层单源语言描述符（含 `Dockerfile`/`Makefile` `filenames`）并扩展 `launchSpec`，消除前后端硬编码表                          | • 新增 `shared/lsp/language-descriptors.ts`（同步登记 `import-boundaries.mts` 纯声明豁免）& 修改 `shared/lsp/languages.ts`<br>• 修改 `shared/editor-extensions/types.ts`<br>• 拆分 `catalog-features.ts` + `catalog-lsp.ts`<br>• 修改 `server/modules/lsp/manager.ts`（支持 `filenames` `basename` 匹配）<br>• 瘦身 `monaco-lsp-bridge.ts`、`monaco-mode-coordinator.ts` 与插件 `types.ts`/`CodeViewerSurface.tsx` | • 严守 `shared/editor-extensions → shared/lsp` 单向依赖<br>• 移除前端与插件内全部硬编码后缀/语言表，统一由 `language-descriptors.ts` 派生<br>• `manager.ts` `findAdaptersForPath` 同时匹配 `extensions` 与 `filenames`<br>• `hostExtensions` 仅在伴生扩展已启用且已安装时激活<br>• **单测**：断言无后缀 `Dockerfile` 正确命中适配器；`npm run check:deps` 零环通过。                                                                                                                                                                                                                          |
| **T5.3**<br>`GenericStdioLspAdapter` + 4 具名 Hook + 工具链 PATH   | 将现有 11 个手写适配器收敛为通用驱动 + 4 个隔离 Hook，并统一桌面 GUI 工具链 PATH 探测                                                              | • 新增 `server/modules/lsp/toolchain-paths.ts`<br>• 新增 `server/modules/lsp/generic-adapter.ts`<br>• 新增 `server/modules/lsp/hooks/{types,go,java,rust,typescript,json-yaml,index}.ts`<br>• 瘦身 `registry.ts` & 删除冗余手写样板 `community-adapters.ts`                                                                                                                                                        | • `toolchain-paths.ts` 统一收敛跨平台附加目录（`.venv`、`GOPATH`、`~/.cargo/bin`、`~/.local/bin`、`/opt/homebrew`、`JDTLS_HOME`）<br>• 4 个 Hook 严格无环纯委托；补齐 `json`/`yaml` 的 `vscode/content` 空安全响应<br>• **单测**：现有 71+ 后端 LSP 单测零退化全绿，新增通用适配器参数合并与 Hook 注入单测。                                                                                                                                                                                                                                                                                  |
| **T5.4**<br>`@external/` 瞬态只读跳转 + `Uri.from` 统一 + 配置热推 | 基于 `@external/`、前置路由窄拦截与 `Uri.from` 打通本地 `file://` 标准库只读跳转，支持 `initializeTimeoutMs` 与设置热推                            | • 修改 `shared/lsp/types.ts`<br>• 新增 `server/modules/lsp/external-locations.ts`<br>• 薄改 `jsonrpc-client.ts`、`manager.ts`、`server/http/lsp/routes.ts`、`monaco-lsp-bridge.ts`、`code-editor-monaco.tsx` 与插件 `editor-tabs-store.ts`/`EditorTabBar.tsx`/`CodeViewerSurface.tsx`                                                                                                                              | • `lsp/routes.ts` 前置窄拦截 `GET /api/projects/:id/file?path=@external/...`（静默忽略 `sessionId`，`app.ts` 0 改动）<br>• 统一 `buildAtelierModelUri`（`Uri.from` + Windows 小写盘符 `@external/c:/...`）；`resolveModelProjectAndPath` 对 `@external/` 短路返回 `null`；`editor-tabs-store.ts` 过滤 `@external/` 不持久化<br>• `jsonrpc-client.ts` 接入 `initializeTimeoutMs` 与 `didChangeConfiguration`<br>• **单测**：含空格/`#`/`?` 及 Windows 盘符外部路径无损往返；附带 `sessionId` 时固定按 `projectId` 白名单鉴权且 `~/.ssh` 被拒；`@external/` 标签不被序列化且不发二次 LSP 请求。 |
| **T5.5**<br>小众语言启动注册 + 受控 `shiki/core` 高亮              | 启动时同步注册小众语言元数据，零 WASM 按需懒加载 TextMate 高亮并对齐 Monaco 基础 Token 与重染色闭环                                                | • 修改 `package.json`（引入 `shiki`，仅前端消费）<br>• 新增 `frontend/src/components/code/shiki-monaco/{index,register-languages,tokens-provider,limits}.ts`<br>• 修改 `monaco-setup.ts`、`monaco-theme-sync.ts`、`code-editor-monaco.tsx`                                                                                                                                                                         | • `monaco-setup.ts` 启动同步调 `register-languages.ts`（注册 `id`/`extensions`/`filenames` 与 `comments`/`brackets`）<br>• 动态加载 `shiki/core` + `shiki/engine/javascript` + 单语言包；Scope 归一化至 Monaco `vs`/`vs-dark` 基础 Token 并对已打开同语言模型触发重染色<br>• 双层熔断严禁把 `model` 改为 `'plaintext'`<br>• **单测 & 构建核验**：首次打开小众文件异步就绪后自动染色、跨行 `StateStack` `equals` 正常、`npm run desktop:build` 主包零膨胀。                                                                                                                                    |

### 10.3 M6 原子任务拆分（SSRF 加固、流式二进制直装器与编译期精品锁文件）

| 任务编号                                                 | 目标与职责                                                                | 新增 / 修改文件（单文件目标 `< 350` 行）                                                                                                                                                                                                                                                                               | 关键实现契约与 TDD 必测用例                                                                                                                                                                                                                                                                                                                                                                                                        |
| :------------------------------------------------------- | :------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T6.1**<br>SSRF 逐跳与 DNS 绑定防护模块                 | 抽离网络下载安全守卫，封堵相对/跨域 302 降级与 DNS Rebinding TOCTOU       | • 新增 `server/modules/editor-extensions/network-guard.ts`<br>• 修改 `server/modules/editor-extensions/tarball-installer.ts`（复用 `network-guard.ts`）                                                                                                                                                                | • `new URL(location, currentUrl)` 相对重定向归一化（最多 5 跳）；官方白名单源 302 跳出白名单立即拒绝；自定义源直连走 `node:https` 自定义 `lookup` 绑 IP，配 `HTTPS_PROXY` 时显式走代理 `fetch` + 全跳 HTTPS/私网字面量校验<br>• **单测**：测试相对 `Location`、白名单跳非白名单拦截、302 跳 `127.0.0.1` 及 `dns.lookup` 私网 IP 阻断。                                                                                             |
| **T6.2**<br>流式 `release-installer.ts` 与原生凭证识别   | 支持原生二进制 `.tar.gz`/单文件 `.gz`/`.zip` 低内存流式校验解压及状态识别 | • 新增 `server/modules/editor-extensions/release-installer.ts`<br>• 新增 `server/modules/editor-extensions/archive-stream.ts`<br>• 修改 `server/modules/editor-extensions/service.ts`（`buildRuntimeItem` 接入 `curated-tools-lock.ts` / `native-binary` 凭证识别）& `resolver.ts`                                     | • 流式计算 SHA-256 + 字节限流（常驻内存 `< 16 MB`）；复用 `yauzl` 流式解 `.zip`，流式 Gunzip 解 `.tar.gz`（支持 `stripComponents`）与裸 `.gz`<br>• 拦截 `..`、绝对路径与软硬链接；按锁模块赋予目标二进制 `0o755`；复用 T5.1 已修复的先 `disposeServer` 后原子切换顺序<br>• **单测**：正常/SHA-256 篡改/ZipSlip/超限炸弹归档回滚净空；无 `packageSpec` 的原生二进制扩展 `installState` 正确显示 `installed`。                       |
| **T6.3**<br>编译期精品工具锁模块（20–30 语言）与双语词条 | 落地离线强校验且兼容发行打包的 `.ts` 锁模块与维护期同步脚本               | • 新增 `scripts/sync-curated-tools.mts`<br>• 新增 `server/modules/editor-extensions/curated-tools-lock.ts`（同步登记 `import-boundaries.mts` 纯声明豁免）<br>• 扩充 `shared/lsp/language-descriptors.ts` & `shared/editor-extensions/catalog-lsp.ts`<br>• 修改 `examples/plugins/code-explorer-ide/src/client/i18n.ts` | • 首批覆盖 20+ 精品工具（既有 11 个 + Zig `zls`、TOML `taplo`、Lua、Prisma、**Vue 锁定 `@vue/language-server@2.2.x` 单进程 `hybridMode: false` + `typescript.tsdk`**、Svelte、Bash、Dockerfile、Marksman、Kotlin 等）<br>• `vscode-langservers-extracted`、`yaml-language-server` 等纯 JS 包全部纳入 L1 直装（零系统 `npm` 依赖）<br>• 补齐中英双语词条，通过 `check:i18n`、`check:plugins` 与 `package:linux --stage-only` 冒烟。 |
| **T6.4**<br>极薄 L2 `uv`/`go` 兜底与 L4 缺失引导完善     | 为无静态单包场景提供可选本机 `uv`/`go` 隔离安装及悬空环境自愈             | • 新增 `server/modules/editor-extensions/toolchain-installer.ts`<br>• 修改 `examples/plugins/code-explorer-ide/src/client/ExtensionsSidebar.tsx`                                                                                                                                                                       | • `go install` 隔离 `GOBIN` 并注入 `GOTOOLCHAIN=auto` 与超时 `GOPROXY` 回退；`uv` 隔离环境在 `resolver.ts` 增加断链检测<br>• L4 缺失运行时（如 JDK 17+）在侧栏展示按 OS 区分的一键复制安装命令与“重新检测”按钮<br>• **单测**：Mock `go`/`uv` 命令参数与环境注入校验，悬空软链返回明确可恢复状态。                                                                                                                                  |

### 10.4 M5–M6 统一验收门禁清单

每个子阶段合入前必须按序全绿通过：

```bash
# 1. 格式与全量架构/依赖无环/类型安全/i18n/UI 令牌门禁
npm run format:check
npm run check
npm run check:plugins

# 2. 文件维护头校验
npm run check:headers -- --base 8fafebd7

# 3. 桌面与前端生产分包校验（确认无 INEFFECTIVE_DYNAMIC_IMPORT，index < 480 kB，workspace < 300 kB）
npm run desktop:build

# 4. 后端与前端全量单测
npm test
```

并在独立临时 `$ATELIER_DATA_DIR` 与隔离 Electron `userData` 真实桌面窗口中抽检：(1) 无系统 `npm` 环境下直装 JS 与原生二进制 LSP（如 `ruff` / `taplo` / `zls`）；(2) 打开 `.zig` / `.toml` / `.vue` 文件在 6 套明暗主题切换下高亮正常；(3) Go / Python / Rust 代码执行 `Go to Definition` 可顺畅以只读 Tab 打开外部标准库源码。

---

## 11. 远期预留架构与安全红线（暂不实施，后续独立专题必遵）

以下两项能力已明确剥离出当前 M5–M6 纯 LSP 主线，当前**不编写任何运行时或业务代码**。未来单独开启对应专题时，必须逐条落实下列架构与安全红线，避免返工或引入高危漏洞：

### 11.1 通用 DAP 调试运行时预留红线

1. **`.vscode/launch.json` 工作区信任与指纹审批门禁（防恶意仓库一键 RCE）**：
   - `.vscode/launch.json` 属于不可信项目资产。首次执行或文件 SHA-256 变更后（尤其包含 `runtimeExecutable`、自定义 `program`、`env` 注入如 `NODE_OPTIONS`/`LD_PRELOAD`、`linux`/`osx`/`windows` 平台覆盖块或 `preLaunchTask` 时），必须调用宿主统一审批服务明文展示完整最终执行命令与环境变量，获用户显式批准后方可启动。
2. **父子多会话树与客户端反向请求（适配现代调试器）**：
   - `DapSessionManager` 严禁假设“一次调试 = 单一进程连接”：必须原生维护 `parentSessionId → childSessions` 会话树以支持 `@vscode/js-debug`（`pwa-node`）的 `startDebugging` 反向请求；同时必须实现 `runInTerminal` 反向请求并桥接至宿主 `node-pty` 终端面板，保障交互式控制台输入不挂死。
3. **回环 TCP / WebSocket 端口防抢占与禁局域网暴露（防本机 TOCTOU 与未授权接入）**：
   - 使用 TCP 或本地 WebSocket 传输（如 `dlv dap`、`debugpy`、`js-debug`、`netcoredbg`）时，严禁由宿主先探测空闲端口关闭后再传参给子进程；必须强制令 Adapter 绑定本地回环 `127.0.0.1:0` 随机空闲端口（**严禁绑定 `0.0.0.0` 或无鉴权暴露至局域网**），由宿主从其 stdout/IPC 解析实际监听端口后立即建连。
4. **整棵进程树净空与 `launch` / `attach` 语义区分**：
   - 结束会话时，`launch` 模式发 `disconnect({ terminateDebuggee: true })`，`attach` 模式默认 `terminateDebuggee: false`（严防误杀外部进程）；超时强杀时 POSIX 按独立进程组 `-pid`、Windows 按 `taskkill /pid <pid> /T /F`（或 Job Object）清理整棵子进程树，防止被调试 Web 服务变孤儿占口。
5. **`launch.json` 生态兼容矩阵**：
   - `dap-adapter` 须支持 `debuggerTypes: readonly string[]` 多别名路由（如 `["debugpy", "python"]`、`["pwa-node", "node"]`、`["codelldb", "lldb"]`），完整解析 `${workspaceFolder}`、`${workspaceFolderBasename}`、`${file}`、`${relativeFile}`、`${fileDirname}`、`${fileBasenameNoExtension}`、`${env:VAR}` 及 `linux`/`osx`/`windows` 平台覆盖块，并对未支持的 `${input:...}` / `${command:...}` 明确报错中止。

### 11.2 Tier 1 `hover-docs` 与可视化插件扩展预留红线

1. **同名符号高精度消歧（杜绝“张冠李戴”误报）**：
   - 严禁仅凭 `package.json` 依赖与裸单词名触发文档卡片（避免 `app.use`、`{ cache: true }` 或不同库的 `useForm` 误匹配）；必须叠加**词法前缀排除**（排除非目标命名空间的 `.method` 与对象属性键 `key:`）以及**当前文件头部 `importSources` 词法映射核验**（或主语义 LSP Hover 类型签名二次锚定）。
2. **零外网追踪信标（防 Markdown 图片隐私泄露）**：
   - 沙箱插件贡献的 `hover-docs` 在前端构造 `IMarkdownString` 时必须强制 `isTrusted: false`；在服务端 Zod 校验与前端渲染双层**剥离所有 Markdown 图片语法 `!\[.*?\]\(.*?\)` 及正文内嵌裸链接**，仅由宿主统一渲染通过域名白名单与 HTTPS 校验的唯一 `docUrl`，严防鼠标划过代码时触发外网 Tracking Beacon 请求。
3. **沙箱只读能力边界**：
   - Tier 1 `sandboxed` 插件永远不得声明 `lsp-server` / `dap-adapter` / `formatter` 子进程；未来若开放轻量可视化插件面板消费语义信息，仅允许通过宿主 SDK 暴露带速率与体积上限的**只读查询快照**（如当前文件符号树/诊断列表），严禁暴露任意 `executeCommand` 或原始 JSON-RPC 通道。
