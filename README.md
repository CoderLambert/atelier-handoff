<div align="center">

# atelier.

**面向本地项目的可控 AI 桌面工作台**

[简体中文](README.md) · [English](README.en.md) · [核心模块](#核心模块导览) · [权限模型](#权限模型对比) · [快速开始](#快速开始) · [模块图文指南](docs/features/README.md)

![Version](https://img.shields.io/badge/version-0.2.0-111827)
![Node](https://img.shields.io/badge/node-%3E%3D24-339933)
![Electron](https://img.shields.io/badge/Electron-45-47848F)
![Claude Agent SDK](https://img.shields.io/badge/Claude_Agent_SDK-0.3.358-D97757)
![Platform](https://img.shields.io/badge/Linux_x64-Verified-2563EB)
![Platform](https://img.shields.io/badge/Windows_%2F_macOS-Candidate-6B7280)

</div>

**atelier.** 将 Claude Agent SDK 的代码执行与工具调用能力封装为一个**本地优先、过程透明、权限可控**的工程工作台。你可以在同一个窗口里绑定本地仓库，围绕代码阅读、问题诊断、Git 差异与并行分支、交互式终端、受控浏览器、API 调试和定时巡检与 AI 协同作业，并随时查看工具回执、差异审批与不可变交付物快照。

![atelier 工坊经典主题工作台全景：真实对话流与右侧 Git 差异面板](docs/assets/showcase/hero-workbench.jpg)

## 为什么使用 atelier.

- **四档权限，效率与边界兼得**：在只读分析、受控修改、自动改代码（保留命令审批）与本机信任之间按会话切换；受控修改与自动改代码支持运行中热切换，文件写入自带路径校验与基线复核。
- **贴合日常工程闭环，少切窗口**：把 Monaco/LSP 代码工作台、Oxlint/ast-grep 问题面板、Git 差异与并行分支编排、多标签 PTY 终端和可人工接管的内置浏览器收拢到同一会话上下文中。
- **双轨插件与开放扩展生态**：内置 8 个开箱可用的官方插件（Code Explorer IDE、API Studio、Git Release Pilot、Task Runner、Project Memory、Agent Guard、Notify Hub、Todo Kanban），原生兼容 `.claude/skills`、`.claude/commands`、22 项精选 MCP 目录与 11 家主流模型预设。
- **本地优先，数据完全归你**：会话、运行轨迹、审批记录、附件与交付物全部保存在本地 SQLite 与私有数据目录，无强制云端账号绑定，支持独立导入与迁移。

## 核心模块导览

以下为 6 大核心模块速览；点击右侧链接可直达对应 **[模块图文指南](docs/features/README.md)**：

| 模块 | 核心能力 | 关键入口 / 亮点 | 详述文档 |
| :--- | :--- | :--- | :--- |
| **1. 对话与权限** | 四档权限、同目录多会话并行、Fork/Rewind、GenUI、不可变交付物 | 底部权限热切换、`/plan`、`/compact` | [对话与权限](docs/features/agent-chat-and-permissions.md) |
| **2. 代码工作台** | Monaco/LSP、Git 行内 Blame、Markdown 分屏与悬浮目录、问题面板、片段库 | Oxlint/TS/ast-grep 一键送 AI、Vim `Space` Leader | [代码工作台](docs/features/code-workbench-and-ide.md) |
| **3. Git 与并行分支** | 差异审阅、一键/多提交 AI 规划、独立 Worktree、多分支波次编排 | `Ctrl+Shift+;` → `G`、Dry-Run 合并矩阵 | [Git 与并行分支](docs/features/git-and-parallel-branches.md) |
| **4. 终端与浏览器** | 会话感知 PTY 终端、Task Runner 脚本台、13 个 CDP 受控浏览器工具 | 隐藏不断连、登录/验证码一键人工接管 | [终端与浏览器](docs/features/terminal-and-browser.md) |
| **5. 插件与扩展** | 8 个官方插件、`.claude/skills` 与 commands、22 项 MCP 目录、11 家模型预设 | Tier 1 沙箱 / Tier 2 可信宿主、`#` 逐工具授权 | [插件与扩展](docs/features/plugins-and-extensions.md) |
| **6. 自动化与远程** | AI Agent / Bash 双执行器定时任务、Webhook、Telegram 远程审批 | `Ctrl+Shift+K` 快捷指令、`/menu` 手机审批 | [自动化与远程](docs/features/automation-and-remote.md) |

### 1. 对话引擎、四档权限与交付物

- **流式透明执行与长会话掌控**：实时呈现工具回执、子代理并行轨迹与 Token 用量，支持同目录多会话并行（全局并发上限 3）、Fork 分支、Rewind 回退、侧聊（Side Chat）、运行中排队插话、`/plan` 与 `/compact`。
- **GenUI 结构化交互与快照交付**：内置 `mcp__atelier__render_ui`（24 种组件与 3 套工程决策模板）用于方案对比、风险清单与 Diff 审阅；显式发布的交付物保存为不可变快照并关联来源运行。

![会话流与四档权限切换面板](docs/assets/showcase/agent-chat-permissions.jpg)

> 完整说明与交互细节：[对话引擎、权限模型与交付物指南](docs/features/agent-chat-and-permissions.md)

### 2. 代码工作台与 IDE 能力

- **Monaco / LSP 与原生级编辑体验**：支持多语言语法高亮、Git 行内 Blame 与未提交标记、Markdown 源码/实时分屏预览与全局悬浮目录，以及 Vim `Space` Leader 渐进式键位提示。
- **问题面板一键送 AI 修复与 Snippet Studio v2**：聚合 Oxlint、TypeScript 与 ast-grep 诊断，支持单条/批量送交 AI 修复；内置 4 层级片段库（project / user / plugin / builtin）与 6 个按需 MCP 片段工具。

![代码工作台 Markdown 分屏预览、悬浮目录与底部问题面板](docs/assets/showcase/code-workbench-markdown.jpg)

> 完整说明与交互细节：[代码工作台与 IDE 能力指南](docs/features/code-workbench-and-ide.md)

### 3. Git 工作区、独立 Worktree 与并行分支编排

- **Git 工作区与 AI 提交规划**：在同一面板内完成文件差异审阅、分支历史查看、一键快速 AI 提交，或用自然语言连续微调 **AI 多提交分组规划** 后在本地创建提交。
- **Worktree 隔离会话与并行分支工作台**：从任意分支或提交拉起独立 Worktree 会话；面对中大型需求可按 `exclusivePaths` / `sharedAppendPaths` 划分波次，执行多分支并发开发、Dry-Run 合并矩阵预检与检查点安全合入。

![Git 工作区分支与提交详情差异视图](docs/assets/showcase/git-workspace-history.jpg)

> 完整说明与交互细节：[Git 工作区与并行分支编排指南](docs/features/git-and-parallel-branches.md)

### 4. 交互式终端与内置受控浏览器

- **会话感知 PTY 终端与任务台**：在会话当前目录（含独立 Worktree）中拉起交互式 Shell 或通过 **Task Runner** 自动发现并运行 `npm` / 项目脚本，隐藏面板不中断进程。
- **受控浏览器与人工接管**：通过 13 个 CDP MCP 工具支持页面导航、DOM 读取、截图与受控交互（点击与输入需审批）；遇到登录或验证码时一键人工接管，完成后无缝交还 Agent，支持 Vimium 扩展。

![代码工作台与底部任务控制台自动发现 npm 脚本](docs/assets/showcase/terminal-workbench.jpg)

> 完整说明与交互细节：[交互式终端与内置浏览器指南](docs/features/terminal-and-browser.md)

### 5. 插件生态、Skills / MCP 与多模型网关

- **8 个官方插件开箱即用**：覆盖代码工作台（`Code Explorer IDE`）、API 调试（`API Studio`）、发布引导（`Git Release Pilot`）、脚本任务台（`Task Runner`）、项目记忆（`Project Memory`）、运行守卫（`Agent Guard`）、通知中心（`Notify Hub`）与看板（`Todo Kanban`），支持 Tier 1 沙箱与 Tier 2 可信宿主双轨模型。
- **开放能力接入**：原生发现项目与本机 `.claude/skills/`、`.claude/commands/`，内置 22 项精选 MCP 目录（支持 Streamable HTTP / stdio 与 `#` 逐工具授权）及 11 家模型预设 + Shunt 托管网关 + 本地 Ollama。

![API Studio 发送真实本地接口请求并查看格式化 JSON 响应](docs/assets/showcase/plugins-api-studio.jpg)

> 完整说明与交互细节：[插件生态、Skills、MCP 与多模型网关指南](docs/features/plugins-and-extensions.md)

### 6. 定时自动化、Telegram 远程协作与快捷指令

- **双执行器定时自动化**：支持 **AI Agent 任务** 与 **本地 Bash 脚本任务**，提供 6 种触发模式（手动、单次、间隔、每日、每周、Cron）与 Webhook 触发，具备输出哈希变更检测、级联回调与连续失败熔断。
- **Telegram 远程通道与全键盘操作**：支持私聊配对、`/menu` `/status` `/stop` 指令、手机端内联审批卡片、语音转写与定时告警推送；桌面端通过 `Ctrl+Shift+K` 快捷指令面板和 `Ctrl+Shift+;` 导航和弦直达各模块。

![定时自动化任务面板与双执行器任务列表](docs/assets/showcase/automation-schedules.jpg)

> 完整说明与交互细节：[定时自动化、Telegram 远程协作与快捷指令指南](docs/features/automation-and-remote.md)

## 权限模型对比

每个项目会话可在输入框左下角随时切换权限档位：

| 权限档位 | 文件读取 / 搜索 | 文件写入 / 编辑 | Shell 命令 | Skill `` !`cmd` `` 注入 | 运行中切换 | 适用场景 |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **只读（`readonly`）** | 自动（项目内） | 禁止 | 禁止 | 禁用 | 下一轮生效 | 代码阅读、架构分析、方案规划 |
| **受控修改（`approval`）** | 自动（项目内） | 逐次审批 | 逐次审批 | 禁用 | 支持热切换 | 谨慎修改代码与受控排错 |
| **自动改代码（`auto_edits`）** | 自动（项目内） | 自动放行（项目内） | 逐次审批 | 禁用 | 支持热切换 | 高频编码迭代，守住命令与删除边界 |
| **本机信任（`trusted`）** | 当前用户权限 | 当前用户权限 | 当前用户权限 | 原生执行 | 下一轮生效 | 深度本机开发与完全对齐 Claude CLI |

> 详情与安全边界见 [统一执行与审批决策](docs/decisions/2026-12-06-unified-native-execution-and-approval.md)。受控模式依赖路径校验、审批前后基线复核与隔离执行，并非整机 OS 沙箱；手动停止任务不会回滚已落盘的文件修改。

## 快速开始

### 环境要求

- **Node.js**：`>= 24`（仓库 `.node-version` / `mise.toml` 固定推荐版本）
- **平台支持**：Linux x64 为主力验证平台；Windows 与 macOS 提供候选构建与安装脚本，尚未完成全量平台验收。

### 方式一：安装桌面版（Linux x64）

若已获取 `dist/linux/` 本地构建包：

- **Arch / Omarchy**：
  ```sh
  sudo pacman -U ./dist/linux/atelier-0.2.0-1-x86_64.pkg.tar.zst
  ```
- **便携压缩包**：
  ```sh
  tar -xf dist/linux/atelier-0.2.0-linux-x64.tar.zst -C <空目录>
  ./atelier/atelier
  ```

桌面版默认数据目录为 `$XDG_DATA_HOME/atelier`（通常为 `~/.local/share/atelier`），可通过绝对路径环境变量 `ATELIER_DATA_DIR` 指定其他位置；迁移旧工作台数据可使用 `atelier --import-data`。详见 [Linux 发行选型记录](docs/decisions/2026-11-20-linux-release.md)。

### 方式二：从源码运行

```sh
git clone https://github.com/CoderLambert/atelier-handoff.git
cd atelier-handoff
npm ci
```

- **启动 Electron 桌面开发版**（支持 `git pull` / 切分支后自动重建并等待活动任务结束后重启）：
  ```sh
  npm run desktop
  ```
- **仅启动本地 Web 工作台**（访问 `http://127.0.0.1:4317`）：
  ```sh
  npm start
  ```
- **前后端热更新开发**（双终端分别运行，访问 `http://127.0.0.1:5173`）：
  ```sh
  npm run dev:server
  npm run dev
  ```

首次进入后：
1. 在 **工作台设置 → 模型与网关** 配置任一模型提供商（或登录内置 Shunt / 填写外部网关）。
2. 点击 **选择文件夹…** 绑定本地项目，即可开始协作。

## 配置与数据目录

根目录 `.env` 会自动加载（不会提交至 Git），参考 [.env.example](.env.example)：

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `ATELIER_PORT` | `4317` | 本地 HTTP 服务端口（仅监听 `127.0.0.1`） |
| `ATELIER_DATA_DIR` | 项目内 `.data/`（桌面版为 `~/.local/share/atelier`） | SQLite、附件、交付物与浏览器 Profile 根目录（单写者锁） |
| `ATELIER_GATEWAY` | `http://127.0.0.1:3001` | 默认外部网关地址（网页设置优先于环境变量） |
| `ATELIER_NATIVE_EXECUTION` | `1`（配对 Linux 桌面） | 设为 `0` 可关闭本机信任执行与人工终端 |
| `ATELIER_DISABLE_SUBAGENTS` | 未设置 | 设为 `1` 可禁用新的子代理委派 |

## 常用快捷键

| 快捷键（macOS 换 `Command`） | 功能 |
| :--- | :--- |
| `Ctrl+Shift+K` | 打开快捷指令面板（模糊搜索面板、命令、定时任务等） |
| `Ctrl+;` | 搜索并快速切换会话 |
| `Ctrl+Shift+;` | 导航和弦（`H`/`L` 开关左右栏，`G`/`T`/`B` 切 Git/终端/浏览器，`I` 聚焦输入，`1`/`2` 切对话/工单，`Z`/`X` 缩放） |
| `Alt+Shift+G` | 聚焦右侧工具栏 Rail |
| `Ctrl+Shift+\`` / `Ctrl+Shift+\` | 终端全屏 / 当前侧栏面板全屏 |
| `Alt+Shift+W` | 关闭当前右侧工具面板 |

所有全局快捷键均可在 **工作台设置 → 快捷操作** 自定义或停用；代码工作台内还支持 Vim 模式下的 `Space` Leader 渐进式键位提示。

## 开发者与贡献指南

贡献代码前请先阅读 [项目协作规则（AGENTS.md）](AGENTS.md)。

### 常用开发与验证命令

```sh
npm run format:check          # 使用 Oxfmt 检查代码格式（npm run format 一键整理）
npm run check:headers         # 检查文件头维护注释
npm run check:docs            # 校验 README 与 docs/features/ 的链接、锚点与截图体积
npm run check                 # 架构边界、依赖环、Query/i18n/UI/AST/Knip 门禁与全量 TypeScript 检查
npm run check:lint:type-aware # 运行类型感知 Oxlint 静态检查
npm run build:plugins         # 构建全部官方插件（npm run check:plugins 校验类型与产物）
npm run desktop:build         # 构建桌面主进程、preload 与前端静态资源
npm test                      # 运行后端、前端与插件单元测试
npm run test:cross-platform   # 运行跨平台基础原语测试
npm run test:e2e:affected     # 仅运行受当前改动影响的 Playwright Web 端到端测试
```

> 文档截图由可复用的 Playwright 脚本自动生成并压缩至 `docs/assets/showcase/`：在构建前端后运行 `npm run docs:screenshots` 即可在「工坊经典」主题下复现整套实拍图（支持 `-- --list` 查看场景列表与 `-- --only <id>` 单图增量重拍）。

### 打包与验收

- **Linux x64 打包与冒烟验收**：`npm run package:linux` / `npm run smoke:linux -- --help`（详见 [Linux 发行记录](docs/decisions/2026-11-20-linux-release.md)）
- **Windows 源码构建与打包**：`npm run package:windows` / `npm run install:windows`（详见 [Windows 构建指南](docs/windows-source-build.md)）
- **真实模型端到端验收**：启动独立验收服务后运行 `npm run test:live -- --authorized`（会消耗真实模型额度）

### 项目目录概览

```text
desktop/                  Electron 主进程、preload、Typed RPC、内置浏览器与 Telegram 通道
frontend/src/             React 19 + Redux + TanStack Query/Router 工作台前端
server/                   HTTP 路由、SQLite/Drizzle 持久化、Claude Agent SDK 编排、权限与各领域模块
shared/                   前后端与桌面端共享的 Zod 契约、模型预设与快捷键定义
examples/plugins/         8 个官方工作台插件源码与构建产物
packages/markdown/        独立 Markdown 渲染工作区包
scripts/                  架构/UI/i18n/AST/Knip 门禁、构建、打包、冒烟与文档截图脚本
tests/                    服务端、跨平台原语与 Playwright 端到端测试
docs/                     模块图文指南（features/）、架构决策记录（decisions/）与开发手册
```

## 延伸文档

- **模块图文指南**：[功能总览](docs/features/README.md) · [对话与权限](docs/features/agent-chat-and-permissions.md) · [代码工作台](docs/features/code-workbench-and-ide.md) · [Git 与并行分支](docs/features/git-and-parallel-branches.md) · [终端与浏览器](docs/features/terminal-and-browser.md) · [插件与扩展](docs/features/plugins-and-extensions.md) · [自动化与远程](docs/features/automation-and-remote.md)
- **架构与核心决策**：[桌面路线图](openspec/roadmaps/build-atelier-desktop/roadmap.md) · [统一执行与四档权限决策](docs/decisions/2026-12-06-unified-native-execution-and-approval.md) · [与 Claude Code 行为对比](docs/claude-code-comparison.md) · [并行分支工作台设计](docs/parallel-branch-workbench-design.md)
- **扩展与工程指南**：[插件开发指南](docs/plugin-development.md) · [面板扩展开发说明](docs/panel-development.md) · [Git 工作树与开发会话](docs/decisions/2026-11-24-git-development-sessions.md) · [本机首版完成记录](docs/local-release.md)
- **OpenWiki**：[OpenWiki 中文文档入口](openwiki/quickstart.md) · [OpenWiki MCP 同步适配说明](docs/decisions/2026-11-27-atelier-openwiki-mcp.md)
