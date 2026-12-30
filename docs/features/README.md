# atelier. 核心功能模块总览

本目录按日常工程工作流拆解 **atelier.** 当前 `main` 分支的完整产品能力。每篇文档均基于真实代码实现编写，配套 **工坊经典（Atelier Classic）** 主题的真实仓库界面截图、典型使用路径、快捷键与底层架构决策索引。

> 返回项目首页：[简体中文 README](../../README.md) · [English README](../../README.en.md)

## 模块导览

| 模块文档 | 核心覆盖范围 | 精选截图 |
| :--- | :--- | :--- |
| [对话、权限四档与交付物](agent-chat-and-permissions.md) | 流式对话、四档权限与运行中热切换、`/plan` 与 `/compact`、子智能体、GenUI（24 组件 / 3 预设模板）、会话分支与回退、模型与推理深度选择 | `agent-chat-permissions.jpg` |
| [代码工作台与 IDE 能力](code-workbench-and-ide.md) | `Code Explorer IDE`、Monaco + 多语言 LSP、Oxlint/ast-grep 问题面板与「发给 AI 修复」、Markdown 三态分屏与全局悬浮目录、Snippet Studio v2、Vim Keytips 与 Leader / Hint 导航 | `code-workbench-markdown.jpg`<br>`code-workbench-problems.jpg` |
| [Git 工作区、工作树与并行分支编排](git-and-parallel-branches.md) | 文件变动分层审查、快速 AI 提交与 AI 多提交规划、分支提交图与详情 Diff、分支对比与 AI 预审、独立 Worktree 生命周期、并行分支波次与检查点合入/回滚 | `git-workspace-history.jpg` |
| [内嵌终端与受控浏览器](terminal-and-browser.md) | xterm.js 多标签/分屏 PTY 终端、Shell Profile 与 SSH 主机、快捷命令库、Task Runner PTY 控制台、内置 Chromium 浏览器、13 项 Agent 浏览器 MCP 工具、人工接管与 Vimium 扩展 | `terminal-workbench.jpg` |
| [插件生态、Skills、MCP 与多模型网关](plugins-and-extensions.md) | 全部 8 个官方示例插件、Tier 1 沙箱 iframe / Tier 2 受信任宿主架构、`.claude/skills` 与 `/` 斜杠命令、22 项精选 MCP 目录、11 家模型提供商与 Shunt 托管网关 | `plugins-api-studio.jpg`<br>`plugins-settings-hub.jpg` |
| [定时自动化、Telegram 远程协作与快捷指令](automation-and-remote.md) | Agent + 本地脚本双执行器定时任务、输出哈希变更检测与级联回调、Telegram 远程配对/审批/语音转写、`Ctrl+Shift+K` 快捷指令面板与全局键位体系 | `automation-schedules.jpg`<br>`quick-actions-palette.jpg` |

## 本地复现截图

文档中的全套实拍截图均由可复用的 Playwright 流水线生成（`1440×900`、`deviceScaleFactor: 2`、统一工坊经典 `classic` 主题并绑定当前仓库真实数据）：

```sh
npm run build:frontend
node --import tsx scripts/docs/capture-readme-screenshots.mts
```
