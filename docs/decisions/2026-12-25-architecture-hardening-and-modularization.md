# 架构安全加固与模块化演进决策（Architecture Hardening & Modularization）

- **状态**：已立项（待分波次实施）
- **日期**：2026-12-25
- **基线提交**：`feat/terminal-hardening` @ `b0cb2cf0`（SQLite `LATEST_SCHEMA_VERSION = 32`）
- **配套开发计划**：[架构安全加固与模块化演进实施计划](../superpowers/plans/2026-12-25-architecture-hardening-and-modularization.md)

---

## 一、问题与范围

### 1.1 实测基线与 7 模块风险全景

对 `atelier-handoff` 全仓 8 大目录（`shared`、`packages`、`server`、`frontend/src`、`examples/plugins`、`desktop`、`tests`、`scripts`）共 **2,263** 个源码文件（`>400` 行 422 个、`>800` 行 111 个、`>1000` 行 74 个，最大文件 [examples/plugins/api-studio/src/client/styles.css](../../examples/plugins/api-studio/src/client/styles.css) 达 **8,489** 行）进行零信任只读交叉核验，总体架构健康度校准评分为 **3.4 / 5.0**。

**自动化门禁与测试基线实测：**

| 检查项                                        |               实测结果               | 关键发现                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------- | :----------------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                               |              退出码 `0`              | `check:architecture`（7 rule scopes + 动作/插件注册表 + DB 例外）、`check:deps`（`server shared desktop` 844 模块 / 3,877 依赖；`frontend/src` 1,241 模块 / 5,811 依赖）、`check:query`（0 legacy）、`check:type-safety`（0 `apiLegacy`，2 `doubleAssertions`）、`check:i18n`、`check:ui --self-test`、`tsc` ×4 全通过；`[line-limit soft warnings: 166 files > 400 lines]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `npm run check:plugins`                       | **退出码 `1`（标准检出 / CI 环境）** | `tsc --noEmit -p examples/plugins/tsconfig.json` 通过，但 `build-plugins.mts --check` 在标准本地检出与 CI `npm ci` 下失败：`[build:plugins] api-studio (worker): worker/index.mjs is out of date`。**精确根因**：入仓 [api-studio/worker/index.mjs](../../examples/plugins/api-studio/worker/index.mjs#L42) 残留 **85 行** `"../../../tmp/atelier-deps/node_modules/yaml/..."(exports) {`（在同类仓外 `/tmp/atelier-deps` Worktree 下实测返回 `0`，但在标准 `node_modules` 下必返回 `1`）；[scripts/build-plugins-normalize.mts](../../scripts/build-plugins-normalize.mts#L9,L22-L25) 仅归一化 `// ...` 注释行，漏掉了 esbuild CJS 打包生成的 `__commonJS` 字符串属性键。且除 `api-studio` 外，其余 6 插件 `worker/index.mjs`、`code-explorer-ide/worker/{search-utils.mjs,ai-activity-utils.mjs}`（433/148 行）与 `todo-kanban/ui/app.mjs` 为手写运行时 `.mjs`，脱离 TS 编译与构建门禁 |
| `npm run check:headers -- --base origin/main` |              退出码 `0`              | 189 个变更源文件维护头全通过                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `tests/**/*.test.ts`                          |             `283 / 283`              | 全部位于顶层，无嵌套目录漏跑                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `frontend/src/**/*.test.{ts,mts,tsx}`         |            **`85 / 122`**            | [scripts/run-frontend-tests.mts](../../scripts/run-frontend-tests.mts#L13-L19) 窄 glob 静默漏跑 **37 个（30.3%）**；逐文件实测：**35 个通过**、**1 个断言腐烂**（[frontend/src/app/plugins/plugins.test.ts](../../frontend/src/app/plugins/plugins.test.ts#L2179)）、**1 个集成测试打包报错**（[frontend/src/features/inspector/settings/plugins/plugin-settings.test.ts](../../frontend/src/features/inspector/settings/plugins/plugin-settings.test.ts#L27-L96) 依赖 Chromium 且 esbuild 解析 `monaco-vim` -> `monaco-editor/esm/vs/editor/editor.api` 失败）                                                                                                                                                                                                                                                                                                                          |

**7 模块健康度评分与核心风险密度：**

| 模块                       |  校准评分   | 核心漂移点与结构张力                                                                                                                                                                                                       |
| -------------------------- | :---------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. 规范文档与自动化门禁    | **3.9 / 5** | 根 `DESIGN.md`（47 行）与 `frontend/DESIGN.md`（84 行）双真相源冲突；`genui.md`/`repo-structure.md` 脱离 `architecture.mts`；166 软告警无分级且重复计数；`ui.mts` 漏检 `outline: none`                                     |
| 2. 共享契约与跨端模型      | **4.2 / 5** | 2 处纯重复手写 DTO（`VoiceTranscribeResult`、`LspLogEntry`）+ 1 处跨层同名异义冲突（`TelegramDeliveryResult`）；`voiceTranscribeResultSchema` 违规使用 `z.strictObject`；`validateUiSpec` 单函数 353 行                    |
| 3. 后端分层与持久化边界    | **3.3 / 5** | `scan-local` 绕过本地插件禁用门禁；`worker-host` 缺 `child.on('error')`；重复手写 639 行两套 TAR 解析器且 `.tar.xz` 死代码静默吞错；插件 PTY 泄漏宿主 `.env` 密钥；`server/runtime/` 29 处深引 `modules/` 内部             |
| 4. 前端宿主壳与状态源      | **3.1 / 5** | 3 处终端快捷命令双重 `JSON.stringify`；`trusted-loader.ts` 大面积缺失权限与路径校验；`app/events.ts` SSE 重连漏刷 `ticketKeys`/`pluginKeys` 且存在 180ms 忙等循环；2,074 行 `branch-wave-dialog.tsx` 耦合于 `app/browser/` |
| 5. 前端 Feature 与 UI 系统 | **3.6 / 5** | 官方插件目录硬编码旧 feature 分支 404 风险；`ui.mts` 白名单过宽；`terminal-theme.ts` 固定暗色却伴随空转 `MutationObserver`；4 个高频样式表缺 `:focus-visible`；局部业务静默吞错                                            |
| 6. 插件体系与示例插件      | **3.1 / 5** | `check:plugins` 脱离主门禁且产物已实际漂移；`api-studio` 4 处 fail-open + `apifox-sync` 裸 `fetch` + DNS Rebinding/IPv6 绕过；`code-explorer-ide` Worker ReDoS 与 Watcher 泄漏；跨插件总线无可见性约束                     |
| 7. 桌面端、测试与工程基建  | **3.0 / 5** | Telegram 未配对陌生人触发付费语音 STT 并可能回显明文 Bot Token；37/122 前端单测漏跑（含 2 个真实失败）；内嵌浏览器 `onBeforeRequest` 崩溃与非 Vimium 分区子资源缺隔离；`openwiki-update.yml` 高权限含密钥无锁装包          |

### 1.2 必须统筹解决的 P0 / 合入阻断故障与 6 大系统性根因

**4 项全仓 P0 故障与高危绕过 + 1 项分支合入阻断集合：**

1. **终端快捷命令双重 `JSON.stringify` 100% 报错**：[frontend/src/api/client.ts](../../frontend/src/api/client.ts#L51-L52) 对非 `rawBody` 统一序列化 `options.body`，而 [use-upsert-quick-command.ts](../../frontend/src/use-query/terminal/use-upsert-quick-command.ts#L19-L25)、[use-prepare-quick-command-run.ts](../../frontend/src/use-query/terminal/use-prepare-quick-command-run.ts#L17-L23)、[use-migrate-quick-commands.ts](../../frontend/src/use-query/terminal/use-migrate-quick-commands.ts#L41-L44) 再次 `JSON.stringify`，后端 [server/http/body.ts](../../server/http/body.ts#L20) 仅解析一次返回 `string`，[server/http/terminal/routes.ts](../../server/http/terminal/routes.ts#L79,L93,L103) 传入 Zod `.parse()` 必抛 HTTP 400 `ZodError`。
2. **本地插件禁用门禁被 `scan-local` 完全绕过**：[server/http/plugins/routes.ts](../../server/http/plugins/routes.ts#L101-L104) → [installer-service.ts](../../server/modules/plugins/external/installer-service.ts#L98-L106,L413-L416) → [local-loader.ts](../../server/modules/plugins/external/local-loader.ts#L238-L265) 未检验 `ATELIER_ENABLE_LOCAL_PLUGINS=1` 或桌面原生目录选择器授权，即执行目录枚举（深度 5 / 2,000 目录）并无条件将扫描结果 `realPath` 写入 `authorizedLocalPaths`，随后 `preview`/`install` 即可绕过 `LOCAL_PLUGINS_DISABLED`。
3. **Telegram 未配对陌生人触发付费语音转写 + 明文 Bot Token 泄漏**：[desktop/channels/telegram/polling-handlers.mts](../../desktop/channels/telegram/polling-handlers.mts#L128-L130,L139-L160,L200-L201) 中 `isOwnerPrivate` 仅判定 `private && from.id === chat.id`（任何陌生私聊均满足），在 `dispatch`/`admitTelegram`/`PairingGuard` 执行前即下载 ≤6 MB 音频并调用付费 Gemini STT；且 L128 将明文 Bot Token 拼入无超时请求 URL，异常时 L157–158 / L200–201 将原始 `error.message` 回传聊天窗口，违背 [callback-codec.mts](../../desktop/channels/telegram/callback-codec.mts#L87) 自身脱敏要求。
4. **`check:plugins` 与 37 个前端测试脱离自动化门禁**：主门禁与 CI 未执行 `check:plugins`（`api-studio/worker/index.mjs` 在标准检出下已漂移失败），`run-frontend-tests.mts` 漏跑 30.3% 前端单测并掩盖了 2 个现存失败。
5. **`feat/terminal-hardening` 分支近期合入阻断项（`65453c46..b0cb2cf0`）**：
   - **`[Critical]` 快捷命令模板二次替换 Shell 引号逃逸**：[shared/terminal/quick-commands.ts](../../shared/terminal/quick-commands.ts#L363-L370) `renderQuickCommandLine` 循环调用 `replaceAll`，若前序参数值包含后续占位符（如 `a="{{b}}"`、`b="x; id"`），会在已转义的单引号内部再次展开导致引号提前闭合触发命令注入；
   - **`[Important]` `quick_command_run` 在 `target="terminal"` 审批后缺脚本正文 TOCTOU 复核**：[quick-command-tools.ts](../../server/modules/runs/mcp-tools/quick-command-tools.ts#L288-L309) 未像后台分支（L311–328）那样在审批通过后复核磁盘脚本正文（覆盖 `project | global` 脚本）；
   - **`[Important]` `QuickCommandsStore` 并发写锁、非原子落盘与校验顺序倒置**：[server/modules/terminal/quick-commands.ts](../../server/modules/terminal/quick-commands.ts#L299-L310,L444-L471) 缺少按目录串行写锁、直接 `writeFileSync` 覆盖 `manifest.json`、L444 在 L449 `terminalQuickCommandSchema.parse()` 之前写入 `0o755` 脚本，且 L260/268 等 `readLayer` 损坏吞错无告警日志；
   - **`[Important]` `herdr` 多 pane 跨会话镜像串台**：[terminal/manager.ts](../../server/modules/terminal/manager.ts#L273-L279) 与 [profiles.ts](../../server/modules/terminal/profiles.ts#L271-L274) 按 `sessionId` 计数，导致跨会话或与外部终端仍共用 `herdr` `"default"` 会话（应为所有工作台 `herdr` pane 显式分配独立 `--session atelier-<shortId>`）；
   - **`[Important]` 全屏快捷键漏调 `onRequestExpand` 与冗余二次 URI 解码**：[frontend/src/features/terminal/index.tsx](../../frontend/src/features/terminal/index.tsx#L191-L212) 快捷键全屏未调用 `if (props.expanded && !fullscreen) props.onRequestExpand()`；[server/http/terminal/routes.ts](../../server/http/terminal/routes.ts#L118) 在上游 `request-handler.ts:116` 已解码后仍多余执行一次 `decodeURIComponent(rawId)`（双重编码输入抛 500 `URIError`，应直接删去改用 `parts[3] ?? ''`）；
   - **`[Minor]` 文件引用渲染精度与缓存失效边界**：[composer-insert.ts](../../frontend/src/app/workspace/composer-insert.ts#L22-L25,L141-L156) 缺少针对 `..` 路径段的纯函数纵深过滤及 `contextPaths` 与 `text` 间同名 `@path` 跨源去重；[turn-parts.tsx](../../frontend/src/features/chat/transcript/turn-parts.tsx#L121-L158) 缺少 `looksLikeFileReference` 过滤（会将 `@alice` 渲染为文件徽章）；修改 `global`/`builtin` 快捷命令时仅失效当前 `projectId` 缓存而非前缀 `['terminal', 'quick-commands']`。

**为什么不能只做单点修补（6 大系统性根因）：**

1. **分散手写权限校验**：前后端插件能力面各自零散检查权限，漏网概率高；
2. **安全网络逻辑多份重复手写**：URL/Loopback/SSRF/TAR 解析在 `desktop/host/`、`desktop/browser/`、`server/`、`api-studio/` 中各自存在多套实现且边界各异；
3. **后端 `app.ts` 满载与手工生命周期管理**：`server/app.ts` 达 `360/360` 行硬上限，`server/runtime/` 承担过度手动粘合（29 处深引），定时器与 Watcher 散落各处缺乏结构化作用域；
4. **前端横切面依赖中心硬编码清单**：SSE 重连列表、3 层快捷键 capture、草稿四重副本与无异常隔离的外部 store；
5. **巨型示例插件与主仓边界模糊**：`examples/plugins/` 超 9.1 万行代码，未共享宿主通信/安全/UI 底座；
6. **白名单式发现与单一总行数红线**：门禁依赖手工枚举目录/文件，且 `FILE_LINE_LIMITS` 有 16/38 文件逼近 95%–100% 红线，反而缺少单函数复杂度与吞错护栏。

---

## 二、查阅来源与成熟开源方案对照

### 2.1 仓库内部规范与既有决策

- 工程规范：[AGENTS.md](../../AGENTS.md)、[DESIGN.md](../../DESIGN.md)、[frontend/DESIGN.md](../../frontend/DESIGN.md)、[`.claude/rules/*.md`](../../.claude/rules/repo-structure.md)
- 既有 ADR：
  - [Desktop Typed RPC 决策](./2026-12-03-desktop-typed-rpc.md)
  - [统一动作架构决策](./2026-12-03-unified-workbench-actions.md)
  - [统一原生执行与审批决策](./2026-12-06-unified-native-execution-and-approval.md)
  - [工作台插件系统架构决策](./2026-12-16-workbench-plugin-system.md)
- 关键源码盘点：`scripts/checks/{architecture,import-boundaries,query-boundaries,type-safety,i18n,ui}.mts`、`scripts/{run-frontend-tests,build-plugins}.mts`、`.dependency-cruiser.cjs`、`server/runtime/*`、`server/modules/{lsp,plugins,editor-extensions,branch-orchestration,runs}/*`、`frontend/src/{api,app,use-query}/*`、`desktop/{host,browser,channels}/*`、`examples/plugins/{api-studio,code-explorer-ide,notify-hub}/*`。

### 2.2 外部规范与成熟开源方案对照

| 参考来源 / 仓库                                      | 借鉴模式                                                                                                                              | 与本项目的差异与落地取舍                                                                                                                                                                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **VS Code Extension Host**（`microsoft/vscode`）     | 声明式能力权限矩阵、命令可见性（`public`/`internal`）与跨扩展调用隔离                                                                 | 保留 Atelier 内置原生 React + 外部插件双轨轻量架构，不将内置 UI 迁移到隔离 Webview                                                                                                                                                        |
| **Chromium / RFC 6761 Loopback 规范**                | `*.localhost` 保留解析为环回地址；`webRequest.onBeforeRequest` 对所有分区生效而非仅挂在特定扩展上                                     | 在 `shared/security/url-guard.ts` 统一判定 `localhost`、`localhost.`、`*.localhost`、`127.0.0.0/8`、`0.0.0.0`、`[::1]`、`[::ffff:127.0.0.0/104]`                                                                                          |
| **OWASP SSRF Prevention & Pinned DNS Lookup**        | 先解析并校验 IP 再固定该 IP 建立连接（消除 DNS Rebinding TOCTOU），拦截 IPv4-mapped / IPv4-translated / NAT64 / 6to4 地址与跨源敏感头 | 复用同仓 [sse-client.ts](../../examples/plugins/api-studio/src/worker/sse-client.ts#L88-L157) 已验证的 `buildSafeLookup` 机制覆盖 `http-executor` / `oauth2` / `apifox-sync`，保持本地开发允许普通 loopback/RFC1918、默认强制拦截云元数据 |
| **grammY Middleware Pipeline**（`grammyjs/grammY`）  | 前置 `bot.use(...)` 鉴权中间件拦截未配对入站事件，业务 Handler 不再各自重复判权                                                       | 将配对鉴权从 `dispatch()` 内部上提到 grammY 前置管道，并统一 `sanitizeChannelError` 出口脱敏 Bot Token                                                                                                                                    |
| **Node.js 24 资源管理模型 & `mafintosh/tar-stream`** | LIFO 结构化资源释放作用域（`AsyncDisposableStack` 语义）与流式 TAR 解析库                                                             | 自建极薄 `ResourceScope` 原语统一绑定 `.unref?.()` 与 `AbortSignal`；用成熟 `tar-stream` 替换仓内 639 行两套手写二进制 TAR 解析器                                                                                                         |
| **TanStack Query v5 `meta` & Predicate**             | 声明式 `query.meta` 驱动批量 `invalidateQueries`                                                                                      | 替代 `app/events.ts` 中心硬编码 key 数组，避免新 Feature 接入时漏刷                                                                                                                                                                       |

---

## 三、六大架构子系统详细设计

### 3.1 子系统 A：统一声明式插件 Capability Policy 层与执行隔离

- **候选对比**：
  - _方案 1（局部补丁）_：仅在缺失处手工补 `if (!grantedPermissions.has(...))`。缺点：后续每新增一个 SDK 方法仍会重复遗漏。
  - _方案 2（声明式 Capability Registry + Fail-Closed Policy Wrapper，选定）_：在 `shared/plugins/capabilities.ts` 建立单一能力矩阵，前后端统一通过包装器派发。
- **核心契约设计**：

```ts
// shared/plugins/capabilities.ts
export type ProjectScopePolicy = 'active-only' | 'explicit-allowed' | 'none';

export interface PluginCapabilityDescriptor {
  readonly id: string;
  readonly requiredPermissions: readonly ExternalPluginPermission[];
  readonly projectScope: ProjectScopePolicy;
  readonly sanitizePath?: boolean;
}

export interface PluginExecutionPolicy {
  readonly envAllowlist: readonly string[]; // 仅 PATH/HOME/USER/SHELL/TERM/LANG/LC_* 等
  readonly aadPrefix: 'atelier-plugin-cred-v1';
  readonly blockCloudMetadata: true;
}
```

- **关键落地边界**：
  1. **前端 Host SDK 鉴权与路径消毒**：[trusted-loader.ts](../../frontend/src/app/plugins/host-sdk/trusted-loader.ts#L825-L975) 为 `workbench.files.{readContent,saveContent,getRawUrl}`、`workbench.editorExtensions`、`workbench.setEditorKeymapMode`、`workbench.git.*`、`workbench.browser.openUrl` 统一绑定 `grantedPermissions` 与 `active-only` 项目校验；`getRawUrl` 强制复用 [workbench-bridge.ts](../../frontend/src/app/plugins/host-sdk/workbench-bridge.ts#L51-L72) 的 `sanitizeWorkbenchFilePath`，并增强命令消毒阻止 `\x1b` 及控制字符。
  2. **跨插件总线可见性**：[cross-plugin-bus.ts](../../frontend/src/app/plugins/host-sdk/cross-plugin-bus.ts#L65-L194) 为命令与事件元数据引入 `visibility: 'public' | 'internal'`（默认 `'internal'`），`executeCommand` 传递 `callerPluginId` 校验权限；统一 `*` / `onSlot:*` 延迟激活插件在 `commands.listAvailable()` 与 `syncDeferredCommandStubs` 中的行为。
  3. **后端 Worker / PTY / 凭据隔离**：
     - [installer-service.ts](../../server/modules/plugins/external/installer-service.ts#L413-L416) `scanLocal` 仅在 `ATELIER_ENABLE_LOCAL_PLUGINS=1` 或 `rootPath` 已被桌面 picker 显式授权时允许执行，严禁 HTTP 入参自授权；
     - [worker-host.ts](../../server/modules/plugins/external/worker-host.ts#L680-L868) 必须注册 `child.on('error', ...)` 统一走 `cleanupWorkerResources`；
     - [plugin-terminal-manager.ts](../../server/runtime/plugin-terminal-manager.ts#L109-L111) 切换为独立白名单环境构造器，切断宿主 `.env` 中 `ANTHROPIC_API_KEY`、`OPENAI_API_KEY`、`GITHUB_TOKEN` 等向插件 PTY 的泄漏；
     - [plugin-host-services.ts](../../server/runtime/plugin-host-services.ts#L1287-L1317) AES-256-GCM 加密/解密调用 `setAAD(Buffer.from(pluginId, 'utf8'))`（兼容迁移期内先带 AAD 解密，仅对无 AAD 历史密文按需平滑重加密或提示迁移），防止跨插件密文移植；
     - [package-validator.ts](../../server/modules/plugins/external/package-validator.ts#L301-L302) 原子安装改为先 `rename(targetDir, backupDir)` 再 `rename(stageDir, targetDir)`，失败时自动回滚 `backupDir`，消除先 `rm` 导致的旧安装损毁。

### 3.2 子系统 B：单源网络/URL 安全原语与外部通道前置鉴权管线

- **候选对比**：
  - _方案 1（各端各自修补正则表达式）_：无法阻止 Electron、`api-studio`、`server` 继续出现判定不一致与 IPv6 漏网。
  - _方案 2（`shared/security/url-guard.ts` 单源原语 + 通道前置中间件，选定）_：所有端共享纯函数判定逻辑，客户端强制使用 pinned DNS `lookup`。
- **核心契约设计**：

```ts
// shared/security/url-guard.ts
export function tryParseUrl(raw: string): URL | null;
export function isLoopbackOrLocalhostHost(hostname: string): boolean;
export function isCloudMetadataIpOrHost(hostOrIp: string): boolean;
export function isWorkbenchAdminTarget(
  rawUrl: string,
  workbenchOrigin: string | undefined,
): boolean;
```

- **关键落地边界**：
  1. **Electron 主窗口与内嵌浏览器**：[window.mts](../../desktop/host/lifecycle/window.mts#L49-L54) 复用 `isTrustedOriginUrl`；将 [desktop/browser/extensions.mts](../../desktop/browser/extensions.mts#L29-L38) 的本地工作台端口 `webRequest.onBeforeRequest` 拦截抽离 Vimium 启用条件，升级为所有项目浏览器分区的常驻安全守卫并包裹 `tryParseUrl`；[controller-core.mts](../../desktop/browser/controller-core.mts#L214-L224) 与 `extensions.mts` 统一调用 `isLoopbackOrLocalhostHost` 拦截 `localhost.`、`*.localhost`、`127.0.0.0/8`、`0.0.0.0`、`[::1]`、`[::ffff:127.0.0.0/104]`。同时修复 `controller-core.mts:321-348,850` Agent Tab 在两次工具调用间清空 `allowedOrigins` 后被 `window.open` 绕过及 `browser_open_tab` 校验失败泄漏空白 `WebContentsView` 的问题。
  2. **`api-studio` 出站网络收口**：[http-executor.ts](../../examples/plugins/api-studio/src/worker/http-executor.ts#L322) 与 [worker/index.ts](../../examples/plugins/api-studio/src/worker/index.ts#L750,L906,L2021) 全部默认 `blockCloudMetadata = true`；[apifox-sync.ts](../../examples/plugins/api-studio/src/worker/apifox-sync.ts#L36-L69) 接入同一安全执行器并禁止重定向透传 `Authorization`；[ssrf.ts](../../examples/plugins/api-studio/src/shared/ssrf.ts#L64-L82) 补全 IPv4-translated（`::ffff:0:w.x.y.z`）、IPv4-compatible（`::w.x.y.z`）、NAT64（`64:ff9b::/96`）及 6to4（`2002::/16`）识别；对标 `sse-client.ts` 采用 pinned DNS `lookup`，3xx 跳转移除未读 `res.body?.cancel()` 并剥离自定义 `apikey` Header。
  3. **Telegram 前置鉴权与错误出口脱敏**：[polling-handlers.mts](../../desktop/channels/telegram/polling-handlers.mts) 将配对守卫上移至 `voice`/`photo`/`document` 之前（未配对私聊仅走文本配对提示，绝不下载文件或调付费 STT）；`downloadTelegramFile` 增加超时与流式字节上限；所有渠道回显异常经 `sanitizeChannelError(err, [trimmedToken])` 脱敏；修复 [adapter.mts](../../desktop/channels/telegram/adapter.mts#L218-L219) 单段回复未调 `stopTyping` 的 5 分钟空转与 [remote-rebuild.mts](../../desktop/channels/remote-rebuild.mts#L185-L240) 竞态/Windows Node 24 spawn。

### 3.3 子系统 C：后端 Feature 模块装配契约与 `ResourceScope` 生命周期管理

- **现状硬约束**：[server/app.ts](../../server/app.ts) 现为 **360 / 360 行（100%）**，直接把 `server/runtime/` 的 3 个路由挂载回收至 `app.ts` 会立即击穿硬上限，不可取。
- **选定设计**：
  1. **Feature 模块描述符与薄路由注册表**：每个服务端领域通过 `server/modules/<domain>/index.ts` 暴露聚合服务，[server/runtime/](../../server/runtime/) 11 个文件中的 29 处深引全部收敛回模块根 `index.ts`，并落地 `.dependency-cruiser.cjs` 规则 `no-runtime-to-server-module-internals`。路由工厂统一收敛至新增的薄组合文件 `server/http/feature-routes.ts`（或显式允许 `*-runtime.ts -> http/*/routes.ts`），保持 `server/app.ts` 维持在 ≤360 行。
  2. **`ResourceScope` 结构化资源管理原语**：在 `server/infra/lifecycle/resource-scope.ts` 提供：

```ts
// server/infra/lifecycle/resource-scope.ts
export interface ResourceScope {
  register(cleanup: () => void | Promise<void>): () => void;
  interval(fn: () => void, ms: number): ReturnType<typeof setInterval>; // 强制 .unref?.()
  timeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>; // 强制 .unref?.()
  dispose(): Promise<void>; // LIFO + Promise.allSettled，任一失败不阻塞后续清理
}
```

用以统一治理 `server/` 全量 4 处缺 `.unref()` 的 `setInterval`（`events/routes.ts:55`、`git/changes.ts:152`、`run-transcript-ledger.ts:175`、`side-chat/discussion.ts:81`）、修复 `discussion.ts:207-209` `finally` 中 `await bridge?.close()` 阻塞清理顺序，以及 `git/changes.ts:69-79` 先建 `chokidar` Watcher 后绑定 `close` 的异常泄漏。
3. **成熟库收敛 TAR 解析**：立即修复 [server/modules/editor-extensions/tar-stream.ts](../../server/modules/editor-extensions/tar-stream.ts#L275-L299) 的 `abortedByExtractor` 死代码静默吞错；随后引入成熟 `tar-stream` 仅替换两处重复手写 512 字节 TAR 头流式解析器（`archive-tar.ts` 338 行与 `tar-stream.ts` 301 行），`.tar.gz` 继续走 `createGunzip()`、`.tar.xz` 继续保留 `spawn('xz', ['-dc', ...])` 流式解压层及进程退出码校验，并将 `server/http/projects/archive-*.ts` 下沉至 `server/infra/archives/`。
4. **终端快捷命令与全屏硬边界加固**：`renderQuickCommandLine`（`shared/terminal/quick-commands.ts`）改用单次正则回调替换禁止二次扫描占位符；`QuickCommandsStore` 加按目录串行锁、先校验再落盘脚本、`manifest.json` 同目录 tmp/rename 原子写；`quick_command_run` `target="terminal"` 分支补齐 `project | global` 审批后脚本正文 TOCTOU 复核；所有工作台 `herdr` pane 显式传独立 `--session atelier-<shortId>`；统一 `features/terminal/index.tsx` 全屏快捷键与工具栏按钮调用同一 `toggleFullscreen()` 回调。

### 3.4 子系统 D：前端三大横切面注册驱动化（SSE / 快捷键 / 草稿与外部 Store）

1. **SSE 重连由 Query `meta` 驱动并消除 180ms 忙等**：
   - 修复 [frontend/src/app/events.ts](../../frontend/src/app/events.ts#L129-L142) 补齐 `ticketKeys.all` 与 `pluginKeys.all`，并引入统一 `meta: { refreshOnSseReconnect: true }` predicate（新业务查询自动参与断线重连刷新）；
   - 将 L114–123 `alreadyFetching` 的无条件重入队循环替换为 `dirtyAfterFetch` 单次补偿标记，彻底消灭慢查询期间的 180ms 忙等；
   - `onopen` 刷新回放水位线保护 `notifyRunFinished` / `notifyScheduledTaskResult` / TTS。
2. **传输层契约防呆**：
   - [frontend/src/api/client.ts](../../frontend/src/api/client.ts#L51-L52) 通过条件类型禁止在 `rawBody !== true` 时传入 `string` 型 `body`；新增 `apiRawResponse()` 替换 `use-query/preview/` 中 2 处裸 `fetch()`；补齐 5 处 `use-query/` mutation 响应校验；将 [shared/voice.ts](../../shared/voice.ts#L39) `voiceTranscribeResultSchema` 从 `z.strictObject` 改为 `z.looseObject`；泛化 [frontend/src/panel-sdk.ts](../../frontend/src/panel-sdk.ts#L8,L20) 解除 `GitPanelTab` 耦合。
3. **外部 Store 规范化（不强行合回 Redux）**：
   - 在 `.claude/rules/state.md` 正式确认 `workbench-navigation-store` / `surface-store` / `plugin-layout-store` 等高频渲染外部 store 的合法性，但统一要求：① 订阅通知必须包裹错误隔离（补齐 [plugin-layout-store.ts](../../frontend/src/app/plugins/slots/plugin-layout-store.ts#L265)）；② 所有 `localStorage` Key 收录于单一 `frontend/src/app/storage-keys.ts`；③ 收敛 [drafts.ts](../../frontend/src/app/drafts.ts) 单调 `revision` 状态机，逐步消除 4 份副本间竞态覆盖。
4. **单一快捷键仲裁与终端穿透同步**：将 `terminal-client.ts:281-316` 硬编码穿透表改为从运行时快捷键注册表动态派生；评估并收敛 3 处全局 `capture` 监听至统一根调度器；验证 `terminal-theme.ts` 若保持固定暗色则移除 `terminal-client.ts:319-323` 的空转 `MutationObserver`。

### 3.5 子系统 E：插件生态分层与共享底座瘦身

- **不盲目开启入仓产物 `minify: true`**：直接对提交在 Git 内的 `.mjs` 启用压缩会破坏 PR Diff 可审阅性与报错堆栈。优先级调整为：**① 立刻重跑 `build:plugins` 消除当前漂移 → ② 外部化宿主共享组件（`sdk.ui.components`）与重复库瘦身 → ③ 逐步将 6 个插件手写 `worker/*.mjs` 与 `todo-kanban/ui/app.mjs` 迁入 `src/worker/*.ts` 统一 TS 构建 → ④ 修复 [code-explorer-ide/worker/search-utils.mjs](../../examples/plugins/code-explorer-ide/worker/search-utils.mjs#L52-L185) ReDoS 与 [worker/index.mjs](../../examples/plugins/code-explorer-ide/worker/index.mjs#L58-L99) `reconcileWatchedFiles` 并发泄漏，修复 [api-studio/sqlite-store.ts](../../examples/plugins/api-studio/src/worker/storage/sqlite-store.ts#L197-L313,L513,L1361-L1432) 跨集合 FTS 孤儿行与初始化句柄泄漏 → ⑤ 拆解巨型示例插件与 2,074 行 `branch-wave-dialog.tsx`（严格先 `git mv` 再拆逻辑）**。

### 3.6 子系统 F：默认全量递归发现与结构复杂度自动化门禁

1. **测试全量递归发现 + 后缀分层**：修复 `plugins.test.ts:2179` 与 `plugin-settings.test.ts`（或拆为 `*.browser.test.ts` 分层），随后将 [scripts/run-frontend-tests.mts](../../scripts/run-frontend-tests.mts#L13-L19,L25) 改为递归 `frontend/src/**/*.test.{ts,mts,tsx}`（含 `.tsx` 显式参数）；修补 `scripts/build-plugins-normalize.mts` 覆盖 `__commonJS` 模块路径属性键并重跑 `build:plugins` 消除 `/tmp/atelier-deps` 泄漏，将 `npm run check:plugins` 与 `npm run test:cross-platform` 接入主门禁与 CI，消除重复 `build:markdown` 并固化 `openwiki-update.yml` 依赖校验。
2. **统一 `DESIGN.md` 真相源**：合并根 `DESIGN.md` 与 `frontend/DESIGN.md` 为单一权威宿主文档并显式分层插件约定；仅豁免 `monaco-theme-sync.ts` 的 Token JS fallback；同步 `.claude/rules/{repo-structure,api,state}.md`。
3. **精细化静态门禁**：
   - [import-boundaries.mts](../../scripts/checks/import-boundaries.mts)：跳过已在 `FILE_LINE_LIMITS` 内的文件、删 L45 与 L49 死正则、升级三级行数治理（`>400` info / `>800` 棘轮 / `>1200` 强制上限）并增补单函数行数提示；
   - [architecture.mts](../../scripts/checks/architecture.mts)：改为扫描 `.claude/rules/*.md` 全部文件（自动覆盖 `genui.md` 与 `repo-structure.md`），将裸 `fs.watch` 禁令扩展至整个 `server/`；
   - [type-safety.mts](../../scripts/checks/type-safety.mts)：补齐 `packages/markdown/src`；
   - [query-boundaries.mts](../../scripts/checks/query-boundaries.mts)：拦截 `api(..., { body: JSON.stringify(...) })` 与陈旧 `query-legacy.json`；
   - [ui.mts](../../scripts/checks/ui.mts)：拦截裸 `radio`、非 `hidden`/`sr-only` 的 `file` 及无替代焦点环的 `outline: none`/`0`，对 `checkbox` 建棘轮，保留合理高密度 `<button>` 不做全仓一刀切替换。

---

## 四、验证策略与无损回退条件

1. **数据库零迁移原则**：全套演进保持 SQLite `LATEST_SCHEMA_VERSION = 32` 不变，任何单波次或单 PR 均可纯 Git `revert` 回退，零持久化格式破坏风险。
2. **四级验证闸门**：
   - **静态门禁**：`npm run check`、`npm run check:plugins`、`npm run check:headers -- --base origin/main`、`npm run format:check`；
   - **单元与集成测试**：`npm test`（覆盖恢复后的全部 122 个前端测试与 283 个后端测试）、`npm run test:cross-platform`、`npm run test:genui`；
   - **安全对抗单测**：新增覆盖 `scan-local` 越权、Telegram 未配对语音与 Token 脱敏、Loopback/IPv6 元数据矩阵、`.tar.xz` 损坏包、`api()` 双重序列化拦截的独立单测；
   - **真实 Electron 隔离冒烟**：使用独立 `ATELIER_DATA_DIR` 与 `xvfb-run`（或真实桌面窗口）验证内置浏览器拦截、插件加载销毁与快捷命令提交。
