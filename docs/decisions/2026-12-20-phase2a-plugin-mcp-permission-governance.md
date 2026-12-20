# Phase 2 整体路线图修正与 Phase 2A：外部插件 MCP 工具权限与审批统一治理

- **日期**：2026-12-20
- **状态**：已审核，待实施（Phase 2A 计划）
- **前置基线**：
  - `docs/decisions/2026-12-06-unified-native-execution-and-approval.md`（原生 `claude_code` 单内核与四档 `PermissionTier`：**已实施并合并**）
  - `docs/decisions/2026-12-20-phase1-plugin-lazy-activation-and-p1-capabilities.md`（Phase 1 懒加载、`engines.atelier`、P1 桥接、可观测性与 8 个官方示例插件适配：**已合并**）
  - `feat/plugin-dx-scaffold-and-diagnostics-ux`（脚手架升级、诊断告警条与开发者文档同步：**已完成并推送**）

---

## 1. 基线偏差修正与剩余任务整体规划

经实盘源码审计，`docs/decisions/2026-12-06-unified-native-execution-and-approval.md` 中的原生 `claude_code` 单内核、四档 `PermissionTier`（`readonly` / `approval` / `auto_edits` / `trusted`）、`controlled-approval.ts` 与 RTK 清理已经上线合并，不再重复立项。

但源码审计同时发现一个真实未闭环的安全治理缺口：`server/modules/runs/mcp-tools/index.ts` 对外部插件声明式 `storageTools` 与 `workerTools` 做了无条件注册与直通执行，完全绕过了四档权限模式与 `PermissionService` 审批管线。

按工程依赖与返工成本最优顺序，剩余任务整体路线图如下：

| 阶段                     | 核心目标                                                                       | 排序理由                                                                                   |
| :----------------------- | :----------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| **Phase 2A（当前优先）** | **外部插件 MCP 工具 × 四档权限与 `PermissionService` 统一治理**                | 补齐真实越权缺口；必须在扩充更多插件 MCP 工具前定型 `access: 'read' \| 'approval'` 契约    |
| **Phase 2B-1**           | **官方插件本地零冷启动 MCP 工具矩阵扩充**                                      | 直接复用 2A 契约与审批流，为高价值官方插件补齐标准 Agent 工具                              |
| **Phase 2B-2**           | **LSP 诊断 / 定义跳转桥接 + `code-explorer-ide` 升级**                         | 在插件生态与权限边界稳固后引入语言服务器协议桥接（`sdk.workbench.diagnostics` / 符号跳转） |
| **Phase 2C（按需）**     | **API Studio 进阶（OAuth 2.0 PKCE/Client Credentials + 后置断言/变量提取链）** | 独立业务插件迭代，与宿主核心解耦，可按需穿插                                               |
| **远期预留**             | **类 AHP 会话进程拓扑演进**                                                    | 仅在确需接入多进程/跨协议外部 Agent 宿主时启动，当前单机单内核保持简洁                     |

---

## 2. Phase 2A 问题定义与设计目标

### 2.1 当前代码缺口（实盘定位）

1. `server/modules/runs/mcp-tools/index.ts` 无条件调用 `registerExternalPluginStorageTools` 与 `registerExternalPluginWorkerTools`，未按 `host.run.mode` 裁剪。
2. `server/modules/plugins/external/storage-mcp-tools.ts` 直接执行 `upsert` / `delete`，既未在 `readonly` 模式裁剪，也未在 `approval` / `auto_edits` 模式调用 `host.approve`。
3. `server/modules/plugins/external/worker-mcp-tools.ts` 未区分只读与有副作用的 Worker 工具，导致 `run_project_script`、`api_send_request`、`memory_remember` 等工具在 `readonly` 或 `approval` 模式下静默直通执行。
4. `shared/plugins/external-manifest.ts` 的 `externalWorkerToolSchema` 缺少 `access` 声明字段。

### 2.2 四档权限裁决矩阵（硬性不变量）

以 `server/modules/runs/mcp-tools/checked-mcp.ts` 为既有参考标杆，外部插件工具统一纳入宿主四档权限体系：

| 工具类别 / 操作                                 | `readonly`                                                             | `approval`（手动审批）                        | `auto_edits`（仅自动改代码）                  | `trusted` / `automatic`                |
| :---------------------------------------------- | :--------------------------------------------------------------------- | :-------------------------------------------- | :-------------------------------------------- | :------------------------------------- |
| `workerTools`（`access: 'read'`）               | 注册并直接放行                                                         | 注册并直接放行                                | 注册并直接放行                                | 注册并直接放行                         |
| `workerTools`（`access: 'approval'`，**默认**） | **注册期裁剪** + 执行期兜底拒绝（403）                                 | 执行前走 `host.approve(kind: 'mcp')` 人工审批 | 执行前走 `host.approve(kind: 'mcp')` 人工审批 | 走 `host.approve` 自动放行并留审计记录 |
| `storageTools`（`list` / `get`）                | 注册并直接放行                                                         | 注册并直接放行                                | 注册并直接放行                                | 注册并直接放行                         |
| `storageTools`（`upsert` / `delete`）           | **注册期从 `operations` 裁剪**（空集则不注册）+ 执行期兜底拒绝         | 执行前走 `host.approve(kind: 'mcp')` 人工审批 | 执行前走 `host.approve(kind: 'mcp')` 人工审批 | 走 `host.approve` 自动放行并留审计记录 |
| `agentHooks.beforeToolCall`                     | 先于审批执行；**`allow` 永不绕过 `host.approve`**，`deny` 立即一票否决 | 同左                                          | 同左                                          | 同左                                   |
| 子代理（`atelier-explore` / `atelier-worker`）  | 保持白名单隔离，**默认不暴露外部插件 MCP 工具**                        | 同左                                          | 同左                                          | 同左                                   |

> 说明：`storageTools` 混合读写工具（如 `todo_move` 声明 `['get', 'upsert']`）在 `readonly` 模式下动态收敛为只读子集 `['get']`（同步收敛 Zod enum 与描述）；纯写/删工具在 `readonly` 下不注册。

---

## 3. 分 Batch 实施计划

### Batch 1：共享 Manifest 契约与安全默认值

- **`shared/plugins/types.ts` & `shared/plugins/external-manifest.ts`**：
  - 新增 `pluginToolAccessLevels = ['read', 'approval'] as const` 与 `PluginToolAccess`。
  - `externalWorkerToolSchema` 增加 `access: z.enum(pluginToolAccessLevels).default('approval')`（向后兼容旧版 manifest，缺省按最安全的 `'approval'` 收敛）。
  - `toRuntimePluginManifest` 透传 `workerTools[].access`。

### Batch 2：运行时审批门禁、TOCTOU 复检与审计事件

- **`server/modules/plugins/external/storage-mcp-tools.ts`**：
  - 注册期按 `host.run.mode` 裁剪 `operations`（`readonly` 仅保留 `list`/`get`，为空则不注册）。
  - 执行期：64 KiB 参数上限校验 → 写/删操作复核最新 `run.mode === 'edit'`（`host.getCurrentRun?.() ?? host.run`）并调用 `host.approve({ toolCallId, kind: 'mcp', command, reason }, host.toolSignal())` → 审批通过后 TOCTOU 二次复检（`verifyCurrent`、`verifyDispatch`、插件启用态与 `storage` + `mcp-tools` 权限）→ 执行并上报 `mcp.call_started` / `mcp.call_finished` 事件（携带 `pluginId`、`source: 'plugin-storage'`）。
- **`server/modules/plugins/external/worker-mcp-tools.ts`**：
  - 注册期：`host.run.mode !== 'edit'` 且 `access === 'approval'` 时不注册。
  - 执行期：64 KiB 参数上限校验 → `access === 'approval'` 时复核最新 `run.mode === 'edit'` 并调用 `host.approve(kind: 'mcp')` → 审批通过后 TOCTOU 二次复检（`verifyCurrent`、`verifyDispatch`、插件启用态、`backend-worker` + `mcp-tools` 权限及 `packageDigest` 一致性）→ 调用 `pluginWorkerHost.call`（绑定 `toolSignal()` 取消语义）并上报 `mcp.call_started` / `mcp.call_finished` 事件（携带 `pluginId`、`source: 'plugin-worker'`）。
- **`server/modules/runs/mcp-tools/index.ts` & `types.ts`**：
  - 核查并补齐最小必需的 `RunMcpToolHost` 字段透传，不增加 `agent.ts` / `app.ts` 复杂度。
- **UI 审批卡兼容性**：
  - 复用现有 `Permission['kind'] === 'mcp'` 通道，桌面审批卡与 Telegram 审批通道均已原生支持，无需新增枚举。

### Batch 3：官方 8 个示例插件、脚手架与文档同步

- **8 个官方示例插件 `workerTools[].access` 分类清单（共 16 个）**：
  - `'read'`（11 个）：
    - `agent-guard`: `agent_guard_policy`
    - `api-studio`: `api_list_endpoints`, `api_get_endpoint`, `api_list_schemas`, `api_get_schema`
    - `code-explorer-ide`: `code_explorer_list_files`, `code_explorer_search`
    - `git-release-pilot`: `git_release_summary`
    - `project-memory`: `memory_recall`, `memory_list`
    - `task-runner`: `get_last_task_output`
  - `'approval'`（5 个）：
    - `api-studio`: `api_send_request`, `api_run_collection`
    - `project-memory`: `memory_remember`, `memory_forget`
    - `task-runner`: `run_project_script`
- **脚手架与文档**：
  - 更新 `scripts/create-plugin.mts` 注释/示例与 `docs/plugin-development.md`（补充外部插件 MCP 工具四档权限与审批行为章节）。

### Batch 4：全链路测试与独立 Code Review

- 新增 `tests/workbench-plugins-external-mcp-permissions.test.ts`，覆盖：
  1. `readonly` 注册期裁剪与执行期兜底拒绝（含混合型 `storageTools` 收敛）。
  2. `approval` / `auto_edits` 人工审批放行与拒绝（拒绝时不触发 Worker / 不落盘）。
  3. `trusted` / `automatic` 自动放行与审计记录。
  4. TOCTOU 复检（审批等待期间停用插件、撤权、`packageDigest` 变更或切换为 `readonly`）。
  5. `agentHooks.beforeToolCall` 联动（`deny` 阻断；`allow` 永不绕过 `host.approve`）。
  6. `buildSubagentToolLists` 子代理隔离回归与 8 个官方示例插件清单校验。
- 本地全量门禁验证（`format:check`、`npm run check`、`check:headers`、`build:plugins && check:plugins`、单测）+ 派发独立只读评审子代理（`independent-code-review`）通过后，提交推送至新特性分支 `feat/plugin-mcp-permission-governance`。
