# 目录结构、文件拆分与命名规范

本规则全仓始终生效，用于约束新增代码落点、模块边界与单文件职责纯净度。完整白名单与行数上限以 `scripts/checks/import-boundaries/rules.mts`（`ROOT_FILE_ALLOWLIST`、`FILE_LINE_LIMITS`）为唯一权威源，宿主零 `atelier.*` 面板硬编码与零直接 `localStorage` 访问由 `scripts/checks/ast-rules/repo-rules/` 下的 `ast-grep` 规则（`npm run check:ast`）与 `npm run check:architecture` 强制拦截。

## 一、目录定位与防平铺

以下目录根目录受 `ROOT_FILE_ALLOWLIST` 保护，新增未列入白名单的平铺文件会导致 `npm run check:architecture` 失败：

| 目录                                                     | 定位                             | 禁止放入根目录                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `desktop/channels/`                                      | 多渠道通用编排层                 | 单一外部渠道（Telegram/Slack/飞书等）专属逻辑                                                                                                                                                                                                                                                                                                  |
| `desktop/host/`                                          | Electron 主进程宿主基础设施      | 具体业务域的 `ipc.mts`、`service.mts`、窗口/托盘/偏好能力                                                                                                                                                                                                                                                                                      |
| `frontend/src/app/`                                      | 顶层外壳、全局 Store、事件与路由 | 具体 UI 区域组件、样式表、区域 Hook 或数据模型                                                                                                                                                                                                                                                                                                 |
| `shared/`                                                | 核心跨端契约根入口               | 已建子域（`actions/`、`advisors/`、`agents/`、`branch-orchestration/`、`channels/`、`desktop/`、`desktop-rpc/`、`editor-extensions/`、`extensions/`、`git/`、`i18n/`、`log-streams/`、`lsp/`、`plugins/`、`providers/`、`run/`、`security/`、`sessions/`、`shortcuts/`、`terminal/`、`tickets/`、`tools/`、`ui-catalog/`、`workspace/`）内契约 |
| `server/`                                                | 进程入口、组合根与核心存储       | 具体业务域模块（归入 `modules/` 或 `infra/`）                                                                                                                                                                                                                                                                                                  |
| `server/modules/channels/`                               | 服务端多渠道通用路由层           | 单一外部渠道专属收发、批处理或类型                                                                                                                                                                                                                                                                                                             |
| `frontend/src/features/{chat,git,inspector,extensions}/` | 业务域入口与协调壳               | 已划分子域（如 `chat/{composer,hooks,transcript,...}`、`git/{files,history,multi-commit}`、`inspector/{settings,tools,artifacts}`、`extensions/{inheritance,mcp,picker,tool-bindings}`）内模块                                                                                                                                                 |

**建桶触发规则**：

- 先找已有归属子目录再建文件；新业务域达到 **2 个不同逻辑类型文件**（如 `service` + `ipc`、组件 + Hook/helper）或任意目录出现 **≥ 3 个同前缀文件**时，直接建子目录。
- 新增外部消息渠道必须独立建 `desktop/channels/<channel>/`。
- **前端测试目录硬门禁**：`frontend/src/` 下所有单测（`*.test.{ts,tsx}`）与组件浏览器测试（`*.browser.test.{ts,tsx}`）必须放在所属源码目录的直接子目录 `__tests__/` 内（如 `frontend/src/features/git/files/__tests__/quick-commit.browser.test.ts`），严禁平铺在源码同级目录、严禁嵌套 `__tests__/__tests__/`，且严禁移出所属业务域（保证 `scripts/e2e/affected-selector/planner.mts` 同桶保底持续生效）；该规则由 `scripts/checks/architecture.mts`（`checkFrontendTestPlacement`）机械拦截。

## 二、4 层逻辑拆分与量化红线

子目录内按逻辑类型分离职责，不把类型、纯工具和协议样板混入业务主流程：

- **业务主模块**（`service.mts`、`adapter.mts`、`<domain>.tsx`）：主流程编排、状态流转与主视图。
- **类型与常量**（`types.ts(mts)`、`*-types.mts`）：接口、DTO、Zod Schema、枚举与常量映射（不含可执行逻辑/IO）。
- **辅助与纯逻辑**（`helpers.ts(mts)`、`format*.mts`、`*-codec.mts`、`*-policy.mts`、`exec.mts`）：无状态纯函数与底层命令封装。
- **协议与适配**（`ipc.mts`、`server-client.mts`、`use-*.ts`、`router.tsx`）：IPC 绑定、事件分发、HTTP 封装与 Hook 桥接。

**三级行数治理与拆分红线**：

- 业务模块目标 **≤ 350–400 行**，受 `import-boundaries.mts` 三级行数治理约束（可用 `tsx scripts/checks/import-boundaries.mts --report` 查看明细）：
  - **业务软棘轮（`> 550` 行，`SOFT_LINE_RATCHET`）**：新增非测试业务源码超过 550 行直接阻断；已登记存量文件（上限均 `<= 600`）仅允许保持或缩减并输出 info 提示。
  - **业务零豁免红线（`> 600` 行，`RATCHET_LINE_LIMIT`）**：全仓禁止新增或留存超过 600 行的非管控业务模块，超过直接阻断。
  - **脚本棘轮（`> 800` 行，`SCRIPTS_RATCHET_LIMIT` / `SCRIPTS_LINE_RATCHET`）**：`scripts/` 下新增构建、打包、冒烟与评估脚本超过 800 行直接阻断；存量超限脚本只降不升（`scripts/checks/*.mts` 保持 `> 800` 软提示）。
  - **强制上限（`> 1200` 行）**：未登记的新文件超过 1200 行直接阻断；列入 `FILE_LINE_LIMITS` 的热点文件按各自上限强制报错。
- **单文件单一职责（SRP）硬红线**：
  - **禁止 `-and-` 复合命名**：任何非测试源码文件（含核心源码、`shared/i18n/catalogs/`、`examples/plugins/*/src/`）严禁使用 `*-and-*.{ts,tsx,mts,cts}` 命名，由 `import-boundaries.mts`（`evaluateSrpFileName`）机械拦截；出现“A 和 B”即说明职责混杂，必须拆分为独立文件。
  - **禁止大杂烩式 `helpers.ts` / `utils.ts`**：超过 150–200 行且混装多个子域职责（如同时放数据源配置、模型映射与 HTTP 客户端）的 `helpers.*`/`utils.*` 必须按职责拆分为具名模块（如 `sources.ts`、`http-client.ts`）。
  - **声明式免行数 ≠ 免职责**：列入 `DECLARATIVE_LINE_LIMIT_EXEMPTIONS` 的词条表、Schema、协议映射仅豁免行数上限，仍须按单一领域独立成文件，便于后续独立扩展。
- 单函数超过 120 行优先按职责拆出，严禁按行号机械切分；拆分 React Hook 后须复核每个 `useEffect` / `useCallback` 依赖数组，清除拆分遗留的冗余依赖。
- 业务主模块内出现 **> 3 个局部类型/Schema（或 > 40 行）** → 抽至 `types.*`；**> 2 个纯辅助函数（或 > 40 行）** → 抽至单一职责纯函数模块；协议绑定或子分支 **> 100 行** → 按分类拆分。

## 三、命名、门面与导入边界

- **去冗余命名**：目录表归属、文件名表逻辑类型（如 `desktop/host/files/service.mts` + `ipc.mts`）；仅主入口组件和样式表保留语义全名（如 `sidebar.tsx`、`sidebar.css`）。
- **薄门面与无环**：子域对外可通过薄 `service.mts` / `index.ts(x)` 复导出；**严禁同目录子模块反向导入 `./` 或 `./index`**，严禁循环依赖（`npm run check:deps` 拦截）。无兼容价值的历史转调薄壳及时清理。
- **路径别名与跨层边界**：前端用 `@shared/*`、`@features/*`、`@components/*`、`@/*`；Node/Electron 用 `#server/*`、`#shared/*`、`#desktop/*`。禁止 `../../` 及以上深层相对导入；跨 `features/<name>/` 或 `server/modules/<name>/` 只能经对方根 `index.ts(x)`；`shared/` 严禁反向依赖前端、`server/` 或 `desktop/`。

## 四、移动与重构防坑

- 大规模整理分两步提交：**Phase A（纯 `git mv` + 改路径）** 保留重命名历史，门禁通过后再做 **Phase B（逻辑拆解）**。
- 移动/重命名文件前全局排查 `tsc` 覆盖不到的路径：`scripts/checks/import-boundaries.mts`、`scripts/checks/architecture.mts`、`scripts/checks/i18n-exceptions.json`、`.claude/rules/*.md`、`AGENTS.md`、`package.json`、`frontend/src/styles.css`、`scripts/smoke/*.mts` 及 `tests/` 中的字符串入口。
- 拆分后用 `npm run check:headers -- --base <基线提交>` 校验文件头、`tsc --noUnusedLocals --noEmit` 清理残留导入，并仅对实际改动文件跑 `npx oxfmt --check`；若改动 `examples/plugins/*/src/`，必须同步执行 `npm run build:plugins && npm run check:plugins`；若改动 `scripts/checks/import-boundaries.mts`，必须补齐 `--self-test` 与 `tests/architecture-boundaries.test.ts` 回归用例。

## 五、构建与测试脚本（`scripts/`）拆分原则与门禁

构建、发行、冒烟与评估脚本是**线性编排器**，不应像业务代码那样按行号机械切碎，但也禁止长期堆成 1000–2000 行巨石。所有 `scripts/` 改动遵循以下 4 条原则，并由 `import-boundaries.mts`（`SCRIPTS_RATCHET_LIMIT = 800` + `SCRIPTS_LINE_RATCHET`）机械兜底：

1. **薄 CLI 入口 + 契约稳定（入口目标 `<= 300` 行）**：
   - 保留 `package.json`、CI 与文档引用的原入口路径与 CLI 参数契约不变，入口只负责参数解析、装配依赖、按阶段顺序编排、打印汇总与 `finally` 资源清理（参照 `scripts/linux/update-local.mts` + `local-update/`、`scripts/checks/ui.mts` + `ui/`）。
2. **按脚本形态采用固定目录骨架**：
   - **构建/发行流水线**（如 `scripts/linux/package/`）：按流水线阶段拆为 `inputs.mts`（参数/版本/哈希校验）、`stage-*.mts`（运行时与产物装配）、`verify.mts`（探针与身份断言）、`emit.mts`（清单与归档输出）。
   - **冒烟/E2E/Eval 驱动**（如 `scripts/p1-smoke/`、`scripts/evals/`、`scripts/smoke/<name>/`）：按三层拆为 `harness.mts`（进程启停、隔离临时 `HOME`/数据根、HTTP/Browser 封装）、`fixtures.mts` / `contracts.mts`（纯数据夹具与 Schema/断言，**严禁模块顶层执行 `spawn`/`fs`/`fetch`**）、`scenarios/<topic>.mts`（按用户旅程独立拆分的场景函数）。
   - **静态检查器**（`scripts/checks/`）：超过 800 行时拆为薄入口 `<name>.mts` + `<name>/{rules,evaluators,self-test}.mts`，且必须附带 `--self-test`。
3. **公共原语复用与环境隔离**：
   - 统一复用 `#shared/utils/async.js`（`sleepAbortable`、`parseSseBlocks`、`catchMissingFile`、`closeQuietly`、`cancelQuietly`、`ignoreAbortError`）与 `scripts/node-version.mts`（`readPinnedNodeVersion`），禁止跨脚本复制粘贴轮询、SSE 切分、Node 版本号或裸 `.catch(() => {})`。
   - 凡启动子进程、临时服务、浏览器或 Electron 的脚本，必须在 `try / finally` 释放临时目录、文件锁与精确子进程 PID，不得依赖宿主 `~/.bashrc`、`BASH_ENV`/`ENV` 或写死固定端口。
4. **拆分必须等价保活 & 棘轮同步收紧**：
   - 结构拆分 PR 只做等价搬运，不混入行为改动；拆完必须通过 `npm run check`、`npm run check:headers` 及 `--self-test` / `--help` / 受影响测试。
   - 凡 `SCRIPTS_LINE_RATCHET` 中脚本缩减后须同步下调上限；降至 `<= 800` 行时立即从表中移除。
