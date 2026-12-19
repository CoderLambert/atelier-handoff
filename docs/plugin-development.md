# 工作台插件开发指南

Atelier 工作台插件系统支持 **`builtin`（内置编译模块）** 与 **`external`（免改客户端代码独立安装插件）** 双轨扩展模型，共享统一清单契约、左侧三段式 `ActivityRail`、动态插件路由、项目级开关（`byProject`）、通用 `PluginStorage` 与 AI MCP 工具门控。

## 1. 选型准则：`builtin` vs. `external`

| 场景特征                                                                             | 推荐形态   | 理由                                                            |
| ------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------- |
| 需要深度接入 Electron 原生能力（PTY、WebContentsView）、主会话状态或复杂多表事务     | `builtin`  | 共享 TypeScript 严格类型、shadcn/ui 与后端领域仓储              |
| 面向特定工作流的轻量工具/看板（Todo、发布检查清单、文档/数据源面板）或团队自定义插件 | `external` | 独立 GitHub 仓库维护，通过链接一键安装/升级，无需修改客户端代码 |

## 2. 外部插件目录结构与 `atelier-plugin.json`

外部插件是一个包含 `atelier-plugin.json` 的独立仓库或子目录（完整样板见 `examples/plugins/todo-kanban/`）：

```text
my-plugin/
├── atelier-plugin.json
├── ui/
│   ├── index.html
│   ├── app.mjs
│   └── styles.css
└── server/          # 可选：声明 backend-worker 权限时提供
    └── index.mjs
```

### 清单核心字段

- `id`：全局唯一标识（不得使用保留前缀 `atelier.*`），如 `community.todo-kanban`。
- `version`：Semver 版本号；`apiVersion`：固定为 `1`。
- `permissions`：按需声明，支持：
  - `storage`：读写按全局或项目隔离的通用 `PluginStorage`（无需写 SQLite 迁移）。
  - `mcp-tools`：通过 `contributes.storageTools` 或 `contributes.workerTools` 向活跃会话暴露受控 AI 工具。
  - `backend-worker`：启用隔离 Node.js `child_process.fork()` 后端 Worker（需配合 `serverEntry`）。
  - `network`：允许沙箱 UI 访问 `networkAllowlist` 中声明的纯 HTTPS origin。
- `contributes.rail`：声明在左侧栏 `workspace` / `tools` / `manage` 分组中的入口、排序与图标。
- `contributes.panel`：声明 `{ "scope": "workspace" | "session" }`（或 `rail.group: "tools"`）即可将外部插件直接挂载为**右侧伴随工具面板**，在主对话旁分栏运行并支持全屏/还原/收起（`examples/plugins/todo-kanban` 已启用该模式）。
- `contributes.storageTools`：声明式 AI 工具列表（`name`、`description`、`collection`、`operations: ('list' | 'get' | 'upsert' | 'delete')[]`），零额外进程开销，自动按项目读写 `PluginStorage` 并广播 `plugins.storage.updated` SSE。
- `contributes.workerTools`：基于隔离 Node.js Worker 暴露自定义 AI MCP 工具（`name`、`description`、`method`、`parameters`），需声明 `serverEntry` 并获批 `backend-worker` + `mcp-tools` 权限；支持 `string`（含 `enum`）/ `number` / `boolean` / `object` / `array` 参数校验，自动防内置工具重名冲突并在执行期复检插件启用态。

## 3. 沙箱 UI 与 `@atelier/plugin-sdk` Bridge 协议

外部插件 UI 通过受控静态路由 `/plugin-assets/:pluginId/:versionKey/*` 加载至 `<iframe sandbox="allow-scripts allow-forms">`（**不授予 `allow-same-origin`**），运行在不透明 `null` Origin 下：

- 静态资源路由自动执行 `realpath` 根目录校验防软链逃逸，并返回 `Access-Control-Allow-Origin: *`、`Cross-Origin-Resource-Policy: cross-origin`、`X-Content-Type-Options: nosniff`（绝不返回 `Access-Control-Allow-Credentials`），确保 `<script type="module">` 与字体正常加载。
- 宿主在 iframe `load` 后通过 `window.postMessage({ type: 'atelier:plugin-init', protocolVersion: 1, context }, '*', [port2])` 移交专用 `MessagePort`。
- 插件监听 `port` 收发类型化消息（定义见 `shared/plugins/sdk-protocol.ts`）：
  - **RPC 请求**：`context.get`、`storage.list`、`storage.get`、`storage.put`、`storage.delete`、`toast.show`、`worker.call`。
  - **宿主事件推送**：`theme.changed`（实时同步亮暗模式与 `--background` / `--foreground` / `--ui-*` CSS 变量）、`context.changed`（切换项目/语言/会话）、`storage.updated`（AI 工具或其他端写库后即时刷新 UI）。

## 4. 隔离 Node.js Worker（按需）

若声明了 `serverEntry` 并获批 `backend-worker` 权限，服务端在首次调用 `bridge.worker.call` 或 `contributes.workerTools` 时通过 `child_process.fork()` 按需启动子进程：

- 环境变量仅保留 `PATH`、`NODE_ENV` 与 `ATELIER_PLUGIN_ID`（不透传宿主密钥）；
- `cwd` 锁定为插件安装目录，内存上限 `--max-old-space-size=256`；
- 通过 Node IPC 接收 `{ id, method, params }` 并返回 `{ id, ok, result | error }`；
- **Tier 2 受信宿主插件隔离持久化数据目录（`pluginData`）**：当 Tier 2 插件声明 `storage` 权限时，宿主自动分配 `$ATELIER_DATA_DIR/plugin-data/<pluginId>/global/`（全局）与 `$ATELIER_DATA_DIR/plugin-data/<pluginId>/projects/<sha256(projectId)>/`（项目级），并通过环境变量 `ATELIER_PLUGIN_DATA_DIR`、`ATELIER_PLUGIN_GLOBAL_DATA_DIR`、`ATELIER_PLUGIN_DATA_QUOTA_BYTES`（默认 256 MiB）注入 Worker，同时提供 `host.call('pluginData.getInfo' | 'readFile' | 'writeFileAtomic' | 'deleteFile' | 'listFiles')` 宿主能力；插件可在该目录直接使用 Node 24 内置 `node:sqlite`（WAL + FTS5）存储超大规模数据。
- **优雅停机与卸载清理**：Tier 2 Worker 可通过 `host.onShutdown(handler)` 注册停机钩子；插件禁用、卸载、LRU 回收或空闲超时回收时，宿主先下发 `shutdown` 信号等待 `onShutdown` 完成（默认 400 ms 超时后 `SIGKILL`），确保 SQLite WAL 安全 checkpoint 落盘；卸载时若勾选 `clearData: true`，宿主会先等待 Worker 完全退出再删除对应 `plugin-data/<pluginId>/`。
- Tier 1 沙箱 Worker 在调用超时、插件停用或卸载时由宿主直接回收。

## 5. 安装、更新与本地开发调试

1. **GitHub 直装**：在「设置 → 工作台插件 → 安装外部插件」输入公开仓库或子目录链接（如 `https://github.com/CoderLambert/atelier-handoff/tree/feat/workbench-plugin-system/examples/plugins/todo-kanban`），先预览锁定的 **40 位 Commit SHA** 与权限清单，确认后逐文件校验 Git Blob SHA-1 并以目录 `0o700` / 文件 `0o600` 原子落盘至 `$ATELIER_DATA_DIR/plugins/<id>/<sha>/`。
2. **本地目录热开发**：本地开发时设置环境变量 `ATELIER_ENABLE_LOCAL_PLUGINS=1`，即可使用 `local:/abs/path/to/plugin` 预览、安装与检查更新（未开启该环境变量且未经原生选择器授权时默认拒绝）。
3. **升级与卸载**：检查更新时若新版本新增权限，必须重新确认授权方可切换版本目录；卸载时可选择保留或连同清除该插件全部 `PluginStorage` 数据。

## 6. 演进路线：迈向 DSH 级全栈 IDE 插件体系

当前外部插件体系采用**零信任沙箱轨道**（`<iframe sandbox="allow-scripts allow-forms">` + 隔离 Worker），已支持左栏整页、右侧伴随面板、`PluginStorage`、`storageTools` 与 `workerTools`。后续向 DSH 级全栈 IDE 插件演进将采用**双轨分层**而非破坏现有沙箱：

1. **沙箱轨道增强**：开放受控只读项目上下文（`project-read`）、输入框 `/command` 触发器与对话内结构化卡片协议。
2. **受信任宿主插件轨道（Host Extensions，规划中）**：面向高级用户与全栈 IDE 扩展，采用显式本机授权 + IoC 服务/插槽注册模型，支持 Agent Loop 钩子（工具拦截、自定义压缩、模型 Provider）、原生 React 编辑器/右栏/输入栏插槽与本机运行时扩展。

## 7. 插件 UI 复用与宿主组件库优先原则

为避免每个新插件或新功能反复手写参差不齐的基础渲染（如纯文本 `<pre>` 展示 JSON、各写一套按钮/输入/徽章样式），Atelier 工作台对所有 Tier 2（`trusted-host`）插件执行**宿主通用组件库优先**原则：

1. **优先消费 `sdk.ui.components`**：Tier 2 插件通过 `AtelierHostSDK.ui.components` 直接复用宿主原语（`CodeViewer`、`DiffBlock`、`Button`、`Badge`、`Input`、`Switch`），自动继承明暗主题、无障碍交互、双语文案与对比度规范。
   - 其中 `CodeViewer`（`frontend/src/components/code/code-viewer.tsx`）已集中内置轻量词法高亮（JSON / HTTP Headers / YAML / HTML / XML / JS / TS）、JSON 自动格式化（Pretty / Raw 切换）、可折叠 JSON 结构树（Code / Tree 切换）、自动换行与一键复制，插件只需传入 `code` 与 `language` 即可直接获得成熟展示体验。
2. **通用 UI 能力优先沉淀到宿主组件库**：新增插件若需要具有跨插件复用价值的通用展示或交互原语（例如表格、JSON/Schema 查看、Diff 审阅、筛选器等），应先在 `frontend/src/components/` 实现并经 `shared/plugins/host-sdk-contract.ts` 与 `frontend/src/app/plugins/host-sdk/ui-primitives.tsx` 暴露，而不是在插件目录内自造轮子。
3. **样式边界**：插件自带 CSS 仅用于领域布局（如三栏分屏、请求方法徽章、专用工具栏），颜色、圆角、字体与阴影一律引用宿主 CSS 变量，确保主题切换一致。
