# Wave 1 合并后独立代码审查报告 (`b8cc4ae8..232a8487`)

- **审查日期**: 2026-12-25
- **审查分支**: `audit/wave1-post-merge-review`（基于 `origin/feat/terminal-hardening` @ `232a8487`）
- **审查范围**: `b8cc4ae8..232a8487`（5 个合并提交、47 个文件、`+3969 / -478` 行，跨分支零文件重叠）
  - **T01** (`091e15d7`): 终端 query API 与 `api()` 字符串请求体防线（9 文件）
  - **T01b** (`69f02f04`): 终端加固与合并阻断项（17 文件）
  - **T02** (`459ad705`): 插件 `scan-local` 安全门禁、Worker 错误保护与 PTY 环境变量白名单（10 文件）
  - **T03** (`b3ce4889`): Telegram 配对前鉴权、Token 脱敏、`stopTyping` 与 `remote-rebuild` 并发锁（7 文件）
  - **T04** (`232a8487`): `.tar.xz` 流式解压错误传播、工单 `/start` 请求体校验与示例插件分支链接（4 文件）
- **审查方式**: 严格只读全文件上下文独立审查（由 4 个隔离审查子代理按模块并行通读全部修改文件与上下游调用链，并经主控复核行号与复现路径，未修改任何业务或测试代码）

## 总体结论

**结论：`Request Changes`（暂不允许直接合入 `main`）**

本次 Wave 1 在五个子任务上均建立了扎实的基线防御，且 5 个分支严格遵循 `exclusivePaths` 边界、合并后零冲突，`npm run check` 与 `npm run check:headers -- --base origin/main` 全绿。但在全链路集成与安全边界审计中，发现 **0 个 Critical**、**6 个 Important** 和 **12 个 Minor** 问题。其中：

- **T02 存在生产链路回归（Important #1）**：`installer.authorizeLocalPath()` 在生产代码中没有任何调用点，导致默认配置（未设置 `ATELIER_ENABLE_LOCAL_PLUGINS=1`）下桌面端原生目录选择器触发的「选择目录扫描」流程必然返回 `403 LOCAL_PLUGINS_DISABLED`。
- **T04 存在解压炸弹绕过风险（Important #2）**：`extractTarXzStream` 在遇到 tar EOF 零块后对剩余 `.xz` 输出流执行无字节上限、无超时的 `resume()` 排空，可绕过 `maxExtractedBytes`。
- **T03 存在 Token 脱敏绕过（Important #3）**与 **`listBindings` 缺省回退（Important #4）**，**T01b 存在脚本非原子写入 TOCTOU（Important #5）**与 **缓存键规范化不一致（Important #6）**。

建议优先清零全部 6 个 Important 问题并补充对应回归单测，经二次独立复审通过后再合入 `main`。

## 问题分级清单

### Critical（0 项）

本次合并范围未发现直接可利用的远程代码执行、未授权提权或生产数据破坏级（Critical）漏洞。

### Important（6 项 — 建议合入 `main` 前全部修复）

#### [IMP-1] T02：`installer.authorizeLocalPath()` 缺少生产调用方，导致默认环境下原生目录选择器扫描功能不可用

- **位置**:
  - `server/modules/plugins/external/installer-service.ts:51, 98-117, 424-427, 568-570`
  - `server/http/projects/routes.ts:84`
  - `frontend/src/features/inspector/settings/plugins/external-plugin-manager.tsx:481-487`
- **复现路径**:
  1. 在默认生产环境（未配置 `ATELIER_ENABLE_LOCAL_PLUGINS=1`）打开外部插件管理界面，点击「选择目录扫描」。
  2. 前端调用 `POST /api/projects/pick-directory` 获取原生系统对话框返回的 `picked.path`，随即发起 `POST /api/plugins/external/scan-local`。
  3. 服务端 `scanLocalAuth` 检查 `authorizedPaths` 为空，返回 `403 LOCAL_PLUGINS_DISABLED`（提示“或通过桌面端原生目录选择器授权”），即使路径刚由原生选择器返回。
- **根因**: 全仓库检索显示 `authorizeLocalPath` 仅在 5 个测试文件中被调用（`tests/api-studio-integration.test.ts:186`、`tests/workbench-plugins-m1.test.ts:1053`、`tests/workbench-plugins-official-suite.test.ts:97`、`tests/workbench-plugins-security.test.ts:248`、`tests/workbench-plugins-t9.test.ts:422,589`），`server/http/projects/routes.ts`、`desktop/host/files/service.mts` 与 `server/app.ts` 均未在原生选目录返回时注册授权路径。
- **修复建议**: 为插件目录扫描提供受信任的服务端原生选目录入口（或在原生目录选择器服务端路由中按明确用途标记），仅对**操作系统原生对话框直接返回**的路径调用 `installer.authorizeLocalPath(pickedPath)`，绝不信任 HTTP 请求体传入的路径；补充未开启 `ATELIER_ENABLE_LOCAL_PLUGINS` 时的端到端选择器到 `scanLocal` 集成测试。

#### [IMP-2] T04：`extractTarXzStream` 在 tar EOF 后的尾部 `.xz` 排空无字节上限与超时，可绕过 `maxExtractedBytes`

- **位置**: `server/modules/editor-extensions/tar-stream.ts:297-302`
- **复现路径**:
  1. 构造一个合法的极小 `.tar.xz` 归档，在首个 512 字节全零 tar EOF 块之后拼接高压缩比的超大 `.xz` 流（例如数 GB 零填充）。
  2. `extractTarReadableStream` 读到 EOF 零块后正常退出（`tar-stream.ts:167`），传入 `onCleanup(false)`，`abortedByExtractor` 保持为 `false`。
  3. `tar-stream.ts:297-298` 执行 `child.stdout.resume()` 并 `await exitPromise`（`tar-stream.ts:302`），期间既不累计解压字节数，也没有超时中止，`xz -dc` 将持续消耗 CPU 与时间，完全绕过 `maxExtractedBytes` 限制。
- **根因**: `maxExtractedBytes` 仅在 tar 解析阶段生效，EOF 后的 `stdout` 排空逻辑未设置任何字节配额或超时保护。
- **修复建议**: 在 `onCleanup(false)` 中通过 `data` 监听累计尾部排空字节数（或跨 tar 读取与尾部排空共享总字节计数器），超出 `maxExtractedBytes` 或固定尾部上限时立即 `child.kill('SIGKILL')` 并抛出 `AppError('FILE_TOO_LARGE', ..., 413)`；同时为 `xz` 子进程增加合理超时与 `AbortSignal` 清理逻辑，并补充恶意尾部 `.xz` 流回归测试。

#### [IMP-3] T03：`sanitizeTelegramError` 未覆盖双重 URL 编码、小写 `%3a` 及 `\u003a` JSON 转义形式的 Bot Token

- **位置**: `desktop/channels/telegram/callback-codec.mts:98-111`（调用点 `desktop/channels/telegram/polling-handlers.mts:214, 263`）
- **复现路径**:
  - 双重 URL 编码：`sanitizeTelegramError(new Error('proxy /bot' + encodeURIComponent(encodeURIComponent(token)) + '/file'), token)` 原样输出含 `%253A` 的完整 Token。
  - 裸小写编码：`sanitizeTelegramError(new Error('token=' + encodeURIComponent(token).toLowerCase()), token)` 原样输出含 `%3a` 的完整 Token。
  - JSON 转义冒号：`sanitizeTelegramError(new Error('token=123456789\\u003aAAH_secret_...'), token)` 原样输出完整 Token。
- **根因**: `split(trimmedToken)` 与 `split(encodeURIComponent(trimmedToken))` 仅做大小写敏感的单次精确匹配；兜底正则 `(?::|%3A)`（第 108–109 行）未覆盖 `%253A` 与 `\u003a`。
- **修复建议**: 将 `trimmedToken` 按 `:` 拆分为 `[botId, secret]`，当 `secret.length >= 16` 时对 `secret`（及大小写无关的单次/双重 URL 编码形式、`\u003a` 转义形式）统一替换为 `[REDACTED]`，并在 `tests/telegram-security-and-lifecycle.test.ts` 中补充上述三种变体的单测。

#### [IMP-4] T03：`isPairedMediaChat` 依赖结构类型强转且在缺少 `listBindings` 时回退到可能陈旧的 `getChannelSession`

- **位置**: `desktop/channels/telegram/polling-handlers.mts:126-140`、`desktop/channels/telegram/types.mts:14-24`
- **复现路径**: 当前生产入口 `desktop/bootstrap/channels.mts:50` 传入的 `channelServerClient` 实现了 `listBindings`，因此暂未触发回退；但任何仅严格满足 `TelegramClientOptions['lifecycle']` 类型契约的调用方都不包含 `listBindings`，会静默落入第 135–138 行的 `getChannelSession('telegram', chatIdStr) !== null` 分支。如 `tests/telegram-security-and-lifecycle.test.ts:199` 所示，未配对会话可能残留旧 session 映射，导致媒体配对前门禁变为 fail-open。
- **根因**: `desktop/channels/telegram/types.mts:14-24` 的 `Pick<ChannelServerClient, ...>` 未声明 `listBindings`，迫使 `polling-handlers.mts:128-130` 做结构断言并保留了不安全的回退分支。
- **修复建议**: 将 `'listBindings'` 正式加入 `TelegramClientOptions['lifecycle']` 类型定义，移除 `polling-handlers.mts:128-130` 的类型强转，并在 `listBindings` 不可用时严格 fail-closed（直接 `return false`），而非回退到 `getChannelSession`。

#### [IMP-5] T01b：`QuickCommandsStore.upsert()` 写入脚本文件非原子操作，存在符号链接 TOCTOU 窗口

- **位置**: `server/modules/terminal/quick-commands.ts:518-528`
- **复现路径**: 在 `lstatSync(targetPath)`（第 519 行）通过检查之后、`writeFileSync(targetPath, ...)`（第 528 行）执行之前，同机并发进程将 `.atelier/commands/scripts/<slug>` 替换为指向外部文件的符号链接，或写入过程中进程崩溃，可能导致跟随符号链接覆写目标文件或留下半截脚本。
- **根因**: 与 `writeManifest()`（第 351–368 行）采用独立 `.tmp` 文件加 `renameSync` 原子替换不同，`upsert()` 直接对 `targetPath` 调用 `writeFileSync`。
- **修复建议**: 复用 `writeManifest()` 的原子写入模式：在 `scriptsDir` 内写入随机后缀临时文件（`mode: 0o755`），再通过 `renameSync(tmpPath, targetPath)` 原子替换，并在 `catch` 中清理残留临时文件。

#### [IMP-6] T01b：`QuickCommandsStore` 锁键与内存缓存键规范化不一致

- **位置**: `server/modules/terminal/quick-commands.ts:256, 278, 285, 299, 312, 323, 345, 369-370, 405, 424`
- **复现路径**: 通过符号链接路径读取项目快捷命令（写入 `this.cache` / `this.syncAiCallableCache`），随后通过规范化真实路径执行 `upsert()` 或 `remove()`，若落在同一文件系统 `mtimeMs` 粒度且字节大小未变，缓存清理（第 369–370 行）使用原始 `dirPath` 删除，无法命中符号链接路径键，导致返回过期缓存。
- **根因**: `withDirWriteLock()` 使用 `canonicalDirKey(dirPath)`（第 256 行）规范化锁键，而 `this.cache` 与 `this.syncAiCallableCache` 仍以未规范化的 `dirPath` 作为键。
- **修复建议**: 统一使用 `canonicalDirKey(dirPath)` 作为 `this.cache` 与 `this.syncAiCallableCache` 的读写与失效键。

### Minor（12 项 — 建议择期打磨）

1. **T02 `scanLocalPluginDirectory` 先读清单再验 `realpath`** (`server/modules/plugins/external/local-loader.ts:293-302`)：在 `readdir` 与 `readFile` 之间若目录被并发替换为符号链接，会先读取并 JSON/Zod 解析目标文件，随后才校验 `isPathInside(realRoot, realPluginDir)`。建议将 `realpath` 与 `isPathInside` 校验提前到 `readFile(manifestPath)` 之前。
2. **T04 `spawn('xz', ...)` 缺少 `--` 选项终止符** (`server/modules/editor-extensions/tar-stream.ts:270`)：若 `archivePath` 以 `-` 开头会被 `xz` 当作参数解析，建议改为 `['-dc', '--', archivePath]`。
3. **T04 `xz` 非零退出返回 HTTP `500` 而非 `400`** (`server/modules/editor-extensions/tar-stream.ts:303-309`)：损坏或截断的归档抛出 `AppError('INVALID_INPUT', ..., 500)`，与模块内其他 `INVALID_INPUT` 的 `400` 状态码不一致；建议将归档损坏归为 `400`，仅将 `xz` 启动失败保留为 `500`。
4. **T04 `tar-stream.ts` 文件头描述滞后** (`server/modules/editor-extensions/tar-stream.ts:2`)：`@file` 仅写 `tar.gz 归档解包器`，未补充 `tar.xz`。
5. **T04 跨层边界：工单 `/start` 对假值 JSON 原始类型绕过 Schema 校验** (`server/http/tickets/routes.ts:60-61` 与既有 `server/modules/tickets/service.ts:286`)：当请求带 `Content-Type: application/json` 且请求体为 `null` / `false` / `0` / `""` 时，`service.ts:286` 的 `raw ? startTicketInputSchema.parse(raw) : {}` 会将其静默视为空对象 `{}`。建议将 `service.ts:286` 改为 `raw !== undefined`。
6. **T03 Windows `cmd.exe` 包装下的超时进程树清理** (`desktop/channels/remote-rebuild.mts:75-79, 97-105`)：`win32` 下通过 `cmd.exe /d /s /c` 拉起 `npm run` 后，超时仅调用 `child.kill('SIGTERM')` 可能无法终止孙进程 `node.exe`，若子进程持有 stdio 句柄，`close` 事件不会触发，导致 `inProgress` 锁无法释放。建议在 Windows 超时时升级为 `taskkill /pid <pid> /T /F`。
7. **T03 `editApproval` 未拒绝 `0`、负数与小数 `messageId`** (`desktop/channels/telegram/adapter.mts:542-543`)：`Number('') === 0`、`Number('-1')`、`Number('12.5')` 均能通过 `Number.isFinite(numericId)`，建议改为 `Number.isSafeInteger(numericId) && numericId > 0`。
8. **T03 `PairingGuard` 未钳制 `maxPending <= 0`** (`desktop/channels/pairing-guard.mts:43, 111-115`)：传入非正数时驱逐循环立即退出仍插入记录，建议 `Math.max(1, maxPending)`。
9. **T01b `buildDirectorySignature()` 遗漏文件类型位** (`server/modules/terminal/quick-commands.ts:96-101`)：与第 400 行不同，此处未编码 `isSymbolicLink()`/`isFile()`，建议补齐 `L/F/O` 标记。
10. **T01b `readRegularManifestSync` / `hasAiCallableCustomCommandsSync` 静默吞错** (`server/modules/terminal/quick-commands.ts:148-150, 420-422`)：对非 `ENOENT` 的损坏清单未记录结构化 `console.warn`，建议与 `readLayer()` 保持一致。
11. **T01b `migrateLegacy()` 遇到纯空格旧 `label` 会中止整批迁移** (`server/modules/terminal/quick-commands.ts:635-644`、`shared/terminal/quick-commands.ts:176`)：`legacyQuickCommandImportItemSchema` 允许 `"   "`，但 `trim()` 后被 `terminalQuickCommandSchema.parse()` 抛出异常中断整批迁移。建议在导入 Schema 上增加 `.refine((v) => v.trim().length > 0)` 或逐条容错跳过。
12. **T01b / T02 / 测试细节**:
    - `frontend/src/app/workspace/composer-insert.test.ts:92-93` 在测试代码中使用了非空断言 `appended.composerReferences![1]!`，建议改为 `assert.ok` 断言。
    - `server/modules/terminal/process.ts:126-132, 162-164` 在 `win32` 下对除 `Path` 外的白名单环境变量未做大小写去重（无泄露风险，仅一致性优化）。
    - 次级失败路径测试缺口：`useMigrateQuickCommands` 失败后重试、mutation 失败时不误清缓存、`tar-stream` 尾部超限流与 `ENOENT` 启动失败、`sanitizeTelegramError` 双重编码/转义变体、`editApproval` 非正整数 `messageId`。

## 架构规范与跨分支集成核查表

| 核查维度                                                    | 结果                      | 说明                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 跨分支交互与合并冲突                                        | 通过（1 项跨层集成回归）  | 5 个分支共 47 文件完全无重叠。T01b 与 T02 在 `terminal/manager.ts` + `terminal/process.ts` 协作正常（`envMode` 默认 `'default'`，插件 PTY 显式传 `'plugin'`）；T01 前端 `api()` 请求体与 T01b 服务端 Zod 路由一致，无双重 `JSON.stringify` 或双重 `decodeURIComponent`。但 T02 的 `authorizeLocalPath` 未接入生产原生选目录链路（见 IMP-1）。 |
| 安全边界（`scan-local` / PTY 白名单 / Telegram / `tar.xz`） | 需修复                    | `scan-local` 已堵住自授权与 sibling/symlink 逃逸；PTY 环境变量白名单严格剥离 `LD_PRELOAD`/`NODE_OPTIONS`/`DYLD_*`/`BASH_ENV`/`LC_API_KEY` 等敏感键；Telegram 配对前成功阻断未配对私聊语音/图片及带斜杠命令的 caption。待补齐 IMP-2、IMP-3、IMP-4、IMP-5。                                                                                     |
| 严格 TypeScript（禁 `any` / `as never` / `!`）              | 通过（测试文件 1 处 `!`） | 变更的生产代码中 0 处 `any`、`as never` 或非空断言 `!`；仅 `composer-insert.test.ts:92-93` 存在 `!`（Minor #12）。                                                                                                                                                                                                                            |
| `use-query` 边界规范                                        | 通过                      | 5 个快捷命令 Hook 均位于 `frontend/src/use-query/terminal/use-*.ts`，使用 Zod 校验响应并按作用域精确失效缓存；`scripts/checks/query-boundaries.mts` 强化了 AST 静态检查与自测。                                                                                                                                                               |
| 文件头维护注释 (`@file`/`@implementation`/`@updated`)       | 通过                      | `npm run check:headers -- --base origin/main` 验证 229 个变更文件全部通过（仅 `tar-stream.ts:2` 描述文本建议补充 `tar.xz`）。                                                                                                                                                                                                                 |
| Mature-Solution-First / Anti-DIY                            | 通过                      | 复用 `zod`、`@babel/parser`、`@tanstack/react-query`、`canonicalPath`/`isPathInside`/`readRegularFileNoFollow` 与系统 `xz` 流式解包，未发现违背原则的脆弱自造轮子。                                                                                                                                                                           |

## 验证门禁与测试执行记录

在 `/tmp/audit-wave1`（Node `v24.11.1`，分支 `audit/wave1-post-merge-review` @ `232a8487`）实测结果：

- `npm run check`：**全绿**（含 `build:markdown`、`check:architecture`、`check:deps` 0 违规、`check:query` 0 遗留、`check:type-safety`、`check:i18n`、`check:ui`、`tsc --noEmit`、`tsc -p frontend/tsconfig.json`、`check:desktop`、`check:tools`）。
- `npm run check:headers -- --base origin/main`：**全绿**（`File maintenance headers verified: 229 changed sources.`）。
- 前端 Wave 1 相关单测（`scripts/run-frontend-tests.mts`，4 个测试文件）：**12/12 通过**。
- 后端 Wave 1 相关单测（`tsx --test`，11 个测试文件）：**72/73 通过**；唯一失败项为 `tests/workbench-plugins-security.test.ts:504`，系当前沙箱 `/tmp/atelier-deps/node_modules/node-pty` 缺少 Node 24 对应原生预编译模块 `prebuilds/linux-x64/pty.node` 的环境问题，非代码缺陷。
