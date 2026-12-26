# Atelier 架构边界审计与并行 Wave 拆分方案

- **审计基线**：`origin/feat/terminal-hardening` @ `5b08b39c084aa13e0c03ed8537933994dac307b4`
- **审计日期**：`2026-12-26`
- **审计规则**：`module-boundary-architecture`（归属分层 / 目录优先于前缀 / 同级纯度 / SRP 行数红线 / Barrel 与边界）
- **规划规范**：`parallel-branch-orchestration`（前置契约串行 / 同 Wave `exclusivePaths` 严格互斥零交集）

---

## 1. Audit Summary (Base: `origin/feat/terminal-hardening` @ `5b08b39c084aa13e0c03ed8537933994dac307b4`)

### 1.1 基线快照概览

- **相对 `origin/main` 改动规模**：`441 files changed, +94,056 / -68,055`（主要集中于 `frontend/src` 157、`examples/plugins` 68、`server/modules` 64、`shared/i18n` 23、`server/runtime` 20、`server/http` 9、`shared/plugins` 7）。
- **全仓超限热点统计**：
  - `.ts/.tsx/.css` 超过 `300` 行共 **733** 个。
  - `>=600L` 源码热点：后端领域 `18` 个、组合根与跨端契约 `7` 个、前端宿主与业务域 `24` 个、官方插件源码 `51` 个。
  - 样式表 `>500L` 共 **26** 个（插件 13 + 宿主 13）。
  - 测试文件 `>=1,000L` 共 **27** 个（另 `tests/` 根目录平铺 302 文件，且 `examples/plugins/code-explorer-ide/src/client/*.test.ts` 共 6 个孤立单测未纳入 `npm test`）。
  - 真实 `export *` 违规共 **42** 处（`server/modules` 20、`shared/` 9、`frontend/src` 13；`tests/architecture-boundaries.test.ts` 中 8 处为字符串测试夹具，非违规）。

### 1.2 交叉去重后的 Top 违规热点（按 P0 / P1 排序）

#### P0 — 分层归属越界（Rule 1）

1. **`shared/plugins/worker-sdk/host-bridge.ts`（186L）**：虽未显式导入 `node:*`，但直接调用 `process.env`/`process.send`/`process.on('disconnect')`/`Timer.unref()`，属 Node Worker 运行时实现误入 `shared/`。
2. **`server/runtime/` 塞入重业务与底层适配器**：`ripgrep-search.ts`（506L，且逆向引入 `#server/modules/plugins` 类型）、`plugin-terminal-manager.ts`（434L）、`plugin-data-adapter.ts`（321L）、`plugin-host/**`（9 文件 / 1,476L，含 `fs-*` ×5 前缀蔓延）。
3. **`frontend/src/app/` 滞留重业务壳与运行时**：`app/plugins/workbench/workbench-shell.tsx`（1329L）、`app/plugins/host-sdk/trusted-loader.ts`（1053L）、`app/plugins/host-sdk/workbench-bridge.ts`（712L）、`app/browser/**`（15 文件，含 `downloads.tsx` 509L）。
4. **传输层与领域层错位**：`server/modules/terminal/transport.ts`（186L）属 WS/HTTP 升级路由却放在领域层；`server/http/git/changes.ts`（`chokidar` 双目录监听）、`server/http/plugins/ws-session.ts`（背压/Credit 状态机）、`server/http/sessions/command-routes.ts`（`/compact` 分支查找与事务状态机）将领域逻辑写入 HTTP 层。

#### P0 — 单文件 SRP 巨型膨胀（Rule 4）

- **跨端契约（`shared/`）**：`shared/plugins/host-sdk-contract.ts`（844L + L844 `export *`）、`shared/desktop/browser.ts`（650L）、`shared/extensions/extensions.ts`（624L）。
- **后端领域（`server/modules/`）**：`gateway/service.ts`（984L）、`runs/mcp-tools/terminal-tools.ts`（888L）、`terminal/quick-commands.ts`（820L）、`terminal/manager.ts`（805L）、`branch-orchestration/{verification-runs 756L, cloud-watcher 741L, scheduler 692L, parent-sync 605L}`、`runs/create-run.ts`（753L）、`cloud-sessions/launcher.ts`（746L）、`lsp/formatter.ts`（715L）、`voice/synthesize.ts`（713L）、`git/commit-plan/{snapshot 693L, execution 606L}`、`editor-extensions/service.ts`（665L）、`schedules/service.ts`（609L）、`lsp/manager/process-lifecycle.ts`（606L）。
- **前端宿主与业务域（`frontend/src/{app,features}/`）**：`app/plugins/workbench/workbench-shell.tsx`（1329L）、`features/inspector/settings/plugins/external-plugin-manager.tsx`（1297L）、`features/chat/genui/{registry 1106L, genui.stories 1014L, render-ui-card 657L}`、`app/plugins/host-sdk/{trusted-loader 1053L, workbench-bridge 712L}`、`app/workspace/workspace.tsx`（879L）、`features/terminal/{terminal-client 863L, terminal-ui-state 777L, index 726L, quick-commands-dialog 687L, quick-commands-menu 684L, use-terminal-workspace 602L}`、`features/inspector/settings/plugins/plugin-settings-panel.tsx`（795L）、`features/branch-orchestration/branch-wave/use-branch-wave-actions.ts`（767L）、`features/chat/composer/composer.tsx`（728L）、`features/voice-tts/tts-player.ts`（707L）、`app/panels/use-workspace-panel.ts`（688L）、`features/git/{history/branch-sidebar 665L, board 647L}`、`features/schedules/index.tsx`（661L）、`features/chat/model-picker/model-picker.tsx`（645L）、`features/shortcuts/shortcut-settings.tsx`（614L）。
- **官方插件（`examples/plugins/`）**：
  - `api-studio`：`exporters.ts`（2450L）、`Modals.tsx`（1948L）、`RequestEditor.tsx`（1839L）、`importers.ts`（1834L）、`sqlite-store.ts`（1668L）、`DesignView.tsx`（1557L）、`http-executor.ts`（1496L）、`Sidebar.tsx`（1414L）、`ResponseViewer.tsx`（1193L）、`DocView.tsx`（1169L）、`WebSocketModal.tsx`（1155L）、`TryItDrawer.tsx`（1124L）、`graphql.ts`（1061L）、`sse-client.ts`（1031L）。
  - `code-explorer-ide`：`FileTreeSidebar.tsx`（2403L）、`CodeViewerSurface.tsx`（1991L）、`index.tsx`（1455L）、`editor-groups-store.ts`（1357L）、`ExtensionsSidebar.tsx`（1175L）、`WorkspaceSearchSurface.tsx`（894L）、`TimelinePanel.tsx`（788L）、`EditorTabBar.tsx`（775L）、`editor-tabs-store.ts`（766L）。
- **样式表（`>500L`）**：`code-explorer-ide/src/client/styles.css`（5240L）、`api-studio/src/client/styles/*.css`（8 个 635–1532L）、`frontend/src/features/git/styles/history-and-overlays.css`（909L）、`app/sidebar/sidebar.css`（858L）、`styles/atelier.css`（846L）、`components/preview/file.css`（842L）、`app/plugins/workbench/workbench-shell.css`（815L）、`frontend/src/styles.css`（751L）。
- **测试（`>=1,000L` & 目录平铺）**：`tests/` 根目录 302 文件平铺；Top 巨型测试为 `tests/api-studio-ssrf-and-security.test.ts`（5426L）、`frontend/src/components/code/monaco-extensions.test.ts`（3235L）、`frontend/src/app/plugins/plugins.test.ts`（2820L）、`tests/gateway-search.test.ts`（2323L）、`tests/terminal-agent-input.test.ts`（1767L）、`tests/app.test.ts`（1736L）。

#### P0 — Barrel 边界破洞、深引与 DTO/UI 重复（Rules 2, 3, 5）

- **42 处 `export *` 与巨型 Barrel**：`shared/types.ts`（10 条）、`shared/plugins/index.ts`（11 条）、`frontend/src/app/plugins/index.ts`（15 条）、`server/modules/gateway/index.ts`（跨模块通配透传整个 `providers/index.js`）；5 个前端 Feature（`terminal`/`schedules`/`chat`/`tickets`/`agents`）将 450–726L 组件实现直接混写在 `index.tsx`。
- **高危深引**：
  - `server/infra/agent/agent.ts` 24 处深引 `server/modules/runs/*` 与 `providers/resolver`；
  - `server/{app,store,data-migration}.ts` 8 处深引 `server/modules/*`；
  - `examples/plugins/code-explorer-ide/src/client/VimCheatsheetModal.tsx` 跨 5 级相对路径深引 `../../../../../shared/editor-extensions/vim-cheatsheet`；
  - 前端 `features -> app` 反向深引：`branch-orchestration` 深引 `app/browser/*` 7 处、`{git,schedules,side-chat,terminal}` 深引 `app/quick-actions/panel-action-runtime.ts` 5 处。
- **跨层 DTO / 常量 / UI 重复**：
  - `PluginDisposable` 在 `frontend/src/app/plugins/lifecycle.ts` 与 `shared/plugins/host-sdk-contract.ts` 重复且形态冲突；
  - `server/http/settings/gateway.ts` 局部重定义 8 个 Gateway/Voice 请求 Zod Schema；
  - `runs/mcp-tools/terminal-tools.ts` 与 `terminal/agent/input-driver.ts` 重复定义终端输入限额常量；
  - `git-release-pilot`/`notify-hub`/`task-runner`/`agent-guard`/`project-memory` 缺 `src/shared/types.ts` 导致 client/worker 双向重复定义 DTO；
  - `SegmentedRadioGroup` 在 `app/browser/` 与 `features/terminal/quick-commands-dialog.tsx` 重复实现；`JsonTreeViewer`（630L）在 `api-studio` 手写未沉淀至宿主 `sdk.ui.components`。

#### P1 — 高扇出目录平铺与前缀蔓延（Rules 2, 3）

- **后端**：`branch-orchestration/`（23 非 index，`cloud-*` 5）、`runs/`（20，`run-*` 5、`mcp-tools/` 14）、`lsp/`（18）、`git/`（17，`git-*` 7、`commit-*` 6）、`sessions/`（16，`fork-*` 4）、`editor-extensions/`（15）、`providers/`（15，`openai-*` 3）、`schedules/`（13，`script-*` 3）、`plugins/external/`（13，`worker-*` 4 游离于 `worker-host/` 外）、`search/`（11，`hosted-*` 4 + `helpers.ts` 444L 垃圾桶）。
- **契约**：`shared/desktop/`（14 无 `index.ts`，`ui-*` 3）、`shared/desktop-rpc/`（12，`ui-*` 3）、`shared/plugins/`（13）、`shared/editor-extensions/`（10，`catalog-*` 4）、`shared/ui-catalog/`（9，`validate-*` 4）。
- **前端**：`features/git/`（根 21 + `history/` 21）、`features/inspector/`（根 20 + `settings/` 15 + `voice/tts/` 12）、`app/workspace/`（19）、`app/browser/`（15）、`features/branch-orchestration/branch-wave/`（15）、`app/sidebar/`（14）、`features/chat/`（13）、`app/plugins/host-sdk/`（13）、`features/extensions/`（12）、`features/schedules/`（12）、`app/panels/`（12）、`features/terminal/`（11）。
- **插件**：`code-explorer-ide/src/client/`（41）、`api-studio/src/client/components/`（26）、`api-studio/src/shared/`（23）、`api-studio/src/worker/`（12）。

### 1.3 关键跨界暗礁（Task 0 必须先解除）

1. **后端循环依赖拓扑**：`server/modules/terminal -> runs -> plugins` 已存在单向链路，因此 `plugin-terminal-manager.ts` **严禁**迁入 `server/modules/plugins/`，必须落位 `server/modules/terminal/plugin-host/`；`server/infra/search/` 迁出 `ripgrep-search.ts` 必须剥离 `#server/modules/plugins` 类型导入。
2. **测试单层 Glob 陷阱**：`package.json` `"test"` 硬编码 `tests/*.test.ts`（单层），拆子目录前必须改为递归发现脚本 `scripts/run-backend-tests.mts`。
3. **CSS 校验硬编码与双向棘轮**：
   - `scripts/checks/ui.mts` 将滚动条与 `:root` 主题色板豁免硬编码在 `file === 'styles.css'`，拆 `styles.css` 前必须扩展为白名单集合 `TOKEN_AND_SCROLLBAR_FILES`；
   - `scripts/checks/ui-legacy.json` 对 `focusOutlineNone` 实施**双向棘轮**（增减均报错），拆 `sidebar.css`/`file.css`/`composer.css` 时必须同步迁移或清零。
4. **`import-boundaries.mts` 内部路径规则**：
   - `shared/plugins/**` 禁止 `../..` 深层相对路径，拆出 `shared/plugins/host-sdk/` 前须放行 `#shared/*` 路径别名；
   - `FILE_LINE_LIMITS['shared/types.ts']` 锁死 `<= 300` 行；
   - `DECLARATIVE_LINE_LIMIT_EXEMPTIONS` 目前整目录豁免了 `/^shared\/plugins\//`，需收窄以恢复对逻辑/协议文件的行数守护。
5. **Vite 分包硬红线（`frontend/vite.config.ts`）**：`INEFFECTIVE_DYNAMIC_IMPORT` 直接抛错退出，拆分前端 Feature `index.tsx` 时**严禁**在 Barrel 顶层导入重页面 `.css` 或拉入懒加载组件依赖。
6. **CSS 静态守卫测试直读单文件**：多处单测使用 `fs.readFileSync` 直读 `styles.css` / `workbench-shell.css` 且不展开 `@import`，需在 Task 0 统一接入递归 `@import` 展开工具 `readResolvedCss`。

---

## 2. Wave Plan: Atelier Architecture Boundary & SRP Refactoring

- **Parent Branch**: `feat/terminal-hardening`（执行前须确保本地与 `origin/feat/terminal-hardening` SHA `5b08b39c084aa13e0c03ed8537933994dac307b4` 一致且工作区干净，先处理本地 `package-lock.json` 脏状态）
- **Prerequisite (Task 0)**: **`T0` (`refactor/w0-shared-contracts-and-guards`)** — 串行前置任务，先行合入 `feat/terminal-hardening` 后，再并行启动 Wave 1（T1–T4）。

### 2.1 Wave 0（串行前置）& Wave 1（4 路并行：全仓 P0 最高危热点）

| Task                                                                              | Branch                                        | Executor         | Exclusive Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Shared Append Paths                                                                                                                                                                                                                                                                                                                                                                 | Depends On | Verification Commands                                                                                                                                                                                                                                                                                                                                               |
| :-------------------------------------------------------------------------------- | :-------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **T0**: Shared Contracts, Primitives & Guardrail Unblock                          | `refactor/w0-shared-contracts-and-guards`     | `local-worktree` | `shared/**`, `server/infra/plugins/worker-host-bridge.ts`, `tsconfig.json`, `examples/plugins/tsconfig.json`, `frontend/src/components/ui/segmented-radio-group.tsx`, `frontend/src/panel-sdk/panel-action-runtime.ts`, `scripts/run-backend-tests.mts`, `scripts/checks/ui.mts`, `scripts/checks/import-boundaries.mts`, `scripts/checks/architecture.mts`, `package.json`, `frontend/src/test-utils/read-resolved-css.ts`                                                                                                                                                                                                                                                                                                                                                                                                     | `examples/plugins/*/dist/**`, `examples/plugins/*/worker/index.mjs`, `frontend/src/app/browser/segmented-radio-group.tsx`, `frontend/src/app/quick-actions/panel-action-runtime.ts`, `frontend/src/app/plugins/workbench/workbench-slot-composition.test.ts`, `frontend/src/features/extensions/catalog-controls.test.ts`, `tests/editor-extensions-installer-and-tailwind.test.ts` | -          | `npm run build:plugins && npm run check && npm run check:deps && npm run check:headers -- --base origin/feat/terminal-hardening && npm test`                                                                                                                                                                                                                        |
| **T1**: Backend Gateway, Branch Orchestration, Cloud & Voice P0                   | `refactor/w1-backend-gateway-branch-cloud`    | `local-worktree` | `server/modules/gateway/**`, `server/modules/branch-orchestration/**`, `server/modules/cloud-sessions/**`, `server/modules/voice/**`, `server/http/settings/gateway.ts`, `tests/branch-orchestration-*.test.ts`, `tests/cloud-session-launcher.test.ts`, `tests/voice-tts.test.ts`, `tests/gateway-search.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `scripts/checks/import-boundaries.mts`, `server/runtime/gateway-runtime.ts`, `server/runtime/branch-orchestration-runtime.ts`                                                                                                                                                                                                                                                       | `T0`       | `npm run check && npm run check:deps && npm run check:headers -- --base origin/feat/terminal-hardening && node --import tsx --test tests/branch-orchestration-*.test.ts tests/cloud-session-launcher.test.ts tests/voice-tts.test.ts tests/gateway-search.test.ts`                                                                                                  |
| **T2**: Backend Runtime Slimming, Terminal, Runs-Terminal-MCP & LSP P0            | `refactor/w1-backend-terminal-runtime-lsp`    | `local-worktree` | `server/runtime/ripgrep-search.ts`, `server/runtime/plugin-terminal-manager.ts`, `server/runtime/plugin-data-adapter.ts`, `server/runtime/plugin-host/**`, `server/runtime/plugin-host-services.ts`, `server/infra/search/**`, `server/modules/plugins/host-services/**`, `server/modules/git/plugin-host/**`, `server/modules/terminal/**`, `server/http/terminal/**`, `server/modules/runs/mcp-tools/terminal-tools.ts`, `server/modules/runs/mcp-tools/terminal/**`, `server/modules/lsp/**`, `server/http/lsp/path-entries.ts`, `tests/ripgrep-search.test.ts`, `tests/multiline-search.test.ts`, `tests/ide-quickfix-deps-perf.test.ts`, `tests/terminal-*.test.ts`, `tests/lsp-*.test.ts`, `tests/workbench-plugins-data-store.test.ts`, `tests/workbench-plugins-m3.test.ts`, `tests/workbench-plugins-security.test.ts` | `server/app.ts`, `server/modules/git/index.ts`, `server/modules/runs/mcp-tools/index.ts`, `scripts/checks/import-boundaries.mts`                                                                                                                                                                                                                                                    | `T0`       | `npm run check && npm run check:deps && npm run check:headers -- --base origin/feat/terminal-hardening && node --import tsx --test tests/ripgrep-search.test.ts tests/multiline-search.test.ts tests/terminal-*.test.ts tests/lsp-*.test.ts tests/workbench-plugins-data-store.test.ts tests/workbench-plugins-m3.test.ts tests/workbench-plugins-security.test.ts` |
| **T3**: Frontend Plugins Shell, Terminal, Plugin Settings & GenUI P0              | `refactor/w1-frontend-plugins-terminal-genui` | `local-worktree` | `frontend/src/app/plugins/**`, `frontend/src/features/terminal/**`, `frontend/src/features/inspector/settings/plugins/**`, `frontend/src/features/chat/genui/**`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `scripts/checks/import-boundaries.mts`, `scripts/checks/architecture.mts`, `frontend/src/app/panels/external-plugin-panel.tsx`, `frontend/src/app/panels/panel-host.tsx`, `frontend/src/app/workspace/use-workbench-plugin-bridge.ts`, `frontend/src/main.tsx`                                                                                                                      | `T0`       | `npm run check && npm run check:deps && npm run build && npm run check:headers -- --base origin/feat/terminal-hardening && npm run test:frontend && npm run test:genui`                                                                                                                                                                                             |
| **T4**: Official Mega-Plugins (Code Explorer IDE & API Studio) & Core Host CSS P0 | `refactor/w1-plugins-ide-apistudio-css`       | `local-worktree` | `examples/plugins/code-explorer-ide/**`, `examples/plugins/api-studio/**`, `frontend/src/styles.css`, `frontend/src/styles/**`, `frontend/src/components/preview/file.css`, `frontend/src/components/preview/pro-archive-pptx.css`, `frontend/src/components/preview/styles/**`, `frontend/src/app/sidebar/sidebar.css`, `frontend/src/app/sidebar/styles/**`, `tests/code-explorer-ide-*.test.ts`, `tests/api-studio-*.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                | `scripts/checks/ui-legacy.json`                                                                                                                                                                                                                                                                                                                                                     | `T0`       | `npm run build:plugins && npm run check && npm run check:deps && npm run build && npm run check:headers -- --base origin/feat/terminal-hardening && node --import tsx --test tests/code-explorer-ide-*.test.ts tests/api-studio-*.test.ts`                                                                                                                          |

### 2.2 Wave 2（4 路并行：剩余 P0/P1 后端与前端域收口）

| Task                                                                             | Branch                                              | Executor         | Exclusive Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Shared Append Paths                                                                                                                               | Depends On | Verification Commands                                                                                                                             |
| :------------------------------------------------------------------------------- | :-------------------------------------------------- | :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| **T5**: Backend Runs, Git, Editor-Extensions, Schedules & Agent Deep-Imports     | `refactor/w2-backend-runs-git-ext-schedules`        | `local-worktree` | `server/modules/runs/**`, `server/modules/git/**`（不含 `plugin-host/`）, `server/modules/editor-extensions/**`, `server/modules/schedules/**`, `server/infra/agent/**`, `server/db/repositories/**`, `server/http/git/changes.ts`, `server/http/sessions/command-routes.ts`                                                                                                                                                                                                                                                                                                                   | `server/app.ts`, `server/store.ts`, `server/data-migration.ts`, `scripts/checks/import-boundaries.mts`                                            | `T1, T2`   | `npm run check && npm run check:deps && npm run check:headers -- --base origin/feat/terminal-hardening && npm test`                               |
| **T6**: Backend Search, Providers, Sessions, External-Plugins & HTTP Thinning    | `refactor/w2-backend-search-providers-plugins-http` | `local-worktree` | `server/modules/search/**`, `server/modules/providers/**`, `server/modules/sessions/**`, `server/modules/plugins/external/**`, `server/modules/tickets/**`, `server/modules/log-streams/**`, `server/modules/channels/index.ts`, `server/modules/extensions/index.ts`, `server/modules/message-queue/index.ts`, `server/modules/projects/index.ts`, `server/modules/skills/index.ts`, `server/modules/text-enhancement/index.ts`, `server/http/plugins/**`, `server/http/text-enhancement/**`, `server/http/voice/**`, `server/http/text-enhancement-routes.ts`, `server/http/voice-routes.ts` | `server/http/runtime-routes.ts`, `server/app.ts`, `scripts/checks/import-boundaries.mts`                                                          | `T1, T2`   | `npm run check && npm run check:deps && npm run check:headers -- --base origin/feat/terminal-hardening && npm test`                               |
| **T7**: Frontend App Shell, Browser Feature, Chat, Branch-Wave & Core Features   | `refactor/w2-frontend-shell-chat-branch-core`       | `local-worktree` | `frontend/src/app/workspace/**`, `frontend/src/app/panels/**`, `frontend/src/app/browser/**`, `frontend/src/app/drafts*`, `frontend/src/app/events*`, `frontend/src/app/session/**`, `frontend/src/app/sidebar/**`（不含 `sidebar.css`/`styles/**`）, `frontend/src/app/quick-actions/**`, `frontend/src/features/desktop-browser/**`, `frontend/src/features/chat/**`（不含 `genui/**`）, `frontend/src/features/branch-orchestration/**`, `frontend/src/features/schedules/**`, `frontend/src/features/voice-tts/**`, `frontend/src/features/shortcuts/**`                                   | `scripts/checks/import-boundaries.mts`, `scripts/checks/architecture.mts`, `scripts/checks/i18n-exceptions.json`, `scripts/checks/ui-legacy.json` | `T3, T4`   | `npm run check && npm run check:deps && npm run build && npm run check:headers -- --base origin/feat/terminal-hardening && npm run test:frontend` |
| **T8**: Frontend Git, Inspector, Extensions, Tickets, Agents & Remaining Barrels | `refactor/w2-frontend-git-inspector-extensions`     | `local-worktree` | `frontend/src/features/git/**`, `frontend/src/features/inspector/**`（不含 `settings/plugins/**`）, `frontend/src/features/extensions/**`, `frontend/src/features/tickets/**`, `frontend/src/features/agents/**`, `frontend/src/features/side-chat/**`, `frontend/src/features/advisors/**`, `frontend/src/features/sidebar/**`, `frontend/src/features/projects/**`, `frontend/src/features/session-deletion/**`                                                                                                                                                                              | `scripts/checks/import-boundaries.mts`, `scripts/checks/i18n-exceptions.json`, `scripts/checks/ui-legacy.json`                                    | `T3, T4`   | `npm run check && npm run check:deps && npm run build && npm run check:headers -- --base origin/feat/terminal-hardening && npm run test:frontend` |

### 2.3 Wave 3（2 路并行收官：其余官方插件 + 全仓测试目录化与 `>=1,000L` 拆分 + 终锁门禁）

| Task                                                                        | Branch                                     | Executor         | Exclusive Paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Shared Append Paths                                                                                                                                                                                                                       | Depends On           | Verification Commands                                                                                                                                                    |
| :-------------------------------------------------------------------------- | :----------------------------------------- | :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T9**: Remaining 5 Official Plugins SRP, DTO Dedup & CSS Split             | `refactor/w3-official-plugins-remaining`   | `local-worktree` | `examples/plugins/git-release-pilot/**`, `examples/plugins/notify-hub/**`, `examples/plugins/task-runner/**`, `examples/plugins/agent-guard/**`, `examples/plugins/project-memory/**`                                                                                                                                                                                                                                                                                                               | -                                                                                                                                                                                                                                         | `T4`                 | `npm run build:plugins && npm run check:plugins && npm run check:deps && npm run check:headers -- --base origin/feat/terminal-hardening`                                 |
| **T10**: Test Suite Domain Grouping, >=1000L Splitting & Final Ratchet Lock | `refactor/w3-tests-reorg-and-ratchet-lock` | `local-worktree` | `tests/**`（保留 `tests/fixtures/` 原位，302 文件按域建子目录并拆分全部 `>=1000L` 后端测试）, `frontend/src/components/code/monaco-extensions.test.ts`, `frontend/src/components/code/__tests__/**`, `frontend/src/app/plugins/plugins.test.ts`, `frontend/src/app/plugins/workbench/workbench-slot-composition.test.ts`, `frontend/src/features/chat/genui/interactions.test.ts`, `frontend/src/features/chat/messages/actions.test.ts`, `examples/plugins/code-explorer-ide/src/client/*.test.ts` | `package.json`（更新 `test:cross-platform` / `test:genui` / 插件单测接入）, `scripts/checks/database-exceptions.json`, `scripts/checks/import-boundaries.mts`（补齐 `no-export-star` 与 `no-deep-import` 终锁）, `.claude/rules/genui.md` | `T5, T6, T7, T8, T9` | `npm run check && npm run check:deps && npm run check:headers -- --base origin/feat/terminal-hardening && npm test && npm run test:cross-platform && npm run test:genui` |

> **正交性核验**：同波次内任意两个任务的 `exclusivePaths` 严格零交集（Wave 1 的 6 组两两交集均为空集，Wave 2 的 6 组两两交集均为空集，Wave 3 的 2 任务交集为空集）。所有追加型公共登记文件（`import-boundaries.mts`、`architecture.mts`、`ui-legacy.json`、`server/app.ts` 等）已统一归入 `sharedAppendPaths`。

---

## 3. Self-Contained Task Prompts（可直接派发给并行子 Agent）

> **执行顺序**：先串行执行 **Task 0 (`T0`)** 并合入 `feat/terminal-hardening`，随后并发派发 **Wave 1 (`T1`, `T2`, `T3`, `T4`)**。

---

### [Prerequisite] Prompt T0：`refactor/w0-shared-contracts-and-guards`

````markdown
你是 Atelier 仓库架构重构任务 **T0（前置跨端契约、公共原语与门禁解除）** 的执行 Agent。

### 1. 分支与基线

- `parentBranch`: `feat/terminal-hardening` @ `5b08b39c084aa13e0c03ed8537933994dac307b4`（切分支前确认 `git rev-parse HEAD` 与 `origin/feat/terminal-hardening` 一致且工作区干净）
- 目标 `branchName`: `refactor/w0-shared-contracts-and-guards`

### 2. 路径边界（严禁越界修改）

- `exclusivePaths`:
  - `shared/**`
  - `server/infra/plugins/worker-host-bridge.ts`
  - `tsconfig.json`, `examples/plugins/tsconfig.json`
  - `frontend/src/components/ui/segmented-radio-group.tsx`
  - `frontend/src/panel-sdk/panel-action-runtime.ts`
  - `scripts/run-backend-tests.mts`, `package.json`
  - `scripts/checks/ui.mts`, `scripts/checks/import-boundaries.mts`, `scripts/checks/architecture.mts`
  - `frontend/src/test-utils/read-resolved-css.ts`
- `sharedAppendPaths`:
  - `examples/plugins/*/dist/**`, `examples/plugins/*/worker/index.mjs`（仅由 `npm run build:plugins` 生成）
  - `frontend/src/app/browser/segmented-radio-group.tsx`, `frontend/src/app/quick-actions/panel-action-runtime.ts`（仅改为薄转发至上提路径）
  - `frontend/src/app/plugins/workbench/workbench-slot-composition.test.ts`, `frontend/src/features/extensions/catalog-controls.test.ts`, `tests/editor-extensions-installer-and-tailwind.test.ts`（仅接入 `readResolvedCss`）

### 3. 目标目录树、职责与 Barrel 契约（全部 TS 文件 <= 350L，零 `export *`）

1. **`shared/plugins/` P0 拆分与去 Node 耦合**：
   - 将 `shared/plugins/host-sdk-contract.ts` (844L) 拆为 `shared/plugins/host-sdk/{index.ts (~110L), core.ts (~155L), ui-primitives.ts (~295L), workbench.ts (~290L), sdk.ts (~65L)}`；在 `host-sdk/index.ts` 中将原 L844 `export * from './editor-navigation-history.js'` 改为显式命名导出全部 14 值 + 4 类型，并显式补充导出 `buildActiveVimCheatsheet`, `filterVimCheatsheetEntries`, `type VimCheatsheetCategory`（来自 `#shared/editor-extensions/index.js`），保留并导出 `PluginDisposeHandle`。
   - 将 `shared/plugins/worker-sdk/host-bridge.ts` (186L，调用 `process.env`/`process.send`) 迁至 `server/infra/plugins/worker-host-bridge.ts`；`shared/plugins/worker-sdk/` 仅保留纯类型 `bridge-types.ts` + `ssrf.ts` + `index.ts`。同步更新 `tsconfig.json` 与 `examples/plugins/tsconfig.json` 的 `@atelier/plugin-sdk`、`@atelier/plugin-sdk/worker` 映射。
   - 下沉内置清单聚合至 `shared/plugins/manifests/index.ts`，将 `shared/plugins/index.ts` 的 11 条 `export *` 全部改为显式命名导出。
2. **`shared/desktop/` & `shared/desktop-rpc/` & `shared/extensions/` P0 拆分**：
   - 拆 `shared/desktop/browser.ts` (650L) → `shared/desktop/browser/{index.ts (~75L), state-and-ipc.ts (~175L), tools-protocol.ts (~325L), cloud-navigation.ts (~115L), extension.ts (~31L)}`；聚合 `shared/desktop/ui/{index,language,notifications,theme}.ts`；新增 `shared/desktop/index.ts` 显式命名 Barrel。
   - 聚合 `shared/desktop-rpc/domains/{browser-extensions,channels,clipboard,files,git,ui/{language,notifications,theme}}.ts`，其中 `git.ts` 复用 `shared/desktop/git.ts` 的 fetch/pull/push options schema 消除 DTO 重复。
   - 拆 `shared/extensions/extensions.ts` (624L) → `shared/extensions/{index.ts (~95L), types.ts (~145L), schemas.ts (~265L), validation.ts (~115L), diagnostics.ts (~85L)}`。
3. **全量消除 `shared/**` 剩余 `export *` 与单源 DTO 补齐**：
   - 将 `shared/{actions,advisors,branch-orchestration,editor-extensions,log-streams,lsp}/index.ts` 与 `shared/types.ts` 全部改为显式命名导出（`shared/types.ts` 必须满足 `FILE_LINE_LIMITS <= 300`）。
   - 新增单源契约：`shared/providers/gateway-config.ts` 与 `shared/voice.ts`（沉淀 Gateway/Voice 8 个请求 Zod Schema）、`shared/terminal/agent.ts`（单源导出 `MAX_TERMINAL_INPUT_ACTIONS`/`MAX_KEY_REPEAT`/`MAX_BATCH_TOTAL_KEYSTROKES`/`MAX_TEXT_CHAR_DELAY_MS` 等常量）、`shared/channels/channels.ts`（补充 `upsertBindingBodySchema`）。
4. **前端公共原语上提 & 门禁/测试运行器解除**：
   - 将 `SegmentedRadioGroup` 上提至 `frontend/src/components/ui/segmented-radio-group.tsx`，将 `panel-action-runtime.ts` 上提至 `frontend/src/panel-sdk/panel-action-runtime.ts`（旧路径改薄重导）。
   - 新增 `scripts/run-backend-tests.mts`（使用 `node:fs/promises` `glob('tests/**/*.test.ts')`），更新 `package.json` 的 `"test"` 命令。
   - 更新 `scripts/checks/ui.mts`（将 `file === 'styles.css'` 扩展为 `TOKEN_AND_SCROLLBAR_FILES` 白名单集合）、`scripts/checks/import-boundaries.mts`（允许 `shared/plugins/**` 导入 `#shared/*`、收窄 `DECLARATIVE_LINE_LIMIT_EXEMPTIONS` 移除逻辑文件豁免）、`scripts/checks/architecture.mts`（清零 `#shared/actions/types.js` 与 `#shared/plugins/types.js` 两处深引，兼容 `manifests/index.ts`）。
   - 新增 `frontend/src/test-utils/read-resolved-css.ts`（递归展开 `@import` 读取 CSS 全量文本）并接入 3 处直读 `styles.css`/`workbench-shell.css` 的守卫测试。

### 4. 验收命令

```bash
wc -l shared/plugins/host-sdk/*.ts shared/desktop/browser/*.ts shared/extensions/*.ts shared/types.ts
! grep -rnE '^\s*export\s+\*\s+from' shared/
npm run build:plugins && npm run check && npm run check:deps
npm run check:headers -- --base origin/feat/terminal-hardening
npx prettier --check $(git diff --name-only origin/feat/terminal-hardening -- '*.ts' '*.tsx' '*.mts' '*.json')
npm test
```
````

### 5. 交付规则

- 遵循严格 TypeScript（零 `any`、零 `!`、零新增 `as unknown as`），所有新增/修改文件更新 `@file` / `@implementation` / `@updated` 维护头。
- 移动文件（Phase A `git mv`）与逻辑拆分（Phase B）分步提交以保留 Git 历史；全部验收通过后在 `refactor/w0-shared-contracts-and-guards` 干净提交并推送至 `origin/refactor/w0-shared-contracts-and-guards`。

````

---

### [Wave 1] Prompt T1：`refactor/w1-backend-gateway-branch-cloud`

```markdown
你是 Atelier 仓库架构重构 Wave 1 任务 **T1（后端 Gateway、Branch Orchestration、Cloud Sessions 与 Voice P0 拆分）** 的执行 Agent。

### 1. 分支与基线
- `parentBranch`: `feat/terminal-hardening`（**前置条件**：必须在 T0 合入 `feat/terminal-hardening` 后切出；审计基线 SHA `5b08b39c084aa13e0c03ed8537933994dac307b4` + T0 合并提交）
- 目标 `branchName`: `refactor/w1-backend-gateway-branch-cloud`

### 2. 路径边界（严禁越界修改）
- `exclusivePaths`:
  - `server/modules/gateway/**`
  - `server/modules/branch-orchestration/**`
  - `server/modules/cloud-sessions/**`
  - `server/modules/voice/**`
  - `server/http/settings/gateway.ts`
  - `tests/branch-orchestration-*.test.ts`, `tests/cloud-session-launcher.test.ts`, `tests/voice-tts.test.ts`, `tests/gateway-search.test.ts`（仅同步因内部拆分变动产生的导入路径，禁止重命名或移动测试文件）
- `sharedAppendPaths`:
  - `scripts/checks/import-boundaries.mts`（仅从 `LEGACY_LARGE_FILE_LIMITS` 移除 `server/modules/gateway/service.ts`）
  - `server/runtime/gateway-runtime.ts`, `server/runtime/branch-orchestration-runtime.ts`（仅同步移除 `gateway/index.ts` 对 `providers` 通配透传后的显式导入）

### 3. 目标目录树、文件职责与 Barrel 契约（新文件均 <= 350L，零 `export *`）
1. **`server/modules/gateway/`**（拆 984L `service.ts` + 去 `managed-*` 前缀 + 移除 `providers` 通配透传）：
   - `service.ts` (~170L：薄门面 `effectiveConfig`/`connection`/`configInfo`/装配/dispose)
   - `config-patch.ts` (~250L：`update()` 事务校验、多 Provider/WebSearch/Voice 密钥持久化与回滚)
   - `catalog-resolver.ts` (~280L：`models()` 多源聚合缓存、`hydrateCapabilitiesContext`/`resolveContextWindow`)
   - `web-search-probe.ts` (~95L：`testWebSearch()` 探活与临时密钥脱敏)
   - `voice-studio-proxy.ts` (~140L：`parseVoiceTtsOverride` 与 Voice STT/TTS/Studio 委托)
   - `managed/{login.ts, shunt-request-ids.ts}`（原 `managed-*.ts`）
   - `server/http/settings/gateway.ts`：删除 8 个局部 Zod Schema，改引 T0 在 `#shared/providers/gateway-config.js` / `#shared/voice.js` 中的单源契约。
   - **Barrel `server/modules/gateway/index.ts`**：**删除** `export * from '#server/modules/providers/index.js'` 及全部 `export *`，仅显式命名导出：`createGatewayService`, `openManagedShuntRequestIds`, `gatewayModelId`, `gatewayModels`, `gatewayToken`, `searchGateway`, `clearGatewaySearchCaches`, `gatewaySearchArgs`, `gatewaySearchTimeRangeSchema`, `gatewaySearchTopicSchema`, `listHostedSearchProviders`, `resolveSearchTarget`, `supportsDirectHostedSearch`, `rankSearchSources`, `HOSTED_SEARCH_TIMEOUT_MS` 及全部对应 `type`（`GatewayService`, `GatewayConfigPatch`, `GatewaySearch*`, `HostedSearchProviderEntry`, `RankSearchSourcesOptions`）。
2. **`server/modules/branch-orchestration/`**（23 平铺文件 + 6 个 546–756L 文件按 8 子能力分组）：
   - `service.ts` (~280L) + `service-types.ts` (115L)
   - `wave/{crud.ts, task-lifecycle.ts, timeline.ts, coordinator-session.ts}`
   - `git/{preflight.ts, ref.ts, conflict-radar.ts}`
   - `design-doc/{delta.ts, diff.ts}`
   - `cloud/{launch.ts, polling.ts, follow-up.ts, watcher-snapshot.ts, watcher.ts (~330L), remote-actions.ts (~260L), feedback-prompt.ts}`（拆 741L `cloud-watcher.ts`）
   - `verification/{coordinator.ts (~180L), task-verifier.ts (~310L), dry-run-verifier.ts (~240L), preview-runner.ts (~310L), isolated-exec.ts (~220L)}`（拆 756L `verification-runs.ts` & 582L `preview-runner.ts`）
   - `merge/{dry-run.ts (~220L), execute.ts (~240L), rollback.ts (~120L), wave-ops.ts}`（拆 546L `merge-coordinator.ts`）
   - `parent-sync/{coordinator.ts (~320L), git-ops.ts (~190L), status.ts (~110L)}`（拆 605L `parent-sync.ts`）
   - `scheduler/{scheduler.ts (~280L), poll-processor.ts (~220L), summary-events.ts (~180L)}`（拆 692L `scheduler.ts`）
   - **Barrel `server/modules/branch-orchestration/index.ts`**：零 `export *`，显式命名导出 `createBranchOrchestrationService`, `createBranchWaveScheduler`, 全部 `DEFAULT_*` 常量, 冲突检测/预检/隔离执行/合并/回滚/云端轮询/时间线/协调会话/父分支同步公共函数与类型。
3. **`server/modules/cloud-sessions/`**（拆 746L `launcher.ts`）：
   - `types.ts` (~70L)、`snapshot-parser.ts` (~190L)、`mode-switcher.ts` (~180L)、`launch-single.ts` (~240L)、`launch-batch.ts` (~120L)，保留 `providers.ts`、`desktop-driver.ts` 与显式 `index.ts`。
4. **`server/modules/voice/`**（拆 713L `synthesize.ts`、519L `openai-tts.ts`、428L `transcribe.ts`）：
   - `wav.ts` (99L)
   - `stt/{target-resolver.ts (~180L), transcribe.ts (~250L)}`
   - `tts/{target-resolver.ts (~240L), synthesize.ts (~240L), studio.ts (~200L), openai-client.ts (~240L), openai-studio.ts (~270L), gemini.ts, volcengine.ts}`
   - **Barrel `server/modules/voice/index.ts`**：零 `export *`，显式命名导出 STT/TTS/Studio 全部公共服务函数与类型。

### 4. 验收命令
```bash
find server/modules/gateway server/modules/branch-orchestration server/modules/cloud-sessions server/modules/voice server/http/settings/gateway.ts -name '*.ts' -exec wc -l {} + | awk '$1 > 350 && $2 != "total" { print "OVER:", $0; err=1 } END { exit err }'
! grep -rnE '^\s*export\s+\*\s+from' server/modules/gateway server/modules/branch-orchestration server/modules/cloud-sessions server/modules/voice
npm run check && npm run check:deps
npm run check:headers -- --base origin/feat/terminal-hardening
npx prettier --check $(git diff --name-only origin/feat/terminal-hardening -- '*.ts' '*.mts')
node --import tsx --test tests/branch-orchestration-*.test.ts tests/cloud-session-launcher.test.ts tests/voice-tts.test.ts tests/gateway-search.test.ts
````

### 5. 交付规则

- 遵循 Phase A（纯 `git mv`）与 Phase B（逻辑拆分）分离提交，禁止反向导入 `./index`，禁止 `any`/`!`/`export *`，所有新增/修改文件更新 `@file` / `@implementation` / `@updated` 维护头。
- 全部验收绿灯后，在 `refactor/w1-backend-gateway-branch-cloud` 分支干净提交并推送至 `origin/refactor/w1-backend-gateway-branch-cloud`。

````

---

### [Wave 1] Prompt T2：`refactor/w1-backend-terminal-runtime-lsp`

```markdown
你是 Atelier 仓库架构重构 Wave 1 任务 **T2（组合根瘦身、Terminal、Runs-Terminal-MCP 与 LSP P0 拆分）** 的执行 Agent。

### 1. 分支与基线
- `parentBranch`: `feat/terminal-hardening`（**前置条件**：必须在 T0 合入 `feat/terminal-hardening` 后切出；审计基线 SHA `5b08b39c084aa13e0c03ed8537933994dac307b4` + T0 合并提交）
- 目标 `branchName`: `refactor/w1-backend-terminal-runtime-lsp`

### 2. 路径边界（严禁越界修改）
- `exclusivePaths`:
  - `server/runtime/ripgrep-search.ts`, `server/runtime/plugin-terminal-manager.ts`, `server/runtime/plugin-data-adapter.ts`, `server/runtime/plugin-host/**`, `server/runtime/plugin-host-services.ts`
  - `server/infra/search/**`
  - `server/modules/plugins/host-services/**`
  - `server/modules/git/plugin-host/**`
  - `server/modules/terminal/**`, `server/http/terminal/**`
  - `server/modules/runs/mcp-tools/terminal-tools.ts`, `server/modules/runs/mcp-tools/terminal/**`
  - `server/modules/lsp/**`, `server/http/lsp/path-entries.ts`
  - 白盒导入同步测试（禁止移动/重命名测试文件）：`tests/ripgrep-search.test.ts`, `tests/multiline-search.test.ts`, `tests/ide-quickfix-deps-perf.test.ts`, `tests/terminal-*.test.ts`, `tests/lsp-*.test.ts`, `tests/workbench-plugins-data-store.test.ts`, `tests/workbench-plugins-m3.test.ts`, `tests/workbench-plugins-security.test.ts`
- `sharedAppendPaths`:
  - `server/app.ts`（仅更新 `terminal/transport.js` → `./http/terminal/ws-transport.js`，确保总行数 `<= 360L`）
  - `server/modules/git/index.ts`（仅追加显式导出 `createPluginHostGitAdapter`, `parseNameStatusZ`，避免 `server/runtime/` 违反 `no-runtime-to-server-module-internals`）
  - `server/modules/runs/mcp-tools/index.ts`（同步更新 `./terminal/index.js` 导入）
  - `scripts/checks/import-boundaries.mts`（移除 `terminal-tools.ts`/`quick-commands.ts` 棘轮条目，更新 `terminal/manager.ts` 限额路径至 `manager/manager.ts` 并收紧上限）

### 3. 目标目录树、文件职责与 Barrel 契约（新文件均 <= 350L，零 `export *`，零循环依赖）
1. **`server/runtime/` 瘦身与重适配器归位（严守环依赖拓扑！）**：
   - 迁出 `server/runtime/ripgrep-search.ts` (506L) → `server/infra/search/{index.ts (~25L), types.ts (~55L), ripgrep-args.ts (~120L), ripgrep-search.ts (~220L), ripgrep-list-files.ts (~125L)}`；**必须剥离对 `#server/modules/plugins` 的类型导入**，在 `infra/search/types.ts` 定义通用搜索类型。
   - 迁出零跨模块插件适配器至 `server/modules/plugins/host-services/`：`fs/{index.ts, helpers.ts, read-ops.ts, write-ops.ts, watch-ops.ts}`（消除 `fs-*` ×5 前缀，`read-ops.ts` 改引 `#server/infra/search/index.js`）与 `adapters/{shared.ts, credentials.ts, workspace.ts, plugin-data.ts}`；`plugins/host-services/index.ts` 改为显式命名导出（零 `export *`）。
   - 迁出 `plugin-host/git-adapter.ts` (328L) → `server/modules/git/plugin-host/{index.ts, git-adapter.ts}`，由 `server/modules/git/index.ts` 显式复导出。
   - 迁出 `plugin-terminal-manager.ts` (434L) → `server/modules/terminal/plugin-host/{index.ts (~25L), types.ts (~55L), lifecycle.ts (~160L), adapter.ts (~220L)}`（**严禁迁入 `plugins/`，否则触发 `terminal -> runs -> plugins` 循环依赖**）。
   - `server/runtime/plugin-host-services.ts` 收敛为 ~75L 薄装配胶水，仅从上述模块根 `index.js` 聚合适配器并构造 `HostServiceContainer`。
2. **`server/modules/terminal/` & `server/http/terminal/` & `runs/mcp-tools/terminal/`**：
   - `manager/{manager.ts (~260L), tickets.ts (~110L，重命名 TerminalAttachTicket 避免与 Ticket 冲突), session-io.ts (~220L), entry-lifecycle.ts (~210L)}`（拆 805L `manager.ts`）。
   - `quick-commands/{store.ts (~240L), manifest-io.ts (~220L), runner.ts (~180L), types.ts (~70L)}`（拆 820L `quick-commands.ts`）。
   - `agent/input/{driver.ts (~230L), key-encoder.ts (~140L), validator.ts (~150L)}`（拆 594L `input-driver.ts`，常量改引 T0 的 `#shared/terminal/agent.js`）与 `agent/observer/{capture.ts (~270L), matcher.ts (~120L), snapshot-format.ts (~130L)}`（拆 515L `observer.ts`）。
   - 迁出 `server/modules/terminal/transport.ts` (186L) → `server/http/terminal/ws-transport.ts`，复用 `UpgradeRoute` 契约消除 `TerminalUpgradeRoute` 重复定义。
   - 拆 `server/modules/runs/mcp-tools/terminal-tools.ts` (888L) → `server/modules/runs/mcp-tools/terminal/{index.ts (~30L), schemas.ts (~160L), validation.ts (~160L), read-tools.ts (~280L), input-tool.ts (~260L)}`（常量统一引用 `#shared/terminal/agent.js`）。
   - **Barrel `server/modules/terminal/index.ts`**：零 `export *`，显式命名导出 `TerminalManager`, `createPluginHostTerminalAdapter`, `createTerminalProcessProvider`, `QuickCommandsStore`, `defaultQuickCommandsStore`, `projectCommandsDirFor`, profiles/screen/ssh-config/agent-observer/agent-input 全部公共符号与类型。
3. **`server/modules/lsp/`**（拆 715L `formatter.ts`、606L `manager/process-lifecycle.ts`、428L `workspace-edit.ts`、收口 18 平铺文件）：
   - `files/{save.ts, watcher.ts, path-entries.ts}`（将 `server/http/lsp/path-entries.ts` 领域逻辑下沉至 `lsp/files/path-entries.ts`）
   - `formatter/{index.ts (~240L), diff-edits.ts (~160L), prettier-in-process.ts (~170L), subprocess.ts (~140L)}`
   - `editing/{workspace-edit.ts (~240L), protocol-normalize.ts (~200L), ts-quickfixes.ts}`
   - `adapters/{registry.ts, generic.ts (~280L), tailwindcss.ts, probe.ts, toolchain-paths.ts}`
   - `manager/{process-lifecycle.ts (~280L), client-spawner.ts (~260L), broken-backoff.ts (~90L)}` + 原有 `manager/` 其余小文件
   - `types.ts` 拆分/精简至 `<= 350L`；`client/protocol-helpers.ts` (410L) 拆至 `<= 350L`。
   - **Barrel `server/modules/lsp/index.ts`**：零 `export *`，显式命名导出 `createLspManager`, `createStdioLspClient`, `formatProjectDocument`, `readProjectFileWithMeta`, `saveProjectFile`, `listRelativePathEntries`, `applyWorkspaceEdit` 及全部对外适配器/类型。

### 4. 验收命令
```bash
find server/infra/search server/modules/plugins/host-services server/modules/git/plugin-host server/modules/terminal server/http/terminal server/modules/runs/mcp-tools/terminal server/modules/lsp -name '*.ts' -exec wc -l {} + | awk '$1 > 350 && $2 != "total" { print "OVER:", $0; err=1 } END { exit err }'
wc -l server/runtime/plugin-host-services.ts server/app.ts
! grep -rnE '^\s*export\s+\*\s+from' server/infra/search server/modules/plugins/host-services server/modules/terminal server/modules/lsp
npm run check && npm run check:deps
npm run check:headers -- --base origin/feat/terminal-hardening
npx prettier --check $(git diff --name-only origin/feat/terminal-hardening -- '*.ts' '*.mts')
node --import tsx --test tests/ripgrep-search.test.ts tests/multiline-search.test.ts tests/terminal-*.test.ts tests/lsp-*.test.ts tests/workbench-plugins-data-store.test.ts tests/workbench-plugins-m3.test.ts tests/workbench-plugins-security.test.ts
````

### 5. 交付规则

- 遵循 Phase A（`git mv`）与 Phase B（逻辑拆分）分离提交，严禁引入循环依赖或 `any`/`!`/`export *`，同步更新所有改动文件的 `@file` / `@implementation` / `@updated` 维护头。
- 全部验收绿灯后，在 `refactor/w1-backend-terminal-runtime-lsp` 分支干净提交并推送至 `origin/refactor/w1-backend-terminal-runtime-lsp`。

````

---

### [Wave 1] Prompt T3：`refactor/w1-frontend-plugins-terminal-genui`

```markdown
你是 Atelier 仓库架构重构 Wave 1 任务 **T3（前端插件工作台壳、终端域、插件设置与 GenUI P0 拆分）** 的执行 Agent。

### 1. 分支与基线
- `parentBranch`: `feat/terminal-hardening`（**前置条件**：必须在 T0 合入 `feat/terminal-hardening` 后切出；审计基线 SHA `5b08b39c084aa13e0c03ed8537933994dac307b4` + T0 合并提交）
- 目标 `branchName`: `refactor/w1-frontend-plugins-terminal-genui`

### 2. 路径边界（严禁越界修改）
- `exclusivePaths`:
  - `frontend/src/app/plugins/**`
  - `frontend/src/features/terminal/**`
  - `frontend/src/features/inspector/settings/plugins/**`
  - `frontend/src/features/chat/genui/**`
- `sharedAppendPaths`:
  - `scripts/checks/import-boundaries.mts`（更新/清理 `trusted-loader.ts`, `workbench-shell.tsx`, `genui.stories.tsx`, `genui/registry.tsx`, `external-plugin-manager.tsx`, `terminal-client.ts` 6 条 `LEGACY_LARGE_FILE_LIMITS` 棘轮）
  - `scripts/checks/architecture.mts`（若 `genui/registry.tsx` 路径/规则受影响仅同步更新）
  - `frontend/src/app/panels/external-plugin-panel.tsx`, `frontend/src/app/panels/panel-host.tsx`, `frontend/src/app/workspace/use-workbench-plugin-bridge.ts`, `frontend/src/main.tsx`（仅将深引改走 `@/app/plugins` 根 Barrel）

### 3. 目标目录树、文件职责与 Barrel 契约（TS/TSX <= 350L，CSS <= 450L，零 `export *`）
> **高危构建警告（`frontend/vite.config.ts`）**：`vite.config.ts` 启用了 `atelier-bundle-guardrails` 与 `INEFFECTIVE_DYNAMIC_IMPORT` 致命报错。拆分 `features/terminal/index.tsx` 时，**严禁在 Barrel 顶层导入 `terminal.css` 或静态拉入仅由懒加载面板使用的重依赖**（`terminal.css` 必须留在 `panel/terminal-panel.tsx` 内）。

1. **`frontend/src/app/plugins/`**（拆 1329L `workbench-shell.tsx`、1053L `trusted-loader.ts`、712L `workbench-bridge.ts`、526L `ws-client.ts`、513L `plugin-slot-host.tsx`、501L `surface-store.ts`、436L `workbench-navigation-store.ts`、421L `cross-plugin-bus.ts`、402L `plugin-surface-tabs.tsx`、815L `workbench-shell.css`；消除 `lifecycle.ts` 重复 `PluginDisposable`）：
   - `lifecycle.ts`：删除本地重复 `PluginDisposable`，统一改引 `@shared/plugins` 的 `PluginDisposeHandle`。
   - `host-sdk/loader/{types.ts (~80L), helpers.ts (~100L), sdk-factory.ts (~280L), deferred-commands.ts (~120L), trusted-loader.ts (~320L), use-sync.ts (~80L)}`
   - `host-sdk/bridge/{sanitizers.ts (~110L), workbench-registry.ts (~260L), guarded-sdk.ts (~280L)}` + 其余 bridge 归位
   - `host-sdk/ws/{types.ts (~70L), channel-manager.ts (~260L), ws-client.ts (~210L)}`
   - `host-sdk/bus/{deferred.ts (~90L), cross-plugin-bus.ts (~310L)}`
   - `slots/`（去 `plugin-` 前缀）：`slot-host.tsx (~250L)`, `slot-dock-chrome.tsx (~240L)`, `lazy-slot-host.tsx`, `dock-drag.ts`, `dock-overlay.tsx`, `error-boundary.tsx`, `layout-store.ts`, `workspace-chrome.tsx`
   - `surfaces/`：`disambiguate.ts (~80L)`, `surface-store.ts (~330L)`, `surface-tabs.tsx (~250L)`, `surface-tab-controls.tsx (~150L)`, `lazy-surface-host.tsx`
   - `workbench/`（拆 1329L 壳 + 436L 导航 Store + 815L CSS）：
     - `navigation-persistence.ts (~120L)`, `navigation-store.ts (~300L)`
     - `shell.tsx (~210L)`, `shell-header.tsx (~220L)`, `shell-sidebar.tsx (~200L)`, `shell-main-tabs.tsx (~280L)`, `shell-bottom-panel.tsx (~290L)`, `shell-agent-sidebar.tsx (~130L)`, `shell-status-bar.tsx (~80L)`, `use-shell-resize.ts (~160L)`
     - `workbench-shell.css` 保留入口仅作 `@import`，拆为 `styles/{header-and-topbar.css (~210L), sidebar-and-resize.css (~150L), main-and-bottom.css (~310L), statusbar-and-agent.css (~170L)}`
   - **Barrel `frontend/src/app/plugins/index.ts`**：消除全部 15 条 `export *`，显式命名导出全部公共类、Hook、Store（含 `pluginLayoutStore`, `workbenchPluginBridge`, `terminalRunBus`, `WorkbenchShell`, `TrustedHostPluginLoader`, `CrossPluginBus`, `WorkbenchNavigationStore` 等）与类型。
2. **`frontend/src/features/terminal/`**（拆 863L `terminal-client.ts`、777L `terminal-ui-state.ts`、726L `index.tsx`、687L `quick-commands-dialog.tsx`、684L `quick-commands-menu.tsx`、602L `use-terminal-workspace.ts`）：
   - `index.tsx` (<= 40L，**纯显式 Barrel**，导出 `default`、`type TerminalPanelProps`、`applyTerminalFullscreenToggle`、`type TerminalLaunchIntent` 及 `client/registry` + `TerminalClientSession` 公共符号，零 `export *`、零 CSS 副作用)
   - `panel/{terminal-panel.tsx (~260L), toolbar.tsx (~220L), split-tree.tsx (~210L), fullscreen.ts (~40L)}`
   - `client/{types.ts (~65L), registry.ts (~120L), clipboard-bridge.ts (~150L), transport.ts (~280L), session.ts (~280L)}`
   - `state/{types.ts (~95L), split-tree.ts (~190L), layout-reducer.ts (~220L), auto-create.ts (~150L), store.ts (~150L)}`
   - `quick-commands/{dialog.tsx (~260L), param-rows-editor.tsx (~180L), use-dialog-form.ts (~210L), menu.tsx (~280L), param-fill-popover.tsx (~190L), use-menu-execution.ts (~200L)}`（删除本地重复 `SegmentedRadioGroup` 改引 `@components/ui/segmented-radio-group`；改引 T0 的 `panel-action-runtime` 与 `@/app/plugins` Barrel）
   - `hooks/{use-workspace.ts (~260L), use-auto-launch.ts (~200L), use-run-consumer.ts (~160L)}`
   - 根下剩余 `terminal-*.ts(x)` 去 `terminal-` 前缀收敛至 `viewport.tsx`, `clipboard.ts`, `errors.ts`, `shortcuts.ts`, `theme.ts`。
3. **`frontend/src/features/inspector/settings/plugins/`**（拆 1297L `external-plugin-manager.tsx` & 795L `plugin-settings-panel.tsx`）：
   - `official-examples.ts (~95L)`, `install-dialog.tsx (~240L)`, `url-install-tab.tsx (~260L)`, `use-url-plugin-install.ts (~160L)`, `local-scan-tab.tsx (~280L)`, `use-local-plugin-scan.ts (~240L)`, `row-actions.tsx (~140L)`
   - `settings-panel.tsx (~280L)`, `plugin-row.tsx (~250L)`, `use-plugin-settings-controller.ts (~240L)`（将 `pluginLayoutStore` 深引改为从 `@/app/plugins` Barrel 导入）。
4. **`frontend/src/features/chat/genui/`**（拆 1106L `registry.tsx`、1014L `genui.stories.tsx`、657L `render-ui-card.tsx`）：
   - `bridge-context.tsx (~95L)`, `helpers.tsx (~120L)`, `components/{layout-and-display.tsx (~320L), form-controls.tsx (~330L), charts.tsx (~220L)}`, `registry.tsx (~90L)`
   - `cache.ts (~80L)`, `error-boundary.tsx (~55L)`, `use-ui-card-runtime.ts (~240L)`, `render-ui-card.tsx (~260L)`
   - `stories/{harness.tsx (~130L), layout.stories.tsx (~290L), forms.stories.tsx (~320L), charts-and-workflows.stories.tsx (~300L)}`

### 4. 验收命令
```bash
find frontend/src/app/plugins frontend/src/features/terminal frontend/src/features/inspector/settings/plugins frontend/src/features/chat/genui \( -name '*.ts' -o -name '*.tsx' \) ! -name '*.test.*' -exec wc -l {} + | awk '$1 > 350 && $2 != "total" { print "OVER:", $0; err=1 } END { exit err }'
find frontend/src/app/plugins/workbench -name '*.css' -exec wc -l {} + | awk '$1 > 450 && $2 != "total" { print "CSS OVER:", $0; err=1 } END { exit err }'
! grep -rnE '^\s*export\s+\*\s+from' frontend/src/app/plugins frontend/src/features/terminal frontend/src/features/inspector/settings/plugins frontend/src/features/chat/genui
npm run check && npm run check:deps && npm run build
npm run check:headers -- --base origin/feat/terminal-hardening
npx prettier --check $(git diff --name-only origin/feat/terminal-hardening -- '*.ts' '*.tsx' '*.css')
npm run test:frontend && npm run test:genui
````

### 5. 交付规则

- 遵循 Phase A（`git mv`）与 Phase B（逻辑拆分）分离提交，严禁 `any`/`!`/`export *`，严禁修改 `exclusivePaths`+`sharedAppendPaths` 之外文件，所有改动文件更新 `@file` / `@implementation` / `@updated` 维护头。
- 全部验收绿灯后，在 `refactor/w1-frontend-plugins-terminal-genui` 分支干净提交并推送至 `origin/refactor/w1-frontend-plugins-terminal-genui`。

````

---

### [Wave 1] Prompt T4：`refactor/w1-plugins-ide-apistudio-css`

```markdown
你是 Atelier 仓库架构重构 Wave 1 任务 **T4（Code Explorer IDE & API Studio 巨型插件拆分 + 宿主核心 CSS P0 拆分）** 的执行 Agent。

### 1. 分支与基线
- `parentBranch`: `feat/terminal-hardening`（**前置条件**：必须在 T0 合入 `feat/terminal-hardening` 后切出；审计基线 SHA `5b08b39c084aa13e0c03ed8537933994dac307b4` + T0 合并提交）
- 目标 `branchName`: `refactor/w1-plugins-ide-apistudio-css`

### 2. 路径边界（严禁越界修改）
- `exclusivePaths`:
  - `examples/plugins/code-explorer-ide/**`
  - `examples/plugins/api-studio/**`
  - `frontend/src/styles.css`, `frontend/src/styles/**`
  - `frontend/src/components/preview/file.css`, `frontend/src/components/preview/pro-archive-pptx.css`, `frontend/src/components/preview/styles/**`
  - `frontend/src/app/sidebar/sidebar.css`, `frontend/src/app/sidebar/styles/**`
  - `tests/code-explorer-ide-*.test.ts`, `tests/api-studio-*.test.ts`（仅同步插件内部拆分路径与 CSS 目录读取，禁止移动/重命名/拆分测试文件）
- `sharedAppendPaths`:
  - `scripts/checks/ui-legacy.json`（仅同步更新 `sidebar.css` 与 `file.css` 的双向棘轮路径或清零对应焦点环豁免）

### 3. 目标目录树、文件职责与 Barrel / CSS 聚合契约（TS/TSX <= 350L，CSS <= 450L，零 `export *`）
1. **`examples/plugins/code-explorer-ide/`**：
   - 新增 `src/shared/{index.ts, rpc-types.ts (~260L), constants.ts (~60L)}` 消除 client/worker 重复 DTO。
   - **修复 P0 深引**：`VimCheatsheetModal.tsx` 删除 `../../../../../shared/editor-extensions/vim-cheatsheet` 5 级跨仓相对路径，改从 `@atelier/plugin-sdk`（T0 已显式导出）导入。
   - 拆 `src/worker/index.ts` (660L) + `workspace-ops.ts` (531L) + `search-utils.ts` (559L) → `worker/{index.ts (~220L), git-ops.ts (~260L), watch-stream.ts (~200L), workspace-ops/{read-write.ts, tree-crud.ts}, search-utils/{matcher.ts, replace.ts}, ai-activity-utils.ts}`。
   - 消除 `src/client/` 41 文件平铺并拆分全部 P0 巨文件：
     - `index.tsx` (<= 180L) + `bootstrap/{index.ts, register-slots.tsx, register-surfaces.tsx, register-commands.ts, diagnostics-bridge.ts, references-panel.tsx}`（拆 1455L `index.tsx`）
     - `i18n/{index.ts, zh.ts, en.ts}`（拆 1437L `i18n.ts`）
     - `stores/editor-groups/{index.ts, types.ts, layout-tree.ts, buffer-ops.ts, tab-ops.ts, persistence.ts}`（拆 1357L）与 `stores/editor-tabs/{index.ts, types.ts, tab-mutations.ts, recently-closed.ts}`（拆 766L）
     - `file-tree/`（合并 `file-tree-*.ts` + 拆 2403L `FileTreeSidebar.tsx` & 587L `FileTreeContextMenu.tsx` 为 `index.tsx`, `useFileTreeData.ts`, `useFileTreeCrud.ts`, `useFileTreeDnd.ts`, `FileTreeRow.tsx`, `FileTreeToolbar.tsx`, `FileTreeContextMenu.tsx`, `FileTreeMenuItems.tsx` 等）
     - `code-viewer/`（拆 1991L `CodeViewerSurface.tsx` & 775L `EditorTabBar.tsx`）、`search/`（拆 894L `WorkspaceSearchSurface.tsx` & 631L `QuickOpenPalette.tsx`）、`panels/`（拆 788L `TimelinePanel.tsx` & 665L `OutlinePanel.tsx`）、`extensions/`（拆 1175L `ExtensionsSidebar.tsx` & 677L `CustomLspModal.tsx`）、`utils/`
   - **拆 5240L `src/client/styles.css`** → `src/client/styles/` 下 17 个 `<= 430L` CSS 文件 + `styles/index.ts`（按原始严格层叠顺序 `join('\n\n')` 导出 `stylesText`，适配 `build-plugins.mts` 的 `.css: text` loader），并同步更新 `tests/code-explorer-ide-*.test.ts` 读取全部 `src/client/styles/*.css`。
2. **`examples/plugins/api-studio/`**：
   - `src/shared/`（消除 23 文件平铺，迁出 UI 专用的 `sidebar-virtual.ts` 到 `client/components/sidebar/virtual-list.ts`）：拆分为 `types/{index,core,auth-and-body,runtime-and-protocols,storage}.ts`、`exporters/{index,helpers,code-samples-http,code-samples-langs,openapi,postman-and-env,markdown-doc,typescript-codegen}.ts`（拆 2450L）、`importers/{index,common,curl,openapi,postman,har-and-insomnia}.ts`（拆 1834L）、`graphql/{index,redaction,introspection,query-builder}.ts`（拆 1061L）、`schema/{index,pointer-and-refs,example-generator,validator,data-models}.ts`（拆 766L+922L）、`redaction/{index,sensitive-keys,request-redactor}.ts`（拆 692L）、`hub-templates/{index,catalog-core,catalog-cloud,catalog-protocols}.ts`（拆 1004L）、`primitives/*`（所有入口保留显式命名 `index.ts`）。
   - `src/worker/`：拆 `storage/sqlite-store.ts` (1668L) → `storage/{index,migrations,fts-search,collections-repo,env-and-history-repo,schemas-and-mocks-repo}.ts`；拆 `http-executor.ts` (1496L) → `http/{index,request-builder,transport,post-processor,oauth2-service}.ts`；拆 `sse-client.ts` (1031L) + `ws-client.ts` (828L) → `realtime/{index,safe-lookup(合并重复 buildSafeLookup),sse-parser,sse-client,ws-reconnect,ws-client}.ts`；细拆 `handlers/*` 至 `<= 350L`。
   - `src/client/`：拆 `i18n.ts` (1350L) → `i18n/{index,zh,en}.ts`；拆 `store/hydration.ts` (968L) → `store/hydration/*` 与 `store/actions-*` → `store/actions/*`；将 26 平铺 `components/` 按 `common/`, `sidebar/`, `request/`, `response/`, `design/`, `docs/`, `protocols/`, `modals/` 8 子域分组，拆分全部 `>=600L` 巨组件（`Modals.tsx` 1948L、`RequestEditor.tsx` 1839L、`DesignView.tsx` 1557L、`Sidebar.tsx` 1414L、`ResponseViewer.tsx` 1193L、`DocView.tsx` 1169L、`WebSocketModal.tsx` 1155L、`TryItDrawer.tsx` 1124L、`SseModal.tsx` 731L、`GraphqlSchemaExplorer.tsx` 686L、`JsonTreeViewer.tsx` 630L、`AuthConfigPanel.tsx` 611L、`SchemaEditorView.tsx` 602L、`client/index.tsx` 611L）。
   - `src/client/styles/`：将 8 个 635–1532L CSS 细拆为 18 个 `<= 440L` 子文件，在 `styles/index.ts` 按严格原顺序聚合。
3. **宿主核心 CSS P0 拆分（保持原入口文件名与精确 `@layer`/`@import` 顺序）**：
   - `frontend/src/styles.css` (751L) + `frontend/src/styles/atelier.css` (846L) → `frontend/src/styles.css` 保留入口（~35L，仅 `@layer` + `@import` + `@source`），拆出 `frontend/src/styles/{tokens-palettes.css (~230L), tokens-themes.css (~290L), base-reset.css (~90L), scrollbar.css (~150L), shell-legacy.css (~240L), conversation-surface.css (~350L), markdown-and-monaco.css (~260L)}`。
   - `frontend/src/components/preview/file.css` (842L) & `pro-archive-pptx.css` (650L) → 入口保留 `@import`，拆入 `components/preview/styles/{shell-and-media.css, pdf-reader.css, docx-and-markdown.css, archive.css, pptx.css}`（各 `<= 410L`）。
   - `frontend/src/app/sidebar/sidebar.css` (858L) → 入口保留 `@import`，拆入 `app/sidebar/styles/{toolbar-and-search.css, project-tree.css, session-items.css, menus-and-footer.css}`（各 `<= 280L`）。

### 4. 验收命令
```bash
npm run build:plugins
find examples/plugins/code-explorer-ide/src examples/plugins/api-studio/src \( -name '*.ts' -o -name '*.tsx' \) ! -name '*.test.*' ! -path '*/i18n/zh.ts' ! -path '*/i18n/en.ts' -exec wc -l {} + | awk '$1 > 350 && $2 != "total" { print "TS OVER:", $0; err=1 } END { exit err }'
find examples/plugins/code-explorer-ide/src examples/plugins/api-studio/src frontend/src/styles.css frontend/src/styles frontend/src/components/preview frontend/src/app/sidebar -name '*.css' -exec wc -l {} + | awk '$1 > 450 && $2 != "total" { print "CSS OVER:", $0; err=1 } END { exit err }'
! grep -rnE '^\s*export\s+\*\s+from' examples/plugins/code-explorer-ide/src examples/plugins/api-studio/src
npm run check && npm run check:deps && npm run build
npm run check:headers -- --base origin/feat/terminal-hardening
npx prettier --check frontend/src/styles.css frontend/src/styles/*.css frontend/src/components/preview/*.css frontend/src/components/preview/styles/*.css frontend/src/app/sidebar/sidebar.css frontend/src/app/sidebar/styles/*.css scripts/checks/ui-legacy.json
node --import tsx --test tests/code-explorer-ide-*.test.ts tests/api-studio-*.test.ts
````

### 5. 交付规则

- 插件拆分完成后必须运行 `npm run build:plugins` 并将同步生成的 `dist/client/index.mjs` 与 `worker/index.mjs` 一并提交，确保 `npm run check:plugins` 零漂移通过；所有新建/修改源码更新 `@file` / `@implementation` / `@updated` 维护头。
- 全部验收绿灯后，在 `refactor/w1-plugins-ide-apistudio-css` 分支干净提交并推送至 `origin/refactor/w1-plugins-ide-apistudio-css`。

```

```
