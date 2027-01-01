# atelier 桌面开发任务看板

实施取舍见 [整体设计](design.md)，命令、工件、结果和回退记录见 [执行日志](task-log.md)。完整路线见 [路线图](roadmap.md)。

## 已合入主线 · 多智能体接入与本机引擎（M08 · ATELIER-88～108、146～148）

- [技术方案](../../../docs/agent-interop.md) · [声明与注册审计](../../../docs/agent-interop-audit.md) · [并行任务卡](../../../docs/agent-interop-tasks.md) · [导入草稿](../../../docs/agent-interop-waves.json)。Claude 保持兼容，原生 Codex 优先，随后验证 ACP 样本和同项目协作。
- [ATELIER-89～108](http://127.0.0.1:8091/atelier/browse/ATELIER-88/)（PR #290～#294、#298～#300、#302～#305、#307、#309～#312、#314～#317）已全部合入 main，Linux x64 安装件通过隔离验收（回环模型）。参见[启用步骤](../../../docs/guides/agent-interop.md)、[验收范围](../../../docs/evidence/agent-interop/acceptance/runtime.md)。
- **ATELIER-146 / 147 / 148（PR #319、#321）已合入 main**：自动发现本机 Codex / Copilot / OpenCode ACP / Pi RPC 引擎、Codex 原生登录/选路/斜杠命令与原生技能目录，锁定 SQLite `v41`（`0041-local-engines.sql`）。
- **ATELIER-156 / 157 Slice 1 已合入 main**：Codex 三档原生权限（只读 / 自动 / 完全访问）、原生 Shell 与沙箱审批、动态模型与推理强度实时切换（下一次提交生效，保留运行与排队权限快照；沿用 SQLite `v42`）。参见[权限与回退策略](../../../docs/decisions/2027-01-01-codex-native-policy.md)。

## 已合入主线 · 多会话工作台与超大会话性能（ATELIER-76～83、129、131～143）

- [分屏规格](../../../docs/workbench-session-grid.md) · [长会话性能决策](../../../docs/decisions/2027-01-01-session-performance.md) · [转录日志决策](../../../docs/decisions/2027-01-01-transcript-journal.md)：默认主会话 + 右侧 Git，支持六预设/自由分屏、解除主会话并发限制（ATELIER-78，PR #281）、首轮交互延迟优化（ATELIER-129，PR #308）以及有界分页读取、虚拟时间线、可见性调度与六栏分屏联调（ATELIER-77、79～83、131～143，PR #323，SQLite `v42` `0042-transcript-journal.sql`）。
- 持续高强度交互下 SP12 切换峰值内存（1.18 GiB / detached Document 保留源）与真机长期运行留待后续专项跟踪。

## 已合入主线 · Atelier Memory 2.3–3.0（ATELIER-84～130）

- [边界与回退决策](../../../docs/decisions/2027-01-01-atelier-memory.md) · [验收记录](../../../docs/evidence/2027-01-01-atelier-memory.md)：置顶/自动召回分离、本轮停用、个人偏好、规则顾问与证据版本、项目语义学习、复验经验、Skill 提炼、Curator 整理、历史回忆与组合例外修复（PR #280、#283、#285～#289、#295～#296、#301、#306）已全部合入 main；真实跨供应商付费模型长链路与长期用户指标待后续授权验证。

## 已合入主线 · Orca 扩展生态与文件编辑器（ATELIER-126、149、150）

- [接入与使用指南](../../../docs/orca-extensions.md) · [适配决策](../../../docs/decisions/2027-01-01-orca-extensions.md)：扩展市场、白板编辑器、工具与生成（PR #313）、Linux/Windows 发行包源码分析依赖与探针修复（ATELIER-149，PR #320）、SQLite Browser / Image Markup / Spreadsheet 市场直装二进制文件编辑器（ATELIER-150，PR #322）均已合入 main。

## 已合入主线 · 近期工作台与工程基建

- **Git 工作区与图片预览**（PR #279、#284）、**会话页小屏改造**（ATELIER-112，PR #297）、**MCP 命名空间发现与三态选择**（ATELIER-2，PR #275、#277、#278、#318）、**验证复用规范**（PR #282）。
- **ATELIER-145 工程收口（本轮）**：清零主线 28 项常红单测（后端 19 + 前端 9），修复 Linux 沙盒 HTML Chromium `prlimit` 数据上限与 POSIX zsh 隔离 HOME，瘦身 `AGENTS.md` 消除 24 KB 截断，并清理 39 个历史工作树与旧安装快照。
- **ATELIER-57 架构健康首批（A01–A04、A06–A07）**：将旧工作树 `atelier-wt-architecture-first`（`eng/architecture-health/fix/first-wave`）中已验有效的 6 项修复与集成测试移植合入 main——含编辑器动作单次消费与异步保存模型锁隔离（ATELIER-58）、工作台布局保存失败定向释放乐观覆盖（ATELIER-59）、启动路由服务端失效后回退本地有效会话（ATELIER-60）、Quick Open 真实渲染无障碍验证（ATELIER-61）、外部 MCP 注册到发现目录单源化与读取基线（ATELIER-63，已适配共享工具目录）以及 Agent 停止与迟到回执恢复集成测试（ATELIER-64）；A05（ATELIER-62）与 A08（ATELIER-65）保留 Backlog。

## 挂起与下一阶段优先项

- **保留未动的旧分支**（滞后主线 105+ 提交，待后续另开窗口基于最新 `main` 评估重建）：`agent/subagent-registry/feat/w2a-draft-preview`（ATELIER-1 动态子代理，需重编迁移号至 `v43+`）。原 `atelier-wt-atelier1-main-verify`（废弃合并验证树）与 `atelier-wt-architecture-first`（原分支 `eng/architecture-health/fix/first-wave` 完整快照保留、有效改动已移植合入）均已清理收口。
- **下一批优先推进**：外部智能体原生体验对齐（Codex/OpenCode/Pi 三档原生权限、斜杠命令、原生 Skills/MCP/Hooks）、真实模型与真实备份数据联合冒烟、SP12 连续切换 detached Document 内存根因排查。

## 本轮交付 · 已完成

本轮范围为 Linux 功能与本地安装态验收、Windows x64 和 macOS arm64 各一轮候选构建。后续功能开发优先 Linux。

| 阶段 | 交付目标                       | 状态             | 验收记录                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---- | ------------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1   | Linux x64 安装样包             | 已验证           | [Arch 与便携包验收](../../../docs/evidence/desktop-p1-linux-x64/acceptance.json)                                                                                                                                                                                                                                                                                                                                 |
| P2   | 宿主、运行时监督与恢复         | 已验证           | [安装态进程清理](../../../docs/evidence/desktop-p2-linux-x64/installed.json) 和 [故障恢复](../../../docs/evidence/desktop-p2-linux-x64/recovery.json)                                                                                                                                                                                                                                                            |
| P3   | 旧数据迁入与备份恢复           | 已验证           | P1 数据、迁入向导回调和回退副本。[最终验证记录](../../../docs/evidence/desktop-p7-linux-x64/workflows.json)                                                                                                                                                                                                                                                                                                      |
| P4   | 原生浏览器与人工接管           | 已验证           | [标签与接管](../../../docs/evidence/desktop-p4-linux-x64/tabs.json) · [内置工具与安装态审批点击](../../../docs/evidence/desktop-p7-linux-x64/native-browser.json)                                                                                                                                                                                                                                                |
| P5   | 运行时工具与 Agent 桌面流程    | 已验证           | [聊天审批、流式回复与上下文续接](../../../docs/evidence/desktop-p5-linux-x64/agent.json)，取消和截图见 P2/P4                                                                                                                                                                                                                                                                                                     |
| P6   | 桌面文件操作                   | 已验证           | 拖入附件、另存、取消及定位。[文件记录](../../../docs/evidence/desktop-p7-linux-x64/workflows.json)                                                                                                                                                                                                                                                                                                               |
| P7   | Linux x64 本地候选与安装态验收 | 已验证           | [最新归档校验值与内置浏览器验收](../../../docs/evidence/desktop-p7-linux-x64/native-browser.json) · [退出与恢复](../../../docs/evidence/desktop-p7-linux-x64/ipc-shutdown.json) · [安装态功能](../../../docs/evidence/desktop-p7-linux-x64/workflows.json) · [Wayland](../../../docs/evidence/desktop-p7-linux-x64/wayland.json) · [第三方许可](../../../docs/evidence/desktop-p7-linux-x64/license-update.json) |
| P8   | Windows x64 候选构建           | 已验证归档及架构 | [ZIP 校验和目标架构](../../../docs/evidence/desktop-platform-previews.json)                                                                                                                                                                                                                                                                                                                                      |
| P9   | macOS arm64 候选构建           | 已验证归档及架构 | [ZIP 校验和目标架构](../../../docs/evidence/desktop-platform-previews.json)                                                                                                                                                                                                                                                                                                                                      |

桌面更新沿用原数据根和浏览器 profile。[同目录切换实测](../../../docs/evidence/desktop-p7-linux-x64/same-data-upgrade.json)

## Linux 桌面体验迭代 · 已验证

- [x] 浏览器面板缩为两行，共 80 CSS px。授权和说明移入浏览器设置。验证原生视图在弹窗关闭后恢复。
- [x] 输入区支持本轮全工具自动化。安装态验证网页点击、项目文件写入和本地 MCP 的实际效果及自动审批轨迹。
- [x] 正常退出旧实例，使用同一数据目录和网页 profile 开启新版，核对项目、会话、草稿和设置。[本轮验收](../../../docs/evidence/desktop-p7-linux-x64/task-automation.json)
- [x] 默认支持长任务，执行上限可在设置中开启。安装态验证超过 16 轮后生成结论并完成同目录切换。[长任务验收](../../../docs/evidence/desktop-p7-linux-x64/long-tasks.json)
- [x] 运行模式改用 shadcn Select 并随会话保存。安装态验证连续发送、隔离选择和重开后恢复。[会话模式验收](../../../docs/evidence/desktop-p7-linux-x64/session-approval-mode.json)
- [x] 发送区支持直接选择会话模型。合并 Shunt 路由与本机 Codex 目录，安装态核对切换后的模型请求和重开恢复。[模型选择验收](../../../docs/evidence/desktop-p7-linux-x64/session-model-picker.json)

- [x] 发送区精简模型菜单，增加会话推理深度。Linux 包内置 Shunt，并沿用持久配置和账号目录。[安装态验收](../../../docs/evidence/desktop-p7-linux-x64/managed-shunt-and-effort.json)

- [x] 会话网页链接提供内置新标签和系统浏览器入口。安装态验证两条路径、键盘焦点和原生标签保留。[链接验收](../../../docs/evidence/desktop-p7-linux-x64/chat-web-links.json)

- [x] 内置浏览器支持附件下载。安装态验证实际写盘、进度、保存路径与同名文件保留。[下载验收](../../../docs/evidence/desktop-p7-linux-x64/browser-downloads.json)

- [x] 编号式附件使用可匹配的网页标题保存。安装态核对中文文件名、原后缀和同名文件保留。[文件名验收](../../../docs/evidence/desktop-p7-linux-x64/browser-download-filenames.json)

- [x] 下载列表支持 FileVista 预览、系统应用打开和保留定位入口。安装态验证真实 XLS 内容及原生打开链路。[下载预览验收](../../../docs/evidence/desktop-p7-linux-x64/browser-download-previews.json)

- [x] 浏览器工具按操作设定时限，超时后释放占用，尽量保留当前页面。安装态验证聊天失败提示、同页恢复和任务继续执行。[超时恢复验收](../../../docs/evidence/desktop-p7-linux-x64/browser-timeout-recovery.json)

- [x] 当前轮执行时可继续发送到会话队列。安装态验证 Enter 入队、撤回和依次执行，运行时验证重开后继续。[消息队列验收](../../../docs/evidence/desktop-p7-linux-x64/session-message-queue.json)

- [x] 会话附件支持 XLS、XLSX、PDF 和 DOCX。安装态验证超过 20 MiB 的表格可上传、下载原件并通过 SDK 读取。
- [x] 优化待处理消息布局，支持在当前 SDK 会话中立即插入补充文字。[附件与消息验收](../../../docs/evidence/desktop-p7-linux-x64/document-attachments-and-live-input.json)

- [x] 会话快照接入 Drizzle ORM。六类关联记录按会话索引读取，验证 v5 升级、原消息顺序和 Linux 原生驱动。[快照验收](../../../docs/evidence/desktop-p7-linux-x64/session-snapshot-orm.json)

## Linux 本机一键编译更新 · 已验证

`npm run desktop:update-local`（`scripts/linux/update-local.mts` 与 `scripts/linux/local-update/`）及单测（`tests/desktop-local-update.test.ts`）已落地并通过隔离验收；真机菜单版切换冒烟须在具备图形会话（`WAYLAND_DISPLAY`/`DISPLAY`）的 Linux 桌面终端执行。[决策与验证](../../../docs/decisions/2026-11-29-local-desktop-update.md#实现与验证2026-11-29)

- [x] 增加仓库命令 `npm run desktop:update-local`（`scripts/linux/update-local.mts`），仅更新当前用户菜单版。支持 `--ref`/`--include` 与 `.local/desktop-update.json` 显式源码选择，拒绝脏工作区混装，保留现有菜单、数据根、浏览器 profile、密钥环和网关配置；不走 sudo，也不触发对外发行。[本次基线与问题](task-logs/2026-11-29.md#2026-11-29--p5-用户级菜单安装更新安装件已验证切换受阻)
- [x] 复用发行目录组装与资源清单校验（`scripts/linux/local-update/build.mts`、`files.mts`），按输入指纹复用已验候选且不重复打包便携/Arch 归档（正式发行仍走 `npm run package:linux`），并以隔离 profile/data 验证候选冷启动。
- [x] 复用[开发桌面的安全重启边界](../../../docs/decisions/2026-12-08-desktop-git-rebuild.md#成功构建后自动应用)与私有 Unix socket 预约（`desktop/host/local-update.mts`、`scripts/linux/local-update/runtime.mts`），由运行时判断可退出状态；忙时延迟切换并保留候选与锁回收（`lock.mts`）。
- [x] 独立 `systemd-run --user` 服务（`scripts/linux/local-update/apply.mts`）负责等待旧实例退出、备份、原子切换、启动新版并核验项目/会话/设置可读后持久写入回执（`--status` 可查），失败保留旧版不静默回灌。

## 另行安排的发布与平台验收

- Linux 对外发行，待确认应用及 `@atelier/markdown` 的许可证与发布授权。
- Windows 本机运行、安装与升级验收，待对应系统环境。
- macOS 本机运行与安装验收，待对应系统环境。正式分发的签名与公证随发布安排。

## P2 · 已验证

- [x] 用隔离数据复现 P1 窗口关闭、运行时退出和重复启动行为。
- [x] 记录生命周期协议、运行时配对、写者锁与恢复取舍。[P2 决策](../../../docs/decisions/2026-11-20-desktop-runtime-supervision.md)
- [x] 拆分宿主窗口与 sidecar 监督，提供故障状态和重启入口。
- [x] 收尾时停止接收任务，等待在途工具结束或取消，保存中断和审批状态。
- [x] 检查导入边界和旧连接，验证 Electron 协议、恢复流程及归档中的进程清理。
- [x] 将验收结果和开发过程 review 写入执行日志。
