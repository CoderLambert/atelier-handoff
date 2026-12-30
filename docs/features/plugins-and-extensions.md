# 插件生态、Skills、MCP 与多模型网关

> 返回 [功能总览](README.md) · [中文首页](../../README.md)

**atelier.** 提供从轻量级零信任沙箱插件到深度 IDE 集成的分级扩展架构，并原生兼容 `.claude/skills`、`/` 斜杠命令、MCP 工具市场与多提供商模型网关。

![API Studio 插件发送真实 GET /api/bootstrap 请求并返回 200 OK JSON 响应](../assets/showcase/plugins-api-studio.jpg)

## 官方示例插件生态（全部 8 个插件）

仓库 `examples/plugins/` 内置 **8 个完整可运行的官方插件**（全部使用 `atelier-plugin.json`、`apiVersion: 1`，支持 `ATELIER_ENABLE_LOCAL_PLUGINS=1` 本地安装或通过锁定 40 位 Commit SHA 的 GitHub 仓库安装）：

| 插件名称（ID） | 信任层级 | 核心能力 | 斜杠命令 / MCP 工具 |
| :--- | :---: | :--- | :--- |
| **Code Explorer IDE**<br>`community.code-explorer-ide` | Tier 2 `trusted-host` | 完整 IDE 伴侣：文件树、全仓搜索、多标签 Monaco 编辑器、Markdown 分屏与悬浮目录、Problems & References（Oxlint/TS/AST）与双引擎 Agent Hooks | `/explain` `/repo-summary` `/search` `/commits`<br>2 项代码检索工具 |
| **API Studio**<br>`community.api-studio` | Tier 2 `trusted-host` | 轻量级 Apifox 级接口工作台：OpenAPI/Swagger/Postman/cURL 导入、加密环境变量、JSONPath 断言提取、响应契约校验、流式集合运行、本地 Mock 与 AI 排错 | `/api-scan` `/api-run`<br>7 项端点与 Schema 工具 |
| **Git Release Pilot**<br>`community.git-release-pilot` | Tier 2 `trusted-host` | Git 提交编排器、实时差异审查、Conventional Changelog 生成器与发布工作台 | `/review` `/commit-msg` `/changelog`<br>3 项发布与变更日志工具 |
| **Task Runner**<br>`community.task-runner` | Tier 2 `trusted-host` | 自动发现 npm / Make / Python / Cargo 任务，在真实 PTY 中流式执行并记录运行历史 | `/run` `/fix-fail`<br>3 项任务列表与执行工具 |
| **Project Memory**<br>`community.project-memory` | Tier 2 `trusted-host` | 项目级持久工程记忆库（规范、ADR、踩坑与常用命令），通过 `beforePromptAssemble` 自动注入提示词并支持 Markdown 导出 | `/remember` `/recall` `/adr`<br>4 项记忆读写工具 |
| **Agent Guard**<br>`community.agent-guard` | Tier 2 `trusted-host` | 实时安全策略引擎与工具审计台：通过 fail-closed `beforeToolCall` 钩子拦截破坏性 Shell、强制推送、Hard Reset 与敏感密钥文件写入 | `/guard-status` `/security-review`<br>2 项策略与审计查询工具 |
| **Notify Hub**<br>`community.notify-hub` | Tier 2 `trusted-host` | AES-256-GCM 加密 Webhook 凭据、Slack / Discord / 飞书 / 钉钉 / 自定义模板格式化、运行完成自动推送与投递历史 | `/notify-test`<br>`onRunCompleted` 自动通知 |
| **Todo Kanban**<br>`community.todo-kanban` | Tier 1 `sandboxed` | 项目级 Backlog / Doing / Done 看板，基于 `PluginStorage` 持久化并与 AI 工具实时双向同步 | 4 项 `storageTools`（`todo_list` / `upsert` / `move` / `delete`） |

![工作台设置中的插件与模块管理界面](../assets/showcase/plugins-settings-hub.jpg)

## 双轨插件架构与安全治理

- **Tier 1 零信任沙箱（`sandboxed`）**：运行在无 `allow-same-origin` 的 `<iframe sandbox="allow-scripts allow-forms">` 中，通过强类型 `MessagePort` 与宿主通信，样式与存储完全隔离。
- **Tier 2 受信任宿主（`trusted-host`）**：需用户在设置页经显式高危确认开启，可直接复用宿主 React 19 UI 原语（`sdk.ui.components`）与工作台槽位（`ide-main`、`ide-sidebar`、`ide-bottom-panel`、`status-bar`、`composer-toolbar` 等），所有 CSS 严格限定在 `[data-plugin-id="..."]` 作用域内。
- **独立 Node.js Worker 进程**：按 `activationEvents` 懒激活，以 `--max-old-space-size=256` 剥离环境变量运行，内置 10s 心跳与 30s 超时熔断，独立 `$ATELIER_DATA_DIR/plugin-data/<pluginId>/` 目录（256 MiB 配额，原生支持 `node:sqlite` WAL + FTS5）。
- **工具审批与可观测性**：插件 `workerTools` 默认 `approval` 需人工确认，入参/出参强制 64 KiB 上限，支持 `GET /api/plugins/diagnostics` 查看 RPC 计数、P95 延迟与熔断状态。

## Skills、斜杠命令与 MCP 市场

- **Skills 与 Commands**：自动发现项目 `.claude/skills/` 与 `.claude/commands/`（Worktree 无独立目录时自动回退主仓），支持应用级全局 Skill 库、GitHub 完整技能包导入与 SkillHub 浏览；在输入框键入 `/` 即可调用内置命令（`/plan`、`/compact`）、项目命令与插件命令。
- **内置 MCP 工具集与 22 项精选市场目录**：除内置 `atelier` MCP 服务（涵盖浏览器、终端、LSP、定时任务、分支编排、代码片段、工单与 GenUI 工具）外，`shared/extensions/mcp-catalog.ts` 预置 **22 个精选 MCP 服务**（覆盖文档搜索 Context7/Exa/Brave/Tavily/Firecrawl、开发工程 Figma/Postman/Docker、浏览器自动化 Playwright/Browserbase、数据 Supabase/SQLite、协作 Notion/Linear/Atlassian 与云运维 Vercel/Cloudflare/PostHog/Stripe），在输入框通过 `#` 按需挂载。

## 多模型网关与 Shunt 托管路由

- **11 家预置模型提供商**：
  - **国内主流**：阿里云百炼（`dashscope`）、智谱 GLM（`zhipu`）、DeepSeek（`deepseek`）、火山方舟（`volcengine`）及火山方舟 Agent Plan（`ark-plan`）
  - **国际主流**：Google Gemini（`gemini`）、OpenAI（`openai`）、OpenRouter（`openrouter`）、Anthropic 自定义（`anthropic`）
  - **本地部署**：Ollama（`http://127.0.0.1:11434/v1`）、LiteLLM（`http://127.0.0.1:4000`）
- **托管网关与目录联动**：支持内置 Shunt 环回中继（自动补齐 `request-id`）、外部统一网关（`ATELIER_GATEWAY`）与 `models.dev` 模型目录/定价信息查询，并支持在模型选择器中按会话独立切换模型与推理深度。

## 相关架构与决策文档

- [插件开发指南](../plugin-development.md) · [工作台插件系统决策](../decisions/2026-12-16-workbench-plugin-system.md)
- [面板扩展开发说明](../panel-development.md) · [动作扩展开发说明](../action-development.md)
- [模型选择器决策](../decisions/2026-11-20-session-model-picker.md) · [OpenWiki MCP 同步适配](../decisions/2026-11-27-atelier-openwiki-mcp.md)
