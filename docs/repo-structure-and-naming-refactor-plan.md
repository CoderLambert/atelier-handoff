# 仓库目录结构与命名重构方案（v2 审核定稿）

> **审核基线**：基于 `origin/feat/desktop-typed-rpc`（commit `40fd520`）实库代码、导入引用、文件行数、符号结构、测试夹具与门禁脚本逐项核对定稿。

## 一、审核结论与方案演进摘要

本方案面向 5 项核心架构目标定稿：**功能模块聚合且消除单文件逻辑堆叠、按逻辑类型拆分文件与目录、业务主流程集中于核心业务模块、业务模块剥离辅助函数与类型定义、建立目录完成态契约与新代码接入规则以根治平铺回潮**。

相较初始草稿，v2 定稿完成以下关键升级：

| 维度 | 核心改进内容 | 
| ----- | ----- | 
| 重构组织方式 | 引入「**Phase A 纯结构归位（Zero-Logic-Diff）** + **Phase B 大文件逻辑分层拆解**」双层串行节奏，兼顾 100% Git 重命名历史保留与业务代码纯净度。 | 
| 全仓命名统一 | 全阶段统一遵循「**目录表归属、文件名表逻辑类型、子目录内去冗余前缀**」，消除原 Stage 3 保留 `rpc-`、`files-`、`git-`、`ui-` 冗余前缀的不一致问题。 | 
| `frontend/src/app/` 彻底去平铺 | 在 Stage 2A（`sidebar/`、`browser/`）基础上补入 Stage 2B（`workspace/`、`session/`），使 `app/` 根下最终仅保留 6 个全局入口/状态文件。 | 
| 业务与非业务剥离 | 实库定位 5 处 400–900 行巨石/混杂文件（`telegram/adapter.mts`、`host/git/service.mts`、`channels/server-client.mts`、`channel-manager.mts` / `session-router.mts`、`browser/downloads.tsx`），明确拆解落点。 | 
| 隐蔽联动点全覆盖 | 补全所有 `tsc` 无法检查的字符串路径（`tests/telegram-bundle.test.ts`、`scripts/sidebar-smoke.mts`、`workspace-panels.test.ts`）以及 `check-architecture.mts`、`check-import-boundaries.mts`、`i18n-exceptions.json`、`.claude/rules/desktop.md`、10+ 测试夹具。 | 
| 根目录契约与机械门禁 | 明确每个重构完成目录的根目录白名单、子目录 4 层逻辑模板与 4 条新代码接入硬约束，并同步规划 `check-import-boundaries.mts` 自动化防平铺守卫。 | 

## 二、分支策略与双层重构原则

### 2.1 分支与基线约定

* **目标分支**：`refactor/repo-structure-and-naming`。

* **基线选择**（`origin/feat/desktop-typed-rpc` 当前落后 `origin/main` 36 个提交、领先 26 个提交）：

  * **方案 A（推荐）**：待 `feat/desktop-typed-rpc` rebase 并合入 `origin/main` 后，基于最新 `origin/main` 切出重构分支，彻底规避大规模 `git mv` 带来的合并冲突。

  * **方案 B（并行堆叠）**：若需立即推进，基于 `origin/feat/desktop-typed-rpc`（`40fd520`）切出分支，严格按 Stacked PR 管理，先合入 `feat/desktop-typed-rpc` 再合入本分支，严禁直接推送 `origin/main`。

### 2.2 双层推进与工程底线

1. **严格区分 Phase A 与 Phase B 提交**：

   * **Phase A（结构归位）**：只做 `git mv`、去冗余前缀、路径/import 与配置同步，**零业务逻辑改动**，保证 `git log --follow` 历史完整。

   * **Phase B（逻辑分层拆解）**：在 Phase A 门禁全绿并提交后独立开展，将超标大文件中的类型定义、纯辅助函数、编解码与协议适配剥离到独立文件，不改动外部行为契约。

2. **文件头维护原则**：按 `.claude/rules/file-maintenance.md`，Phase A 仅调整路径/import 且职责未变的文件无需无意义刷新 `@updated`；Phase B 新建或发生职责拆分的文件须写清 `@file`、`@implementation` 与 `@updated`，并一律以 `npm run check:headers -- --base <基线SHA>` 校验。

3. **单 Stage 独立闭环**：按 `Stage 1 → Stage 2A → Stage 2B → Stage 3 → Stage 4` 顺序推进，每个 Phase 完成后立即跑通完整门禁再提交。

## 三、分阶段改造详细清单

### Stage 1（P0）：`desktop/channels/` —— 收口 Telegram 专属实现并拆解巨石模块

当前共 17 个文件（根下 14 个 + `telegram/` 下 3 个）。

#### Phase A：目录迁移与去冗余前缀

| 当前路径 | 目标路径 | 归属说明 | 
| ----- | ----- | ----- | 
| `desktop/channels/telegram/telegram-adapter.mts` | `desktop/channels/telegram/adapter.mts` | 去掉目录内冗余 `telegram-` 前缀 | 
| `desktop/channels/telegram-delivery.mts` | `desktop/channels/telegram/delivery.mts` | Telegram 投递、长消息分片与附件发送 | 
| `desktop/channels/mobile-approvals.mts` | `desktop/channels/telegram/mobile-approvals.mts` | `TelegramMobileApprovals` 专属实现 | 
| `desktop/channels/menu-commands.mts` | `desktop/channels/telegram/menu-commands.mts` | Telegram `/menu` 菜单交互 | 
| `desktop/channels/schedule-commands.mts` | `desktop/channels/telegram/schedule-commands.mts` | Telegram 定时任务按钮交互 | 
| `desktop/channels/telegram/durable-polling.mts` | 保持不变 | Telegram 长轮询 | 
| `desktop/channels/telegram/format-html.mts` | 保持不变 | Telegram HTML 格式化 | 

**保留在 `desktop/channels/` 根下（10 个通用多渠道文件）**：`channel-manager.mts`、`channels-ipc.mts`、`config-store.mts`、`secret-store.mts`、`pairing-guard.mts`、`session-router.mts`、`remote-rebuild.mts`、`runtime-error.mts`、`server-client.mts`、`types.mts`。

**Phase A 必须同步的联动点**：

* **源码内部**：`desktop/main.mts`、`desktop/channels/channel-manager.mts`、`desktop/channels/session-router.mts` 以及迁入 `telegram/` 的 4 个文件（对 `shared/` 相对路径升深为 `../../../shared/...`，对根下模块改为 `../...`）。

* **测试文件（共 5 个）**：

  * `tests/telegram-bundle.test.ts`：**两处联动** —— L15 顶层 `import` 以及 **L84 esbuild 虚拟入口字符串** `"./desktop/channels/telegram/telegram-adapter.mts"`（`tsc` 不会报错，务必同步改）。

  * `tests/telegram-delivery.test.ts`、`tests/telegram-durable-polling.test.ts`、`tests/telegram-upgrade.test.ts`、`tests/schedule-script-executor.test.ts`。

#### Phase B：核心大文件逻辑分层拆解

| 目标文件（实测规模） | 现状问题 | 拆解方案（业务与非业务分离） | 
| ----- | ----- | ----- | 
| `telegram/adapter.mts`（899L，单方法 `startPolling` 344L） | 混杂 `TelegramClientOptions`、6 个 callback 编解码/错误格式化函数、轮询分发与消息发送 | `adapter.mts`（仅留生命周期与主流程编排）、`callback-codec.mts`（编解码与 `formatGrammyError` 等纯函数）、`polling-handlers.mts`（入站命令与按钮回调路由）、`types.mts`（配置与内部类型） | 
| `server-client.mts`（699L，17 个类型） | 17 个请求/响应 DTO 类型与 HTTP 客户端逻辑混写 | 剥离 DTO 与配置类型至 `server-client-types.mts`（或统一收口至 `types.mts`）；57 处 Telegram 专用接口暂保持逻辑不变，接入第二渠道时再拆 `telegram/server-client.mts` | 
| `channel-manager.mts`（414L，10 个类型）与 `session-router.mts`（398L，9 个类型） | 核心编排类顶部堆叠大量局部类型定义 | 将模块内共享/局部类型统一剥离至 `desktop/channels/types.mts`，编排类仅保留状态机与路由主逻辑 | 
| `telegram/menu-commands.mts`（510L） | 菜单业务路由与键盘按钮组装辅助函数混写 | 评估将纯键盘构造/分页格式化抽为 `menu-helpers.mts`，主文件保留命令业务处理 | 

### Stage 2（P1）：`frontend/src/app/` —— 全面子域化拆分与大组件剥离

当前 `frontend/src/app/` 共 65 个文件，其中根下平铺 49 个文件（另有 `panels/` 11 个、`quick-actions/` 5 个）。分为 **Stage 2A**（独立子域 + 清薄壳）、**Stage 2B**（收口剩余 `workspace/` 与 `session/`）与 **Phase B**（逻辑拆解）。

#### Stage 2A（Phase A）：拆分 `sidebar/`（15 文件）与 `browser/`（8 文件）

**1. `frontend/src/app/sidebar/`（共 15 个文件，去冗余 `sidebar-` 前缀）**

| 当前路径 | 目标路径 | 
| ----- | ----- | 
| `frontend/src/app/sidebar.tsx` | `frontend/src/app/sidebar/sidebar.tsx` | 
| `frontend/src/app/sidebar.css` | `frontend/src/app/sidebar/sidebar.css` | 
| `frontend/src/app/sidebar-collapsed-sessions.tsx` | `frontend/src/app/sidebar/collapsed-sessions.tsx` | 
| `frontend/src/app/sidebar-nav-section.tsx` | `frontend/src/app/sidebar/nav-section.tsx` | 
| `frontend/src/app/sidebar-pinned-group.tsx` | `frontend/src/app/sidebar/pinned-group.tsx` | 
| `frontend/src/app/sidebar-project-group.tsx` | `frontend/src/app/sidebar/project-group.tsx` | 
| `frontend/src/app/sidebar-search-bar.tsx` | `frontend/src/app/sidebar/search-bar.tsx` | 
| `frontend/src/app/sidebar-session-group-body.tsx` | `frontend/src/app/sidebar/session-group-body.tsx` | 
| `frontend/src/app/sidebar-session-list.tsx` | `frontend/src/app/sidebar/session-list.tsx` | 
| `frontend/src/app/sidebar-session-menu.tsx` | `frontend/src/app/sidebar/session-menu.tsx` | 
| `frontend/src/app/sidebar-session-row.tsx` | `frontend/src/app/sidebar/session-row.tsx` | 
| `frontend/src/app/sidebar-standalone-group.tsx` | `frontend/src/app/sidebar/standalone-group.tsx` | 
| `frontend/src/app/sidebar-status-group.tsx` | `frontend/src/app/sidebar/status-group.tsx` | 
| `frontend/src/app/sidebar-toolbar.tsx` | `frontend/src/app/sidebar/toolbar.tsx` | 
| `frontend/src/app/sidebar-view-menu.tsx` | `frontend/src/app/sidebar/view-menu.tsx` | 

**2. `frontend/src/app/browser/`（共 8 个文件，去冗余 `browser-` 前缀，保留 `desktop-` 语义区分）**

| 当前路径 | 目标路径 | 
| ----- | ----- | 
| `frontend/src/app/desktop-browser.tsx` | `frontend/src/app/browser/desktop-browser.tsx` | 
| `frontend/src/app/desktop-browser-status.ts` | `frontend/src/app/browser/desktop-browser-status.ts` | 
| `frontend/src/app/use-native-browser-slot.ts` | `frontend/src/app/browser/use-native-browser-slot.ts` | 
| `frontend/src/app/browser.css` | `frontend/src/app/browser/browser.css` | 
| `frontend/src/app/browser-downloads.tsx` | `frontend/src/app/browser/downloads.tsx` | 
| `frontend/src/app/browser-download-preview.tsx` | `frontend/src/app/browser/download-preview.tsx` | 
| `frontend/src/app/browser-preview.tsx` | `frontend/src/app/browser/preview.tsx` | 
| `frontend/src/app/browser-vimium-settings.tsx` | `frontend/src/app/browser/vimium-settings.tsx` | 

**3. 独立子提交：清理历史薄壳文件**

* `frontend/src/desktop-files.ts`（12 行，4 处前端调用方）→ 替换为 `@/desktop-rpc/files` 的 `resolveDesktopFilesBridge` 后删除（注意勿误改 `@shared/desktop-files` 类型导入）。

* `frontend/src/desktop-git.ts`（14 行，约 12 处调用方集中在 `frontend/src/features/git/`）→ 统一替换为 `@/desktop-rpc/git` 的 `resolveDesktopGitBridge` 后删除。

#### Stage 2B（Phase A）：收口 `workspace/`（13 文件）与 `session/`（6 文件）

完成 Stage 2B 后，`frontend/src/app/` 根下仅剩 7 个全局入口/状态文件（`store.ts`、`types.ts`、`events.ts`、`drafts.ts`、`navigation-registry.ts`、`navigation-registry.test.ts`、`projects.tsx`），彻底消除根下平铺。

**1. `frontend/src/app/workspace/`（共 13 个文件，去冗余 `workspace-` 前缀）**

| 当前路径 | 目标路径 | 
| ----- | ----- | 
| `frontend/src/app/workspace.tsx` | `frontend/src/app/workspace/workspace.tsx` | 
| `frontend/src/app/workspace.css` | `frontend/src/app/workspace/workspace.css` | 
| `frontend/src/app/workspace-shortcuts.css` | `frontend/src/app/workspace/shortcuts.css` | 
| `frontend/src/app/workspace-router.tsx` | `frontend/src/app/workspace/router.tsx` | 
| `frontend/src/app/workspace-state.ts` | `frontend/src/app/workspace/state.ts` | 
| `frontend/src/app/workspace-toolbar.tsx` | `frontend/src/app/workspace/toolbar.tsx` | 
| `frontend/src/app/workspace-panels.tsx` | `frontend/src/app/workspace/panels.tsx` | 
| `frontend/src/app/workspace-overlays.tsx` | `frontend/src/app/workspace/overlays.tsx` | 
| `frontend/src/app/workspace-notice.tsx` | `frontend/src/app/workspace/notice.tsx` | 
| `frontend/src/app/workspace-session-header.tsx` | `frontend/src/app/workspace/session-header.tsx` | 
| `frontend/src/app/workspace-session-switcher.tsx` | `frontend/src/app/workspace/session-switcher.tsx` | 
| `frontend/src/app/use-workspace-navigation.ts` | `frontend/src/app/workspace/use-navigation.ts` | 
| `frontend/src/app/use-workspace-shortcuts.ts` | `frontend/src/app/workspace/use-shortcuts.ts` | 

**2. `frontend/src/app/session/`（共 6 个文件，去冗余 `session-` 前缀）**

| 当前路径 | 目标路径 | 
| ----- | ----- | 
| `frontend/src/app/session-chat.tsx` | `frontend/src/app/session/chat.tsx` | 
| `frontend/src/app/new-session-chat.tsx` | `frontend/src/app/session/new-chat.tsx` | 
| `frontend/src/app/session-tree.ts` | `frontend/src/app/session/tree.ts` | 
| `frontend/src/app/session-switcher-model.ts` | `frontend/src/app/session/switcher-model.ts` | 
| `frontend/src/app/session-management-controller.tsx` | `frontend/src/app/session/management-controller.tsx` | 
| `frontend/src/app/use-session-management.ts` | `frontend/src/app/session/use-management.ts` | 

#### Stage 2A + 2B 必须同步的联动点（含非 `tsc` 覆盖高危路径）

| 文件路径 | 需同步内容 | 风险说明 | 
| ----- | ----- | ----- | 
| `scripts/check-import-boundaries.mts` | 更新 `FILE_LINE_LIMITS` 中的 `sidebar/sidebar.tsx`（400）、`browser/desktop-browser.tsx`（430）、`workspace/workspace.tsx`（780） | 漏改会导致行数上限保护失效 | 
| `scripts/check-architecture.mts`（L18） | 更新入口 `'frontend/src/app/workspace/workspace.tsx'`（`drafts.ts`、`store.ts` 仍在根下不变） | 漏改会导致架构脚本找不到前端入口 | 
| `scripts/sidebar-smoke.mts`（L19） | 字符串内 `import { Sidebar } from '@/app/sidebar';` → `'@/app/sidebar/sidebar'` | **高危**：虚拟模块字符串，`tsc` 不可见 | 
| `frontend/src/features/inspector/workspace-panels.test.ts` | L106 字符串 `import {workspaceRouter} from '@/app/workspace/router'`；L147 字符串 `@import "./app/sidebar/sidebar.css";`；以及 `session-chat` 的 esbuild mock 路径 | **高危**：测试内拼接字符串，`tsc` 不可见 | 
| `frontend/src/styles.css` | 同步 `browser.css` → `./app/browser/browser.css`、`workspace.css` → `./app/workspace/workspace.css` | 漏改会导致样式丢失或构建失败 | 
| `frontend/src/main.tsx` | 同步 `workspace-router` → `@/app/workspace/router` | 应用主入口 | 
| `.claude/rules/desktop.md`（L8） | `"frontend/src/app/desktop*"` → `"frontend/src/app/browser/**/*"` | 保持规则自动命中原生浏览器模块 | 
| 测试文件（共 7 个） | `tests/session-switcher.test.ts`、`frontend/src/features/inspector/desktop-browser-status.test.ts`、`workspace-state.test.ts`、`frontend/src/features/chat/session-tree.test.ts`、`standalone-session.test.ts`、`message-actions.test.ts`、`frontend/src/features/session-deletion/session-deletion.test.ts` | 若有测试顺手迁入新子目录，须同步追加到 `package.json` 的 `test:frontend` glob | 

#### Stage 2 Phase B：前端大组件逻辑分层拆解

| 目标文件（实测规模） | 拆解方案（业务组件与辅助/类型剥离） | 
| ----- | ----- | 
| `browser/downloads.tsx`（548L，7 个类型 / 10 个函数） | 抽离 `downloads-helpers.ts`（`downloadBytes`、`downloadName`、`downloadProgress`、`focusPreviewBack` 等纯函数）与 `browser/types.ts`（`DownloadAction`、`DownloadNotice` 等），组件仅保留渲染与用户交互 | 
| `sidebar/session-list.tsx`（533L，4 个类型） | 将 `SidebarSessionListProps` 及分组推导类型迁入 `sidebar/types.ts`，分组过滤/排序纯函数抽离至 `sidebar/session-list-helpers.ts` | 
| `session/tree.ts`（375L，6 个类型 / 15 个函数） | 剥离节点与树结构类型至 `session/types.ts`，保留纯树构建与查询逻辑 | 
| `workspace/workspace.tsx`（769L） | 评估将顶部组合层中的状态派生/布局映射辅助逻辑收口至 `workspace/state.ts`，压低主壳行数 | 

### Stage 3（P2）：`desktop/host/` —— 职责分组、命名去冗余与 `git` 服务拆解

当前共 25 个文件。`scripts/check-import-boundaries.mts` 的 `inDirectory(file, 'desktop/host')` 与 `CYCLE_SCOPES` 天然递归支持子目录，无需改边界规则。

#### Phase A：目录分组与统一去冗余前缀命名（共 25 → 24 个文件，消除 1 个 10 行薄壳）

| 目标子目录 | 迁入文件与统一重命名 | 文件数 | 
| ----- | ----- | ----- | 
| `desktop/host/rpc/` | `rpc.mts` → `registry.mts`、`rpc-core.mts` → `core.mts`、`trusted-ipc-guard.mts` → `trusted-guard.mts`；删除仅 10 行的复导出薄壳 `trusted-ipc.mts`（调用方直接引用 `rpc/trusted-guard.mts`） | 3 | 
| `desktop/host/preferences/` | `ui-language.mts` → `language.mts`、`ui-language-ipc.mts` → `language-ipc.mts`、`ui-theme.mts` → `theme.mts`、`ui-theme-ipc.mts` → `theme-ipc.mts`、`ui-notifications.mts` → `notifications.mts`、`ui-notifications-ipc.mts` → `notifications-ipc.mts` | 6 | 
| `desktop/host/files/` | `file-actions-service.mts` → `service.mts`、`files.mts` → `ipc.mts` | 2 | 
| `desktop/host/git/` | `git-service.mts` → `service.mts`、`git-ipc.mts` → `ipc.mts` | 2 | 
| `desktop/host/clipboard/` | `clipboard-ipc.mts` → `ipc.mts`（确保 `desktop/host/` 根下不混入业务 IPC） | 1 | 
| `desktop/host/lifecycle/` | `window.mts`、`runtime.mts`、`tray.mts`、`tray-policy.mts`、`managed-shunt.mts`、`local-update.mts`、`migration.mts`、`system-notifications.mts`（OS 通知投递，归入宿主系统能力而非偏好存储） | 8 | 
| `desktop/host/`（基础设施根下） | 仅保留跨子域底座：`i18n.mts`、`credential-store.mts` | 2 | 

**Phase A 必须同步的联动点**：

* **硬编码配置**：`scripts/i18n-exceptions.json`（L3）`"file": "desktop/host/window.mts"` → `"desktop/host/lifecycle/window.mts"`。

* **源码内部**：`desktop/main.mts`（全部 host 模块导入路径），以及所有迁入子目录的 host 文件（对 `shared/` 升深为 `../../../shared/...`，对根下 `i18n.mts` / `credential-store.mts` 改为 `../...`）。

* **测试与夹具（共 9 个实际依赖文件）**：

  * `tests/fixtures/workbench-shortcuts-app.ts`（**高危易漏**，导入 11 个 `desktop/host/` 模块）

  * `tests/builtin-rtk-packaging.test.ts`（`lifecycle/runtime.mjs`）

  * `tests/desktop-local-update.test.ts`（`lifecycle/local-update.mjs`）

  * `tests/desktop-rpc.test.ts`（`rpc/core.mjs`）

  * `tests/desktop-tray.test.ts`（`lifecycle/tray-policy.mjs`、`preferences/notifications.mjs`）

  * `tests/desktop-ui-language.test.ts`（`preferences/language.mjs`）

  * `tests/git-ipc.test.ts`（`git/service.mjs`）

  * `tests/ui-notifications.test.ts`（`preferences/notifications.mjs`）

  * `tests/ui-theme.test.ts`（`preferences/theme.mjs`）

  * *注*：`tests/architecture-boundaries.test.ts` 中的 `desktop/host/runtime.mts` 等为临时目录内的合成夹具，无需修改。

* **规则文档**：`.claude/rules/desktop.md`（L22）将 `desktop/host/trusted-ipc.mts` 更新为 `desktop/host/rpc/trusted-guard.mts`，并移除已清理的 `bindTrustedPreferenceIpc` 旧引用。

#### Phase B：`desktop/host/git/` 809 行巨石模块拆解

将 `desktop/host/git/service.mts`（809 行、29 个函数）按逻辑类型拆解，`git/ipc.mts` 按需直接组合调用（可保留轻量聚合导出或直接按子模块引入）：

| 目标文件 | 逻辑类型 | 承载职责与核心函数 | 
| ----- | ----- | ----- | 
| `desktop/host/git/types.mts` | 类型与常量 | `GitExecResult`、`GIT_OID_RE` 等内部类型与正则常量 | 
| `desktop/host/git/exec.mts` | 底层执行与纯辅助 | `execGit`、`formatMergeTreeConflicts`、`findBranchWorktree`、`configuredRemotes`、`usesStandardTracking` | 
| `desktop/host/git/status.mts` | 只读查询业务 | `getGitRepoStatus`、`getGitCommitStats` | 
| `desktop/host/git/branch.mts` | 分支与远程业务 | `gitFetch`、`gitPull`、`gitPush`、`gitCreateBranch`、`gitCheckoutBranch`、`gitRenameBranch`、`gitDeleteBranch`、`gitDeleteRemoteBranch` | 
| `desktop/host/git/merge.mts` | 合并与冲突业务 | `gitMergeCurrentIntoTarget`（原 232 行核心合并引擎）、`gitMergeBranch`、`gitContinueOp`、`gitAbortOp` | 
| `desktop/host/git/commit-stash.mts` | 提交与贮藏业务 | `gitReset`、`gitRevert`、`gitCherryPick`、`gitCommit`、`gitAmendCommit`、`gitStashList/Push/Pop/Apply/Drop` | 
| `desktop/host/git/ipc.mts` | 协议适配层 | 仅做 IPC 通道绑定与参数校验，调用上述业务模块 | 

### Stage 4（P3，按需推进）：固化规范、升级机械门禁与 `shared/` & `server/` 渐进收口

1. **落地规范文档**：新建 `.claude/rules/repo-structure.md`（正文直接使用本文第四节标准契约）。

2. **升级静态门禁**：在 `scripts/check-import-boundaries.mts` 中落地第四节 4.4 的根目录白名单守卫与新核心文件行数上限。

3. **`shared/`（54 文件）与 `server/`（72 文件）渐进收口候选清单**（后续业务触及时按需迁移，不做一次性全仓爆改）：

| 目录 | 同前缀集群 | 文件数 | 建议目标子目录 | 迁移时需额外关注的联动点 | 
| ----- | ----- | ----- | ----- | ----- | 
| `shared/` | `desktop-*.ts`（含 `desktop-ui-*` 3 个） | 12 | `shared/desktop/` | 同步更新 `.claude/rules/desktop.md` 的 `"shared/desktop*"` glob | 
| `shared/` | `run-*.ts` | 3 | `shared/run/` | `run-acceptance.ts`、`run-scope.ts`、`run-tool-policy.ts` | 
| `server/` | `session-fork-*.ts`（及 `session-*.ts`） | 4（共 7） | `server/session-fork/` 或归入 `server/modules/` | 涉及 worker 加载，须核对 `new URL(..., import.meta.url)` | 
| `server/` | `attachment-document-*.ts` | 3 | `server/attachment-document/` | 涉及 worker 路径加载，须核对相对路径 | 
| `server/` | `skill-package-*.ts`（及 `skill-*.ts`） | 3（共 5） | `server/skill-package/` | 同步更新 `scripts/check-import-boundaries.mts` 的 `FILE_LINE_LIMITS['server/skill-package-execution.ts']` | 
| `server/` | `desktop-*.ts` | 3 | `server/desktop/` | 同步更新 `.claude/rules/desktop.md` 的 `"server/desktop*"` glob | 
| `server/` | `tool-*.ts` | 3 | `server/tool-output/`（评估） | `tool-evidence.ts`、`tool-output-context.ts`、`tool-output-search.ts` | 

## 四、目录完成态定义与新代码接入规范（`.claude/rules/repo-structure.md` 标准稿）

### 4.1 各完成态目录定位与根目录白名单

| 目录 | 目录定位 | 根目录白名单（仅允许保留） | 严禁放入根目录的内容 | 
| ----- | ----- | ----- | ----- | 
| `desktop/channels/` | 多渠道编排与接入层 | 跨渠道通用核心（`channel-manager`、`channels-ipc`、`session-router`、`pairing-guard`、`config-store`、`secret-store`、`server-client`、`server-client-types`、`remote-rebuild`、`runtime-error`、`types`） | 任何单一渠道（Telegram / Slack / 飞书等）的适配器、命令、投递、格式化、审批或专属类型 | 
| `desktop/host/` | Electron 主进程宿主能力层 | 跨子域共享基础设施（`i18n.mts`、`credential-store.mts`） | 任何具体业务域的 `ipc.mts`、`service.mts`、窗口/托盘/偏好逻辑 | 
| `frontend/src/app/` | 应用顶层外壳与全局状态 | 全局 Store、事件、草稿、导航注册与项目壳（`store.ts`、`types.ts`、`events.ts`、`drafts.ts`、`navigation-registry.ts`、`projects.tsx`，根下源文件 ≤ 8 个） | 任何具体 UI 区域组件、区域级样式表、区域级 Hook 或模型 | 

### 4.2 标准子目录内的 4 层逻辑拆分模板

所有功能子目录内部按**逻辑类型**分离文件，确保核心业务逻辑文件简洁清晰：

| 逻辑分层 | 推荐命名 | 职责边界 | 禁止混入的内容 | 
| ----- | ----- | ----- | ----- | 
| 业务主模块 | `service.mts`、`adapter.mts`、`<domain>.tsx`、具体业务动词文件（如 `branch.mts`、`merge.mts`） | 主流程编排、业务规则、状态流转；单文件上限建议 **350–400 行** | 大段类型/DTO 定义、通用格式化/编解码辅助函数、底层进程/DOM 样板 | 
| 类型与常量模块 | `types.ts`、`types.mts` | 接口、Props、DTO、状态枚举、正则与常量 | 可执行业务逻辑、副作用函数 | 
| 辅助与纯逻辑模块 | `helpers.ts(mts)`、`format.ts(mts)`、`codec.ts(mts)`、`*-policy.mts`、`exec.mts` | 无状态纯函数（数据转换、格式化、编解码、校验、纯策略判定、底层执行封装） | 业务流程编排、跨进程/全局状态修改 | 
| 协议与边界适配模块 | `ipc.mts`、`use-*.ts`、`router.tsx` | IPC 通道绑定与参数校验、React Hook 桥接、路由装配 | 复杂核心业务算法与数据加工 | 

### 4.3 新代码接入 4 条硬性决策规则

1. **先找归属域，再建文件**：新增代码优先落入已有功能子目录，文件名直接表达逻辑类型，禁止重复父目录名作为前缀（入口主组件/样式表如 `sidebar.tsx`、`browser.css`、`workspace.tsx` 除外）。

2. **建桶触发阈值**：新业务域只要达到 **2 个不同逻辑类型文件（如 `service` + `ipc`）** 或同前缀达到 **3 个文件**，立即新建子目录，禁止先平铺在根目录“以后再拆”。

3. **业务文件纯净度红线**：在业务主模块中新增局部 `interface` / `type` 超过 **3 个**，或纯辅助函数超过 **2 个**（或辅助代码累计超过 **40 行**）时，必须抽离到同目录 `types.*` 或 `helpers.*`。

4. **移动文件前必做全仓联动排查**：任何移动/重命名必须先检索 `scripts/check-import-boundaries.mts`、`scripts/check-architecture.mts`、`scripts/i18n-exceptions.json`、`.claude/rules/*.md`、`package.json`（`test:frontend`）、`frontend/src/styles.css` 以及 `scripts/*smoke*.mts` 与 `tests/` 中的字符串路径。

### 4.4 配套自动化防平铺门禁（建议写入 `scripts/check-import-boundaries.mts`）

* **根目录白名单守卫**：对 `desktop/channels/`、`desktop/host/`、`frontend/src/app/` 根目录新增未列入白名单的顶层文件直接报错，从 CI/本地 `npm run check` 层面根治平铺回潮。

* **扩展 `FILE_LINE_LIMITS`**：在 Phase B 完成后，将 `desktop/channels/telegram/adapter.mts`（400）、`desktop/host/git/merge.mts`（350）、`frontend/src/app/browser/downloads.tsx`（380）、`frontend/src/app/sidebar/session-list.tsx`（400）纳入行数上限看护。

## 五、新会话执行与门禁核对清单

每完成一个 Phase（提交前或刚提交后），按顺序完整执行以下检查（本地沙箱需先确保 Node 24 在 `PATH` 中）：

1. **检查文件头（避免假通过）**：

   * 暂存后运行：`npm run check:headers`

   * 或按基线全量校验：`npm run check:headers -- --base <阶段前提交SHA>`

2. **检查格式**：

   * `npm run format:check`

3. **运行全量静态架构与类型门禁**：

   * `npm run check`（覆盖 `check:architecture`、`check:query`、`check:i18n`、`check:ui` 9 项守卫与自测、4 套 `tsc`）

4. **运行自动化测试**：

   * 先跑受影响单测，阶段收尾跑全量：`npm test`（含 `tests/*.test.ts` 与 `npm run test:frontend`）

5. **运行桌面端打包构建**：

   * `npm run desktop:build`（校验 `check:desktop` + esbuild `main.mjs`/`preload.cjs` + Vite 渲染层构建）

6. **字符串路径专项复核（`tsc` 盲区排查）**：

   * Stage 1 复核 `tests/telegram-bundle.test.ts` L84 字符串路径。

   * Stage 2 复核 `scripts/sidebar-smoke.mts` L19 与 `frontend/src/features/inspector/workspace-panels.test.ts` L106 / L147 字符串路径。

   * 每个 Phase 收尾全局 grep 旧文件名，确认全仓零残留无效引用。