# atelier 工程约定

本文件是项目级 Agent 规则的唯一入口，适用于任意编码 Agent、主会话、子代理及人工协作。启动任务前先读[桌面路线图](openspec/roadmaps/build-atelier-desktop/roadmap.md)与[当前阶段日志](openspec/roadmaps/build-atelier-desktop/task-log.md)（查看当期进度读[任务看板](openspec/roadmaps/build-atelier-desktop/task-board.md)）。当前优先开发与验收 Linux x64 功能；Windows 和 macOS 已完成首轮候选构建，后续验收与发行按用户安排推进。UI 面向中、大尺寸 PC，默认复用 shadcn/ui，保持清晰层级与克制留白。

## 常用命令与环境

- **Node 版本**：要求 `>= 24`（见 `.node-version` 与 `package.json`）。
- **日常检查与构建**：
  - `npm run format:check`：Oxfmt 格式检查（仅改少数文件时可用 `npx oxfmt --check <files>`）。
  - `npm run check:lint`：Oxlint 全仓静态检查与循环依赖门禁（编辑后优先运行 `npx oxlint <变更文件>` 做亚秒级写后自愈）。
  - `npm run check`：全量门禁（`check:architecture`、`check:deps`、`check:query`、`check:type-safety`、`check:i18n`、`check:ui`、`check:lint:type-aware`、`check:knip`、`tsc`、`check:desktop`、`check:tools`、`check:plugins`；债务下降时用 `npm run check:knip:update` 收紧基线）。
  - **默认按影响范围验证**。纯文档或规则说明只核对差异、格式和相关引用。局部代码变更只做变更文件格式、静态检查、对应领域门禁和受影响测试。大型功能、跨层重构、安全或权限边界变化、明显布局改版保留全量门禁与独立审查。界面验收按实际视觉影响安排，复用原样式且无布局变化可省略双主题截图。
  - **复用有效结果**。相关代码及依赖、配置、运行环境和输入未变，且有可核对的通过记录时，直接复用。修复后只重跑失败项和受影响项。换会话、提交、推送、建 PR 和合并本身不触发手动重跑。按[提交与合并自检](docs/agent-engineering-standards.md#三提交与合并自检)核对基线变化和证据缺口。
  - `npm run check:headers` 默认检查暂存区，未提交文件用 `-- --files <文件...>`，已提交范围用 `-- --base <基线提交>`。按实际范围选一种，避免把零文件当作通过。
  - `npm run hooks:install` 启用仓内只读钩子。提交前自动检查维护头、UI、i18n 和架构，推送前按钩子规则执行全量门禁和维护头检查或文档快车道。已启用的钩子负责对应检查，不提前手动重复执行，不绕过钩子。合并前核对实际通过记录，缺项才补。
  - `npm test`：后端与前端单测；`npm run build`：前端生产构建。
  - `npm run desktop`：开发桌面（随 Git 检出自动重建）；`npm run desktop:build`：桌面全量构建；`npm run desktop:update-local`：本机菜单版一键更新。
- **Git 概览输出**：若环境已安装 `rtk`（或 `"$HOME/.local/bin/rtk"`），查状态/日志/统计可优先用 `rtk git …`；未安装或需完整/机器可读输出时直接用 `git`。不启用改写命令的 Hook。

## 编辑前

1. **按需调研**。同一任务沿用已读且未变化的规则、任务快照和技术决策，只补查与当前操作有关的变化。已有方案能覆盖时直接复用。**重要技术决策先调研后记录**：遵循[调研与决策规则](.claude/rules/technical-decisions.md)，查官方文档与成熟开源源码，将取舍、依据、回退路径与验证计划写入 `docs/decisions/` 再动手。
2. **明确本轮范围与验收**：动工前说明用户可执行操作、涉及进程与验收方式；仅提交已验证且属于本任务的改动。
3. **按改动范围读取领域规则**（支持 `paths` 的 Agent 会按路径自动加载，其他 Agent 与子代理按表手动读取；跨层改动同时遵循所有命中规则）：

| 改动范围                                                              | 先读                                                                                                                                                                                                                            |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| React 页面、组件、样式、前端库、插件 UI                               | [UI 设计契约](DESIGN.md) + [前端](.claude/rules/frontend.md)                                                                                                                                                                    |
| 控件、表单、弹窗、业务组件、响应式和无障碍交互                        | [UI 设计契约](DESIGN.md) + [组件 UI](.claude/rules/component-ui.md) + [shadcn Skill](.claude/skills/shadcn/SKILL.md)（[固定来源](https://github.com/shadcn-ui/ui/tree/f50887ae68d0fdcbfbe86b57be08af94a4c88a68/skills/shadcn)） |
| 生成式 UI（`render_ui`、UI Catalog、校验归一化、组件注册、Storybook） | [生成式 UI](.claude/rules/genui.md)                                                                                                                                                                                             |
| Electron main、preload、原生网页、IPC、发行与安装态                   | [桌面端](.claude/rules/desktop.md) + [Electron Skill](.claude/skills/atelier-electron/SKILL.md)                                                                                                                                 |
| API、SDK、运行时、序列化契约、前端 API 客户端                         | [API](.claude/rules/api.md)                                                                                                                                                                                                     |
| 插件 Worker、出站 HTTP/SSRF、归档安全、凭据脱敏与服务端生命周期       | [安全与插件规范](.claude/rules/security-and-plugins.md)                                                                                                                                                                         |
| SQLite、ORM、查询、事务、迁移及数据边界                               | [数据库规则](.claude/rules/database.md) + [ORM 决策](docs/decisions/2026-11-21-orm-architecture.md)                                                                                                                             |
| 应用状态、会话、草稿、查询、SSE、取消与恢复                           | [状态管理](.claude/rules/state.md)                                                                                                                                                                                              |
| 用户功能、工具与权限、前端 feature、可复用包                          | [功能模块](.claude/rules/features.md)                                                                                                                                                                                           |
| 新增文件、目录组织、大文件拆分与结构重构                              | [目录结构与文件拆分](.claude/rules/repo-structure.md)（全仓常驻）                                                                                                                                                               |
| 路径别名、依赖门禁、前端分包、样式拆分与提交自检                      | [Agent 工程开发与防回归规范](docs/agent-engineering-standards.md)                                                                                                                                                               |
| 并行分支波次拆分、JSON 批量导入与多分支防偏移协作                     | [并行分支编排任务拆分与防偏移规范](docs/branch-wave-task-splitting-guide.md) + [Agent 工程开发与防回归规范](docs/agent-engineering-standards.md)                                                                                |
| Monaco 编辑器运行时、`monaco-editor` 升级、代码编辑器与前端 LSP 桥接  | [Monaco 裁剪运行时规则](.claude/rules/monaco-editor.md) + [Monaco 裁剪运行时与编辑器维护指南](docs/monaco-runtime-maintenance.md)                                                                                               |

## 语言、架构与质量门槛

- **成熟方案优先（禁止闭门造车与敷衍拼凑）**：实现任何非平凡能力（文件监听、文本 Diff、语法解析、LSP/协议接入、编辑器同步、虚拟列表、调度队列、鉴权加密等）前，必须先盘点仓库现有依赖（`package.json`）与业界成熟开源方案/主流 IDE 参考实现，优先复用成熟库（如 `chokidar`、`diff`、`vscode-languageserver-protocol`、`emmet`、`@tanstack/react-query`、`shadcn/ui`）与生产级模式，**严禁**为了省事手写脆弱的临时替代（例如用裸 `fs.watch` 忽略原子写替换、全量 `setValue` 破坏光标与撤销栈、或仅靠单一内部钩子漏掉外部修改）。
- **严格 TypeScript（门禁职责划分）**：产品与发行工具可执行源码统一用 `.ts`/`.tsx`/`.mts`/`.cts`（开启 `strict`、`noUncheckedIndexedAccess`）；新边界从 `unknown` 解析并做运行时校验，**Schema-first `z.infer` SSOT**（契约与 DTO 统一由 Zod Schema 单源推导，禁止手写重复接口）。
  - `check:architecture`（`scripts/checks/import-boundaries.mts`）零容忍拦截：`any`、`as any`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck`。
  - `check:type-safety`（`scripts/checks/type-safety-legacy.json`）棘轮管控：`nonNullAssertions`（`!`）与 `apiLegacy` 已清零锁死，`asNever` 严禁新增，并禁止新增 `doubleAssertions`（`as unknown as`，全仓仅保留 2 处已登记的第三方 `.d.ts` 边界）。
  - `check:knip`（`scripts/checks/knip-ratchet.json`）死代码防误删约定：本轮改动自己制造的断线文件/导出须立即修复引用或删除；触及既有基线文件时**严禁为过门禁擅自删除**，需先确认属废弃残骸再单独提交清理；有意保留的高价值未接线模块优先补最小单测（自然进入依赖图并保鲜）或登记到 `knip.json` `entry`，`npm run check:knip:update` 默认只允许收紧（禁止无故使用 `--allow-increase`）。
- **通用 UI 组件库优先（宿主与插件复用）**：凡属跨功能或插件共用的 UI 渲染与交互能力（如代码/JSON 格式化与高亮、结构树、Diff、基础控件等），一律优先在 `frontend/src/components/` 实现或升级并通过 `sdk.ui.components` 透出，禁止在业务功能或单个插件内重复手写粗糙渲染（详见 `.claude/rules/component-ui.md` 与 `docs/plugin-development.md` 第 7 节）。
- **Tooltip 统一规范（机械门禁拦截）**：所有悬浮提示一律使用 `@components/ui/tooltip`（`AppTooltip` / `Tooltip`），严禁手写 CSS `content: attr(aria-label|title|data-tooltip)` 伪元素提示、手写 `role="tooltip"` 或新增原生 HTML `title=`（`<iframe>` 除外）；由 `npm run check:ui` 与 `scripts/checks/ui-tooltip-ratchet.json` 零容忍拦截新增与重复双层提示。
- **双语 i18n**：新增自有界面文案、无障碍名称与原生对话框须同步补齐中英文类型化词条（`check:i18n` 强制校验），验收时在双语下核对提示与错误态。
- **状态与查询边界**：React 服务端状态统一走 TanStack Query（`frontend/src/use-query/<领域>/`，`npm run check:query` 零容忍拦截，已移除历史 `query-legacy.json`）。例外白名单：Monaco 命令式 LSP 调用允许直接走 `@/api/lsp`；后端轻量 HTTP 路由允许直接读取 `store.get`。局部高频状态就近留在消费面板或子控制器内，不挂回 `Workspace`；交互信号（聚焦、滚动等）保持单一权威通道，乐观覆盖态确认后显式释放。
- **模块化、单文件 SRP 与防回归**：严格遵循单文件单一职责（禁止 `*-and-*` 复合命名与多域混装的 `helpers`/`utils`，声明式文件免行数不免职责，全仓业务源码 >600 行零豁免、构建/测试脚本 >800 行棘轮由 `scripts/checks/import-boundaries.mts` 机械拦截）。新增未登记硬规则速查：`server/http/` 单文件 **≤ 350 行**、生产源码禁止 `export *` / `export * as ns` 通配重导出、禁止 `../..` 深层相对导入（改用 `@/*`、`@features/*`、`@components/*`、`#server/*`、`#shared/*`、`#desktop/*`）、受管目录根层仅允许 `ROOT_FILE_ALLOWLIST` 已登记文件；`frontend/src/` 下所有 `*.test.{ts,tsx}` 与 `*.browser.test.{ts,tsx}` 必须收拢至所属目录的直接子目录 `__tests__/`（由 `scripts/checks/architecture.mts` 机械拦截，严禁平铺或移出所属业务域）；行数门禁为业务 `>550` 软棘轮 / `>600` 零豁免红线 / `>1200` 强制上限，以及 `scripts/` `>800` 棘轮（`scripts/checks/*.mts` 为 `>800` 软提示，支持 `--diff=<ref>` 仅报告变更文件；脚本拆分规范见 `.claude/rules/repo-structure.md` 第五节）。共享类型独立放 `types.ts`，禁止同目录子模块反向导入 `index.ts` 与任何循环依赖；前端新增重型三方库须同步配置 `vite.config.ts` `vendor-*` 分包与 chunk 预算；桌面 IPC 复用 `desktop/host/rpc/trusted-guard.mts` 并在组合入口显式绑定；Git 持久状态与 Worktree 变更走安全原子 I/O 与租约包装；高吞吐流式通道明确背压水位。
- **零噪声棘轮原则（Zero-Noise Ratchet）**：`*-legacy.json` 只减不增，任何存量债务下降后必须同步收紧基线；新增门禁对存量采用精确棘轮锁定、对增量零容忍。
- **三层键盘快捷键优先级契约（Decision 3A）**：① 终端全屏 `window` 捕获阶段监听 → ② 工作台外壳键位映射（`Ctrl+B` 等侧栏/编辑器通用键显式透传）→ ③ `document` 级 `ShortcutHost` → ④ `xterm` 内部消费，避免多处监听互相吞键或抢占。
- **并行分支 `exclusivePaths` 纪律**：波次拆分与多 Worktree 协作时严格遵守各分支 `exclusivePaths` 文件边界，禁止跨界顺手改动他人目录，公共注册表/聚合入口由协调者按序合并。
- **原生 SDK 对齐**：Agent 执行行为以 Claude CLI 与项目锁定的原生 Claude Agent SDK 为基准（含环境变量透传、统一原生权限/审批体系及同批前台子代理调度，见[统一原生执行与审批决策](docs/decisions/2026-12-06-unified-native-execution-and-approval.md)）。任何偏离原生行为的限制或语义变更必须先说明差异并获用户确认。
- **隔离验收**：使用隔离项目、临时数据根与独立 `userData` 测试；桌面改动在真实 Electron 窗口验证，发行改动从实际安装件验证。汇报明确区分替身、真实 SDK、实际模型与系统包测试，失败保留复现步骤。

## 工作台右侧工具与动作

- Git、终端、浏览器及后续右侧工具统一由工作区管理收起、全屏（占满工作区而非系统桌面）与拖拽，收起不销毁业务资源；关闭单个标签为独立操作。
- 面板子视图在 `frontend/src/app/panels/registry.ts` 的 `manifest.views` 单源声明；跨端共享动作在 `shared/actions/*.ts` 纯元数据声明并在 `shared/actions/index.ts` 静态聚合（单文件 ≤ 120 行，不导入 UI/图标或运行时）；跨面板动作意图统一走 Redux `workspace.panelIntent`。右侧面板工具栏高频按钮采用 Command-First：先在 `shared/actions/*.ts` 与 `PanelActionMap` 注册，再经 `usePanelActionHandlers` 绑定执行器并由按钮调用 `run(...)`，确保快捷入口自动同步且行为唯一。详见[工作台面板接入](docs/panel-development.md)、[动作开发规范](docs/action-development.md)与[统一动作架构决策](docs/decisions/2026-12-03-unified-workbench-actions.md)。

## 性能优化

- 先按用户报告的实际负载建立端到端基线与验收指标（含长尾延迟与流式输出期间的交互）；沿实际路径采样并修复已证实的瓶颈，验收后清理旧实现与临时探针，再用相同负载复测并汇报前后指标。

## 验收收尾（过程 review 与文件维护）

- **Plane 进度同步**。沿用已确认可用的 Plane 入口和任务编号，身份、状态或权限有变化时重新核对。相邻节点可合并回写，只补充新增结果、阻塞或下一步，避免重复粘贴整份记录。
- **开发过程 review**：每个完整功能验收后，按[开发过程 review](docs/development-process-review.md)在执行日志记录简短反思，交付流程中发现的重复操作、多余等待或状态误报一并记录证据与改进项。
- **公共契约反查与波次兜底**：改动公共契约、默认注册表（LSP / builtin skills / MCP 白名单）或核心运行时，合并前须全仓反查既有调用方与测试基线，并按[Agent 工程开发与防回归规范](docs/agent-engineering-standards.md)做 `origin/main` 漂移预检与 Wave 结束全量回归（已知沙盒限制按差集核对，清单外 0 容忍）。
- **文件维护头**：每个完整功能验收后，对职责或关键实现变化的文件更新维护头（`@file`、`@implementation`、`@updated`），按上文选取覆盖实际变更的维护头检查。支持后台只读子代理的环境可派发单批整理建议由主会话核对写入，不支持时由主会话直接更新，不绑定特定模型或外部 CLI。细则见[文件维护规则](docs/file-maintenance.md)。

## 归属、权限和交接

- **进程职责**：Electron main 管窗口、系统交互与原生网页视图；运行时管 SDK、授权、审批与持久化；SQLite 与不可变交付物各有唯一写者；外部网页使用按项目隔离的受限分区，人工接管期间暂停模型观察与操作，交还后重新观察。
- **权限与安全**：工具执行前复核授权，通过统一审批服务按会话权限档位裁决并记录轨迹；登录在网页进行，凭据由本机安全配置提供；付费模型、签名、推送与发布沿用用户授权。
- **桌面热切换**：更新验收后直接切换当前桌面实例（本机菜单版优先 `npm run desktop:update-local`）：正常退出旧窗口、等待写盘并释放锁，沿用同一 `ATELIER_DATA_DIR`、浏览器 profile 与网关配置启动新版并核验可读性；涉及数据格式升级先留可恢复副本。
- **主会话与子代理**：主会话负责取舍、跨模块契约、最终验收与 Git。委派子代理需写明范围、交付物与证据，按当前环境或用户指定配置运行，并附带：「禁止执行任何 git 命令（不 commit、不建分支、不 add），git 由主会话按项目规则统一安排。」
- **记录沉淀**：阶段结束更新执行日志；影响进程边界、控制权、数据根或发布承诺的决策在同一变更中记录决策与回退路径。历史证据归 `docs/evidence/`，`prototype/` 仅作设计参考。

## 任务路由与续接（Git + gh + Plane）

**长期协作约定**：本项目所有开发进度都要同步到 Plane（`atelier` / `ATELIER`），无需用户逐次提醒。续接先读任务，开工、阶段验收、阻塞、恢复和交付时按下述规则回写；同步失败明确标为待同步，恢复后先查重再补写。只读咨询不建单。

1. **按交付结果选一个主域**：`agent` 会话/派发/调度，`mcp` 工具接入与发现，`gateway` 模型协议与权限策略，`plugin` SDK/插件业务，`workbench` 宿主/编辑器/终端/Electron，`git` 代码检索/版本管理/分支编排，`eng` 门禁/协作/发行。先看对应 Module 的职责和入口；不按改动目录重复建单。
2. **查重再认领**：核对 Plane 工作区 `atelier`、项目 `ATELIER`。按编号或 `external_source=atelier-handoff` + `external_id=<slug>` 查找，再核对描述末尾 `[atelier:<slug>]`、PR 和标题（含已完成及可查归档）。新任务 slug 用 `<module>-<feature>`，独立后续交付追加语义后缀；已有锚点不变。冲突或他人已认领不覆盖；超时先回读，离线注明待同步。只读咨询不建单。
3. **单会话单交付**：开工明确目标、允许范围、明确不做和验收；跨 Wave 默认一张主单加清单，仅独立认领或验收时拆子单。无关问题另记 Backlog；仅允许当前文件内经核实不改变行为的顺手清理及直接相关测试、维护头和基线收紧，仍须反查公共导出。
4. **新开发分支固定四段**：`<module>/<feature>/<type>/<slice>`，小写 kebab-case，type 限 `feat`、`fix`、`refactor`、`test`、`docs`、`chore`、`epic`。记录实际 Base 和起始 SHA；默认从最新 `origin/main` 起，不能分批进主线时才用 `<module>/<feature>/epic/main` 集成。历史分支不迁移，合并后保留源分支，新切片不复用旧叶子。
5. **先恢复现场**：主会话核对 `git worktree list`、目标树的 `git status -sb`、未暂存及暂存 Diff，再查 `git diff --stat <base>...HEAD` 和 `git log --oneline <base>..HEAD`。用 `gh pr list --state all` 定位候选，核实完整 head、base、正文锚点及合并结果，再读任务快照确认漂移；不凭空 Diff、分支残留或子 PR 推断完成。
6. **按节点回写**：授权范围内开工转 In Progress，记录分支/工作树；暂停有关键决定或阻塞时写明下一步入口、已验证项和遗留。未排期留 Backlog，可开工用 Todo；已开工受外部条件阻塞加 `blocked` 并注明解除条件，恢复后移除。新建后回读确认锚点和唯一主模块，保留人工字段。
7. **按证据收尾**：PR 标题 `<type>(<module>/<feature>): <简述>`，正文写 `Plane: [atelier:<slug>]` 和实际 `Base:`。代码任务合入 main 且约定验收通过才 Done；无代码任务凭交付证据关闭。回写 PR/SHA、验证层级及下一步；仅职责、里程碑或重点变化时更新模块卡。上述流程不扩大 Git、外部写入、付费调用或发行授权。

## 共享终端与交互操作

- **选路**：无状态命令（单测、check、git、构建）一律走原生 `Bash`（已注入非交互环境变量）；共享终端仅用于长驻服务与人工可见交互。
- **发送与等待**：优先 `{ type: "text", value: "...", appendEnter: true }` 原子发送并同轮传 `waitForIdle`/`patterns`/`sinceHash`/`maxSilenceMs`，禁拆步漏回车或 `sleep` 盲等。
- **守卫与边界**：遇 `busy` 停手（中断发 `Ctrl+C`，REPL 显式传 `allowWhileBusy=true`）；遇 `awaiting_password` 请用户输入；勿在终端操控编辑器或调试器。

<!-- OPENWIKI:START -->

## OpenWiki

This repository has a generated `openwiki/` evidence index. It is optional just-in-time context, not required startup reading.

- Do not enumerate, preload, or search wikis at task start. Use retrieval when the user asks for it, when unfamiliar architecture or dependency behavior materially affects the task, or when source inspection leaves an important uncertainty. Stop once the question is grounded.
- When those conditions apply and OpenWiki retrieval tools are available, use `openwiki_search` for just-in-time context and `openwiki_read` for the relevant complete sections. If search returns `workspace_required`, ask which listed workspace to use and retry with its ID.
- Use `openwiki_list_workspaces` or `openwiki_list_wikis` when workspace membership itself needs to be discovered.
- If the retrieval tools are unavailable, read `openwiki/quickstart.md` and follow its links to the relevant pages.
- Treat source code and tests as authoritative. A brief's unknowns and review items are verification gaps, not automatic requirements.
- Prefer the narrowest quiet validation that proves the changed behavior. Preserve complete failure output.

Use the repository's documented maintenance process to refresh generated pages after source changes. Check its configuration and completed runs before relying on automatic updates. Do not hand-edit generated OpenWiki pages unless explicitly asked; prefer updating source code/docs and letting OpenWiki regenerate.

<!-- OPENWIKI:END -->
