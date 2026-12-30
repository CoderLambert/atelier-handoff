# 内嵌终端与内置受控浏览器

> 返回 [功能总览](README.md) · [中文首页](../../README.md)

**atelier.** 将交互式 Shell 终端、项目任务运行台与受控桌面浏览器直接嵌入同一工作台，并向 AI Agent 暴露受权限治理的观察与操作原语——既避免频繁切窗口，又把高风险交互牢牢控制在人工可接管的边界内。

![工作台底部 Task Runner PTY 控制台与自动发现的 npm 脚本](../assets/showcase/terminal-workbench.jpg)

## 内嵌交互式终端（PTY / xterm.js）与 Task Runner

- **多标签与自由分屏**：桌面端基于 `@xterm/xterm` 与真实 PTY 在当前会话目录（自动对齐独立 Worktree 路径）启动交互式终端；支持向右/向下分屏、拖拽调整分屏比例、划词自动复制、全屏沉浸切换（`Ctrl+Shift+\``）以及隐藏面板不中断进程。
- **Shell Profile 与 SSH 主机**：自动探测本机可用 Shell 配置（`profiles.ts`）并解析 `~/.ssh/config` 主机列表（`ssh-config.ts`），可从终端菜单一键拉起本地或远程会话。
- **快捷命令库与 Task Runner**：
  - 内置可检索、可维护的快捷命令库（`quick-commands`），减少重复敲长命令。
  - 官方 `Task Runner` 插件自动发现仓库内的 `npm`、`Make`、`Python`、`Cargo` 任务，在真实 PTY 中流式执行并保留运行历史，同时向 Agent 暴露 `list_project_tasks`、`run_project_script` 与 `get_last_task_output` 工具。
- **Agent 共享终端观察与受控交互**：后端提供屏幕快照追踪（`screen.ts`）、OSC 序列追踪（`osc-tracker.ts`）、提示符识别（`prompt-detector.ts`）与受控输入驱动（`input-driver.ts`），让 Agent 能读懂长耗时终端输出并在授权后协同操作。
- **快捷键智能透传**：通过 `shouldBypassTerminalKeyEvent` 将工作台全局快捷键与 `Control+[A-Z]` 终端控制字节干净隔离，既不吞掉 `Ctrl+C` 等终端信号，也不阻断工作台切面板。

## 内置受控浏览器（Desktop Chromium）

- **多标签与实时网格视图**：Electron 桌面版内置原生 Chromium 浏览器视图，支持多标签页、前进/后退/刷新、地址栏搜索、实时多标签网格预览（Live Grid）以及内置下载管理与文件预览。
- **按项目授权与随时人工接管**：
  - 浏览器访问权限按项目在「浏览器设置」中独立开启（「允许 Agent 使用内置浏览器」），Agent 操作时会明确标注「Agent 工作标签」。
  - 遇到登录、二次验证或验证码时，点击 **人工接管（Take control）** 立即暂停 Agent 观察与操作；登录完成后点击 **交还控制（Return control）**，Agent 将重新读取当前页面状态继续任务。
- **13 项 Agent 浏览器 MCP 工具（基于 CDP 1.3）**：
  - **只读与导航（免审批）**：`browser_navigate`、`browser_navigate_history`、`browser_snapshot`（可访问性树 + 元素引用 + `find` 检索）、`browser_scroll`、`browser_hover`、`browser_wait_for`、`browser_take_screenshot`（支持视口或全页 PNG 截图并保存为会话交付物）。
  - **页面交互（受控模式需审批）**：`browser_click`、`browser_type`、`browser_fill_form`、`browser_press_key`、`browser_select_option`、`browser_handle_dialog`。
- **Vimium 扩展与安全隔离**：支持导入本地解包版 Vimium 扩展并按全局/项目配置启停；底层通过持久化 `webRequest.onBeforeRequest` 拦截器阻止项目浏览器分区访问本地工作台管理端口，防范跨站 SSRF 风险。

> 说明：当前版本内置浏览器聚焦页面导航、无障碍树快照、截图与受控表单交互，不包含内置 DevTools Console / Network 抓包面板。

## 相关快捷键

| 快捷键（macOS 换 `Cmd`） | 功能 |
| :--- | :--- |
| 快捷导航 `T` / `B` | 打开或切换 终端 / 内置浏览器 面板 |
| `Ctrl+Shift+\`` | 切换终端全屏 |
| `Ctrl+Shift+\` | 切换当前右侧/底部面板全屏 |
| `Alt+Shift+W` | 关闭当前活动面板 |

## 相关架构与决策文档

- [Agent 终端架构设计](../agent-terminal-architecture-design.md) · [终端渲染避坑指南](../terminal-rendering-pitfalls.md) · [Agent 共享终端观察与交互](../decisions/2026-12-24-agent-shared-terminal-observation-and-interaction.md)
- [浏览器 CDP 升级决策](../decisions/2026-11-27-browser-cdp-upgrade.md) · [桌面浏览器与 IPC 解耦](../decisions/2026-11-27-desktop-browser-and-ipc-decoupling.md) · [浏览器下载与预览](../decisions/2026-11-20-browser-download-previews.md)
- [桌面 Vimium 扩展桥接](../decisions/2026-11-29-desktop-vimium.md) · [工作台快捷键体系](../decisions/2026-11-26-workbench-shortcuts.md)
