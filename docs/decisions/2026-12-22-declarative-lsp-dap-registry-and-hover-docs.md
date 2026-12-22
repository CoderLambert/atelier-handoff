# ADR: 声明式多语言 LSP/DAP 工具注册表与分层插件文档扩展（v3.0 演进）

- **日期**：2026-12-22
- **状态**：已定稿（待按 M5–M7 分阶段 TDD 实施）
- **关联设计规范**：`docs/editor-extensions-architecture.md`（v3.0）
- **前置 ADR**：
  - `docs/decisions/2026-12-21-editor-extensions-architecture.md`（M1–M4 已落地于 `feat/editor-extensions-m1` @ `8fafebd7`）
  - `docs/decisions/2026-12-20-phase2b2-lsp-manager-monaco-editor-and-bridge.md`
  - `docs/decisions/2026-12-16-workbench-plugin-system.md`

---

## 1. 背景与待解决的规模化瓶颈

截至 `feat/editor-extensions-m1`（`8fafebd7`），宿主已完成 M1–M4 编辑器扩展体系、TypeScript 完整 Quick Fix / Refactor（`executeCommand` / `applyEdit` / `CreateFile`），并接入了 11 个社区成熟 LSP（TypeScript、Python/Pyright、Ruff、Go `gopls`、Rust `rust-analyzer`、HTML/CSS/JSON、YAML、C/C++ `clangd`、Java `jdtls`）。但继续扩展更多语言以及接入 DAP（Debug Adapter Protocol）时暴露出三个结构性瓶颈：

1. **逐语言手写成本线性增长**：每新增一门语言需同步改动 `shared/lsp/languages.ts`、`shared/editor-extensions/catalog.ts`、`server/modules/lsp/community-adapters.ts`、`registry.ts`、`frontend/src/components/code/monaco-lsp-bridge.ts` 与插件 `i18n.ts` 共 6 处。
2. **原生二进制与多依赖包安装通道单一**：现有 `tarball-installer.ts` 仅支持零运行时依赖的自包含 npm 单包（如 `pyright`、`typescript-language-server`、`@tailwindcss/language-server`），无法直接托管安装 GitHub Release 预编译二进制（`ruff`、`clangd`、`rust-analyzer`、`zls`、`codelldb`）或带多依赖的 npm/Go/Python 工具。
3. **未来 DAP 与框架级富文档客制化缺乏统一扩展面**：如果为每门语言单独实现调试器会重复走 LSP 的老路；同时，诸如“React 18/19 官方文档精解与直达链接”“团队组件库悬停说明”这类高附加值客制化能力超出纯 LSP 范畴，需要在不破坏 Tier 1 插件沙箱安全的前提下开放声明式扩展点。

---

## 2. 成熟方案复用矩阵（Mature-Solution-First）

所有边界问题均优先复用社区或仓库已有成熟方案，严禁手写解析器或重造大而全包管理器：

| 领域 | 复用的成熟方案 / 依赖 | 替代掉的自研风险 |
| :--- | :--- | :--- |
| **多语言工具元数据** | 开源 **`mason-org/mason-registry`** 每日构建产物（`registry.json.zip`） | 避免人工整理与维护 400+ 语言的包名、平台下载链接与二进制入口 |
| **归档解压与校验** | 仓库已有 **`yauzl@3.4.0`**（ZIP 解压）+ 现有 `tarball-installer.ts`（USTAR/PAX/LongLink + SHA-512/256 + 路径穿越/软链拦截） | 零手写 ZIP 解析器，复用已验证的防逃逸与原子目录切换机制 |
| **小众语言词法高亮（层 1）** | **`shiki` + `@shikijs/monaco`**（按文件打开懒加载 200+ TextMate 语法） | 避免为 Zig / Vue / Svelte / Prisma / Nix / TOML 手写 Monarch 正则 |
| **LSP / DAP 协议类型与传输** | 仓库已有 **`vscode-jsonrpc@10.0.2`**、**`vscode-languageserver-protocol@3.18.7`**，M7 引入官方 **`@vscode/debugprotocol`** | 严守微软官方标准协议类型与 JSON-RPC 帧解析 |
| **调试启动配置** | 官方 **`jsonc-parser`** 直接读写标准 **`.vscode/launch.json`** | 零私有调试配置发明，直接兼容 VS Code 项目生态 |

---

## 3. 候选路线对比与决策结论

| 候选路线 | 覆盖能力与维护成本 | 安全边界与架构契合度 | 结论 |
| :--- | :--- | :--- | :--- |
| **路线 A（纯宿主声明式 Registry）** | 85% 标准社区语言 LSP/DAP 零代码接入，消费 `mason-registry` | 安全收敛，但无法承载 React 增强文档、团队组件库或私有 DSL | **作为底座采纳** |
| **路线 B（兼容 VS Code `.vsix` / Open VSX）** | 需维护完整 `vscode.*` Extension Host 垫片，体量重且 Pylance/cpptools 有闭源协议限制 | 与 Atelier 插件体系与 Agent 共享 LSP 事实源冲突 | **继续排除** |
| **路线 A + C（声明式底座 + 分层插件扩展口）** | 底座 = A；上层开放 Tier 1 静态 `hover-docs` 与 Tier 2 `monaco-feature` | 95% 通用语言零手写 + 5% 框架富文档/私有生态可控扩展，零返工 | **采纳** |

### 核心工程决策（针对 4 大边界情况）

1. **四级安装与探测策略（不造全能包管理器）**：
   - **L1 零依赖托管直装（首选）**：自包含 npm 包走现有 `tarball-installer.ts`；原生预编译二进制走轻量 `release-installer.ts`（GitHub Release `.tar.gz`/`.zip` + `yauzl` + SHA-256 校验 + 路径穿越/软链拦截 + 原子切换）。
   - **L2 本机工具链隔离安装（不污染全局）**：多依赖 npm 包（如 `vscode-langservers-extracted`、`yaml-language-server`、`@vue/language-server`）在检测到本机 `npm` 时安装到隔离目录 `dataDir/editor-extensions/packages/<id>/`（`--prefix` + `--no-audit` + `--no-fund`）；Go/Python 工具按本机 `go`（`GOBIN`）或 `uv`/`python -m venv` 隔离安装，统一落盘 `install-receipt.json`。
   - **L3 工作区本地优先**：`resolveWorkspaceNodePackage`（严禁直接 `spawn node_modules/.bin/*`）与项目 `.venv` 始终优先于托管与全局版本。
   - **L4 优雅降级**：缺失重型运行时（如 JDK 17+ / Go）时不阻塞编辑，在扩展卡片中展示缺失的前置依赖与按 OS 区分的一键复制安装命令，装完点击“重新检测”即热启。
2. **「声明式主干 + 具名 Hook」隔离 15% 复杂语言特例**：
   - `server/modules/lsp/generic-adapter.ts` 提供唯一通用 `createGenericLspAdapter(manifest)`，从 `manifest.launchSpec` 读取 `rootMarkers`、`args`、`initializationOptions`、`defaultSettings`、`workspacePackageName`。
   - `server/modules/lsp/hooks/` 维护极小的具名 Hook 表，仅开放 3 个正交钩子：`resolveRootOverride`（如 Go `go.work` 优先于内层 `go.mod`）、`prepareSpawn`（如 Java `-data <dataDir>/lsp-cache/jdtls/<hash>`、Rust `detachedFiles`、TS `tsserver`/`ts7-native` 双引擎）、`enrichInitOptions`（如 Vue Volar Hybrid Mode 挂载 `@vue/typescript-plugin`）。
3. **前端两层分工清晰 + 内置 Worker 自动容错**：
   - **层 1（词法高亮与基础编辑）**：Monaco 内置 Monarch 语言 + `@shikijs/monaco` 懒加载补齐小众语言高亮；
   - **层 2（语义智能）**：后端统一 LSP；`MonacoModeCoordinator` 在后端 `lsp.html`/`lsp.css`/`lsp.json` 启用且正常时让权内置 Worker，一旦后端禁用、未安装或进入 `broken` 冷却态自动无损回退内置 Worker。
4. **Tier 1 安全 `hover-docs` 扩展点（解决 React 等框架客制化文档）**：
   - 在 `shared/editor-extensions/contributions.ts` 中为 Tier 1（`sandboxed`）新增纯静态 JSON 贡献点 `hover-docs`（零脚本执行、条数与体积封顶、`docUrl` 强制 `https://` 白名单校验、按 `matchDeps` 与语言激活），前端 `contributedHoverDocsExtension` 将中文精解、避坑示例与官方文档链接追加至 Monaco Hover 卡片。
5. **DAP 调试底座统一复用**：
   - `editorExtensionKinds` 预留 `'dap-adapter'`；M7 基于 `@vscode/debugprotocol` 实现通用 `DapSessionManager`（支持 `stdio` 与本地回环随机端口 `TCP`），用 `jsonc-parser` 读写 `.vscode/launch.json`（缺失时按项目特征生成标准模板），`preLaunchTask` 复用宿主受控终端/任务通道。

---

## 4. 安全红线与回退路径

- **安全红线不变**：
  1. 严禁直接 `spawn` 工作区 `node_modules/.bin/*`；工作区 JS 入口一律走 `resolveWorkspaceNodePackage`（`package.json#bin` + `realpath` + `isPathInside` + `process.execPath`）。
  2. 所有远程下载（npm tarball、GitHub Release、`mason-registry` 索引）强制 HTTPS + SSRF 私网/回环拦截 + SHA-256/512 完整性校验 + 解压路径穿越/软链拦截。
  3. Tier 1 `sandboxed` 插件严禁声明 `lsp-server` / `dap-adapter` / `formatter` 子进程，`hover-docs` 的 `docUrl` 仅允许 `https://` 且禁止 `javascript:`/`data:` 等协议。
- **回退路径**：所有托管包与同步索引均隔离在 `$ATELIER_DATA_DIR/editor-extensions/`，无 SQLite 破坏性变更；单一语言或插件停用即可毫秒级 `dispose()` 并恢复内置默认行为。
