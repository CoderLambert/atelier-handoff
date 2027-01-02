# atelier 工程约定

本文件是项目级 Agent 规则的唯一入口，适用于任意编码 Agent、主会话、子代理及人工协作。启动任务前先读[桌面路线图](openspec/roadmaps/build-atelier-desktop/roadmap.md)与[当前阶段日志](openspec/roadmaps/build-atelier-desktop/task-log.md)（查看当期进度读[任务看板](openspec/roadmaps/build-atelier-desktop/task-board.md)）。当前优先开发与验收 Linux x64 功能；Windows 和 macOS 已完成首轮候选构建，后续验收与发行按用户安排推进。UI 面向中、大尺寸 PC，默认复用 shadcn/ui，保持清晰层级与克制留白。

## 常用命令与环境

- **Node 版本**：要求 `>= 24`（见 `.node-version` 与 `package.json`；npm 12 安装含 SheetJS 远程包的锁文件时传 `--allow-remote=all`）。
- **日常检查与构建**：
  - `npm run format:check` / `npx oxfmt --check <files>`：Oxfmt 格式检查；`npm run check:lint` / `npx oxlint <files>`：Oxlint 静态检查与循环依赖门禁。
  - `npm run check`：12 项全量门禁（架构、依赖、查询、类型安全、i18n、UI、type-aware lint、knip、`tsc`、desktop、tools、plugins；债务下降用 `npm run check:knip:update` 收紧）。
  - **按影响范围验证 + 复用有效结果**：纯文档只核差异/格式/链接；局部代码跑变更文件格式、静态检查、对应领域门禁与受影响测试；大型/跨层/安全/权限/明显布局变更保留全量门禁与独立审查。输入与环境未变且有可核对通过记录时直接复用，不因换会话/提交/推送/建 PR 手动重跑（按[提交与合并自检](docs/agent-engineering-standards.md#三提交与合并自检)补缺）。
  - `npm run check:headers`：暂存区默认，未提交用 `-- --files <文件...>`，已提交用 `-- --base <基线>`，避免零文件假通过。
  - `npm run hooks:install`：启用只读钩子（提交前检维护头/UI/i18n/架构；子分支推送前跑变更文件轻校验 oxfmt/oxlint/check:headers 或文档快车道，PR 合入 `main` 时由 GitHub CI `dependency-checks.yml` 统一跑 Linux x64 全量 `npm run check` + `npm test` + 构建）；不绕过。
  - `npm test`（后端+前端+插件单测）、`npm run build`（前端构建）、`npm run desktop`（开发桌面）、`npm run desktop:build`（桌面构建）、`npm run desktop:update-local`（本机菜单版更新）。
- **Git 概览**：已装 `rtk` 时查状态/日志/统计可优先用 `rtk git …`，需完整输出直接用 `git`；不启用改写命令 Hook。

## 编辑前

1. **按需调研与决策**：沿用未变化的已读规则/快照，只补查变化；重要技术决策遵循[调研与决策规则](.claude/rules/technical-decisions.md)，先调研官方文档与成熟开源源码并写入 `docs/decisions/` 再动手。
2. **明确本轮范围与验收**：动工前说明用户可执行操作、涉及进程与验收方式；仅提交已验证且属于本任务的改动。
3. **按改动范围读取领域规则**（支持 `paths` 的 Agent 自动加载，其余按表手动读取；跨层同时遵循全部命中项）：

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

- **成熟方案优先**：实现非平凡能力（文件监听、Diff、语法解析、LSP、编辑器同步、虚拟列表、调度队列、鉴权加密等）前先盘点现有依赖与主流开源参考，优先复用成熟库（`chokidar`、`diff`、`vscode-languageserver-protocol`、`emmet`、`@tanstack/react-query`、`shadcn/ui`），严禁手写脆弱替代。
- **严格 TypeScript 与门禁**：可执行源码统一 `.ts`/`.tsx`/`.mts`/`.cts`（`strict` + `noUncheckedIndexedAccess`），**Schema-first `z.infer` SSOT**。
  - `check:architecture` 零容忍：`any`、`as any`、`@ts-ignore`、`@ts-expect-error`、`@ts-nocheck`。
  - `check:type-safety`：`nonNullAssertions`、`apiLegacy`、`doubleAssertions` 均已清零锁死，严禁新增 `asNever`。
  - `check:knip`：本轮自造断线立即修或删；既有基线文件禁止擅自删除，高价值未接线模块补最小单测或登 `knip.json` `entry`，`check:knip:update` 只允许收紧。
- **通用 UI 与 Tooltip**：跨功能/插件共用 UI 能力优先在 `frontend/src/components/` 实现并经 `sdk.ui.components` 透出（见 `.claude/rules/component-ui.md`、`docs/plugin-development.md`）。悬浮提示一律用 `@components/ui/tooltip`（`AppTooltip` / `Tooltip`），禁止伪元素提示、手写 `role="tooltip"` 或新增原生 `title=`（`<iframe>` 除外，由 `check:ui` 零容忍拦截）。
- **双语 i18n**：新增自有文案、无障碍名称与原生对话框同步补中英文类型化词条（`check:i18n` 强校验），双语验收提示与错误态。
- **状态与查询边界**：React 服务端状态统一走 TanStack Query（`frontend/src/use-query/<领域>/`，`check:query` 零容忍拦截；仅 Monaco 命令式 LSP `@/api/lsp` 与后端轻量 HTTP 路由直读 `store.get` 例外）。局部高频状态就近留存，交互信号单一通道，乐观覆盖确认后释放。
- **模块化、单文件 SRP 与防回归**：遵循单一职责，禁 `*-and-*` 与多域 `helpers`/`utils`；业务源码 `>550` 软棘轮 / `>600` 红线 / `>1200` 上限，`server/http/` ≤ 350 行，`scripts/` `>800` 棘轮；禁 `export *` 与 `../..` 深层相对导入（用 `@/*`、`@features/*`、`@components/*`、`#server/*`、`#shared/*`、`#desktop/*`）；`frontend/src/` 测试必须放所属目录 `__tests__/`；禁反向导入 `index.ts` 与循环依赖；重型前端三方库配 `vendor-*` 分包与预算；桌面 IPC 复用 `trusted-guard.mts`；Git/Worktree 走安全原子 I/O 与租约；流式通道明确背压。细则见 `.claude/rules/repo-structure.md` 与 `docs/agent-engineering-standards.md`。
- **零噪声棘轮**：`*-legacy.json` / `*-ratchet.json` 只减不增，存量下降同步收紧。
- **快捷键三层契约（Decision 3A）**：① 终端全屏 `window` 捕获 → ② 工作台外壳键位（显式透传 `Ctrl+B` 等）→ ③ `document` `ShortcutHost` → ④ `xterm`。
- **并行分支 `exclusivePaths`**：多 Worktree 协作严守各分支文件边界，公共注册表/迁移版本号/聚合入口由协调者按序合并。
- **原生 SDK 对齐**：Agent 行为以 Claude CLI 与锁定原生 SDK 为基准（见[统一原生执行与审批决策](docs/decisions/2026-12-06-unified-native-execution-and-approval.md)）；偏离原生行为的限制先说明差异并获确认。
- **隔离验收**：用隔离项目、临时数据根与独立 `userData` 测试；桌面在真实 Electron 验证、发行从实际安装件验证；汇报明确区分替身、真实 SDK、实际模型与系统包。

## 工作台右侧工具、动作与性能

- 右侧工具（Git、终端、浏览器等）由工作区统一管理收起（不销毁资源）、工作区内全屏与拖拽；关闭单标签独立处理。
- 面板子视图在 `frontend/src/app/panels/registry.ts` `manifest.views` 单源声明；跨端动作在 `shared/actions/*.ts` 纯元数据声明（≤120 行）并于 `index.ts` 聚合；跨面板意图走 Redux `workspace.panelIntent`；高频按钮 Command-First（注册 `shared/actions/*.ts` + `PanelActionMap` → `usePanelActionHandlers` → `run(...)`）。详见[面板开发](docs/panel-development.md)、[动作规范](docs/action-development.md)与[统一动作决策](docs/decisions/2026-12-03-unified-workbench-actions.md)。
- **性能优化**：先按实际负载建端到端基线（含长尾与流式交互），沿实际路径采样修复瓶颈，清旧代码与临时探针后同负载复测汇报。

## 归属、权限、交接与任务路由

- **进程与安全**：Electron main 管窗口/系统交互/原生网页；运行时管 SDK/授权/审批/持久化；SQLite 与不可变交付物各唯一写者；外部网页按项目隔离分区，人工接管暂停模型观察。工具执行前复核统一审批；付费模型、签名、推送与发布沿用用户授权。
- **桌面热切换**：验收后优先 `npm run desktop:update-local` 安全退出旧窗、释放锁并沿用 `ATELIER_DATA_DIR` / profile / 网关配置启动新版；**含未合入主线数据库迁移（schema 升版）的分支禁止直接刷入日常菜单版**，涉及数据升级先留可恢复副本。
- **主会话与子代理**：主会话负责取舍、跨模块契约、最终验收与 Git。委派子代理必须写明范围/交付物/证据并附带：「禁止执行任何 git 命令（不 commit、不建分支、不 add），git 由主会话按项目规则统一安排。」
- **记录沉淀与收尾**：阶段结束更新执行日志并记录简短过程 review；关键边界决策写 `docs/decisions/`，证据归 `docs/evidence/`，`prototype/` 仅作参考；变更源文件同步更新维护头。
- **Plane / Git / 共享终端细则**：全部开发进度同步至 Plane（`atelier` / `ATELIER`；只读咨询不建单），新分支固定四段 `<module>/<feature>/<type>/<slice>`，合并保留源分支，PR 标题 `<type>(<module>/<feature>): <简述>` 且正文含 `Plane: [atelier:<slug>]` 与 `Base:`；无状态命令走原生 `Bash`，共享终端仅用于长驻服务与人工可见交互。完整 7 步路由、查重、回写、收尾与终端守卫细则见 [任务路由、Plane 协作与共享终端操作细则](docs/task-routing-and-plane.md)。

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
