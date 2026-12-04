# 仓库目录结构、逻辑分层与命名规范

## 目录完成态与根目录白名单

已完成整理的目录严格遵循根目录白名单（已由 `scripts/check-import-boundaries.mts` 强制校验）：

- `desktop/channels/`：根下仅保留跨渠道通用编排层（`channel-manager.mts`、`channels-ipc.mts`、`config-store.mts`、`secret-store.mts`、`pairing-guard.mts`、`session-router.mts`、`remote-rebuild.mts`、`runtime-error.mts`、`server-client.mts`、`server-client-types.mts`、`types.mts`）。任何单一渠道（Telegram / Slack / 飞书等）专属实现必须独立建立 `desktop/channels/<channel>/` 子目录。
- `desktop/host/`：根下仅保留跨子域共享基础设施（`i18n.mts`、`credential-store.mts`）。所有业务域按职责归入子目录（`rpc/`、`preferences/`、`files/`、`git/`、`clipboard/`、`lifecycle/`）。
- `frontend/src/app/`：根下仅保留顶层全局状态与导航注册（`store.ts`、`types.ts`、`events.ts`、`drafts.ts`、`navigation-registry.ts`、`navigation-registry.test.ts`、`projects.tsx`）。所有 UI 区域组件、区域样式、Hook 与模型必须归入对应子目录（`sidebar/`、`browser/`、`workspace/`、`session/`、`panels/`、`quick-actions/`）。

## 子目录内逻辑分层与命名约定

- **目录表归属，文件名表逻辑类型**：子目录内一律去掉与父目录重复的前缀（如 `desktop/host/files/service.mts`、`ipc.mts`；`frontend/src/app/sidebar/toolbar.tsx`）；仅主入口与样式表可保留语义全名（如 `sidebar.tsx`、`browser.css`、`workspace.tsx`）。
- **业务逻辑纯净度**：业务主模块（`service.mts`、`adapter.mts`、`<domain>.tsx`）只承载主流程编排与核心业务规则，避免堆积局部类型定义、常量映射或无状态辅助函数；当局部 `interface/type` 超过 3 个或辅助函数超过 2 个（累计 > 40 行）时，直接抽离到同目录 `types.ts(mts)` 或 `helpers.ts(mts)` / `*-codec.mts` / `exec.mts`。
- **建桶触发阈值**：新业务域达到 2 个不同逻辑类型文件（如 `service` + `ipc`）或同前缀达到 3 个文件时，立即新建子目录，禁止先平铺在根目录。
- **渐进收口**：后续修改 `shared/desktop-*.ts`、`shared/run-*.ts`、`server/session-fork-*.ts`、`server/attachment-document-*.ts`、`server/skill-package-*.ts`、`server/desktop-*.ts` 时，按上述规则顺手归入对应子目录。
- **移动文件前必检联动点**：全局核对 `scripts/check-import-boundaries.mts`、`scripts/check-architecture.mts`、`scripts/i18n-exceptions.json`、`.claude/rules/*.md`、`package.json`（`test:frontend`）、`frontend/src/styles.css` 以及 `scripts/*smoke*.mts` 与 `tests/` 中的字符串路径。
