# Atelier MCP 生态接入架构决策：单一标准内核 + 边缘适配转换

> 日期：2026-12-08  
> 分支：`feat/open-mcp-ecosystem-adapters`（基于 `feat/project-tickets-mvp`）

## 背景与问题

Atelier 已具备内置 MCP 扩展体系（`McpTransport` + `ProjectExtensions` + `McpSessions` + `invokeCheckedMcp`），但存在三处生态兼容摩擦：

1. `stdio` 仅支持从宿主机 `process.env` 读取 `envNames`，无法携带社区常见的内联 `env` 键值；`http` 仅支持单一 `tokenEnv`，不支持自定义 `headers` 或旧版 `sse` 传输。
2. 仅支持手填表单，无法直接粘贴标准 `mcpServers` JSON/JSONC/JSON5/Codex TOML 片段。
3. 无法只读发现项目根目录 `.mcp.json` 或本机已安装的 Claude Desktop / Claude Code / Cursor / WorkBuddy / OpenClaw / `mcporter` / Codex 配置进行一键导入。

## 核心决策

采用 **Canonical Core + Edge Adapters（单一标准内核 + 边缘单向适配）**：

1. **保持 `settingSources: []` 不变**：继续防止外部 `settings.json` 中的 `model`、`permissions`、`hooks` 污染 Atelier 的多模型桥接与 `PermissionService`。
2. **向后兼容扩展 Canonical `McpTransport`**：
   - `stdio` 新增可选内联 `env?: Record<string, string>`（运行时与 `envNames` 合并，并将全部值加入脱敏列表）。
   - `http` 新增可选 `headers?: Record<string, string>`；新增 `sse` 传输类型（基于 `@modelcontextprotocol/sdk/client/sse.js`）。
3. **边缘适配层单向归一化（`server/infra/skills/mcp-adapters.ts`）**：
   - 统一解析标准 JSON、WorkBuddy JSONC、OpenClaw `mcp.servers`、Cursor/Windsurf `serverUrl`/`httpUrl`、`mcporter` `baseUrl` 以及 Codex `[mcp_servers.*]` TOML。
   - 自动通过 `PATH` 将裸命令（如 `node`、`npx`、`openwiki`）解析为绝对路径，在不削弱核心 `isAbsoluteExecutablePath` 安全约束的前提下实现无缝复用。
   - 只读扫描本机外部客户端配置，绝不反向改写外部文件。
4. **新增项目级接口**：
   - `POST /api/projects/:projectId/extensions/mcp-parse`
   - `GET /api/projects/:projectId/extensions/mcp-discover`
