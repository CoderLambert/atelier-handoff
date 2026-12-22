# ADR: 声明式多语言 LSP 底座收敛、编译期精品工具锁文件与远期扩展红线（v3.1 定稿）

- **日期**：2026-12-22
- **状态**：已定稿（当前主线仅实施 M5–M6 纯多语言 LSP 底座；DAP 调试与 Tier 1 `hover-docs` 剥离为远期预留红线）
- **关联设计规范**：`docs/editor-extensions-architecture.md`（v3.1 可实施 Spec）
- **前置 ADR**：
  - `docs/decisions/2026-12-21-editor-extensions-architecture.md`（M1–M4 已落地于 `feat/editor-extensions-m1` @ `8fafebd7`）
  - `docs/decisions/2026-12-20-phase2b2-lsp-manager-monaco-editor-and-bridge.md`
  - `docs/decisions/2026-12-20-phase2b3-multilang-lsp-and-ide-workbench.md`
  - `docs/decisions/2026-12-16-workbench-plugin-system.md`

---

## 1. 问题与范围

### 1.1 已核实的存量缺陷（源码基线 @ `2bbaf8ff`）

在 M1–M4 及 11 个社区 LSP 落地后，经独立架构与安全复审，核实当前代码与初版 v3.0 草案存在 5 处必须优先清零的存量问题：

1. **工作区 `.bin` 直接执行残留（RCE 与 Windows `EINVAL` 隐患）**：`server/modules/lsp/registry.ts`（L102–L108 `detectExternalTypeScriptServer`）仍在扫描 `node_modules/.bin/{typescript-language-server,vtsls}` 并直接交给 `spawn`，绕过了 `resolveWorkspaceNodePackage` 的 `package.json#bin` + `realpath` + `process.execPath` 安全护栏。
2. **后端 LSP 崩溃时前端内置 Worker 未回退**：`frontend/src/components/code/monaco-mode-coordinator.ts`（L48–L59 `isBackendLspExtensionActive`）仅检查 `effectiveEnabled` 与 `installState`，未判断 `runtimeState === 'broken' || runtimeState === 'unavailable'`，导致后端 HTML/CSS/JSON LSP 异常退出进入冷却期时，前端内置 Worker 仍处于关闭态，形成无诊断无补全真空期。
3. **SSRF 后置校验与全内存解压上限**：`server/modules/editor-extensions/tarball-installer.ts`（L69–L94、L333–L339）仅检查 URL 字面量主机名且在 `fetch`（默认 `redirect: 'follow'`）响应返回后才校验 `response.url`，无法阻断首跳 SSRF 副作用与 DNS Rebinding（如 `127.0.0.1.nip.io`）；同时 `extractTarGzSafely`（L165–L259）采用全量内存 `Buffer.concat`（`MAX_TARBALL_BYTES = 120 MB`），无法承载 `clangd` / `jdtls` 等 180–450 MB 级原生二进制归档。
4. **跨项目根标准库 / 依赖 `Go to Definition` 全量丢失**：`server/modules/lsp/jsonrpc-client.ts`（L124–L137 `toProjectRelativePath`）丢弃所有不在 `projectRoot` 内的跳转 `Location`，且 `server/infra/attachments/files.ts` 拒绝读取项目根外部路径，导致 Go 标准库/`GOMODCACHE`、Rust `~/.cargo/registry`/sysroot、Python 外部 `site-packages`、C/C++ `/usr/include` 的定义跳转全部返回空。
5. **桌面发行打包脚本漏列 LSP 运行时依赖**：`scripts/linux/package.mts`（L114 `runtimeRoots`）与 `scripts/windows/package-helpers.mts`（L20 `WINDOWS_RUNTIME_ROOTS`）采用 `bundle: false` 显式拷贝白名单，目前遗漏了 `vscode-jsonrpc` 与 `vscode-languageserver-protocol`（开发态有根 `node_modules` 不报错，打包安装态启动即抛 `ERR_MODULE_NOT_FOUND`）；且打包器仅编译 `server/**/*.ts` 而不拷贝 `server/**/*.json`。

### 1.2 规模化瓶颈与本轮范围裁剪

继续扩充多语言支持面临两项核心瓶颈：(a) 每新增一门语言需同步修改 `shared/lsp/languages.ts`、Catalog、Adapter、Registry、前端语言推断与插件 `i18n.ts` 共 6 处；(b) 缺少原生预编译二进制流式安装器与 Monaco 未内置小众语言的词法高亮。

**范围裁剪决策（Focus-First）**：

- **纳入当前主线（M5–M6）**：纯多语言 LSP 声明式底座收敛、上述 5 处存量缺陷清零、小众语言受控词法高亮、构建期精品工具锁文件（20–30 门语言）与流式二进制直装器。
- **剥离归档为远期预留红线（暂不开发）**：通用 DAP 调试运行时（原 M7）与 Tier 1 `hover-docs` 框架富文档扩展。相关安全与协议约束保留在本 ADR 第 5 节与架构文档第 11 节，待独立专题启动时执行。

---

## 2. 查阅来源与代表性开源实现对比

1. **`mason-org/mason-registry` vs `neovim/nvim-lspconfig`**：
   - **核实事实**：`mason-registry` 的 `registry.json.zip` 仅描述包下载源（PURL、`asset`、`bin`），**不含** LSP 启动参数（如 `--stdio` / `server`）、`rootMarkers`、标准 `languageId` 与 `defaultSettings`（均位于 `neovim/nvim-lspconfig` 的 `lsp/*.lua`）；且多数 `pkg:github` 条目无 SHA-256 校验和，混杂 Node `zlib` 原生不支持的 `.tar.xz` 及 `pkg:openvsx`（`.vsix`）条目。
   - **取舍**：放弃运行时动态拉取 400+ `mason-registry`，改为开发维护期脚本辅助生成受控的 20–30 个精品工具锁文件（固化精确平台下载 URL + 实测 SHA-256 + 双语词条）。
2. **`shikijs/shiki`（`@shikijs/monaco` vs `shiki/core` + `shiki/engine/javascript`）**：
   - **核实事实**：`@shikijs/monaco` 的 `shikiToMonaco()` 会覆写全局 `monaco.editor.setTheme` 并强依赖内部 TextMate `ColorMap`，与本项目 `frontend/src/components/code/monaco-theme-sync.ts` 基于 CSS 变量动态生成的 `atelier-active`（6 套明暗主题，`rules: []`）直接冲突；同时默认 `oniguruma` 引擎需打包 ~620 KB WASM 并在严格 Electron CSP 下要求 `'wasm-unsafe-eval'`。
   - **取舍**：严禁使用 `shikiToMonaco`；改用 `shiki/core` + `createJavaScriptRegexEngine()`（纯 JS V8 `RegExp`，0 WASM），仅对 Monaco 无内置 Monarch 的小众语言按需动态导入单语言语法，并通过 Monaco 原生 `ITokensProvider` 映射标准语义 Token 名，交由 `monaco-theme-sync.ts` 统一渲染 6 套主题配色。
3. **`vuejs/language-tools`（`@vue/language-server` v2/v3 Hybrid Mode）与 `zed-industries/zed`（`crates/project/src/lsp_store.rs`）**：
   - **核实事实**：现代复合语言服务（如 Volar Hybrid Mode）需要客户端在活跃 LSP 实例间桥接 `tsserver/request` ↔ `tsserver/response`，仅靠静态 `initializationOptions` 无法工作；同时重型服务（`jdtls`、`rust-analyzer`、`ruby-lsp`）首次索引耗时可达 20–45s，且依赖动态 `workspace/didChangeConfiguration` + `workspace/configuration` 同步用户设置。

---

## 3. 候选方案对比

| 决策维度               | 被排除方案                                                      | 排除原因                                                                                                   | 采纳方案（v3.1）                                                                                                                                          |
| :--------------------- | :-------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **多语言工具索引**     | 运行时在线拉取 `mason-registry` 全量 400+ 清单                  | 缺启动参数、缺 SHA-256、含 `.xz`/`.vsix`、国内/离线易失败且过不了 `check:i18n`                             | **构建期策展 TypeScript 锁模块**（`server/modules/editor-extensions/curated-tools-lock.ts`，20–30 个精品工具，兼容 `package.mts` 编译且 100% 强哈希校验） |
| **多依赖 JS LSP 安装** | L2 调用本机 `npm install --prefix`                              | 违背桌面发行包“仅含 `bin/node` 无 `npm`”红线；引入 `postinstall` 供应链风险与 Windows `npm.cmd` `EINVAL`   | **砍掉 L2 `npm` 通道**：纯 JS LSP 通过 `companionPackages` 或预打包单包统一收口回 **L1 零 `npm` 直装**；L2 仅留极薄 `uv` / `go` 兜底                      |
| **小众语言前端高亮**   | `@shikijs/monaco` + Oniguruma WASM                              | 劫持全局 `setTheme` 击穿 6 套主题；WASM 体积大且触发 CSP 限制                                              | **受控 `shiki/core` + JS Regex 引擎 + 原生 `ITokensProvider`**（仅按需加载未内置小众语言，5,000 行大文件熔断）                                            |
| **前后端锁文件归属**   | 将平台下载 URL 与 SHA-256 放进 `shared/` 或存为 `server/*.json` | 放 `shared/` 撑大前端首屏包体；存 `server/*.json` 会被 `scripts/linux/package.mts` 漏拷导致安装态 `ENOENT` | **关注点分离 + `.ts` 锁模块**：`shared/lsp` 存底层语言描述符（无环 DAG），下载 URL 与 SHA-256 存 `server/.../curated-tools-lock.ts`                       |

---

## 4. M5–M6 核心工程决策

1. **声明式 `launchSpec` + 无后缀文件名匹配 + 4 个正交具名 Hook**：
   - `shared/lsp/language-descriptors.ts` 维护最底层语言描述符（含 `extensions` 与无后缀 DSL 的 `filenames`，覆盖 `Dockerfile`、`Makefile`、`CMakeLists.txt` 等），驱动 `LspManager.findAdaptersForPath`（后缀 + `basename` 双匹配）与前端单源派生。
   - `server/modules/lsp/generic-adapter.ts` 统一承载 85% 标准语言，仅通过 `server/modules/lsp/hooks/` 开放 4 个具名钩子：`resolveRootOverride`、`prepareSpawn`、`enrichInitOptions` 与 `attachSessionBridge`。其中 M6 接入 Vue 时**锁定 `@vue/language-server@2.2.x` 单进程模式**（`vue: { hybridMode: false }` + `typescript.tsdk`，注：v3.0+ 已移除非混合模式），不在 M6 编写跨进程 `tsserver/request` 转发。
2. **受控只读外部依赖 / 标准库跳转闭环（`@external/` 瞬态虚拟路径协议）**：
   - 服务端将命中 `AllowedExternalReadRoots`（`realpath` 复核并强制剔除 `.ssh`/`.aws`/`.env*`/`$ATELIER_DATA_DIR`）的本地 `file://` 目标编码为 `@external/<normalizedPosixAbsPath>`（Windows 盘符统一小写无编码如 `@external/c:/...`）；前端统一改用 `monaco.Uri.from` 封装 `buildAtelierModelUri`（彻底替换易被 `?`/`#` 截断的 `Uri.parse` 拼接）；
   - 利用 `runtime-routes.ts` 中 `createLspRoutes` 先于 `projectRoute` 的挂载顺序，在 `server/http/lsp/routes.ts` 窄拦截 `GET /api/projects/:projectId/file?path=@external/...`（静默忽略 `sessionId` 参数、固定按 `projectId` 校验项目白名单，既防跨会话绕过又兼容 worktree/sideChat 会话内正常跳转，`server/app.ts` 0 改动）；`monaco-lsp-bridge.ts` 对 `@external/` 模型短路返回 `null`（不发任何二次 LSP 请求），且 `editor-tabs-store.ts` 不持久化 `@external/` 瞬态标签，杜绝重启后冷启动 `403` 死标签。
3. **SSRF DNS 绑定防护与流式 `release-installer.ts`**：
   - 统一经 `network-guard.ts` 执行 `redirect: 'manual'` 逐跳校验（上限 5 跳，先 `new URL(location, currentUrl)` 归一化；官方白名单源若 302 跳往非白名单域名直接拒绝；自定义源在无代理直连时经 `node:https` 自定义 `lookup` 绑定已验 IP，存在 `HTTPS_PROXY` 时显式交由企业代理解析并保留 HTTPS + 字面量内网拦截 + 强 SHA-256 校验）。
   - `release-installer.ts` 采用流式边下边算 SHA-256 与流式落盘解包（支持 `.tar.gz`、单文件 `.gz`、`.zip`，常驻内存 `< 16 MB`）；修复 `EditorExtensionService` 现有 `install`/`uninstall` 顺序反置缺陷，强制**先 `await disposeServer` 释放进程句柄再写删磁盘**，彻底兼容 Windows 文件锁。
4. **严守仓库模块与体积红线**：
   - 存量超限文件（`jsonrpc-client.ts` 1,609 行、`manager.ts` 919 行、`server/app.ts` 355/360 行）零逻辑堆积，新增能力全部拆为 `< 350` 行独立职责子模块；Shiki 动态导入确保主包 `index` / `workspace` 零字节增长且无 `INEFFECTIVE_DYNAMIC_IMPORT`。

---

## 5. 远期预留架构与安全红线（当前不开发，专题启动时强制执行）

1. **通用 DAP 调试运行时红线**：
   - **工作区信任审批**：首次执行或修改项目内 `.vscode/launch.json`（含 `runtimeExecutable`、`env`、平台块、`preLaunchTask`）必须经宿主统一审批服务明文确认后按内容指纹放行，严防恶意仓库一键 RCE。
   - **复合会话与反向请求**：`DapSessionManager` 须原生支持父子会话树（承载 `@vscode/js-debug` 的 `startDebugging` 反向请求）与 `runInTerminal`（桥接宿主 `node-pty`）。
   - **防抢占与整树清理**：回环 TCP 必须绑定 `127.0.0.1:0` 由 stdout 解析端口建连（禁先探口后重绑的 TOCTOU）；停止调试区分 `launch`（`terminateDebuggee: true`）与 `attach`（`false`），超时按 POSIX 进程组 `-pid` / Windows `taskkill /T /F` 清理整棵进程树。
2. **Tier 1 `hover-docs` 与沙箱可视化扩展红线**：
   - **精准消歧**：须结合词法前缀过滤（排除非命名空间 `.method` 与对象键 `key:`）及文件头部 `importSources` 匹配，杜绝 `app.use` / `{ cache: true }` / 多库同名 `useForm` 误报。
   - **零外网追踪信标**：渲染 `IMarkdownString` 强制 `isTrusted: false`，校验与渲染双层剥离 `!\[.*?\]\(.*?\)` 图片语法及内嵌裸链接，防止鼠标悬停触发外网隐私追踪请求。

---

## 6. 验证计划与回退条件

- **验证标准**：
  1. 全量门禁通过：`npm run format:check`、`npm run check`、`npm run check:plugins`、`npm run desktop:build`（核验 Vite 分包无告警且低于预算）、`npm run check:headers -- --base origin/main`。
  2. 新增针对性 TDD 单测：覆盖 `.bin` 恶意脚本不触发执行、`broken` 状态自动回退 Monaco 内置 Worker、SSRF 302 跳私网与 DNS 解析私网拦截、流式解压超限中止与 Windows 占用先停后换、项目外标准库只读跳转及敏感路径 `403` 拦截、Shiki 5,000 行大文件熔断与 6 套主题切换。
- **回退路径**：所有锁文件安装产物与缓存均隔离于 `$ATELIER_DATA_DIR/editor-extensions/`，无 SQLite Schema 变更；单一扩展或 Shiki 词法器停用即可毫秒级 `dispose()` 回退至 M4 基线行为。
