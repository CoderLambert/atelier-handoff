# DSH 级全栈 IDE 插件架构（Tier 2 Trusted Host Extension）架构决策与实施计划

> **状态**：已通过独立架构预审并完成全部阻断项修订（基线 `feat/workbench-plugin-system@80c99935`，SQLite `LATEST_SCHEMA_VERSION = 30`）。待用户确认后按 M1 → M2a → M2b → M3 → M4 顺序开工。

## 1. 问题与范围

当前 `atelier-handoff` 已落地 **Tier 1 零信任沙箱插件系统**（见 `docs/decisions/2026-12-16-workbench-plugin-system.md`），支持 GitHub/本地直装、不透明 Origin `<iframe sandbox="allow-scripts allow-forms">` + `MessageChannel`、通用 `PluginStorage`、左侧主视图与右侧伴随面板挂载、声明式 `storageTools` 以及隔离 Node.js Worker 执行的 `workerTools`。

但若要让外部插件具备 **DSH（如 `dsh-plugin-git`）+ Pi Agent 级别的全栈 IDE 扩展能力**（文件树、多标签代码/Diff 编辑器、LSP/诊断、底部输出/控制台、会话输入区胶囊、状态栏与深度 Agent 管线扩展），当前 Tier 1 体系存在 4 个结构性缺口：

1. **UI 扩展点单一**：外部插件只能占据整个主视图或单一右侧伴随面板（iframe），无法向编辑区多标签（按 `{ pluginId, surfaceId, resourceKey }` 去重聚焦与刷新）、会话输入区（Composer Toolbar）、状态栏、侧栏分区或底部抽屉注入原生交互，也无法复用宿主 React 原语。
2. **缺少能力化宿主服务容器（Host Services / IoC）**：外部插件无法受控访问当前绑定项目的文件系统（安全读/写/监听）、Git 读写服务、编程式 PTY 终端与按插件隔离的加密凭据库。
3. **Worker 通信仅支持单次请求-响应**：`ExternalPluginWorkerHost` 当前仅支持单次 `call(method, params)` IPC，缺少双向宿主回调、流式分块传输与 WebSocket/SSE 桥接，无法承载 LSP、DAP 或实时构建/监听流。
4. **Agent 运行时扩展深度不足**：外部插件目前只能向模型注册 MCP 工具，缺少受审批门禁与超时预算约束的运行时管线 Hook（动态轮次上下文注入、Tool Call 审计/拦截、自定义斜杠命令 `/cmd` 与 Run 完成通知）。

---

## 2. 核心架构决策：双轨分级信任模型（Tier 1 vs. Tier 2）

为守住 Tier 1「社区 GitHub 链接即装即用、零信任沙箱隔离」的安全底线，本 ADR 采用**双轨分级信任架构**，并如实界定两轨的真实信任边界：

| 维度 | **Tier 1：零信任沙箱插件（`trustLevel: 'sandboxed'`，默认，已上线）** | **Tier 2：受信宿主扩展（`trustLevel: 'trusted-host'`，本 ADR 新增）** |
| --- | --- | --- |
| **典型场景** | Todo 看板、项目笔记、Prompt 模板库、外部 SaaS 仪表盘 | 文件树与多标签代码/Diff 编辑器、LSP/诊断、Git/PR 远端协作、数据库客户端、Agent 管线扩展 |
| **真实信任级别** | **零信任隔离**：不透明 `null` Origin iframe，物理隔绝宿主 DOM / Cookie / Pairing 头 | **完全宿主等效信任（Full Host Equivalence）**：前端 ESM 运行于主渲染进程（`wc.mainFrame`），后端子进程无 OS 沙箱；安全防线依赖**高危信任门禁 + Commit SHA/Digest 锁定 + 能力抽象与审计治理** |
| **信任门槛** | 标准权限确认（`storage` / `mcp-tools` / `backend-worker` / `network`） | **显式高危门禁**：须全局开启 `allowTrustedHostPlugins`（默认 `false`）+ Commit SHA/Digest 锁定 + 红色风险确认；升级时只要 `packageDigest` 变化即强制重新确认 |
| **前端运行方式** | `<iframe sandbox="allow-scripts allow-forms">` + `MessageChannel` | 主渲染进程按需加载预构建 ESM `uiBundle` + 宿主注入 `{ React, jsxRuntime }` 与冻结版 `AtelierHostSDK`（`Object.freeze` 仅作 API 契约防篡改，非安全沙箱），强制包裹 `PluginErrorBoundary` |
| **宿主服务访问** | 仅 `PluginStorage`、基础上下文与单次 `worker.call` | 经组合根注入的 `HostServiceContainer` 按权限派生最小特权 Facade（`fs` / `git` / `credentials` / `workspace` / M3 补齐 `terminal`） |
| **后端进程模型** | 按需短调用 `child_process.fork()` Worker | 长驻流式 `ExtensionHost` 子进程（双向 `host-call` IPC + 多路复用 `stream.*` + 集中 WS 升级分发与单次票据鉴权 + 心跳/熔断） |
| **Agent 管线** | `storageTools` + `workerTools` | 追加 `slashCommands` + 受审批红线与超时预算约束的 `agentHooks` |

**Fail-Closed 硬性红线**：
- 未显式获批 `trustLevel: 'trusted-host'` 或 `allowTrustedHostPlugins === false` 时，安装期、升级期与运行期一律拒绝（`403 PLUGIN_TRUST_REQUIRED` / `422 PLUGIN_MANIFEST_INVALID`）；
- 用户事后关闭 `allowTrustedHostPlugins` 总开关时，立即对所有已装 Tier 2 插件执行运行态熔断（停用回收 UI Slot / Surface / Worker / PTY / Watcher，阻断其资产加载、HostService 与 Agent Hook）；
- Tier 1 插件远端升级为 `trustLevel: 'trusted-host'` 视为高危提权，必须走完整 Tier 2 新装确认门禁并在切换前执行 `checkDisable` 忙态检查。

---

## 3. 五大核心支柱设计（对齐真实代码库约束）

### 3.1 支柱 A：多区域 UI 槽位、多标签 Surface 与 React 运行时共享

1. **清单扩展（`shared/plugins/external-manifest.ts` & `shared/plugins/types.ts`）**：
   - `trustLevel?: 'sandboxed' | 'trusted-host'`（默认 `'sandboxed'`）；
   - `permissions` 上限由 `.max(10)` 提升至 `.max(20)`；`sandboxed` 清单严禁声明 `uiBundle`、`surfaces`、`slots`、`commands`、`slashCommands`、`agentHooks` 或任意 Tier 2 权限（校验期 `422` 拒绝）；
   - `uiBundle?: string`（Tier 2 预构建 ESM 入口，如 `dist/client/index.mjs`）；
   - `contributes` 新增声明点（仅 `trusted-host`）：
     - `surfaces`: `{ id, title, icon, singleton?, supportsSplit? }`，运行时按 `{ pluginId, surfaceId, resourceKey }` 唯一标识，重复打开同一资源自动切回并刷新；
     - `slots`: `composer-toolbar`、`status-bar`、`sidebar-section`、`bottom-drawer`；
     - `commands`: `{ id, title, shortcut?, when? }`（接入 `QuickActions` 与上下文菜单）。
2. **React 单实例共享与静态资产路由分流（解决 Critical #1）**：
   - **React 运行时共享**：因宿主前端通过 Rolldown 将 React 打包为带哈希的 `vendor-react` chunk 且无 Import Map，Tier 2 插件打包规范要求将 `react` 与 `react/jsx-runtime` 标记为 `external`（或走约定运行时适配器），宿主加载 `uiBundle` 后通过模块导出的 `activate(sdk, runtime)` 显式注入宿主 `{ React, jsxRuntime }`（或只读 `globalThis.__ATELIER_PLUGIN_RUNTIME__`），彻底杜绝双 React 实例导致的 Invalid Hook Call 崩溃。
   - **Dev 代理补齐**：在 `frontend/vite.config.ts` 中为 `/plugin-assets` 增加与 `/api` 同等的开发代理转发。
   - **资产路由安全分流（`server/http/plugins/asset-route.ts`）**：区分 Tier 1 静态资产与 Tier 2 `uiBundle`：请求命中 Tier 2 插件资产时，服务端**强制校验** `allowTrustedHostPlugins === true`、`trustLevel === 'trusted-host'`、当前项目/全局启用态以及 `trusted_approved_digest === record.packageDigest`，不返回 `Access-Control-Allow-Origin: *`，仅允许同源加载。
3. **宿主 UI 原语前置下沉与故障隔离（解决 Important #10 & #7）**：
   - 遵循 `.dependency-cruiser.cjs` 与 `no-app-to-feature-internals` 门禁，先将通用 `Toast`（当前仅在 `features/git/hooks/use-git-toast`）、`DiffBlock`（参考 `features/git/diff.tsx` / `features/inspector/diff-view.tsx`）与 `CodeViewer` 下沉抽取至 `frontend/src/components/`，再由 `frontend/src/app/plugins/host-sdk/` 统一封装为冻结版 `AtelierHostSDK`。
   - 为守住 `workspace.tsx`（当前 858/880 行）、`composer.tsx`（730/730 行）的行数红线及 `vite.config.ts` 中 `workspace` chunk ≤ 300 kB 预算，Tier 2 加载器、多标签 Surface 容器与 Slot 宿主均独立拆至 `frontend/src/app/plugins/{host-sdk,slots,surfaces}/*` 并通过 `React.lazy` 懒加载。
   - 每个 Slot / Surface 包裹 `PluginErrorBoundary`，单插件渲染异常降级为错误卡片 + 「停用插件」操作；停用/卸载时经 `PluginDisposableStore` 原子清理全部 Slot、Surface Tab、Command 并恢复焦点。

### 3.2 支柱 B：零环依赖的能力化宿主服务容器（HostServiceContainer）

为严防 `plugins → terminal → runs → plugins` 循环依赖（`scripts/checks/import-boundaries.mts` 将 `import type` 也计入模块图），**`server/modules/plugins/host-services/` 只定义零跨模块导入的纯 Port 接口与权限校验包装层**，所有跨领域实现适配器统一在组合根 **`server/runtime/plugin-host-services.ts`** 装配注入（同时不向已达 358/360 行的 `server/app.ts` 堆砌代码）：

| 权限标识 | 服务门面 | 真实代码基座与安全约束 |
| --- | --- | --- |
| `workspace-fs:read` | `host.fs.readFile / readdir / stat / watch` | **复用 `server/infra/attachments/files.ts` 的 `resolveProjectPath` + `isSensitiveProjectParts`**（而非仅 `fs-safe.ts`），强绑定有效 `projectId`，逐段 `lstat` 阻断符号链接/多硬链接逃逸，**读写监听统一拦截 `.env*`、`.ssh`、`.aws`、`.git`、`.npmrc`、`id_rsa`、`*.pem`、`*.key` 等敏感路径**；单文件读上限 2 MiB；`watch` 设单插件句柄上限（默认 16）并在 `onDisabled` 时确定性关闭。 |
| `workspace-fs:write` | `host.fs.writeFile / mkdir / rename / unlink` | 同上路径与敏感黑名单校验 + 拒绝写入 `$ATELIER_DATA_DIR`；写文件采用同目录 `O_NOFOLLOW` 临时文件 + 原子 `rename` 防 TOCTOU 竞态，全部写操作记录审计日志。 |
| `git:read` / `git:write` | `host.git.status / diff / log / stage / commit` | 通过组合根适配 `server/modules/git/`；在 `WorktreeLeaseManager`（`server/modules/git/worktree/lease-manager.ts`）中扩展 `ActiveWorktreeLease` 增加 `ownerPluginId?: string` 并经 `server/modules/git/index.ts` 导出，按 `ownerPluginId` 精确判定 `409 PLUGIN_BUSY`，避免与内置 Git 提交互相误拦。 |
| `credentials` | `host.credentials.get / set / delete / listKeys` | 服务端独立实现按插件分文件的 `AES-256-GCM` 加密存储（`$ATELIER_DATA_DIR/plugin-secrets/<pluginId>.enc`，`0o600`）：Desktop 端主密钥由 Electron `credential-store.mts` 在启动时经受控环境变量/IPC 注入；Web 端使用 `$ATELIER_DATA_DIR/.plugin-master.key`（`0o600`）或明确降级告警。天然支持 `listKeys` 与卸载彻底删除；**所有写入值强制注册至 `server/infra/tools/secret-redaction.ts`（`registerSecretSource`）**防止日志与工具输出泄漏。 |
| `workspace-events` | `host.workspace.getActiveProject / onEvent` | 仅下发非敏感元数据（项目 ID/名称、活跃会话 ID、文件变更通知），严禁透传凭据、Cookie 或会话私密正文。 |
| `terminal`（**M3 交付**） | `host.terminal.create / write / resize / close` | **不强耦合人工会话终端 `TerminalManager` 的 `sessionId` / `firstReadyTimer` 状态机**；复用 `server/modules/terminal/process.ts` 与 `WorktreeLeaseManager.reserveTerminal` 实现编程式插件 PTY 管理器，打标 `ownerPluginId`、支持 `onData` 流式回传，并在插件停用/卸载时 100% 确定性销毁。 |

### 3.3 支柱 C：集中式 WebSocket 升级分发、单次票据鉴权与流式 Extension Host

1. **解决 `TerminalTransport` 升级冲突与鉴权绕过（Critical #2）**：
   - 将 `server/app.ts` 中的 HTTP `upgrade` 监听重构为**集中路由分发器**（`server/http/upgrade-dispatcher.ts`），按路径前缀精准分发至 `TerminalTransport`（`/api/terminals/...`）与插件流式路由（`/api/plugins/:pluginId/ws`），未知路径统一回 `404` 关闭，消除 `terminal/transport.ts:37-41` 抢先 `403` 掐断其它 WS 升级的冲突。
   - **强制单次票据鉴权**：因 Desktop `bindPairing` 仅拦截 `http://127.0.0.1/*` 而不覆盖 `ws://`，插件 WS 必须沿用终端安全模式：先经 `POST /api/plugins/:pluginId/ws-ticket`（走完整 CSRF + Desktop Pairing + 启用态 + `trustLevel` 校验）签发短时单次 64-hex 票据，升级期经 `Sec-WebSocket-Protocol: ticket.<token>` + 同源检查一次性消费。
2. **双模式流式 Extension Host（`server/modules/plugins/external/worker-host.ts`）**：
   - 兼容 Tier 1 短调用 `{ id, method, params }`；
   - 新增 Tier 2 双向协议：Worker 可反向发送 `{ kind: 'host-call', id, service, method, params }` 调用 `HostServiceContainer`；支持多路复用 `stream.open / chunk / end / error / cancel`（单流背压上限防 OOM）；支持心跳检测、内存上限（Tier 1 `256MB` / Tier 2 `512MB`）与连续崩溃指数退避熔断，状态变更广播 `plugins.worker.status` SSE。

### 3.4 支柱 D：双引擎 Agent 运行时 Hook 与动态斜杠命令（解决 Important #6 & #11）

1. **精确 Hook 挂点与双引擎（Controlled SDK vs. `native-v1`）一致性**：
   - 新建独立模块 `server/modules/plugins/external/agent-hooks.ts`（不向 837/850 行的 `server/infra/agent/agent.ts` 堆砌逻辑），显式**排除** `compact`、`plan-proposal`、`workspaceFree`、`sideChat.discussion` 及 `subagent`（`event.agent_id`）：
   - `beforePromptAssemble`：挂在 `buildInitialPrompt` 的用户轮次上下文（**严禁拼接至 `systemPrompt` 以避免击穿 Claude Prompt Cache**；`resumeExisting` 续接轮次按同一机制注入当前轮次上下文），单次总字符上限 `4000`，超时 `1500ms`，异常按 `fail-open` 跳过并记警告。
   - `beforeToolCall`：挂在 `server/modules/runs/tools/hooks.ts`（`preTool`）之前执行；仅允许返回 `{ action: 'allow' | 'deny', reason? }`：
     - **铁律**：返回 `allow` 时**只表示插件不反对，必须继续落入宿主既有的 `hooks.ts:283`（`ask`）→ `controlledCanUseTool` → `PermissionService` 审批链（以及 `native-v1` 既有安全策略）**，绝不能短路覆盖 `ask` 或绕过审批；
     - 超时 `2000ms`；显式声明 `policy: 'fail-closed'` 的安全审计钩子在超时/崩溃时拒绝该次工具调用，默认 `fail-open`。
   - `afterToolCall`：挂在工具完成后异步触发（超时 `1000ms`，只读摘要，不阻塞主循环），用于刷新文件树/诊断/看板。
   - `onRunCompleted`：挂在 Run 终态落盘后异步触发。
2. **动态斜杠命令（`contributes.slashCommands`）**：
   - 保留 `shared/sessions/session-commands.ts` 中的内置命令 `['plan', 'compact']`（不可覆盖），并将命令解析与补全数据源抽离出已触顶（730/730 行）的 `frontend/src/features/chat/composer/composer.tsx` 至独立 `frontend/src/features/chat/commands/plugin-commands.ts`；
   - `mode: 'prompt'` 展开为结构化文本进入发送流；`mode: 'worker'` 调用插件 Worker 并将返回的 Markdown/结构化结果以瞬态通知卡片或侧边 Surface 展示（不新增会话持久化表）。

### 3.5 支柱 E：数据库演进与回退策略（`v30 -> v31`）

- **增量迁移**：成对新增 `server/db/migrations/0031-trusted-host-plugins.sql` 与 `server/db/migrations/apply-trusted-host-plugins.ts`（`LATEST_SCHEMA_VERSION = 31`），为 `installed_plugins` 增加只增不改的 3 列：`trust_level TEXT NOT NULL DEFAULT 'sandboxed'`、`trusted_approved_at TEXT`、`trusted_approved_digest TEXT`；全局设置键 `workbench-plugins-v1` 增加 `allowTrustedHostPlugins: boolean`（默认 `false`）。
- **兼容性与回退策略**：
  - 既有 Tier 1 插件自动落入 `trust_level = 'sandboxed'`，零数据迁移损耗；
  - 若需回退至 `v30`：因新增列均有默认值且无外键破坏，回退前只需卸载/停用 Tier 2 插件并关闭 `allowTrustedHostPlugins`，现有 `v30` 表结构与 Tier 1 插件数据完整保留。

---

## 4. 修订后的分阶段实施计划（M1 → M2a → M2b → M3 → M4）

每阶段独立验证（`npm run check`、`format:check`、`check:headers`、全量单测、Web/Desktop 构建）并执行一轮 `user:independent-code-review` 独立审查后再进入下一阶段：

| 阶段 | 核心交付物（已消除跨阶段倒挂并控制单次体量） | 验收与退出标准 |
| --- | --- | --- |
| **Phase M1：契约、`v31` 迁移与基础 `HostServiceContainer`** | 1. `shared/plugins/` 扩展 `trustLevel`、Tier 2 权限（上限 20）与新 `contributes` 校验（`sandboxed` 禁声明 Tier 2 字段）<br>2. `0031` 迁移 + `allowTrustedHostPlugins` 总开关与运行态熔断 + Tier 1→Tier 2 提权确认门禁<br>3. `server/modules/plugins/host-services/` 纯 Port + `server/runtime/plugin-host-services.ts` 装配：`fs`（复用 `resolveProjectPath` + `isSensitiveProjectParts` + 原子写）、`git`（扩展 `WorktreeLeaseManager` `ownerPluginId`）、`credentials`（AES-256-GCM 分文件 + `secret-redaction`）、`workspace` | 1. `check:deps` 零环依赖；`server/app.ts` 不超 360 行<br>2. 未开总开关、关闭总开关熔断、提权升级、路径穿越、`.env`/`.ssh` 读拦截、跨插件凭据隔离、活跃写租约 `409 PLUGIN_BUSY` 全部单测覆盖<br>3. Tier 1 插件（含 `todo-kanban`）零回归 |
| **Phase M2a：Trusted Host ESM 加载器、设置页门禁与首批 Slot** | 1. `asset-route.ts` Tier 2 严格鉴权与 Digest 校验 + `vite.config.ts` `/plugin-assets` 代理<br>2. `AtelierHostSDK`（基础版 + React 运行时注入防双实例）+ `PluginErrorBoundary` + `PluginDisposableStore` 清理<br>3. 设置页 `allowTrustedHostPlugins` 总开关与 Tier 2 红色高危确认 UI<br>4. 首批 2 个轻量 Slot：`composer-toolbar`、`status-bar`（独立拆文件，`React.lazy` 守住 chunk 预算） | 1. Tier 2 ESM 成功挂载并复用宿主 React（无 Hook 崩溃）<br>2. 单插件崩溃不拖垮 Chat；禁用或关总开关后 Slot 即刻卸载并恢复焦点<br>3. `check:i18n` / `check:ui` / bundle 预算全绿 |
| **Phase M2b：共享 UI 原语下沉、多标签 Surface 与剩余 Slot** | 1. 将通用 `Toast`、`DiffBlock`、`CodeViewer` 下沉至 `frontend/src/components/` 并接入 `AtelierHostSDK`<br>2. 多标签工作区 Surface 容器（按 `{ pluginId, surfaceId, resourceKey }` 去重聚焦与刷新）<br>3. 剩余 2 个 Slot：`sidebar-section`、`bottom-drawer` | 1. 无 `no-app-to-feature-internals` 违规<br>2. 重复打开同一文件/Diff 资源准确聚焦并刷新，停用插件时关闭全部关联 Tab |
| **Phase M3：集中式 WS 分发、流式 Extension Host 与编程式 PTY** | 1. 抽离 `server/http/upgrade-dispatcher.ts` 解决与 `TerminalTransport` 升级冲突 + `POST /api/plugins/:pluginId/ws-ticket` 单次票据鉴权<br>2. `worker-host.ts` 支持双向 `host-call` IPC、多路复用 `stream.*`、心跳与熔断<br>3. 编程式插件 PTY 管理器（共享 `terminal/process.ts` + `ownerPluginId` 停用确定性回收）接入 `HostServiceContainer.terminal` | 1. 终端 WS 与插件 WS 共存无 `403` 冲突；未持有效票据的本机连接被拒<br>2. 真实子进程双向调 `host.fs`/`host.git`/`host.terminal` 并流式推送至前端；停用/卸载零孤儿进程 |
| **Phase M4：双引擎 Agent Hooks、动态斜杠命令与全栈参考插件** | 1. `agent-hooks.ts` 接入双引擎（`beforePromptAssemble` 注入轮次上下文保缓存、`beforeToolCall` 永不覆盖 `ask` 审批门禁、`afterToolCall`/`onRunCompleted` 异步触发）<br>2. 动态 `slashCommands` 抽离 `plugin-commands.ts` 接入补全菜单<br>3. 交付全栈 IDE 参考插件 `examples/plugins/code-explorer-ide`（文件树侧栏 + 多标签代码/Diff 预览 + 状态栏 + `/explain` 命令 + `workerTools` 联动） | 1. `beforeToolCall` 返回 `allow` 仍触发宿主 `PermissionService` 审批；超时熔断不阻塞主对话<br>2. 全栈 IDE 参考插件端到端验收通过 |

---

## 5. 非目标与明确排除项（Out of Scope）

1. **不做云端插件商店或 CA 签名基础设施**：沿用 GitHub Commit SHA + Blob 校验 + 本地开发目录，后续可平滑叠加签名。
2. **不把内置核心模块强行降级为外部插件**：`Git`、`Terminal`、`Browser`、`Chat` 继续保留内置源码直连体验，但逐步共享同一套多标签 Surface 与 UI 原语。
3. **不支持跨插件互相注入或直接修改宿主 Redux/TanStack Store**：所有扩展必须经版本化 `AtelierHostSDK` 与声明式槽位契约交互。
