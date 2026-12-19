# 插件原生隔离持久化底座与 API Studio SQLite 单一真相源架构决策与实施计划

> **状态**：可行性核查完成，待按 Phase 1 → Phase 2 → Phase 3 分阶段实施与验收（基线 `feat/workbench-plugin-system@0b9b1549`，Node.js `>=24` / Electron `45.4.1`）。

## 1. 问题背景与根本症结

在 `API Studio` 插件接入真实大型 OpenAPI 规范（如 GitHub v3 REST API，原始规范约 `15 MB`、解析后 `1,307` 个接口）后，现有基于通用 KV 存储的数据流暴露出三类结构性瓶颈：

1. **宿主 KV 定位与大数据量资产不匹配**：
   - `shared/plugins/external-manifest.ts` 中 `PLUGIN_STORAGE_LIMITS.maxValueBytes = 256 KiB`、`maxItemsPerScope = 2,000`；`server/http/body.ts` 对 `/api/plugins/:pluginId/storage/:key` 与 `/api/plugins/:pluginId/worker/call` 均施加 `1.5 MB` HTTP 请求体上限。
   - 通用 KV（`PluginStorageService`）本质上对标 VS Code `Memento`，适合轻量配置/UI 偏好，不适合持久化兆级结构化文档资产。
2. **数据流倒挂与双份全量拷贝**：
   - 此前 Worker 侧没有任何持久化能力，导致数据流为「Worker 拉取/解析 15 MB 规范 → 返回给前端 → 前端分片写 KV → 前端再通过 `state.sync` / `state.syncChunk` 全量回灌给 Worker」。
   - 该链路既非事务原子写（中途刷新/断电存在分片不一致风险），又导致浏览器与 Worker 各自常驻整份大 JSON 副本。
3. **Agent / MCP 工具冷启动盲区**：
   - Atelier 已通过 `server/modules/plugins/external/worker-mcp-tools.ts` 将插件声明的 `workerTools`（`api_list_endpoints` / `api_get_endpoint` / `api_send_request` / `api_run_collection`）自动注册为 Agent 会话的 MCP 工具。
   - 但由于数据未直接落盘在 Worker 侧，当用户**尚未打开 API Studio UI 标签页**而直接在 Agent 对话中查询已导入的 GitHub API 文档时，冷启动的 Worker 内存中没有任何集合数据，只能退化为扫描工作区文件，无法感知 API Hub 导入的文档。

---

## 2. 技术可行性核查结论（基于真实代码库与运行时实测）

在动手前，对仓库代码、运行时依赖与安全边界进行了逐项核查：

| 核查项 | 现状与实测证据 | 可行性结论 |
| --- | --- | --- |
| **SQLite + FTS5 零原生依赖能力** | `package.json` 已锁定 `"node": ">=24"` 与 `"electron": "45.4.1"`；实测当前 Node `v24.11.1` 内置 `node:sqlite`（`DatabaseSync`）开箱支持 `CREATE VIRTUAL TABLE ... USING fts5(...)`，无需 `better-sqlite3`、`node-gyp` 或跨平台 ABI 重编。 | **完全可行**，插件打包产物零原生二进制依赖，macOS / Linux / Windows 行为一致。 |
| **Worker 进程隔离与信任模型** | `docs/decisions/2026-12-17-dsh-grade-ide-plugin-architecture.md` 已明确 Tier 2（`trustLevel: 'trusted-host'`）Worker 为按 `(pluginId, projectId)` 隔离的独立 Node.js 子进程（512 MB 堆上限），具备安全护栏（Safety Rails）而非 OS 沙箱。 | **完全契合**，宿主为拥有 `storage` 权限的 Tier 2 Worker 分配专属隔离目录并注入 `ATELIER_PLUGIN_DATA_DIR`，零 IPC 序列化损耗直接操作独立 SQLite。 |
| **宿主主库与工作区路径安全** | `server/runtime/plugin-host-services.ts` 的 `assertNotInDataDir` 已阻止插件经 `workspace-fs` 访问 `$ATELIER_DATA_DIR`；插件独立 DB 位于 `$ATELIER_DATA_DIR/plugin-data/...`，与宿主主库 `workbench.db` 物理隔离。 | **高安全性**，单插件 DB 损坏或高负载不会锁死或污染宿主主库。 |
| **卸载清理与 Windows 文件锁** | `installer-service.ts:356` 已支持 `uninstall(pluginId, { clearData?: boolean })`，但当前 `worker-host.ts` 终止 Worker 直接发 `SIGKILL`，在 Windows 下若未先终止进程并等待句柄释放，`rm -rf` SQLite 文件可能触发 `EBUSY`。 | **需在 Phase 1 补强**：`uninstall` 时先触发 Worker 优雅退出/终止并等待子进程 `exit`，再带重试删除 `plugin-data/<pluginId>`。 |
| **模块边界与架构门禁** | `server/modules/plugins/host-services/types.ts` 严禁跨模块导入；`npm run check` 含 `check:architecture`、`check:deps`、`check:headers`。 | **完全可控**：新增 `PluginHostPluginDataPort` 纯 Port 契约放在 `host-services/types.ts`，具体文件系统实现放在 `server/runtime/plugin-host-services.ts` 组合根。 |
| **向后兼容与存量迁移** | 已有用户数据保存在旧 KV `api-studio:state:v1`（含当前 `col.<hash>.<idx>` 分片）。 | **平滑无损**：Phase 2 提供一次性事务迁移接口 `state.migrateFromKv`，落库提交成功后再清理旧 KV，迁移失败保留原数据不丢失。 |

---

## 3. 长期目标架构设计（三层彻底解耦）

### 3.1 第一层：Atelier 宿主「插件隔离数据目录」底座（Phase 1）

参照 VS Code `ExtensionContext.storageUri` / `globalStorageUri` 标准，将存储职责一分为二：
- **通用 KV（`PluginStorageService`，保持 256 KiB 上限）**：仅承载轻量配置、当前选中项、UI 布局偏好。
- **插件隔离数据目录（`plugin-data`）**：面向需要大文档、二进制资产或嵌入式 SQLite 的 Tier 2 插件（受 `storage` 权限门控）。

#### 目录布局与安全约束
```text
$ATELIER_DATA_DIR/
└── plugin-data/
    └── <safePluginId>/                  # 0o700，由 pluginIdSchema 严格校验
        ├── global/                      # projectId === null 时使用
        └── projects/
            └── <safeProjectHash>/       # 按 projectId 规范化/哈希隔离，防路径穿越
                ├── studio.db            # 插件自管 SQLite (WAL + FTS5)
                ├── studio.db-wal
                ├── studio.db-shm
                └── blobs/               # 可选原始规范/附件原子归档
```

#### 宿主能力与生命周期契约
1. **Worker 环境变量注入**（`server/modules/plugins/external/worker-host.ts`）：
   - 当插件为 Tier 2（`trusted-host`）且已授予 `storage` 权限时，宿主在 `fork` 前自动创建对应作用域目录（`0o700`）并通过 `sanitizedEnv` 注入：
     - `ATELIER_PLUGIN_DATA_DIR`：当前 `(pluginId, projectId)` 的专属数据目录绝对路径；
     - `ATELIER_PLUGIN_GLOBAL_DATA_DIR`：当前插件跨项目共享目录绝对路径；
     - `ATELIER_PLUGIN_DATA_QUOTA_BYTES`：单插件磁盘软/硬配额（默认 `256 MiB`）。
2. **宿主 `pluginData` IPC 服务**（`host-services/types.ts` + `worker-host-calls.ts` + `server/runtime/plugin-host-services.ts`）：
   - 提供标准门面 `host.pluginData`：
     - `getInfo()` → `{ dataDir, globalDataDir, quotaBytes, usageBytes }`
     - `readFile(relativePath)` / `writeFileAtomic(relativePath, content)`（复用 `atomicWriteNoFollow` + 配额检查）/ `deleteFile(relativePath)` / `listFiles(relativePath?)`
   - 严禁符号链接逃逸与 `..` 路径穿越；所有路径通过 `canonicalPathAsync` + `isPathInside` 二次校验。
3. **优雅关停与卸载清理**：
   - `worker-host.ts` 在 `idle-ttl` / `disabled` / `restarting` / `uninstall` 时先发送 `{ kind: 'shutdown' }` IPC，给予最多 `400 ms` 窗口让插件执行 `db.close()` 完成 WAL checkpoint，超时后再 `SIGKILL`；
   - `installer-service.ts` 在 `uninstall(pluginId, { clearData: true })` 时，先等待目标插件所有 Worker 退出，再清理 `$ATELIER_DATA_DIR/plugin-data/<safePluginId>`。

---

### 3.2 第二层：API Studio Worker「SQLite + FTS5 单一真相源」（Phase 2）

在 `examples/plugins/api-studio/src/worker/storage/` 中建立嵌入式存储引擎（基于 Node 24 内置 `node:sqlite`）：

#### 数据库配置
- `PRAGMA journal_mode = WAL;`
- `PRAGMA synchronous = NORMAL;`
- `PRAGMA foreign_keys = ON;`
- `PRAGMA busy_timeout = 5000;`
- `PRAGMA user_version` 版本化迁移表，支持未来无痛演进。

#### 核心表结构（Schema v1）
```sql
-- 1. 集合/项目表（元信息 + 轻量配置）
CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  base_url TEXT NOT NULL DEFAULT '',
  source_kind TEXT NOT NULL DEFAULT 'manual',   -- manual | hub | openapi | postman | scan
  source_id TEXT,
  version TEXT,
  meta_json TEXT NOT NULL DEFAULT '{}',         -- 认证、变量覆盖、导入元信息等
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2. 目录树表
CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  parent_id TEXT,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_folders_collection ON folders(collection_id, sort_order);

-- 3. 接口表（索引字段列存 + 完整定义 JSON 存）
CREATE TABLE endpoints (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  folder_id TEXT,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  definition_json TEXT NOT NULL,                -- 完整参数、Body、Schema、多用例、断言与提取
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_endpoints_collection ON endpoints(collection_id, folder_id, sort_order);
CREATE INDEX idx_endpoints_method_path ON endpoints(collection_id, method, path);

-- 4. FTS5 全文检索虚拟表（同时服务 UI 瞬间搜索与 Agent MCP 精准检索）
CREATE VIRTUAL TABLE endpoints_fts USING fts5(
  endpoint_id UNINDEXED,
  collection_id UNINDEXED,
  name,
  method,
  path,
  summary,
  tags,
  tokenize = 'unicode61'
);

-- 5. 环境、Cookie Jar、Mock 规则、请求历史
CREATE TABLE environments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  data_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE kv_meta (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE request_history (
  id TEXT PRIMARY KEY,
  endpoint_id TEXT,
  method TEXT NOT NULL,
  url TEXT NOT NULL,
  status INTEGER,
  duration_ms INTEGER,
  entry_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_history_created ON request_history(created_at DESC);
```

#### 关键数据流改造
- **API Hub / OpenAPI 导入直写落库**：
  - `hub.importOfficialSpec` / `collections.importSpec` 在 Worker 内完成拉取、解析，并在**单个事务（`BEGIN IMMEDIATE ... COMMIT`）**中批量写入 `collections` + `folders` + `endpoints` + `endpoints_fts`；
  - 仅向前端返回轻量 `CollectionIndexSnapshot`（1,307 个接口的索引元数据约 `120–160 KB`），彻底杜绝 15 MB 数据在 IPC/HTTP 中往返。
- **Agent / MCP 工具零冷启动直连 FTS5**：
  - `tools.listEndpoints`（`api_list_endpoints`）直接查询 `endpoints_fts` / `endpoints`（支持 BM25 相关性排序、按 `collectionId` / `method` 过滤、分页与返回字段裁剪）；
  - `tools.getEndpoint`（`api_get_endpoint`）按主键 `O(1)` 读取 `definition_json` 并做脱敏返回；
  - 即使 UI 从未打开，Worker 冷启动后自动打开 `studio.db`，Agent 立即获得全部已导入文档的毫秒级检索能力。
- **旧 KV 无损迁移**：
  - 首次加载若 `collections` 为空且前端检测到旧 KV `api-studio:state:v1`（含分片），调用 `state.migrateFromKv` 事务导入 SQLite；提交成功后再清理旧 KV 与分片 key。

---

### 3.3 第三层：前端视图投影与按需加载（Phase 3）

- **轻量索引驱动侧边栏**：
  - `store.ts` 启动时调用 `workspace.bootstrap()`，只加载：集合列表、当前激活集合的 `folders` + `endpointIndex`（`id / folderId / method / path / name / tags`）、环境列表、轻量历史摘要；
  - 侧边栏虚拟滚动与搜索过滤直接消费 `endpointIndex`，切换项目调用 `collections.getIndex(collectionId)`。
- **单接口按需懒加载 + LRU 缓存**：
  - 打开/切换 Tab 时若本地 LRU 缓存未命中，调用 `endpoints.get({ collectionId, endpointId })` 拉取单条完整定义（约 `5–20 KB`）；
  - 保存/编辑接口、增删用例、调整断言均通过细粒度增量 RPC（`endpoints.upsert`、`endpoints.delete`、`collections.delete`、`environments.upsert`）直接提交至 Worker SQLite，响应 `< 5 ms`。
- **清理技术债**：
  - 彻底移除全量 `state.sync` / `state.syncChunk` 同步链路；
  - `storage-chunks.ts` 仅在旧数据迁移读取兼容层保留最小只读逻辑（或迁移稳定后移除）；
  - 前端 KV（`sdk.storage`）仅保留极小体量的 UI 偏好（如 `activeCollectionId`、`openTabIds`、`docMode`）。

---

## 4. 分阶段实施与验收清单

### Phase 1：Atelier 宿主插件隔离数据目录底座
- **改动范围**：
  - `server/modules/plugins/host-services/types.ts` & `container.ts`：新增 `PluginHostPluginDataPort` 与 `ScopedPluginDataFacade`；
  - `server/runtime/plugin-host-services.ts`：实现安全隔离的 `plugin-data` 目录管理、原子写、配额统计与路径逃逸防护；
  - `server/modules/plugins/external/worker-host.ts` & `worker-host-calls.ts` & `worker-protocol.ts`：向带 `storage` 权限的 Tier 2 Worker 注入 `ATELIER_PLUGIN_DATA_DIR` / `ATELIER_PLUGIN_GLOBAL_DATA_DIR` / `ATELIER_PLUGIN_DATA_QUOTA_BYTES`，暴露 `host-call` `pluginData.*`，并实现 `shutdown` 优雅退出窗口；
  - `server/modules/plugins/external/installer-service.ts`：`uninstall(pluginId, { clearData: true })` 先终止 Worker 再清理 `plugin-data/<pluginId>`；
  - `docs/plugin-development.md`：补充 Tier 2 `pluginData` 与隔离 SQLite 开发规范。
- **验收标准**：
  - 单元测试覆盖：路径穿越拦截、符号链接拦截、配额超限拒绝、跨项目目录隔离、优雅关闭与卸载 `clearData=true/false` 行为；
  - 全仓 `npm run check`、`npm run check:headers -- --base origin/main`、`npm test` 通过。

### Phase 2：API Studio Worker SQLite + FTS5 引擎与 MCP 直连
- **改动范围**：
  - 新增 `examples/plugins/api-studio/src/worker/storage/db.ts`（`node:sqlite` + WAL + Schema v1 迁移 + 优雅关闭钩子）与 `repository.ts`（集合/目录/接口/FTS5/环境/历史仓储）；
  - 改造 `examples/plugins/api-studio/src/worker/index.ts`：新增 `workspace.bootstrap`、`collections.*`、`endpoints.*`、`environments.*`、`hub.importOfficialSpec`（直接落库）与 `state.migrateFromKv`；
  - 升级 `tools.listEndpoints` / `tools.getEndpoint` / `tools.sendRequest` / `tools.runCollection` 直连 SQLite + FTS5（无需依赖前端 `state.sync`）。
- **验收标准**：
  - 1,307+ 接口（GitHub 级别）单事务写入耗时 `< 300 ms`，FTS5 关键词检索 `< 20 ms`；
  - 冷启动测试：全新 Worker 实例不经过任何前端 `state.sync`，直接调用 `tools.listEndpoints({ query: 'create issue' })` 与 `tools.getEndpoint` 精准命中；
  - 异常断电/重开测试：关闭再重开 DB，数据 100% 完整；
  - 旧 KV 分片迁移测试：旧数据无损导入 SQLite。

### Phase 3：前端按需投影改造与全量回归
- **改动范围**：
  - 改造 `examples/plugins/api-studio/src/client/store.ts`：切为 `workspace.bootstrap` + 按需 `endpoints.get` LRU 缓存 + 细粒度增量写入；
  - 改造 `HubModal` / `Sidebar` / `ImportModal` 对接 Worker 直写导入与轻量索引刷新；
  - 移除全量 `state.sync` / `state.syncChunk` 写路径，KV 仅保留 `< 4 KB` UI 偏好；
  - 重新构建 `dist/client/index.mjs` 与 `worker/index.mjs`。
- **验收标准**：
  - 大集合（GitHub 1,307 接口）导入、切换项目、搜索、打开详情、编辑保存、删除集合全程单次 HTTP 载荷 `< 200 KB`，零 `413` 报错；
  - 刷新页面秒开恢复，Agent 对话直接可查已导入接口；
  - `tests/api-studio-core.test.ts` + 宿主全量 `npm run check` + 独立代码评审通过后提交推送。

---

## 5. 风险与防线清单

1. **FTS5 特殊字符查询异常**：用户输入如 `/repos/{owner}/{repo}/issues` 或 `v3:beta` 包含 FTS5 语法符号（`/`, `{`, `}`, `:`, `-`），直接拼 `MATCH` 会报语法错。**对策**：对所有 FTS5 查询词执行统一分词引号转义（`"token"*`），并在转义后兜底 `LIKE` 精确路径匹配。
2. **Windows SQLite 文件锁**：卸载插件或重置项目数据时，若子进程尚未完全释放 `.db` / `-wal` 句柄会导致删除失败。**对策**：先发送 `shutdown` IPC 等待 `child` `exit`（超时 `SIGKILL`），删除目录使用 `rm(..., { recursive: true, force: true, maxRetries: 5, retryDelay: 80 })`。
3. **Electron / Node 版本一致性**：`node:sqlite` 在 Node 24 会输出 `ExperimentalWarning`，但不影响任何功能。**对策**：Worker 启动时正常使用 `import { DatabaseSync } from 'node:sqlite'`，并在文档中注明最低 Node `>=24` 要求（与根 `package.json` 引擎约束一致）。
4. **单接口异常超大（如含几十万行内联示例）**：对单条 `definition_json` 仍设置合理保护（如超大响应示例自动裁剪预览），防止单次 `endpoints.get` 拖慢前端渲染。
