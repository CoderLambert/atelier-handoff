# DSH 级全栈 IDE 插件架构（Tier 2 Trusted Host Extension）架构决策与实施计划

> **状态**：已完成独立架构预审与 `agy-review` 对抗评审修订（基线 `feat/workbench-plugin-system@4832484`，SQLite `LATEST_SCHEMA_VERSION = 30`）。按 M1 → M2a → M2b → M3 → M4 顺序分阶段实施与验收。

## 1. 问题与范围

当前 `atelier-handoff` 已落地 **Tier 1 零信任沙箱插件系统**（见 `docs/decisions/2026-12-16-workbench-plugin-system.md`），支持 GitHub/本地直装、不透明 Origin `<iframe sandbox="allow-scripts allow-forms">` + `MessageChannel`、通用 `PluginStorage`、左侧主视图与右侧伴随面板挂载、声明式 `storageTools` 以及隔离 Node.js Worker 执行的 `workerTools`。

但若要让外部插件具备 **DSH（如 `dsh-plugin-git`）+ Pi Agent 级别的全栈 IDE 扩展能力**（文件树、多标签代码/Diff 编辑器、LSP/诊断、底部输出/控制台、会话输入区胶囊、状态栏与深度 Agent 管线扩展），当前 Tier 1 体系存在 4 个结构性缺口：

1. **UI 扩展点单一**：外部插件只能占据整个主视图或单一右侧伴随面板（iframe），无法向编辑区多标签（按 `{ pluginId, surfaceId, resourceKey }` 去重聚焦与刷新）、会话输入区（Composer Toolbar）、状态栏、侧栏分区或底部抽屉注入原生交互，也无法复用宿主 React 原语。
2. **缺少能力化宿主服务容器（Host Services / IoC）**：外部插件无法通过统一、带审计与防误用护栏的宿主门面访问当前绑定项目的文件系统（安全读/写/监听）、Git 读写服务、编程式 PTY 终端与按插件分域的加密凭据存储。
3. **Worker 通信仅支持单次请求-响应**：`ExternalPluginWorkerHost` 当前仅支持单次 `call(method, params)` IPC，缺少双向宿主回调、带流控的分块流式传输与 WebSocket 桥接，无法承载 LSP、DAP 或实时构建/监听流。
4. **Agent 运行时扩展深度不足**：外部插件目前只能向模型注册 MCP 工具，缺少受审批门禁与总超时预算约束的运行时管线 Hook（动态轮次上下文注入、Tool Call 审计/拦截、自定义斜杠命令 `/cmd` 与 Run 完成通知）。

### 查阅来源

- **仓库内部源码与规范核查**：
  - 工程与安全基线：`AGENTS.md`、`.claude/rules/{technical-decisions,frontend,desktop,api,database,state,features}.md`、`docs/decisions/2026-12-06-unified-native-execution-and-approval.md`、`docs/decisions/2026-12-16-workbench-plugin-system.md`。
  - 外部插件与数据库现状：`shared/plugins/external-manifest.ts`、`server/db/migrations/0030-workbench-plugins.sql`、`server/db/repositories/plugins.ts`、`server/db/connection.ts`、`server/store.ts:118`（`LATEST_SCHEMA_VERSION` 启动校验）、`server/modules/plugins/external/{installer-service,worker-host}.ts`。
  - HTTP / CSP / Desktop 配对与终端升级链路：`server/http/request-handler.ts:60-92`、`server/http/plugins/asset-route.ts`、`server/client-assets.ts:12-15`（`script-src 'self'` CSP）、`desktop/host/lifecycle/window.mts:75-101`（`bindPairing` 仅对 `wc.mainFrame` 的 `/api/*` 请求注入配对头）、`desktop/host/credential-store.mts`、`server/modules/terminal/transport.ts:19-55`（双子协议单次票据升级）。
  - 文件安全与双引擎 Agent Hook 链路：`server/infra/attachments/files.ts:19-118`（`resolveProjectPath` / `isSensitiveProjectParts`）、`server/infra/tools/secret-redaction.ts`、`server/modules/git/worktree/lease-manager.ts`、`server/modules/runs/tools/hooks.ts:175-310`（Controlled SDK 与 `native-v1` 共用 `PreToolUse` / `PostToolUse` 钩子）。
- **外部开源架构对照**：
  - `microsoft/vscode`（Extension Host 进程隔离、`contributes` 声明点、`DisposableStore` 生命周期与流式 IPC 背压控制）；
  - `badlogic/pi-mono`（`packages/coding-agent` 扩展体系：动态轮次上下文注入、工具前置拦截钩子与自定义斜杠命令模型）；
  - WHATWG HTML Import Maps 规范与 W3C CSP3 `'sha256-...'` 静态脚本哈希校验机制（解决无打包耦合下的浏览器原生裸模块 `react` 单实例共享）。

---

## 2. 核心架构决策：双轨分级信任模型（Tier 1 vs. Tier 2）

为守住 Tier 1「社区 GitHub 链接即装即用、零信任沙箱隔离」的安全底线，同时满足重度 IDE 插件对宿主原生 React 交互与本机工具链的诉求，本 ADR 对比了「全量 Webview 跨进程序列化」与「双轨分级信任架构」，采用**双轨分级信任架构**，并**如实界定两轨的真实安全边界（拒绝虚假沙箱承诺）**：

| 维度             | **Tier 1：零信任沙箱插件（`trustLevel: 'sandboxed'`，默认，已上线）**               | **Tier 2：受信宿主扩展（`trustLevel: 'trusted-host'`，本 ADR 新增）**                                                                                                                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **典型场景**     | Todo 看板、项目笔记、Prompt 模板库、外部 SaaS 仪表盘                                | 文件树与多标签代码/Diff 编辑器、LSP/诊断、Git/PR 远端协作、数据库客户端、Agent 管线扩展                                                                                                                                                                                                                |
| **真实信任级别** | **零信任隔离**：不透明 `null` Origin iframe，物理隔绝宿主 DOM / Cookie / Pairing 头 | **完全宿主等效信任（Full Host Equivalence）**：前端 ESM 运行于主渲染进程（`wc.mainFrame`），后端子进程为无 OS 沙箱的 Node 进程（拥有与当前系统用户等效的本机能力）；安全防线依赖**高危信任门禁 + Commit SHA / Package Digest 锁定**，能力门面仅作**防误用护栏（Safety Rails）与审计归因边界**          |
| **信任门槛**     | 标准权限确认（`storage` / `mcp-tools` / `backend-worker` / `network`）              | **显式高危门禁**：须全局开启 `allowTrustedHostPlugins`（默认 `false`）+ Commit SHA & `packageDigest` 双锁定 + 红色高危风险确认；GitHub 插件升级时只要 `packageDigest` 变化即强制重新确认（受控 `local:<path>` 开发源在首次高危确认后支持开发态摘要变更一键热重载，权限或 `trustLevel` 变更仍强制重审） |
| **前端运行方式** | `<iframe sandbox="allow-scripts allow-forms">` + `MessageChannel`                   | 主渲染进程经 `/api/plugins/:pluginId/trusted-assets/:versionKey/*` 按需加载预构建 ESM `uiBundle` + 静态 `importmap` 映射宿主单实例 `react` / `react/jsx-runtime` + 冻结版 `AtelierHostSDK`（防误改契约，非安全沙箱），包裹 `PluginErrorBoundary`                                                       |
| **宿主服务访问** | 仅 `PluginStorage`、基础上下文与单次 `worker.call`                                  | 经组合根注入的 `HostServiceContainer` 按声明权限与 Worker 绑定项目派生防误用门面（`fs` / `git` / `credentials` / `workspace` / M3 补齐 `terminal`），统一收口审计日志、Worktree 租约归因与敏感输出脱敏                                                                                                 |
| **后端进程模型** | 按需短调用 `child_process.fork()` Worker                                            | 按 `(pluginId, projectId)` 作用域隔离的长驻流式 `ExtensionHost` 子进程（宿主侧锁定 `projectId` + 空闲 TTL / LRU 并发上限回收 + 双向 `host-call` IPC + 带窗口流控的多路复用 `stream.*` + 双子协议单次票据 WS）                                                                                          |
| **Agent 管线**   | `storageTools` + `workerTools`                                                      | 追加 `slashCommands` + 受审批红线与**全插件总墙钟预算**约束的 `agentHooks`                                                                                                                                                                                                                             |

**Fail-Closed 硬性红线与内存净空语义**：

- 未显式获批 `trustLevel: 'trusted-host'`、`allowTrustedHostPlugins === false` 或 `trustedApprovedDigest !== packageDigest` 时，安装期、升级期与运行期一律拒绝（`403 PLUGIN_TRUST_REQUIRED` / `422 PLUGIN_MANIFEST_INVALID`）；
- 用户事后关闭 `allowTrustedHostPlugins` 总开关、停用或升级已挂载过前端 ESM 的 Tier 2 插件时：服务端**立即物理终止**对应 Worker、PTY、FS Watcher 与 WS 连接并封禁资产路由；前端立即执行 `PluginDisposableStore` 卸载全部 Slot / Surface / Command，**并在当前渲染生命周期曾加载过任意 Tier 2 `uiBundle` 时触发受控渲染层软刷新（`window.location.reload()`，若有在途流式输出则待当前轮次空闲或用户确认后立即执行）**，彻底清除浏览器 V8 ESM 模块缓存中无法靠 JS GC 强杀的潜在闭包或全局副作用；
- Tier 1 插件升级为 `trustLevel: 'trusted-host'` 视为高危提权，必须走完整 Tier 2 红色高危确认门禁并在切换前执行 `checkDisable` 忙态检查。

---

## 3. 五大核心支柱设计（对齐真实代码库约束）

### 3.1 支柱 A：多区域 UI 槽位、Import Map 单实例 React 共享与受控资产隔离

1. **清单与 SDK 契约前置（`shared/plugins/external-manifest.ts` & `shared/plugins/host-sdk-contract.ts`）**：
   - `trustLevel?: 'sandboxed' | 'trusted-host'`（默认 `'sandboxed'`）；
   - `permissions` 上限由 `.max(10)` 提升至 `.max(20)`；`sandboxed` 清单严禁声明 `uiBundle`、`surfaces`、`slots`、`commands`、`slashCommands`、`agentHooks` 或任意 Tier 2 权限（校验期 `422` 拒绝）；
   - `uiBundle?: string`（Tier 2 预构建 ESM 入口，如 `dist/client/index.mjs`）；
   - 在 M2a 前置交付版本化类型与运行时契约 `shared/plugins/host-sdk-contract.ts`（导出 `AtelierHostSDK` 与插件 `activate(sdk)` 标准签名），确保外部插件构建有确定性类型靶点；
   - `contributes` 新增声明点（仅 `trusted-host`）：
     - `surfaces`: `{ id, title, icon, singleton?, supportsSplit? }`，运行时按 `{ pluginId, surfaceId, resourceKey }` 唯一标识，重复打开同一资源自动切回并刷新；
     - `slots`: `composer-toolbar`、`status-bar`、`sidebar-section`、`bottom-drawer`；
     - `commands`: `{ id, title, shortcut?, when? }`（接入 `QuickActions` 与上下文菜单）。
2. **基于静态 Import Map + 同源虚拟模块的 React 单实例共享（解决裸模块解析阻断）**：
   - **问题根因**：若插件打包时仅将 `react` / `react/jsx-runtime` 标为 `external`，产物顶层的静态 `import ... from 'react/jsx-runtime'`（含插件内打包的第三方 React 组件库）会在浏览器 `import(uiBundle)` 链接期因无法解析裸说明符直接报错，根本走不到 `activate()`。
   - **确定性方案**：
     1. 宿主启动期（`frontend/src/main.tsx`）将当前单实例 `{ React, jsxRuntime, jsxDevRuntime }` 挂载至只读不可配置属性 `globalThis.__ATELIER_PLUGIN_RUNTIME__`；
     2. 在 `frontend/index.html` 首个 `<script type="module">` 之前声明内容完全固定的静态 `<script type="importmap">`（Vite 构建期自动保持其在 modulepreload 之前），将 `"react"`、`"react/jsx-runtime"`、`"react/jsx-dev-runtime"` 映射至同源虚拟模块路由 `/api/plugins/runtime-shims/{react,jsx-runtime,jsx-dev-runtime}.mjs`（内部从 `globalThis.__ATELIER_PLUGIN_RUNTIME__` 具名重导出全部标准 Hooks 与 JSX 工厂）；
     3. 在 `server/client-assets.ts` 的 `Content-Security-Policy` 中维持严格 `script-src 'self'`（**绝不开放 `'unsafe-inline'`**），仅追加该固定静态 `importmap` 文本的精确 `'sha256-<hash>'` 白名单，实现零双 React 实例崩溃且零 CSP 降级。
3. **资产路由物理分流与 Desktop Pairing 天然闭环（解决 `Origin: null` 跨轨读取风险）**：
   - **Tier 1 维持 `/plugin-assets/:pluginId/:versionKey/*`**：并在 `frontend/vite.config.ts` 中补齐 `/plugin-assets` 开发代理；同时在 `server/http/plugins/asset-route.ts` 显式**拦截 `trustLevel === 'trusted-host'` 插件（直接回 `403 PLUGIN_ASSET_FORBIDDEN`）**，严防 Tier 2 代码经 `Access-Control-Allow-Origin: *` 暴露。
   - **Tier 2 专属路由 `/api/plugins/:pluginId/trusted-assets/:versionKey/*`**：统一挂载在 `/api/` 命名空间下——
     1. **天然继承配对与跨源防线**：直接复用 `vite.config.ts` 既有 `/api` 代理、`desktop/host/lifecycle/window.mts:82` 的 `bindPairing`（仅向 `wc.mainFrame` 的 `/api/*` 请求自动注入 `desktopPairingHeader`，Tier 1 沙箱 `subFrame` 与外部本机进程均无配对头）以及 `server/http/request-handler.ts:67-91` 的非不透明同源校验（自动拒绝 `Origin: null` 与 `Sec-Fetch-Site: cross-site`）；
     2. **运行时四重门禁**：每次响应前强制校验 `allowTrustedHostPlugins === true`、`record.trustLevel === 'trusted-host'`、当前全局/项目启用态、以及非空 64-hex 摘要严格相等（`record.packageDigest === record.trustedApprovedDigest`），并下发 `Cross-Origin-Resource-Policy: same-origin` 与 `X-Content-Type-Options: nosniff`。
4. **宿主 UI 原语前置下沉、样式约定与故障隔离**：
   - 遵循 `.dependency-cruiser.cjs` 与 `no-app-to-feature-internals` 门禁，先将通用 `Toast`、`DiffBlock` 与 `CodeViewer` 下沉抽取至 `frontend/src/components/`，再由 `frontend/src/app/plugins/host-sdk/` 封装为冻结版 `AtelierHostSDK`（优先鼓励插件复用宿主组件与 `--ui-*` CSS 变量，插件自定义样式须限定在宿主分配的 `data-plugin-id="<pluginId>"` 容器选择器内）。
   - 为守住 `workspace.tsx`（858/880 行）、`composer.tsx`（730/730 行）行数红线及 `vite.config.ts` 中 `workspace` chunk ≤ 300 kB 预算，Tier 2 加载器、多标签 Surface 容器与 Slot 宿主均独立拆至 `frontend/src/app/plugins/{host-sdk,slots,surfaces}/*` 并通过 `React.lazy` 懒加载。
   - 每个 Slot / Surface 包裹 `PluginErrorBoundary`，单插件渲染异常降级为错误卡片 + 「停用插件」操作；停用/卸载时经 `PluginDisposableStore` 清理全部 Slot、Surface Tab、Command 并恢复焦点。

### 3.2 支柱 B：零环依赖的能力化宿主服务容器（HostServiceContainer · 防误用护栏与审计收口）

> **边界声明**：在 Tier 2 `Full Host Equivalence` 前提下，下列门面定位于**防良性插件误操作的工程护栏（Safety Rails）、项目作用域防串线、Worktree 租约协同与统一脱敏审计入口**，不宣称抵御恶意 Tier 2 子进程直接调用 `node:fs` / `node:child_process`。

为严防 `plugins → terminal → runs → plugins` 循环依赖（`scripts/checks/import-boundaries.mts` 将 `import type` 也计入模块图），**`server/modules/plugins/host-services/` 只定义零跨模块导入的纯 Port 接口与权限/作用域校验包装层**，所有跨领域实现适配器统一在组合根 **`server/runtime/plugin-host-services.ts`** 装配注入（不向已达 357/360 行的 `server/app.ts` 堆砌代码）：

| 权限标识                  | 服务门面                                         | 真实代码基座、作用域绑定与防误用护栏                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspace-fs:read`       | `host.fs.readFile / readdir / stat / watch`      | **复用 `server/infra/attachments/files.ts` 的 `resolveProjectPath` + `isSensitiveProjectParts`**，**由宿主按当前 Worker 绑定的 `projectId` 锁定项目根目录（不采信 Worker IPC 传入的任意路径或伪造 `projectId`）**，逐段 `lstat` 阻断符号链接/多硬链接越界，读写监听统一拦截 `.env*`、`.ssh`、`.aws`、`.git`、`.npmrc`、`id_rsa`、`*.pem`、`*.key` 等敏感路径；单文件读上限 2 MiB；`watch` 设单插件句柄上限（默认 16）并在 `onDisabled` / Worker 退出时确定性关闭。                                                                                                                                            |
| `workspace-fs:write`      | `host.fs.writeFile / mkdir / rename / unlink`    | 同上路径与敏感黑名单校验 + 拒绝写入 `$ATELIER_DATA_DIR`；写文件采用同目录 `O_NOFOLLOW` 临时文件 + 原子 `rename` 防 TOCTOU 竞态，全部写操作记录带 `pluginId` 的审计日志。                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `git:read` / `git:write`  | `host.git.status / diff / log / stage / commit`  | 通过组合根适配 `server/modules/git/`；在 `WorktreeLeaseManager`（`server/modules/git/worktree/lease-manager.ts`）中扩展 `ActiveWorktreeLease` 增加 `ownerPluginId?: string` 并经 `server/modules/git/index.ts` 导出，按 `ownerPluginId` 精确判定 `409 PLUGIN_BUSY`，避免与内置 Git 提交互相误拦。                                                                                                                                                                                                                                                                                                             |
| `credentials`             | `host.credentials.get / set / delete / listKeys` | 服务端实现按插件分域的 `AES-256-GCM` 静态加密存储（`$ATELIER_DATA_DIR/plugin-secrets/<pluginId>.enc`，`0o600`）：Desktop 端主密钥由 `desktop/host/credential-store.mts`（系统钥匙环 `@napi-rs/keyring`）在启动期一次性注入 Runtime 进程闭包内存并立即从环境变量清除（不落盘至 `$ATELIER_DATA_DIR`，且 `worker-host.ts` `sanitizedEnv` 绝不透传）；Web 端使用 `$ATELIER_DATA_DIR/.plugin-master.key`（`0o600`）并在 UI 明确提示本机文件级保护边界。天然支持 `listKeys` 与卸载彻底删除；**所有读写凭据值强制注册至 `server/infra/tools/secret-redaction.ts`（`registerSecretSource`）**防止日志与工具输出泄漏。 |
| `workspace-events`        | `host.workspace.getActiveProject / onEvent`      | 仅下发当前 Worker 绑定作用域的非敏感元数据（项目 ID/名称、活跃会话 ID、文件变更通知），严禁透传凭据、Cookie 或会话私密正文。                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `terminal`（**M3 交付**） | `host.terminal.create / write / resize / close`  | **不耦合人工会话终端 `TerminalManager` 的 `sessionId` / `firstReadyTimer` 状态机**；复用 `server/modules/terminal/process.ts` 与 `WorktreeLeaseManager.reserveTerminal` 实现编程式插件 PTY 管理器，打标 `ownerPluginId`、支持带背压暂停的 `onData` 流式回传，并在插件停用/卸载/WS 断连超时后 100% 确定性销毁。                                                                                                                                                                                                                                                                                                |

### 3.3 支柱 C：集中式 WebSocket 升级分发、双子协议票据鉴权与带流控的 Extension Host

1. **解决 `TerminalTransport` 升级冲突与双子协议单次票据鉴权**：
   - 将 `server/app.ts` 中的 HTTP `upgrade` 监听重构为**集中路由分发器**（`server/http/upgrade-dispatcher.ts`），按精确路径分发至 `TerminalTransport`（`/api/terminals/stream`）与插件流式路由（`/api/plugins/:pluginId/ws`），未知路径统一回 `404` 关闭，消除 `terminal/transport.ts:37-41` 抢先 `403` 掐断其它 WS 升级的冲突。
   - **严格对齐终端双子协议单次票据握手**：因 Desktop `bindPairing` 仅拦截 `http://127.0.0.1/api/*` HTTP 请求而不覆盖 `ws://`，插件 WS 必须先经 `POST /api/plugins/:pluginId/ws-ticket`（走完整 CSRF + Desktop Pairing + `allowTrustedHostPlugins` + 启用态 + Digest 校验，绑定 `{ pluginId, projectId, origin }`）签发短时（30s）单次 64-hex 票据；客户端使用 `new WebSocket(url, ['atelier.plugin.v1', 'ticket.<64hex>'])` 发起升级，服务端校验 `Origin` 并原子消费票据，**`WebSocketServer.handleProtocols` 仅回显命名协议 `'atelier.plugin.v1'`**（确保浏览器子协议握手合规通过且绝不回显票据明文）。
2. **按 `(pluginId, projectId)` 隔离的流式 Extension Host、内存治理与 IPC 背压（`server/modules/plugins/external/worker-host.ts`）**：
   - **进程作用域与多项目内存上限**：沿用既有 `workerKey(pluginId, projectId)` 隔离模型（项目级操作在宿主侧强绑定该 Worker 的 `projectId`，杜绝多窗口跨项目串线）；Tier 1 Worker 维持 `--max-old-space-size=256`，Tier 2 Worker 设为 `512MB`，并引入**空闲回收（10 分钟无活跃 WS 流 / PTY / 在途 RPC 自动退出）与全局并发 Tier 2 Worker 上限（默认最多 4 个活跃进程，超限对空闲进程按 LRU 回收，均繁忙时返回 `503 PLUGIN_WORKER_CAPACITY_EXCEEDED`）**，防止多项目窗口把宿主内存撑爆。
   - **双向协议与基于 Credit 窗口的流控**：兼容 Tier 1 短调用 `{ id, method, params }`；新增 Tier 2 双向 `{ kind: 'host-call', id, service, method, params }` 与多路复用 `stream.open / chunk / ack / end / error / cancel`。每个流维护独立未确认字节窗口（默认 `256 KiB`）：当未收到对端 `stream.ack` 或关联 `ws.bufferedAmount` 超阈值时，立即对源头 Readable / PTY 执行 `pause()`，待 `ack` 回落后再 `resume()`，严防高频输出填满 Node IPC 队列饿死心跳；前端刷新断开 WS 后对未重连临时流立即 `cancel` 回收，连续崩溃按指数退避熔断并广播 `plugins.worker.status` SSE。

### 3.4 支柱 D：双引擎 Agent 运行时 Hook（全插件总预算）与动态斜杠命令

1. **双引擎对称挂点与全插件总墙钟预算**：
   - 核查 `server/modules/runs/tools/hooks.ts:175-310`，Controlled SDK 与 `native-v1` 共用同一套 Claude Agent SDK `PreToolUse` / `PostToolUse` `HookCallback`。新建独立模块 `server/modules/plugins/external/agent-hooks.ts`（不向 `server/infra/agent/agent.ts` 堆砌逻辑），显式**排除** `compact`、`plan-proposal`、`workspaceFree`、`sideChat.discussion` 及 `subagent`（`event.agent_id`）：
   - `beforePromptAssemble`：挂在 `buildInitialPrompt` 的用户轮次上下文（**严禁拼接至 `systemPrompt` 以避免击穿 Claude Prompt Cache**；`resumeExisting` 续接轮次按同一机制注入当前轮次上下文）。**多插件治理**：所有已启用插件在共享 `1500ms` **总阶段墙钟超时**（`AbortSignal.timeout(1500)`）内并行采集，按 `pluginId` 字典序确定性归并，单插件配额均分且总字符硬上限 `4000`，超时/异常按 `fail-open` 跳过并记警告。
   - `beforeToolCall`：挂在 `server/modules/runs/tools/hooks.ts`（`preTool`）入口处执行；仅允许返回 `{ action: 'allow' | 'deny', reason? }`：
     - **铁律**：返回 `allow` 时**只表示插件不反对，必须继续落入宿主既有的 `hooks.ts:283`（`ask`）→ `controlledCanUseTool` → `PermissionService` 审批链（以及 `native-v1` 既有原生审批策略）**，绝不能短路覆盖 `ask` 或绕过审批；
     - **多插件总预算与防 DoS**：所有已启用插件按 `pluginId` 字典序共享 **`2000ms` 总阶段墙钟预算**（而非 `N × 2000ms` 串行累加），任一插件返回 `deny` 立即终止；默认策略为 `fail-open`，仅用户在权限确认时显式知悉的 `policy: 'fail-closed'` 安全审计钩子在超时/崩溃时拒绝该次工具调用（并在错误提示中明确标注阻断来源 `pluginId` 以便用户一键停用故障插件）。
   - `afterToolCall`（总预算 `1000ms`，只读摘要异步触发，不阻塞主循环）与 `onRunCompleted`（Run 终态落盘后异步触发）。
2. **动态斜杠命令（`contributes.slashCommands`）**：
   - 保留 `shared/sessions/session-commands.ts` 中的内置命令 `['plan', 'compact']`（不可覆盖），并将命令解析与补全数据源抽离出已触顶（730/730 行）的 `frontend/src/features/chat/composer/composer.tsx` 至独立 `frontend/src/features/chat/commands/plugin-commands.ts`；
   - **明确双模式语义边界**：凡输出需要留存进会话消息历史的对话型命令（如 `/explain`、`/review-diff`）统一使用 `mode: 'prompt'`（可结合上下文展开为结构化 Prompt 进入正常发送流持久化）；`mode: 'worker'` 专用于非对话态 IDE 动作（如 `/open-preview`、`/lint-fix` 打开右侧/多标签 Surface 或展示瞬态执行结果卡片，不新增会话消息持久化表）。

### 3.5 支柱 E：数据库演进、摘要持久化补齐与可验证回退策略（`v30 -> v31`）

- **增量迁移与 `package_digest` 补齐**：
  - 核查 `0030-workbench-plugins.sql` 与 `server/db/repositories/plugins.ts` 可知，`v30` 的 `installed_plugins` 尚未持久化 `package_digest`。
  - 成对新增 `server/db/migrations/0031-trusted-host-plugins.sql` 与 `server/db/migrations/apply-trusted-host-plugins.ts`（`LATEST_SCHEMA_VERSION = 31`），为 `installed_plugins` 增加只增不改的 **4 列**：
    1. `package_digest TEXT NOT NULL DEFAULT ''`（新装/升级时由 `installer-service.ts` 强制写入 64-hex SHA-256 包摘要；历史 `v30` 已装 Tier 1 插件保留 `''` 兼容，`trust_level = 'trusted-host'` 记录若 `package_digest` 为空则 Fail-Closed 拒绝加载）；
    2. `trust_level TEXT NOT NULL DEFAULT 'sandboxed'`；
    3. `trusted_approved_at TEXT`；
    4. `trusted_approved_digest TEXT`。
  - 全局设置键 `workbench-plugins-v1` 增加 `allowTrustedHostPlugins: boolean`（默认 `false`）。
- **真实的兼容性与回退条件（对齐 `server/store.ts:118` 版本锁）**：
  - 正向升级：既有 Tier 1 插件自动落入 `trust_level = 'sandboxed'`，零数据迁移损耗；
  - 逆向回退至 `v30` 二进制：由于 `server/store.ts:118` 与 `server/data-migration.ts:395` 在检测到 `PRAGMA user_version > LATEST_SCHEMA_VERSION` 时会直接拒绝启动，回退必须遵循以下任一标准路径：
    1. **首选（遵循 `AGENTS.md` 数据升级规范）**：升级 `v31` 前备份 SQLite 数据库文件，回退时直接恢复 `v30` 备份；
    2. **原地降级路径**：先在 `v31` 中卸载 Tier 2 插件并关闭 `allowTrustedHostPlugins`，停机后执行 `sqlite3 <atelier.db> "PRAGMA user_version = 30;"`（因 `0031` 新增 4 列均具备 `DEFAULT` 或可空属性，且 `v30` Drizzle `pluginsRepository` 采用显式列名查询与插入，降级 `user_version` 后 `v30` 二进制与既有 Tier 1 插件数据可 100% 正常读写）。

---

## 4. 修订后的分阶段实施计划（M1 → M2a → M2b → M3 → M4）

每阶段独立验证（`npm run check`、`format:check`、`check:headers`、全量单测、Web/Desktop 构建）并执行独立代码审查后再进入下一阶段：

| 阶段                                                                | 核心交付物（已消除跨阶段倒挂并控制单次体量）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 验收与退出标准                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Phase M1：契约、`v31` 迁移与基础 `HostServiceContainer`**         | 1. `shared/plugins/` 扩展 `trustLevel`、Tier 2 权限（上限 20）与新 `contributes` 校验（`sandboxed` 禁声明 Tier 2 字段）<br>2. `0031` 迁移（补齐 `package_digest` 等 4 列）+ `installer-service.ts` 摘要落盘 + `allowTrustedHostPlugins` 总开关与运行态熔断 + Tier 1→Tier 2 提权确认门禁<br>3. `server/modules/plugins/host-services/` 纯 Port + `server/runtime/plugin-host-services.ts` 装配：`fs`（宿主锁定 `projectId` + `resolveProjectPath` + `isSensitiveProjectParts` + 原子写）、`git`（扩展 `WorktreeLeaseManager` `ownerPluginId`）、`credentials`（Desktop 钥匙环内存主密钥 / Web 文件密钥 + AES-256-GCM 分文件 + `secret-redaction`）、`workspace`                   | 1. `check:deps` 零环依赖；`server/app.ts` 不超 360 行<br>2. 未开总开关、关闭总开关熔断、提权升级、路径越界与 `.env`/`.ssh` 防误用拦截、凭据脱敏、活跃写租约 `409 PLUGIN_BUSY` 及 `v31 -> v30` `user_version` 原地回退全部单测覆盖<br>3. Tier 1 插件（含 `todo-kanban`）零回归                                                              |
| **Phase M2a：Import Map 单实例 React、Trusted 资产路由与首批 Slot** | 1. `shared/plugins/host-sdk-contract.ts` 类型契约 + `index.html` 静态 `importmap` + `client-assets.ts` `'sha256-...'` CSP 哈希 + `/api/plugins/runtime-shims/*.mjs`<br>2. `/api/plugins/:pluginId/trusted-assets/:versionKey/*` 四重门禁路由（天然接入 Desktop Pairing 并拒止 `Origin: null`）+ `asset-route.ts` 拦截 Tier 2 + `vite.config.ts` `/plugin-assets` 代理<br>3. `AtelierHostSDK` 基础版 + `PluginErrorBoundary` + `PluginDisposableStore` + 总开关关闭/升级时的受控渲染层软刷新净空<br>4. 设置页 `allowTrustedHostPlugins` 总开关、Tier 2 红色高危确认 UI（含 `local:` 开发源热重载提示）与首批 2 个轻量 Slot（`composer-toolbar`、`status-bar`，`React.lazy` 拆分） | 1. Tier 2 ESM（含打包第三方 React 组件）通过裸 `import 'react'` 成功挂载且零双实例 Hook 崩溃；`client-assets.ts` 保持无 `'unsafe-inline'`<br>2. Tier 1 `Origin: null` iframe 与未配对进程请求 `trusted-assets` 均返回 `403`<br>3. 单插件渲染抛错不拖垮 Chat；关闭总开关后进程回收且渲染层净空；`check:i18n` / `check:ui` / bundle 预算全绿 |
| **Phase M2b：共享 UI 原语下沉、多标签 Surface 与剩余 Slot**         | 1. 将通用 `Toast`、`DiffBlock`、`CodeViewer` 下沉至 `frontend/src/components/` 并接入 `AtelierHostSDK`<br>2. 多标签工作区 Surface 容器（按 `{ pluginId, surfaceId, resourceKey }` 去重聚焦与刷新）<br>3. 剩余 2 个 Slot：`sidebar-section`、`bottom-drawer`                                                                                                                                                                                                                                                                                                                                                                                                                      | 1. 无 `no-app-to-feature-internals` 违规<br>2. 重复打开同一文件/Diff 资源准确聚焦并刷新，停用插件时关闭全部关联 Tab 并恢复焦点                                                                                                                                                                                                             |
| **Phase M3：集中式 WS 分发、带流控的 Extension Host 与编程式 PTY**  | 1. 抽离 `server/http/upgrade-dispatcher.ts` 解决与 `TerminalTransport` 升级冲突 + `POST /api/plugins/:pluginId/ws-ticket` + `['atelier.plugin.v1', 'ticket.<64hex>']` 双子协议单次票据握手<br>2. `worker-host.ts` 支持 `(pluginId, projectId)` 空闲 TTL / LRU 并发上限回收、双向 `host-call` IPC、`stream.*` 256 KiB Credit 窗口流控、心跳与指数退避熔断<br>3. 编程式插件 PTY 管理器（共享 `terminal/process.ts` + `ownerPluginId` 停用确定性回收）接入 `HostServiceContainer.terminal`                                                                                                                                                                                          | 1. 终端 WS 与插件 WS 共存无 `403` 冲突；浏览器子协议握手通过且未持有效票据连接被拒<br>2. 高频 PTY / 流式输出下背压生效、心跳不误熔断；多项目并发受 LRU 上限保护；停用/卸载零孤儿进程                                                                                                                                                       |
| **Phase M4：双引擎 Agent Hooks、动态斜杠命令与全栈参考插件**        | 1. `agent-hooks.ts` 接入双引擎（`beforePromptAssemble` 共享 `1500ms` 总墙钟预算保缓存、`beforeToolCall` 共享 `2000ms` 总预算且永不覆盖 `ask` 审批门禁、`afterToolCall`/`onRunCompleted` 异步触发）<br>2. 动态 `slashCommands` 抽离 `plugin-commands.ts` 接入补全菜单<br>3. 交付全栈 IDE 参考插件 `examples/plugins/code-explorer-ide`（文件树侧栏 + 多标签代码/Diff 预览 + 状态栏 + `mode: 'prompt'` `/explain` 命令 + `workerTools` 联动）                                                                                                                                                                                                                                      | 1. 多插件并发下单轮 Hook 延迟严格受总预算封顶；`beforeToolCall` 返回 `allow` 仍触发宿主 `PermissionService` 审批<br>2. 全栈 IDE 参考插件在 Web 与真实 Electron 窗口端到端验收通过                                                                                                                                                          |

---

## 5. 非目标与明确排除项（Out of Scope）

1. **不做云端插件商店、CA 签名基础设施或跨平台 OS 级内核沙箱**：沿用 GitHub Commit SHA + Package Digest 锁定 + 本地受控目录；Tier 2 明确以 `Full Host Equivalence` 高危信任门禁治理，不伪造针对恶意原生进程的用户态假沙箱。
2. **不把内置核心模块强行降级为外部插件**：`Git`、`Terminal`、`Browser`、`Chat` 继续保留内置源码直连体验，但逐步共享同一套多标签 Surface 与 UI 原语。
3. **不支持跨插件互相注入或直接修改宿主 Redux/TanStack Store**：所有扩展必须经版本化 `AtelierHostSDK` 与声明式槽位契约交互。

---

## 6. 对抗评审修订记录（2026-12-17 `agy-review` + 代码基线复核）

1. **裸说明符 React 单实例共享闭环**：修正无 Import Map 下 `external: ['react', 'react/jsx-runtime']` 无法被浏览器原生 `import()` 解析的阻断缺陷，改为 `index.html` 固定静态 `importmap` + `client-assets.ts` `'sha256-...'` 精确 CSP 哈希 + `/api/plugins/runtime-shims/*.mjs` 虚拟模块重导出。
2. **Tier 2 资产路由迁入 `/api/` 并补齐 `package_digest` 列**：发现 `v30` `installed_plugins` 未持久化 `package_digest` 且 `/plugin-assets/*` 允许 `Origin: null`；在 `0031` 补齐第 4 列 `package_digest`，并将 Tier 2 资产移至 `/api/plugins/:pluginId/trusted-assets/*` 以天然继承 Desktop `bindPairing` 与非不透明同源防线。
3. **能力门面安全定位去伪存真**：明确 `HostServiceContainer` 与分文件凭据加密在 `Full Host Equivalence` 下属于防良性插件误用护栏、项目防串线与脱敏审计边界，且 Desktop 主密钥仅驻留 Runtime 闭包内存不落盘至数据目录。
4. **运行态 ESM 缓存净空与多项目进程上限**：补充关闭 Tier 2 总开关或升级活跃 `uiBundle` 时的受控渲染层软刷新（`location.reload()`），并为 `(pluginId, projectId)` Worker 增加空闲 TTL 与 LRU 并发进程上限。
5. **WS 双子协议握手、IPC Credit 流控与多插件 Hook 总预算**：对齐 `TerminalTransport` 双子协议模式（仅回显 `'atelier.plugin.v1'`），为多路复用 `stream.*` 增加 `256 KiB` Credit ACK 背压窗口，将 `agentHooks` 超时定义为跨插件共享总墙钟预算，并校准 `v31 -> v30` 回退时的 `PRAGMA user_version = 30` 版本锁要求。
