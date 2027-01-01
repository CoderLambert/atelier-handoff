# 工作台插件开发指南

Atelier 工作台插件系统支持 **`builtin`（内置编译模块）** 与 **`external`（免改客户端代码独立安装插件）** 双轨扩展模型；其中 `external` 进一步细分为 **Tier 1（`sandboxed` 零信任 iframe 沙箱）** 与 **Tier 2（`trusted-host` 受信宿主原生 React 扩展）**，共享统一清单契约、左侧三段式 `ActivityRail`、动态插件路由、项目级开关（`byProject`）、通用 `PluginStorage` / 隔离持久化目录 `pluginData`、宿主能力桥接 `sdk.workbench` 与 AI MCP 工具门控。

## 1. 选型准则：`builtin` vs. `external`（Tier 1 / Tier 2）

| 场景特征                                                                             | 推荐形态                 | 理由                                                                   |
| ------------------------------------------------------------------------------------ | ------------------------ | ---------------------------------------------------------------------- |
| 需要深度接入 Electron 原生能力（PTY、WebContentsView）、主会话状态或复杂多表事务     | `builtin`                | 共享 TypeScript 严格类型、shadcn/ui 与后端领域仓储                     |
| 面向特定工作流的轻量工具/看板（Todo、检查清单、表单面板）或第三方不可信扩展          | `external`（Tier 1）     | 零信任 `<iframe sandbox>` 隔离，无需开启受信宿主开关                   |
| 需要原生 React Surface/插槽、流式 WS、本地 SQLite、宿主能力桥接的全栈 IDE 扩展       | `external`（Tier 2）     | 复用宿主 React 19 / `sdk.ui.components` / `sdk.workbench` 与隔离 Worker |

## 2. 一键脚手架：`npm run create:plugin`

推荐使用内置脚手架快速生成符合规范的插件目录（支持命令行参数或交互式向导）：

```bash
# 创建 Tier 2（trusted-host）现代 TSX 插件（默认，自动生成 engines.atelier、懒加载 activationEvents 与 P1 桥接示例并构建产物）
npm run create:plugin -- my-plugin

# 创建 Tier 1（sandboxed）沙箱插件
npm run create:plugin -- my-sandbox-plugin --tier sandboxed

# 指定外部目录（不放入 examples/plugins）
npm run create:plugin -- my-plugin --dir /path/to/my-plugin
```

位于 `examples/plugins/` 下的插件统一使用以下命令构建与校验：

```bash
npm run build:plugins              # 构建全部官方/示例插件产物
npm run build:plugins -- my-plugin # 仅构建单个插件
npm run check:plugins              # TypeScript 类型检查 + 产物一致性校验
```

## 3. 外部插件目录结构与 `atelier-plugin.json`

Tier 2 现代 TSX 插件目录结构示例（样板见 `examples/plugins/code-explorer-ide/`、`examples/plugins/api-studio/`）：

```text
my-plugin/
├── atelier-plugin.json
├── src/
│   └── client/
│       ├── index.tsx      # activate(sdk) / deactivate() 入口
│       └── styles.css     # 必须按 [data-plugin-id="<id>"] 隔离
├── dist/
│   └── client/
│       └── index.mjs      # esbuild 编译产物（uiBundle）
└── server/                # 可选：声明 backend-worker 权限时提供
    └── index.mjs
```

### 清单核心字段

- `id`：全局唯一标识（不得使用保留前缀 `atelier.*`），如 `community.todo-kanban`。
- `version`：SemVer 2.0.0 版本号；`apiVersion`：固定为 `1`。
- `engines.atelier`（推荐必填）：声明兼容的宿主版本区间（如 `">=0.2.0"`、`^0.2.0`、`~0.2.0`，支持标准 SemVer 比较运算符，零第三方依赖校验）。
  - 安装/预览期不满足时直接返回 HTTP 422 `PLUGIN_ENGINE_INCOMPATIBLE`；
  - 运行期（`TrustedHostPluginLoader` 与 `worker-host.ts`）执行 fail-closed 拦截，安全跳过激活并在「设置 → 工作台插件」诊断条高亮提示所需宿主版本。
- `activationEvents`（Tier 2 推荐声明，上限 32 条）：声明式按需懒激活事件，避免冷启动时全量 `import()` 未使用的重型 bundle：
  - `onStartup`（启动即激活）
  - `onSurface:<surfaceId>`（打开指定 Surface 或路由型 Surface 时激活）
  - `onSlot:<slotId>`（对应宿主 Slot 挂载时激活；通常建议省略 `onSlot:status-bar` 以换取冷启动零加载）
  - `onCommand:<commandId>`（触发对应 Command 时激活）
  - `onSlashCommand:<name>`（触发对应客户端 Slash Command 时激活；`mode: "worker"` 命令直连后端 Worker，无需提前加载前端 bundle）
  - **向后兼容**：未声明 `activationEvents` 或为空数组时默认等价于 `onStartup`。
- `permissions`：按需声明，支持 `storage`、`mcp-tools`、`backend-worker`、`network`（需配 `networkAllowlist`）等最小权限集。
- `contributes`：
  - `surfaces` / `slots` / `commands` / `slashCommands`（Tier 2 原生扩展点）；
  - `rail` / `panel`（左侧三段式 `ActivityRail` 与右侧伴随面板）；
  - `storageTools`（零额外进程开销的声明式 AI 工具）与 `workerTools`（基于隔离 Worker 的自定义 AI MCP 工具）；
  - `agentHooks`（受控 Agent Loop 钩子，支持 `fail-open` 策略）。

## 4. 宿主能力桥接（`sdk.workbench` P0 & P1）

Tier 2 插件可通过冻结的 `AtelierHostSDK.workbench` 安全复用宿主内置模块能力，无需重复造轮子：

- **P0 能力**：
  - `sdk.workbench.openPanel(panelId)`：打开指定宿主面板；
  - `sdk.workbench.terminal.{ isAvailable(), open(), runInTab(...) }`：在受控终端打开标签或执行命令（需终端权限与命令消毒）；
  - `sdk.workbench.chat.insertToComposer(...)`：向主对话输入框插入或替换内容。
- **P1 能力**：
  - `sdk.workbench.files.openPreview({ path, line?, column? })`：在宿主只读代码预览器打开工作区相对路径并滚动至目标行（自动拦截绝对路径、`..`、`.git` 段与百分号编码绕过；`column` 为 best-effort 预留参数）。
  - `sdk.workbench.git.{ isAvailable(), openPanel({ tab? }?), openDiff({ path?, ref? }?) }`：打开宿主 Git 面板（`'files' | 'history' | 'worktrees'`）或文件/历史版本视图；`ref` 必须为完整 40 位 SHA-1 或 64 位 SHA-256 commit OID（与后端 `gitOid` 强契约对齐）。
  - `sdk.workbench.browser.{ isAvailable(), openUrl({ url, target? }) }`：仅放行无凭据的 `http:` / `https:` 安全链接。

调用前建议检查对应 `isAvailable?.()`，并对返回的 `{ ok: false }` 及 Promise 拒绝（`.catch()`）给出轻量 toast 兜底提示。

## 5. 沙箱 UI（Tier 1）与隔离 Node.js Worker

### Tier 1 沙箱 UI 协议

Tier 1 外部插件 UI 通过受控静态路由 `/plugin-assets/:pluginId/:versionKey/*` 加载至 `<iframe sandbox="allow-scripts allow-forms">`（**不授予 `allow-same-origin`**），宿主在 `load` 后通过 `MessagePort` 移交类型化通道（定义见 `shared/plugins/sdk-protocol.ts`），支持 `context.get`、`storage.*`、`toast.show`、`worker.call` 及主题/上下文/存储变更推送。

### 隔离 Node.js Worker（按需）

若声明了 `serverEntry` 并获批 `backend-worker` 权限，服务端在首次调用 `worker.call` 或 `contributes.workerTools` 时通过 `child_process.fork()` 按需启动子进程：

- 环境变量仅保留 `PATH`、`NODE_ENV` 与 `ATELIER_PLUGIN_ID`（不透传宿主密钥）；
- `cwd` 锁定为插件安装目录，内存上限 `--max-old-space-size=256`；
- 通过 Node IPC 接收 `{ id, method, params }` 并返回 `{ id, ok, result | error }`；
- **Tier 2 隔离持久化数据目录（`pluginData`）**：声明 `storage` 权限时自动分配 `$ATELIER_DATA_DIR/plugin-data/<pluginId>/global/` 与 `projects/<sha256(projectId)>/`（默认配额 256 MiB），可通过 `ATELIER_PLUGIN_DATA_DIR` 直接使用 Node 24 内置 `node:sqlite`（WAL + FTS5）；
- **优雅停机与卸载清理**：通过 `host.onShutdown(handler)` 注册停机钩子，禁用/卸载/回收时等待最多 400 ms 以安全完成 SQLite WAL checkpoint。

## 6. 外部插件 MCP 工具四档权限与审批治理

所有外部插件声明式 `storageTools` 与 `workerTools` 统一纳入宿主四档 `PermissionTier`（`readonly` / `approval` / `auto_edits` / `trusted`）与 `PermissionService` 审批管线：

- **`workerTools[].access` 声明**：支持 `'read' | 'approval'`，**缺省默认为 `'approval'`**（向后兼容旧版清单并按最安全默认值收敛）。
  - 仅执行纯查询/只读计算的工具应显式声明 `"access": "read"`；
  - 会产生外部请求、进程执行、写盘或状态修改副作用的工具必须保持 `"access": "approval"`。
- **四档权限矩阵**：
  - **`readonly`**：`access: 'read'` 与 `storageTools` 只读操作（`list`/`get`）直接注册并放行；`access: 'approval'` 与纯写/删 `storageTools` 在注册期裁剪，混合读写 `storageTools` 动态收敛至只读子集（同步收敛 Zod enum 与描述），执行期仍保留 `403 MCP_TOOL_NOT_ALLOWED` 兜底拒绝。
  - **`approval` 与 `auto_edits`**：有副作用的 `workerTools`（`access: 'approval'`）与 `storageTools`（`upsert`/`delete`）在执行前统一走 `host.approve(kind: 'mcp')` 人工审批（`auto_edits` 仅自动放行代码文件编辑，不自动放行插件 MCP 副作用）。
  - **`trusted` / `automatic`**：走 `host.approve` 自动放行并留存完整审计记录。
- **安全边界与审计不变量**：
  - **64 KiB 入参上限与返回值封顶**：单次调用参数序列化体积超过 64 KiB 直接返回 `413 MCP_ARGUMENTS_TOO_LARGE`；返回值超过 64 KiB 时由宿主自动裁剪为结构化截断包（`{ truncated: true, originalBytes, maxBytes, preview }`），并在 `mcp.call_finished` 事件附带 `outputTruncated: true`；
  - **只读并发注解（`readOnlyHint`）**：纯读 `storageTools`（含在 `readonly` 模式下收敛为只读的混合工具）与 `access: 'read'` 的 `workerTools` 自动向宿主注册器透传 `annotations.readOnlyHint: true`，供 Agent 运行时安全并发调度；
  - **审批后 TOCTOU 二次复检**：人工审批通过后再次校验运行有效性、`run.mode === 'edit'`、插件启用态、所需权限（`storage`/`backend-worker` + `mcp-tools`）及 `workerTools` 的 `packageDigest` 一致性，并绑定 `toolSignal()` 取消语义；
  - **Hook 与子代理隔离**：`agentHooks.beforeToolCall` 的 `deny` 立即一票否决，但 `allow` 永不绕过宿主审批；子代理（`atelier-explore` / `atelier-worker`）保持白名单隔离，默认不暴露外部插件 MCP 工具；
  - **审计事件**：实际执行阶段统一上报 `mcp.call_started` 与 `mcp.call_finished` 事件（携带 `pluginId` 与 `source: 'plugin-storage' | 'plugin-worker'`）。

## 7. 运行态可观测性与错误恢复

- **只读诊断接口（`GET /api/plugins/diagnostics`）**：暴露各外部插件 Worker 的运行状态、RPC 调用次数/错误数、64 样本有界 P95 延迟、崩溃计数、结构化崩溃原因及熔断冷却截止时间（`circuitOpenUntil`）。
- **设置页诊断条**：在「设置 → 工作台插件」中实时展示激活态（`已激活` / `按需待激活` / `版本不兼容` / `激活失败`）、冷启耗时（ms）、Worker RPC/P95/错误/崩溃指标，以及 **宿主版本不兼容提示** 与 **熔断冷却倒计时**。
- **错误边界重试**：`PluginErrorBoundary` 在隔离插件渲染异常后同时提供「重试」与「停用插件」动作，支持无刷新局部恢复。

## 8. 安装、更新与本地开发调试

1. **GitHub 直装**：在「设置 → 工作台插件 → 安装外部插件」输入公开仓库或子目录链接，预览锁定的 **40 位 Commit SHA**、权限清单与 `engines.atelier` 兼容性，确认后逐文件校验 Git Blob SHA-1 并以目录 `0o700` / 文件 `0o600` 原子落盘至 `$ATELIER_DATA_DIR/plugins/<id>/<sha>/`。
2. **本地目录批量扫描与热开发**：支持通过原生目录选择器或 `ATELIER_ENABLE_LOCAL_PLUGINS=1` + `local:/abs/path/to/plugin` 预览、安装与更新。
3. **升级与卸载**：升级若新增权限或从 Tier 1 提权至 Tier 2，必须重新确认授权；卸载时可选择是否同步清除 `PluginStorage` 与 `pluginData`。

## 9. 插件 UI 复用与宿主组件库优先原则

为避免每个新插件或新功能反复手写参差不齐的基础渲染，Atelier 对所有 Tier 2（`trusted-host`）插件执行**宿主通用组件库优先**原则：

1. **优先消费 `sdk.ui.components`**：直接复用宿主原语（`CodeViewer`、`DiffBlock`、`SchemaViewer`、`Button`、`Badge`、`Input`、`Switch`），自动继承明暗主题、无障碍交互、双语文案与对比度规范。
2. **通用 UI 能力优先沉淀到宿主组件库**：跨插件复用原语应先沉淀至 `frontend/src/components/` 并经 `shared/plugins/host-sdk-contract.ts` 与 `frontend/src/app/plugins/host-sdk/ui-primitives.tsx` 暴露。
3. **样式边界**：插件自带 CSS 必须以 `[data-plugin-id="<pluginId>"]` 作用域隔离，颜色、圆角、字体与阴影一律引用宿主 `--ui-*` / `--font-*` / `--radius-*` CSS 变量。

## 10. 后续演进方向（路线 A）

Tier 1 零信任沙箱、Tier 2 受信宿主扩展、懒激活、`engines.atelier` 门禁、P0/P1 宿主桥接与运行态可观测性均已落地。下一阶段将沿路线 A 继续推进：

1. **外部插件 MCP 工具权限统一治理（Phase 2A，已完成）**：按 `docs/decisions/2026-12-20-phase2a-plugin-mcp-permission-governance.md` 将外部插件 `storageTools` / `workerTools` 全面接入宿主四档权限、人工审批与 TOCTOU 二次复检。
2. **开放协议生态深化（Phase 2B）**：推进 LSP 诊断/跳转桥接与更多官方插件本地零冷启动 MCP 工具开放。

### 自定义文本编辑器

受信插件可通过 `sdk.ui.registerFileViewer` 注册 `editableText: true` 与精确的文件类型匹配器。Code Explorer 会优先打开匹配的编辑器，并尊重用户指定的打开方式。宿主按已授予的 `workspace-fs:write` 权限启用编辑。加载完成的可写文档提供 `replaceDraft(expected, next)`，调用返回 `true` 表示已替换当前标签的文本草稿。只读文件、过期回调和已变更的基线不能写入。保存、脏标签关闭和文件修改冲突都由 Code Explorer 管理。需要在首次打开文件时可发现的查看器应声明 `onStartup` 激活事件。
