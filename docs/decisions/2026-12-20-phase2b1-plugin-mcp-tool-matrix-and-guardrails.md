# ADR: Phase 2B-1 外部插件 MCP 工具矩阵补齐与宿主运行时护栏

- **日期**: 2026-12-20
- **状态**: 已采纳（方案 B：宿主运行时护栏 + 5 个高 ROI 官方插件 MCP 工具）
- **前置 ADR**: `docs/decisions/2026-12-20-phase2a-plugin-mcp-permission-governance.md`
- **分支**: `feat/plugin-mcp-tool-matrix`

## 1. 背景与问题

Phase 2A 已为所有外部插件的声明式 `storageTools` 与 `workerTools` 建立了统一的权限治理、只读裁剪、`host.approve` 审批拦截、TOCTOU 二次复检与 `mcp.call_started/finished` 审计事件。

在对当前 8 个官方插件的 MCP 工具矩阵与宿主运行时进行复盘后，识别出两类结构性缺口：

1. **宿主运行时护栏缺口**
   - **只读并发提示缺失**：`ExternalStorageToolRegistrar` 与 `ExternalWorkerToolRegistrar` 尚未向 `CustomToolRegistrar` 透传 `extras.annotations`（`readOnlyHint: true`），导致 Agent SDK 无法安全并发调度外部插件的只读 MCP 工具。
   - **返回体大小无统一上限**：Phase 2A 仅对工具**入参**实施了 64 KiB 上限校验（`MAX_EXTERNAL_PLUGIN_MCP_ARG_BYTES`），未对外部插件 MCP 工具的**返回值**做统一大小封顶；若某个插件返回超大日志、大数组或全量导出，会直接撑爆 `tools.output` 与模型上下文窗口。
2. **官方插件已有 Worker RPC 与 MCP 工具覆盖不均**
   - `task-runner` 已有 `tasks.discover`，但 Agent 调用 `run_project_script` 前无法直接列出可用脚本，往往需要自行读取 `package.json`/`Makefile`。
   - `git-release-pilot` 已有 `release.previewChangelog` 与 `release.writeChangelog`，但仅暴露了 `git_release_summary`，Agent 无法直接预览或受控审批写入 `CHANGELOG.md`。
   - `agent-guard` 已有 `audit.list`，但仅暴露了 `agent_guard_policy`，Agent 无法按 `all/blocked/allowed` 筛选查询近期审计记录。
   - `api-studio` 已有 `schemas.usages`，Agent 修改数据模型前无法直接反查引用它的端点与其他 Schema。

## 2. 决策（方案 B）

在**不引入新权限类型、不新增延迟发现机制**的前提下，分两批落地：

### 2.1 Batch 1：宿主运行时护栏

1. **只读并发提示透传（`readOnlyHint`）**
   - 在 `server/modules/plugins/external/mcp-governance.ts` 定义 `ExternalPluginMcpToolExtras` 与 `READ_ONLY_PLUGIN_MCP_TOOL_EXTRAS`（`{ annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false } }`）。
   - `storage-mcp-tools.ts`：当该工具本次实际暴露的操作集 `exposedOps` 全部属于 `list`/`get`（包括原本声明读写、但在 `readonly` 模式下被收敛为只读的工具）时，透传 `READ_ONLY_PLUGIN_MCP_TOOL_EXTRAS`；含 `upsert`/`delete` 的工具不标记 `readOnlyHint`。
   - `worker-mcp-tools.ts`：当 `access === 'read'` 时透传 `READ_ONLY_PLUGIN_MCP_TOOL_EXTRAS`；`access === 'approval'` 不标记 `readOnlyHint`。
2. **统一返回体 64 KiB 封顶（`boundPluginMcpOutput`）**
   - 在 `server/modules/plugins/external/mcp-governance.ts` 新增 `MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES = 64 * 1024` 与 `boundPluginMcpOutput(value)`。
   - 若 `JSON.stringify(value)` 的 UTF-8 字节数不超过 64 KiB，原样返回 `value`（零行为变更）。
   - 若超过 64 KiB，返回结构化截断包 `{ truncated: true, originalBytes, maxBytes, preview }`，通过 UTF-16 安全边界二分裁剪保证最终序列化结果严格不超过 64 KiB 且不拆断多字节字符或代理对，并在 `mcp.call_finished` 审计事件中附带 `outputTruncated: true`。
   - 在 `runWithPluginMcpAudit` 中统一调用，一次性覆盖全部 `storageTools` 与 `workerTools`。

### 2.2 Batch 2：5 个高 ROI 官方插件 MCP 工具（16 → 21 `workerTools`）

所有新增工具均复用插件既有权限与 Worker RPC 逻辑，零新增权限：

| 插件 | 新增 MCP 工具名 | `access` | Worker Method | 说明 |
| --- | --- | --- | --- | --- |
| `community.task-runner` | `list_project_tasks` | `read` | `tools.listTasks` | 复用 `discoverTasks()`，支持可选 `source` 筛选（`all/npm/make/python/cargo`） |
| `community.git-release-pilot` | `git_release_preview_changelog` | `read` | `release.previewChangelog` | 预览按 Conventional Commits 分组的 Changelog Markdown |
| `community.git-release-pilot` | `git_release_write_changelog` | `approval` | `release.writeChangelog` | 受控修改模式下经 `host.approve` 审批写入 `CHANGELOG.md` |
| `community.agent-guard` | `agent_guard_audit_log` | `read` | `tools.listAudit` | 支持 `filter`（`all/blocked/allowed`）与 `limit`（1–30，默认 10），并对 `inputSummary` 做敏感词脱敏与长度截断 |
| `community.api-studio` | `api_schema_usages` | `read` | `tools.schemaUsages` | 按 `schemaId` 或 `name`（可选 `collectionId`）反查数据模型在端点与其他 Schema 中的引用 |

## 3. 明确排除与延后项

1. **`notify-hub` 外部推送工具**：主动外发 Webhook/通知存在较高误触与滥用风险，本阶段不暴露为 MCP 工具。
2. **`git_release_file_diff`**：与宿主内置 `git_diff` / `read_file` 工具高度重叠，避免增加工具选择歧义。
3. **延迟发现（Deferred Tool Discovery / `ToolSearch`）**：实测当前 8 个官方插件共 20 个 MCP 工具（4 `storageTools` + 16 `workerTools`）Schema 仅占 ~2.9K tokens；本阶段新增 5 个后合计 25 个工具、约 ~3.6K tokens（不足 200K 上下文窗口的 0.4%），尚无上下文瓶颈。延迟发现机制留待后续外部插件工具规模超过 40–50 个（~15K+ tokens）时再引入。

## 4. 验收标准

1. `npm run check:headers -- --base origin/main`、`check:architecture`、`check:deps`、`check:type-safety`、`check:tools`、`build:plugins && check:plugins` 全部通过。
2. 官方插件静态清单矩阵契约测试更新为 21 个 `workerTools`（15 个 `read` + 6 个 `approval`），无隐式缺省 `access`。
3. 单元测试覆盖：`readOnlyHint` 透传矩阵、`boundPluginMcpOutput` 64 KiB 截断（含多字节 UTF-8 与审计标记）、以及新增工具的参数边界与脱敏行为。
4. 经独立只读 `Independent Code Reviewer` subagent 审查通过后再推送。
