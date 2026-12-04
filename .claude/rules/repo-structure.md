# 目录结构、文件拆分与命名规范

本规则全仓始终生效，用于约束新增代码落点、模块聚合边界与单文件职责纯净度，防止目录再次平铺或业务文件演变为巨石模块。

## 一、目录拆分与防平铺规则

### 1. 已完成目录定位与根目录白名单（已纳入机械门禁）

以下目录的根目录受 `scripts/check-import-boundaries.mts` 中的 `ROOT_FILE_ALLOWLIST` 强制看护，新增未列入白名单的平铺文件将直接触发 `npm run check:architecture` 失败：

| 目录 | 定位 | 根目录仅允许存在 | 严禁放入根目录 |
| :--- | :--- | :--- | :--- |
| `desktop/channels/` | 多渠道通用编排层 | 跨渠道通用模块（`channel-manager.mts`、`channels-ipc.mts`、`config-store.mts`、`secret-store.mts`、`pairing-guard.mts`、`session-router.mts`、`remote-rebuild.mts`、`runtime-error.mts`、`server-client.mts`、`server-client-types.mts`、`types.mts`） | 任何单一外部渠道（Telegram / Slack / 飞书等）的适配器、命令、投递、格式化、审批、端点客户端或专属类型 |
| `desktop/host/` | Electron 主进程宿主能力层 | 跨子域共享基础设施（`i18n.mts`、`credential-store.mts`） | 任何具体业务域的 `ipc.mts`、`service.mts`、窗口/托盘/偏好/系统能力 |
| `frontend/src/app/` | 应用顶层外壳与全局状态 | 全局 Store、事件、草稿、导航注册与项目壳（`store.ts`、`types.ts`、`events.ts`、`drafts.ts`、`navigation-registry.ts`、`navigation-registry.test.ts`、`projects.tsx`，根下源文件 ≤ 8 个） | 任何具体 UI 区域组件、区域样式表、区域 Hook、状态机或数据模型 |
| `server/modules/channels/` | 服务端多渠道通用路由层 | 跨渠道通用模块（`deletion-participant.ts`、`mobile-approvals.ts`、`queue-route.ts`、`route-session.ts`、`session-routing.ts`、`voice-transcribe.ts`） | 任何单一外部渠道（Telegram 等）的收发、批处理、回复解析或专属类型 |

### 2. 新代码接入与建桶触发规则

1. **先找归属域，再建文件**：新增功能先确认是否属于已有子目录（如 `desktop/host/<domain>/`、`desktop/channels/<channel>/`、`frontend/src/app/<area>/`）；属于已有子目录的必须直接落入对应目录。
2. **建桶触发阈值**：
   - 新业务域达到 **2 个不同逻辑类型文件**（如 `service` + `ipc`，或组件 + Hook/helper），直接新建子目录，禁止先平铺在根目录“以后再拆”。
   - 任意目录出现 **≥ 3 个同前缀文件**，必须建立独立子目录归拢。
3. **新增外部渠道硬约束**：新增任何消息渠道必须独立建立 `desktop/channels/<channel>/`，禁止把渠道专属逻辑写入 `desktop/channels/` 根目录。
4. **渐进收口清单**：后续业务改动触及 `shared/desktop-*.ts`、`shared/run-*.ts`、`server/session-fork-*.ts`、`server/attachment-document-*.ts`、`server/skill-package-*.ts`、`server/desktop-*.ts` 时，按上述规则顺手归入子目录。

## 二、文件拆分与业务逻辑纯净度规则

### 1. 按逻辑类型 4 层拆分模板

功能子目录内按**逻辑类型**分离文件，把主要业务流程留在业务主模块，避免将辅助函数、类型定义与协议样板混入业务主逻辑：

| 逻辑分层 | 推荐命名 | 职责范围 | 禁止混入 |
| :--- | :--- | :--- | :--- |
| 业务主模块 | `service.mts`、`adapter.mts`、`<domain>.tsx`、具体业务域文件（如 `branch.mts`、`merge.mts`、`menu-config.mts`） | 主流程编排、核心业务规则、状态流转与交互主视图 | 大段局部类型/DTO、常量映射表、无状态格式化/编解码/DOM 辅助函数、底层进程执行细节 |
| 类型与常量模块 | `types.ts`、`types.mts`、`*-types.mts` | 接口、Props、DTO、Zod Schema、状态枚举、正则与文案键映射常量 | 可执行业务逻辑、IO 或副作用 |
| 辅助与纯逻辑模块 | `helpers.ts(mts)`、`*-helpers.ts(mts)`、`format*.mts`、`*-codec.mts`、`*-policy.mts`、`exec.mts` | 无状态纯函数（数据转换、格式化、编解码、校验、纯策略判定、底层命令执行封装） | 业务流程编排、全局/跨进程状态变更 |
| 协议与边界适配模块 | `ipc.mts`、`polling-handlers.mts`、`server-client.mts`、`use-*.ts`、`router.tsx` | IPC 通道绑定与参数校验、事件/回调注册分发、HTTP 端点封装、React Hook 桥接 | 复杂核心业务算法与多步数据加工 |

### 2. 触发文件拆分的量化红线

- **行数上限**：新写或重构的业务模块目标控制在 **350–400 行以内**；单方法/单组件逻辑过长（如单函数 > 120 行）时优先按子职责拆出独立模块，并视情况将核心入口加入 `scripts/check-import-boundaries.mts` 的 `FILE_LINE_LIMITS`。
- **非业务逻辑剥离红线**：当业务主模块内出现以下任一情况，必须立刻抽离到同目录对应分层文件：
  - 局部 `interface` / `type` / Zod schema 超过 **3 个**（或累计超过 **40 行**）→ 抽至 `types.*` / `*-types.*`。
  - 纯辅助函数（格式化、编解码、过滤排序、错误映射、常量表）超过 **2 个**（或累计超过 **40 行**）→ 抽至 `helpers.*` / `*-codec.*` / `format.*`。
  - 协议绑定、事件注册或独立子分类分支超过 **100 行** → 按分类或协议层拆分（参考 `telegram/menu-config.mts` + `menu-ops.mts`、`telegram/polling-handlers.mts`、`host/git/branch.mts` + `merge.mts`）。

## 三、命名、门面与薄壳规则

- **目录表归属，文件名表逻辑类型**：子目录内一律去掉与父目录重复的前缀（例如 `desktop/host/files/service.mts` + `ipc.mts`、`frontend/src/app/sidebar/toolbar.tsx`、`desktop/channels/telegram/adapter.mts`）。仅主入口组件与样式表可保留语义全名（如 `sidebar.tsx`、`sidebar.css`、`browser.css`、`workspace.tsx`），避免大量同名 `index.tsx` 干扰检索。
- **多子模块聚合门面**：当一个子域拆为多个细粒度业务文件（如 `desktop/host/git/` 下的 `exec`/`status`/`branch`/`merge`/`commit-stash`）时，可用极薄的 `service.mts` 统一对外复导出；**严禁同目录子模块反向导入门面或 `index.*`**，防止循环依赖。
- **及时清理历史薄壳**：迁移完成后，仅做一层原样转调且无兼容价值的历史壳文件（如旧 `desktop-files.ts`、`trusted-ipc.mts`）应在独立提交中直接替换调用方并删除。

## 四、重构与移动文件的防坑清单

1. **结构归位与逻辑拆解分提交**：大规模整理目录时，先做 **Phase A（纯 `git mv` + 改路径，零业务改动）** 保留 Git 重命名历史，门禁通过后再做 **Phase B（大文件内部拆解）**。
2. **排查 `tsc` 无法捕获的硬编码路径**：移动或重命名文件前，必须全局检索以下位置：
   - 架构与检查配置：`scripts/check-import-boundaries.mts`（`FILE_LINE_LIMITS`、`ROOT_FILE_ALLOWLIST`）、`scripts/check-architecture.mts`、`scripts/i18n-exceptions.json`。
   - 规则与测试配置：`.claude/rules/*.md`（`paths` glob 与正文路径）、`AGENTS.md`、`package.json`（`test:frontend` glob）、`frontend/src/styles.css`。
   - **字符串内路径与扫描数组**：`scripts/*smoke*.mts`（如 `sidebar-smoke.mts` 虚拟入口）、`tests/` 中的 esbuild 入口字符串（如 `telegram-bundle.test.ts`）、`frontend/src/features/inspector/workspace-panels.test.ts`（虚拟 import、`@import` 与 Tailwind `readFileSync` 扫描数组）。
3. **验证防漏 3 步**：
   - 校验文件头时使用 `npm run check:headers -- --base <基线提交>`（无参数默认只检 `git diff --cached`，未暂存会静默跳过）。
   - 文件拆分后顺手用 `tsc --noUnusedLocals --noEmit` 排查并清理拆分残留的未使用导入。
   - 仅对本次实际改动的文件运行 `npx prettier --check`，避免整文件重排未改动的旧热点文件导致意外触碰 `FILE_LINE_LIMITS`。
