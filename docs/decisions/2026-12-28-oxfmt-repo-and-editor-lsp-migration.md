# 代码格式化器迁移至 Oxfmt（仓库门禁 + 编辑器常驻 `oxfmt --lsp`）

## 背景与问题

1. **全量门禁瓶颈**：迁移前 `npm run check` 在全仓 ~3,112 个文件上的 `format:check`（Prettier 3.10.1）冷跑耗时高达 **70.70s**，占完整冷门禁总耗时（~110s）的 60% 以上；同时为了规避 Prettier 过慢，仓库额外维护了 192 行自研增量目标筛选脚本 `scripts/check-runner/format-targets.mts` 与 `cache-guard` 里的 `format` 缓存域。
2. **工具链双轨与编辑器延迟**：Atelier 本身既是工程代码仓，又是面向任意外部项目的通用 IDE / Agent 工作台。此前编辑器运行时默认使用 `formatter.prettier`（工作区子进程冷启动 ~500–800ms，托管进程内 ESM API ~15–40ms），既存在与本仓 Oxfmt 迁移后的双工具漂移风险，又缺少对 TOML/Vue/Svelte/Astro 等现代语言的开箱即用格式化覆盖。

## 架构决策（分场景统筹方案）

基于“本仓工程效率”与“外部仓库兼容性”两类场景的差异，采用**分场景统筹、配置驱动路由**方案：

1. **仓库级格式化与 CI 门禁（PR #94）**：
   - 全仓迁移至 `oxfmt@0.85.0` 与单一配置 `.oxfmtrc.json`（`printWidth: 100`、`singleQuote: true`、`sortPackageJson: false`，继承原 `.prettierignore` 规则）。
   - 删除 `scripts/check-runner/format-targets.mts` 与 `cache-guard.mts` 中的 `format` 缓存域（`MANIFEST_SCHEMA_VERSION` 升至 `2`），`scripts/run-check.mts` 直接全量执行 `oxfmt --check`。
   - 从根 `package.json` 彻底移除未使用的 `devDependencies.prettier`。

2. **编辑器默认格式化引擎：专用常驻 `oxfmt --lsp` 会话池（PR #95 + 独立复审加固）**：
   - 在 `shared/editor-extensions/catalog-formatters.ts` 新增 `formatter.oxfmt`（`defaultEnabled: true`，覆盖 17 种语言：TS/TSX/JS/JSX/JSON/JSONC/CSS/SCSS/LESS/HTML/Markdown/YAML/GraphQL/TOML/Vue/Svelte/Astro），同步在 `shared/lsp/language-descriptors.ts` 为 `vue`/`svelte`/`astro` 补充 `formattable: true`。
   - **不选 `oxfmt.format()` 进程内 JS API**：官方类型声明明确其不自动发现 `.oxfmtrc.json` / `.editorconfig`，强行使用需自研配置解析器。
   - **不混入通用 `LspManager`**：避免与 `tsserver`、`vscode-html/css/json-language-server` 争夺 `textDocument/formatting` 路由及污染前端 `kind === 'formatter'` 让权逻辑。
   - **采用独立 `server/modules/lsp/formatter/oxfmt-lsp-pool.ts`**：直接基于 `vscode-jsonrpc/node` + `vscode-languageserver-protocol` 维护按 `(projectId, projectRoot, binary)` 复用的常驻 `oxfmt --lsp` 进程池（LRU 上限 8、5 分钟空闲 TTL 自动回收、单客户端串行队列、零 chokidar 监听开销、不声明 `workspace.configuration` 以消除首包竞态）。
   - **生命周期与超时加固**：`initialize`、`format`、`dispose` 全链路实施 `Promise.race` + `AbortSignal` 超时拦截与 `SIGKILL` 强制回收，并将 `disposeOxfmtLspPool()` 接入 `server/app.ts` `shutdownTasks`；对 JSON-RPC 业务错误（`ResponseError`，如编辑中的语法错误）保留存活会话，避免频繁冷重启；传输/进程异常时立即驱逐并无缝回退 `--stdin-filepath` 子进程。

3. **外部项目兼容性：Project-Config-First Routing + Prettier 降级按需兜底**：
   - 将 `formatter.prettier` 降级为 `defaultEnabled: false`（不启用时零磁盘、零内存、零打包体积开销），外部项目含 `.prettierrc*` / `prettier` 依赖（特别是自定义 Prettier 插件）时仍由推荐器提示并可一键开启。
   - `server/modules/lsp/formatter/format-document.ts` 按项目配置优先排序候选：
     1. 存在 `biome.json(c)` → **`formatter.biome`**；
     2. 存在 `.oxfmtrc.json(c)` / `oxfmt.config.*` → **`formatter.oxfmt`**；
     3. 无 `.oxfmtrc*` 且存在 `.prettierrc*` / `prettier.config.*`（且已启用 Prettier）→ **`formatter.prettier`**；
     4. `.toml` 文件 → **`formatter.taplo`** 优先，未安装/未启用时由 `formatter.oxfmt` 兜底；
     5. 其余默认情况 → **`formatter.oxfmt`**。

4. **零-npm 托管安装器多平台 N-API 绑定锁步安装**：
   - `oxfmt` 依赖 JS 主包 + `tinypool` + 当前平台唯一一个 `@oxfmt/binding-<platform>` 原生包。
   - 新增 `server/modules/editor-extensions/platform-binding.ts`（支持 Linux `glibc`/`musl` 自动探测）并扩展 `tarball-installer.ts` 支持 `optionalPlatformBindings`，在安装主包后按 `meta.version` 同版本锁步下载并校验（HTTPS/SSRF + SHA-512 + `isPathInside`）单平台绑定包至 `node_modules/@oxfmt/binding-*`。

## 量化收益对照

| 指标维度 | 迁移前（Prettier 3.10.1） | 迁移后（Oxfmt 0.85.0 + `oxfmt --lsp`） | 收益 |
| :--- | :--- | :--- | :--- |
| **全仓 `format:check`（~3,114 文件）** | 70.70s（冷跑） | **1.05s – 1.29s**（独立 CLI **0.51s – 0.65s**） | **提速 ~55x – 67x** |
| **冷门禁总耗时（`npm run check --no-cache`）** | ~110s | **39.35s** | **缩短 ~64%** |
| **热缓存门禁总耗时（`npm run check`）** | 受 Prettier 拖累需维护增量账本 | **13.43s – 18.48s**（全量 `oxfmt --check` 仅 1.1s） | 删除 192 行自研增量格式脚本与缓存域 |
| **编辑器 Format on Save 响应** | 工作区子进程 ~500–800ms / 托管进程内 ~15–40ms | 常驻 `oxfmt --lsp` **~2–10ms**（冷启+双次请求实测 **83ms**，原生字符级最小编辑） | **保存无感、光标与撤销栈保真度更高** |
| **默认支持语言覆盖** | 13 种 | **17 种**（新增 TOML、Vue、Svelte、Astro） | 覆盖面扩大 + 内置 Import/Tailwind 排序能力 |
| **根仓库依赖面** | 同时维护 Prettier + 增量缓存代码 | 彻底移除 `devDependencies.prettier` | 仓库与编辑器单一引擎、单一配置对齐 |

## 验证与回退

- **独立代码复审闭环**：由独立只读审查子代理全上下文复审 `06f59b01..4fa5fb97`，修复全部 4 项 Important（`shutdownTasks` 接入 `disposeOxfmtLspPool`、`initialize`/`format` 超时竞态强制回收、`vue`/`svelte`/`astro` 补齐 `formattable: true`）及 3 项 Minor（`ResponseError` 会话保活、打包排除正则补齐 `\.?`、补齐 LSP 故障回退与 `optionalPlatformBindings` 锁步安装端到端测试）。
- **验证门禁**：`npm run check`（11/11 PASS）、`npm run check:headers -- --base origin/main`、服务端/安装器/E2E 单测及前端 Monaco 扩展协同单测全绿。
- **回退策略**：仓库级可恢复 `.prettierrc.json` / `.prettierignore` 并将 `package.json` 的 `format` 脚本切回 Prettier；编辑器运行时 `formatter.prettier` 与 `prettier-in-process.ts` 已完整保留，随时可在扩展面板启用。
