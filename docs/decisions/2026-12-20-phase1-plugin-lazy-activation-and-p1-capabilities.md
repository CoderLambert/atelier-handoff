# ADR: Phase 1 插件按需懒激活、`engines.atelier` 版本门禁与 P1 能力桥接（路线 A）

- **日期**：2026-12-20
- **状态**：Approved（与 `feat/workbench-plugin-system` @ `8c180b4d` 现网源码对齐）
- **前置基线**：`docs/decisions/2026-12-17-dsh-grade-ide-plugin-architecture.md`、`docs/decisions/2026-12-19-plugin-native-storage-and-api-studio-sqlite.md`

## 1. 背景与源码审核结论

对照现网 `feat/workbench-plugin-system`（`8c180b4d`）核查后，以下能力已完整落地，**本 ADR 不重复造轮子**：

- **五重最小权限网关**：`server/modules/plugins/host-services/container.ts`（`assertAuthorized` 校验总开关、64-hex 摘要匹配、项目启用态、`grantedPermissions`，以及停用确定性资源回收）。
- **前端 `Disposable` 与错误边界**：`PluginDisposableStore`、`TrustedHostPluginLoader` 有界 `deactivate()` / `syncEpoch` 保护、`PluginErrorBoundary`。
- **后端 Extension Host 隔离**：`worker-host.ts` 256 KiB Credit 流控、心跳、LRU/TTL 回收、指数退避熔断、400ms 优雅停机与 SSE 状态广播。
- **内置模块与 P0 桥接**：`atelier.*` 内置工具清单（`shared/plugins/manifests/tools.ts`）与 `WorkbenchPluginBridgeProvider`（P0：`openPanel`、`insertToComposer`、`runInTerminal`）。

本 ADR 确定采用 **路线 A（Atelier 原生插件体系 + 协议级借生态 MCP/Skills/LSP）**，聚焦补齐现网实际存在的 **4 个核心缺口**。

## 2. 核心设计决策

### 2.1 Tier 2 前端声明式 `activationEvents` 按需懒激活

**现网问题**：`use-trusted-plugin-sync.ts` 与 `TrustedHostPluginLoader.sync()` 在总开关开启且插件启用时，立即 `import()` 并 `activate()` 全部已启用 Tier 2 插件的 `uiBundle`，拖慢冷启动与项目切换。

**设计方案**：

- 在 `shared/plugins/external-manifest.ts` 的 `externalPluginManifestSchema` 增量新增可选字段 `activationEvents`（`string[]`，上限 32 条），支持 5 类合法格式：
  - `onStartup`（显式启动即激活）
  - `onSurface:<surfaceId>`（打开指定 Surface 或路由型 Surface 时激活）
  - `onSlot:<slotId>`（对应 Slot 实际挂载渲染时激活）
  - `onCommand:<commandId>`（触发对应 Command 时激活）
  - `onSlashCommand:<name>`（触发对应 Slash Command 时激活）
- **向后兼容规则**：未声明 `activationEvents`（或为空数组）的既有插件，默认视为 `onStartup` 语义，保证现有社区/示例插件零回归。
- **按需调度**：
  - `TrustedHostPluginLoader.sync()` 仅急加载满足 `shouldActivatePluginEagerly(manifest.activationEvents)` 的插件；其余已启用插件登记为 `deferred` 目标，不执行 `import()`。
  - 新增 `ensureActivated(pluginId)` 与 `activateByEvent(event, pluginId?)`：幂等、单飞（复用 `inflight` Map）、受 `syncEpoch` 与 `allowTrustedHostPlugins` 门禁保护。
  - Surface 宿主（`plugin-view-host.tsx` / `activity-rail.tsx`）、Slot 宿主（`lazy-plugin-slot-host.tsx`）、Slash Command 分发器（`plugin-commands.ts`）与命令占位分发在命中未激活的 `deferred` 插件时触发 `activateByEvent()`。
  - 优先为 `examples/plugins/api-studio/atelier-plugin.json` 接入 `onSurface:api-studio` / `onCommand:open-studio` 懒激活试点（设计取舍：其 `status-bar` Mock 槽位在首次打开 API Studio 或执行命令前不渲染，以换取工作台冷启动零 bundle 加载开销）。

### 2.2 `engines.atelier` 宿主版本兼容门禁

**现网问题**：`external-manifest.ts` 仅有 `apiVersion: z.literal(1)`，无法在 `apiVersion: 1` 内部随宿主迭代校验最低宿主版本。

**设计方案**：

- 在 `externalPluginManifestSchema` 增加可选 `engines: z.strictObject({ atelier: atelierEngineRangeSchema })`（支持精确版本 `X.Y.Z` 及 `>=` / `>` / `<=` / `<` / `^` / `~` 区间表达式，纯函数零第三方依赖实现）。
- 提供共享纯函数 `checkAtelierEngineCompatibility(hostVersion, range)`（放置于 `shared/plugins/engine-compat.ts`），同时在以下两处生效：
  1. **安装/预览期（`package-validator.ts`）**：宿主版本不满足时抛出 `PLUGIN_ENGINE_INCOMPATIBLE`（422）。
  2. **运行激活期（`TrustedHostPluginLoader` & `worker-host.ts`）**：宿主版本不满足时安全跳过激活并记录不兼容状态，不阻塞其余插件与主工作区。

### 2.3 P1 Workbench Capability Providers（沿用现有桥接模式）

不推倒重写已有的 `atelier.git` / `atelier.browser`，而是沿用 `frontend/src/app/plugins/host-sdk/workbench-bridge.ts` 的零循环依赖单例桥接模式，在 `sdk.workbench` 上增量开放 P1 能力：

- **File Preview**：`openFilePreview({ path, line?, column? })`（路径相对工作区校验 + 复用宿主只读预览容器）。
- **Git**：`openGitDiff({ path?, ref? })` / `openGitPanel({ tab? })`（受 `atelier.git` 模块可用性门控）。
- **Browser**：`openBrowserUrl({ url })`（仅允许 `http:` / `https:` 安全协议消毒，受 `atelier.browser` 门控）。

### 2.4 可观测性指标与错误边界重试

- 在 `TrustedHostPluginLoader` 与 `worker-host.ts` 记录轻量内存态只读指标：冷激活耗时（ms）、RPC 调用次数 / 错误计数 / P95 延迟、最近崩溃次数与原因。
- 在 `PluginErrorBoundary` 补充「重试」动作（重置错误边界状态并可触发恢复），不再只提供「停用插件」。

## 3. 明确非目标（Non-Goals）

- 不兼容 `.vsix` / `vscode.d.ts` 或 Open VSX Registry。
- 不修改现网 `permissions` 与 `requires` 的正交拆分，不新增重名 `capabilities` 字段。
- 不引入装饰器 DI 容器或浏览器 WebWorker 宿主。
- 不在 Phase 1 变更 Agent 会话进程拓扑（留待 Phase 2 类 AHP 会话协议一并推进）。

## 4. 静态守卫与验收标准

1. **Manifest Schema 校验**：新增 `activationEvents`（含非法事件名、引用未声明 surface/slot/command 的 `superRefine` 校验）与 `engines.atelier` 合法 semver range 校验单测。
2. **懒激活与版本门禁单测**：覆盖“冷启动零 `import()`”、“点击 Surface/Command 触发单飞懒激活”、“卸载/切项目竞态取消”、“`engines.atelier` 不兼容安全跳过”。
3. **全仓门禁**：`npm run format:check`、`npm run check`、`npm run build:plugins && npm run check:plugins`、`npm run check:headers -- --base origin/main` 全绿，并通过独立只读 Code Review。

## 5. 分批实施步骤（Guardrail Sprint）

- **Batch 1（本批次）**：`engines.atelier` semver 校验 + `activationEvents` Manifest 契约 + `TrustedHostPluginLoader` 懒激活调度 + Surface/Command 按需触发 + `api-studio` 试点 + 单测与文档落盘。
- **Batch 2**：P1 `WorkbenchPluginBridgeProvider`（File Preview / Git / Browser）契约、实现与安全消毒单测。
- **Batch 3**：插件可观测性只读指标快照 + `PluginErrorBoundary` 重试能力 + 设置页诊断展示。
