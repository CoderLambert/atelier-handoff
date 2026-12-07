<div align="center">

# atelier.

**面向本地项目的可控 AI 桌面工作台**

[简体中文](README.md) · [English](README.en.md)

![Version](https://img.shields.io/badge/version-0.2.0-111827)
![Node](https://img.shields.io/badge/node-%3E%3D24-339933)
![Electron](https://img.shields.io/badge/Electron-45-47848F)
![Claude Agent SDK](https://img.shields.io/badge/Claude_Agent_SDK-0.3.332-D97757)
![Platform](https://img.shields.io/badge/Linux_x64-Verified-2563EB)
![Platform](https://img.shields.io/badge/Windows_%2F_macOS-Candidate-6B7280)

</div>

**atelier.** 把 Claude Agent SDK 的代码执行与工具调用能力，封装为一个**本地优先、过程透明、权限可控**的桌面工作台。你可以在同一个窗口里绑定本地项目、与 AI 协作处理代码、命令、Git 提交与网页任务，并随时查看执行明细、审批差异与交付物快照。

![atelier 工作台与 Git 面板](docs/assets/workbench-git.jpg)

## 为什么使用 atelier.

- **四档权限，可控与效率兼得**：从只读分析、逐次人工审批、自动改代码（命令仍需审批）到本机信任，按会话灵活切换，所有文件写入与命令执行都有清晰差异与基线校验。
- **真正贴合开发工作流**：内置 Git 差异与 AI 提交规划、独立 Git Worktree 开发会话、多标签内嵌终端、内置浏览器（支持人工登录接管），不用在多个工具间来回切换。
- **多模型直连与灵活扩展**：内置 Anthropic 协议桥接，支持接入多家主流模型与本地 Ollama；原生兼容项目与本机 `.claude/skills`、`.claude/commands` 与 MCP 工具。
- **本地优先，数据完全归你**：会话、运行轨迹、审批记录与交付物全部存储在本地 SQLite 与私有数据目录，支持迁移与备份，不强制依赖云端账号。

## 核心功能

### 1. 对话与 Agent 执行

- **流式对话与透明执行**：实时展示助手输出、工具调用明细、子代理（Subagent）并行进度、Token 用量与完整执行轨迹。
- **同目录多会话并行**：与 Claude Code CLI 对齐，允许在同一项目目录下并行运行多个会话（全局并发上限 3），同时保留单会话互斥、父子目录重叠与侧聊保护。
- **长对话掌控力**：支持消息分支（Fork）、会话回退（Rewind）、侧聊（Side Chat）、运行中消息排队与插话、`/plan` 只读规划模式与 `/compact` 上下文压缩，以及无项目独立会话。
- **多类型附件与交付物**：支持代码/文本、PDF、DOCX、XLS/XLSX、图片与音视频附件上传及预览；Agent 显式发布的成果保存为不可变快照，可追溯到来源运行。
- **输入辅助**：支持语音输入转写（多协议 STT）与文本一键润色增强。

### 2. 开发工作台集成

- **Git 看板与 AI 提交**：在右侧面板浏览变更差异、分支、历史和工作树；支持 **一键快速 AI 提交** 或 **AI 多提交分组规划**（可用自然语言连续调整分组与提交说明，确认后仅在本地创建提交）。
- **独立开发工作树（Worktree）**：从任意分支或提交拉起隔离工作树会话，归档前自动核对快照，重新打开时可一键恢复暂存区与文件。
- **内嵌交互式终端**：Linux x64 桌面可在会话实际目录（含独立 Worktree）打开多个交互式 Shell，隐藏面板不中断进程，支持同一运行时内恢复连接。
- **内置浏览器与人工接管**：按项目授权 Agent 进行网页导航、读取、截图与交互（受控模式下点击与输入需审批）；遇到登录或验证码时可随时人工接管，完成后交还控制权；下载文件支持自动命名与内置预览。

![Git 工作流演示：查看差异、快捷入口调起 AI 提交、浏览分支历史](docs/assets/workbench-git-flow.gif)

<p align="center"><sub>动图演示：在右侧 Git 工作区查看文件差异，经快捷入口调起 AI 提交，并浏览分支与提交历史</sub></p>

### 3. 权限模型与安全边界

每个项目会话可在输入框随时切换权限档位：

| 权限档位 | 文件读取 / 搜索 | 文件写入 / 编辑 | Shell 命令 | Skill `` !`cmd` `` 注入 | 适用场景 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **只读（`readonly`）** | 自动（项目内） | 禁止 | 禁止 | 禁用 | 代码阅读、架构分析、方案规划 |
| **逐次审批（`approval`）** | 自动（项目内） | 逐次审批 | 逐次审批 | 禁用 | 谨慎修改代码与受控排错 |
| **自动改代码（`auto_edits`）** | 自动（项目内） | 自动放行（项目内） | 逐次审批 | 禁用 | 高频编码迭代，同时守住命令执行边界 |
| **本机信任（`trusted`）** | 当前用户权限 | 当前用户权限 | 当前用户权限 | 原生执行 | 深度本机开发与完全对齐 Claude CLI |

> 详情与安全边界见 [统一执行与审批决策](docs/decisions/2026-12-06-unified-native-execution-and-approval.md)。受控模式依赖路径校验、审批前后基线复核与隔离执行，但并非整机 OS 沙箱；手动停止任务不会回滚已落盘的文件修改。

### 4. 模型、联网搜索与扩展生态

- **统一多模型提供商**：支持内置 Anthropic 桥接与外部网关（含 Shunt），预置火山方舟（含 Agent Plan）、DashScope、DeepSeek、智谱、OpenAI、Google、Ollama 等配置，并可按会话切换模型与推理深度。
- **多后端托管联网搜索**：支持配置并显式选择搜索提供商，提供流式检索与可核对来源。
- **Skills 与 Commands**：
  - 自动发现项目 `.claude/skills/`、`.claude/commands/`（Worktree 无目录时自动回退主仓）及本机 `~/.claude/skills/`（需显式开启且仅本机信任模式生效）。
  - 支持在 `/` 快捷菜单调用并展示 `argument-hint`，通过 `/session-skills` 按会话覆写启用方式；支持应用级全局 Skill 库、GitHub 完整技能包与 SkillHub 导入。
- **MCP 与版本化智能体**：支持 Streamable HTTP 与 stdio MCP（含跨项目手动共享与逐工具授权），在输入框通过 `#` 选用；支持创建带版本控制的「项目智能体」，绑定固定说明、能力、Skills 与 MCP 工具。

![模型与网关设置](docs/assets/workbench-settings.jpg)

### 5. 自动化与远程协作

- **定时与自动化任务**：支持 **AI Agent 任务** 与 **本地 Bash 脚本任务** 双执行器，提供周期/Cron/手动触发、输出哈希变更检测、任务级联回调与连续失败熔断。
- **Telegram 远程通道**：支持私聊配对、会话路由切换、手机端工具审批卡片、语音消息转写及定时任务告警推送。
- **效率体验**：支持中英双语界面、`Ctrl+Shift+K` 快捷指令面板、`Ctrl+;` 会话切换与 `Ctrl+Shift+;` 快捷导航（支持在设置中自定义全部快捷键）。

![快捷指令面板演示：Ctrl+Shift+K 搜索终端、Git、浏览器或定时脚本](docs/assets/workbench-quick-actions.gif)

<p align="center"><sub>动图演示：<code>Ctrl+Shift+K</code> 唤起快捷指令面板，模糊搜索终端、Git、浏览器或定时脚本</sub></p>

## 快速开始

### 环境要求

- **Node.js**：`>= 24`（已验证版本 `24.21.0`）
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

桌面版默认数据目录为 `$XDG_DATA_HOME/atelier`（通常为 `~/.local/share/atelier`），可通过绝对路径环境变量 `ATELIER_DATA_DIR` 指定其他位置。从旧工作台迁入数据可使用 `atelier --import-data`。详见 [Linux 发行选型记录](docs/decisions/2026-11-20-linux-release.md)。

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
2. 点击 **选择文件夹…** 绑定本地项目，即可开始对话。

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
| `Ctrl+Shift+K` | 打开快捷指令面板 |
| `Ctrl+;` | 搜索并快速切换会话 |
| `Ctrl+Shift+;` | 打开快捷导航（`H`/`L` 开关左右栏，`G`/`T`/`B` 切 Git/终端/浏览器，`I` 聚焦输入） |

所有快捷键均可在 **工作台设置 → 快捷操作** 自定义或停用。

## 开发者与贡献指南

贡献代码前请先阅读 [项目协作规则（AGENTS.md）](AGENTS.md)。

### 常用开发与验证命令

```sh
npm run format:check        # 检查 Prettier 代码格式（npm run format 一键整理）
npm run check:headers       # 检查文件头维护注释
npm run check               # 架构边界、依赖巡检、Query/i18n/UI 检查与全量 TypeScript 类型检查
npm run desktop:build       # 构建桌面主进程、preload 与前端静态资源
npm test                    # 运行后端与前端单元测试
npm run test:cross-platform # 运行跨平台基础原语测试
```

### 打包与验收

- **Linux x64 打包与冒烟验收**：`npm run package:linux` / `npm run smoke:linux -- --help`（依赖 `makepkg`、`zstd` 与固定版本 Node/Shunt，详见 [Linux 发行记录](docs/decisions/2026-11-20-linux-release.md)）
- **Windows 源码构建与打包**：`npm run package:windows` / `npm run install:windows`（详见 [Windows 构建指南](docs/windows-source-build.md)）
- **真实模型端到端验收**：需先启动独立验收服务，再运行 `npm run test:live -- --authorized`（会消耗真实模型额度）

### 项目目录概览

```text
desktop/                  Electron 主进程、preload、Typed RPC、内置浏览器与通道托管
frontend/src/             React 19 + Redux + TanStack Query/Router 工作台前端
server/                   HTTP 路由、SQLite/Drizzle 持久化、Claude Agent SDK 编排、权限与各领域模块
shared/                   前后端与桌面端共享的 Zod 契约与类型定义
packages/markdown/        独立 Markdown 渲染工作区包
scripts/                  架构/UI/i18n 检查、构建、打包与冒烟验收脚本
tests/                    服务端与真实 SDK 集成测试
docs/                     架构决策记录、对比分析与开发指南
```

## 延伸文档

- [桌面路线图](openspec/roadmaps/build-atelier-desktop/roadmap.md) · [本机首版完成记录](docs/local-release.md)
- [统一执行与四档权限决策](docs/decisions/2026-12-06-unified-native-execution-and-approval.md) · [与 Claude Code 行为对比](docs/claude-code-comparison.md)
- [Git 工作树与开发会话](docs/decisions/2026-11-24-git-development-sessions.md) · [面板扩展开发说明](docs/panel-development.md)
- [OpenWiki 中文文档入口](openwiki/quickstart.md) · [OpenWiki MCP 同步适配说明](docs/decisions/2026-11-27-atelier-openwiki-mcp.md)
