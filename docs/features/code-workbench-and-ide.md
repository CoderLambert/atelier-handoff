# 代码工作台与 IDE 能力

> 返回 [功能总览](README.md) · [中文首页](../../README.md)

**atelier.** 内置由 Tier 2 受信任宿主插件 `Code Explorer IDE`（`community.code-explorer-ide`）驱动的代码工作台，在对话窗口旁边提供原生级 Monaco 编辑器、多语言 LSP、Oxlint / ast-grep 全仓诊断、Markdown 双向同步分屏与键盘优先导航，让你无需频繁切出桌面去别的编辑器查代码或改文档。

## Markdown 三态视图与全局悬浮目录

![Code Explorer IDE 打开真实 README.md 的分屏预览与全局悬浮目录](../assets/showcase/code-workbench-markdown.jpg)

针对日常编写设计文档、README 与 RFC 的高频场景，代码工作台提供完整的 Markdown 读写闭环：

- **三态切换（源码 / 分屏 / 预览）**：左侧 Monaco 源码编辑，右侧通过 `@atelier/markdown` 实时渲染（180ms 防抖；超过 512 KiB 的超大文档自动切换为手动刷新保护，避免编辑卡顿）。
- **双向滚动同步**：基于源码行号锚点（`data-source-line`，自动补偿 YAML Frontmatter 行偏移）实现编辑器与预览区的双向同步滚动，内置 120ms 回声抑制锁，并可随时开关「同步滚动」。
- **全局悬浮目录（Floating TOC）**：零高度 `position: sticky` 悬浮锚点，不挤压正文阅读宽度；章节达到 2 个即自动出现，达到 8 个自动展开章节过滤输入框，滚动时自动高亮当前章节并支持一键跳转。
- **引用到对话**：选中任意代码段或文档段落按 `Ctrl+L` / `Cmd+L`（或点击工具栏「引用到对话」），即可携带文件路径与行号范围精准注入主对话上下文。

## Monaco、LSP、Oxlint / ast-grep 问题面板与一键发给 AI 修复

![Code Explorer IDE 打开 TypeScript 源码与底部问题面板](../assets/showcase/code-workbench-problems.jpg)

- **Monaco 与多语言 LSP**：内置精简优化后的 Monaco 运行时与多语言 LSP 桥接，提供跳转定义/实现/类型定义、行内 Git Blame 归属提示、悬停文档、自动格式化（Oxfmt LSP）与全仓搜索替换。
- **静默态 Oxlint + ast-grep 问题面板**：底部 `Problems & References` 抽屉默认安静无干扰；支持按严重度（全部 / 错误 / 警告）与诊断来源（`Oxlint`、`TS`、`AST`）筛选，支持按文件或按规则分组，并可一键触发 **全仓扫描（Oxlint）** 与打开 **AST 规则管理与 Before/After 造规则预览**。
- **直接发给 AI 修复与行内修复**：问题面板支持单条或批量「发给 AI」（自动附带周边源码上下文，并明确禁止使用 `oxlint-disable` / `eslint-disable` 绕过规则）；同时支持基于 `ast-fix` SSE 的行内多区块 UTF-16 `LspTextEdit` 修复与二次微调。

## Snippet Studio v2（代码片段工作台）

从侧边栏 `Extensions`（扩展）面板进入 **代码片段工作台（Snippet Studio）**，或选中代码右键「将选区沉淀为代码片段」：

- **四层片段包治理**：清晰分层管理 `project`、`user`、`plugin`、`builtin` 四层片段包（Schema v2），三栏布局（包列表 / Monaco 实时诊断编辑 / 预览与元数据），并支持 VS Code 代码片段导入导出与乐观并发校验（`expectedSha256`）。
- **按需挂载 6 项 AI MCP 工具**：当会话涉及代码片段意图或使用 `snippet-architect` 顾问时，自动挂载 `snippet_list_packs`、`snippet_get_pack`、`snippet_validate`、`snippet_upsert`、`snippet_patch_items`、`snippet_delete`；所有写删操作强制人工确认与写锁保护。

## Vim 模式、Leader / which-key 与 Live Hint 键盘导航

- **Monaco Vim 集成**：默认启用相对行号、注释算子、系统剪贴板、标签页导航与 `Esc` 清除搜索高亮，内置 **Vim 快捷键帮助（Vim Keymap Cheatsheet）** 弹窗随时查阅。
- **Leader / which-key 菜单**：在非输入态按下 `Space` 或 `g` 唤出层级提示菜单（`g` 侧栏导航跳转、`w` 面板与布局、`s` 会话与检索、`i` 聚焦输入框、`f` 元素跳转 Hint）；Activity Rail 图标通过两轮零冲突分配器自动生成固定 KeyTips。
- **Live Hint 模式**：按下 `f`（或 `Space f`）为当前视口可交互元素打上键盘定位标签，免鼠标精准跳转。

## 常用编辑器快捷键

| 快捷键（macOS 换 `Cmd`） | 功能 |
| :--- | :--- |
| `Ctrl+Shift+O`（顶部 `快速打开`） | 快速按文件名打开项目文件 |
| `Ctrl+L` | 将当前代码选区引用到 Agent 对话 |
| `Ctrl+.` / `Ctrl+Shift+.` | 快速修复（Quick Fix） / 当前文件自动修复全部 |
| `F8` / `Shift+F8` | 跳转下一个 / 上一个诊断问题 |
| `Ctrl+Shift+E` / `F` / `M` / `X` | 聚焦 资源管理器 / 全仓搜索 / 问题面板 / 扩展侧栏 |
| `Ctrl+G`（macOS 保持 `Control+G`） | 跳转到指定行号 |

## 相关架构与决策文档

- [代码工作台与 VS Code 能力对比](../code-explorer-vscode-comparison.md) · [编辑器扩展架构](../editor-extensions-architecture.md)
- [AST-Grep 规则与行内修复设计](../ast-grep-rules-and-inline-fix-design.md) · [Oxlint 接入决策](../decisions/2026-12-28-oxlint-adoption-and-depcruise-retirement.md)
- [Oxfmt 格式化与编辑器 LSP 迁移](../decisions/2026-12-28-oxfmt-repo-and-editor-lsp-migration.md) · [Monaco 运行时维护](../monaco-runtime-maintenance.md)
- [Snippet Studio v2 与 AI 工具设计](../snippet-studio-and-ai-tools-design.md) · [Vim Leader 与 KeyTips 设计](../vim-leader-keytips-design.md)
