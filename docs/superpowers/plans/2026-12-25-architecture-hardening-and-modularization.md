# 架构安全加固与模块化演进开发任务实施计划

- **关联架构决策（ADR）**：[架构安全加固与模块化演进决策](../../decisions/2026-12-25-architecture-hardening-and-modularization.md)
- **基线提交**：`feat/terminal-hardening` @ `b0cb2cf0`（SQLite `LATEST_SCHEMA_VERSION = 32`）
- **数据库迁移约束**：全程保持 `LATEST_SCHEMA_VERSION = 32` 零迁移，任意单任务均可纯 Git 回退。

---

## 一、执行纪律与主会话 / 子代理协作约定

1. **职责分工**：主会话把控跨模块契约、自动化门禁脚本、桌面真机隔离验收与统一 Git 提交；文件域正交的任务按波次并发派发子代理实施。
2. **子代理刚性边界**：委派任何子代理时必须显式附带——「**禁止执行任何 git 命令（不 commit、不建分支、不 add），git 由主会话按项目规则统一安排。**」
3. **搬迁与拆分两步提交法**（遵循 `.claude/rules/repo-structure.md` 第四节）：涉及跨目录大文件移动（如 T12 搬迁 `branch-wave-dialog.tsx`、T13 下沉 `archive-*.ts`）时，必须先做 **Phase A（纯 `git mv` + 路径导入修正，门禁通过提交）**，再做 **Phase B（内部逻辑拆解，门禁通过提交）**，严禁在单次提交内混杂搬迁与重构。
4. **单 PR 单主题**：严禁将无依赖关系的跨端安全漏洞、门禁修复与 UI 拆分揉进同一 PR，确保每次合入可独立验证与回滚。

---

## 二、四波次阶段与任务依赖拓扑

```text
Wave 1（1–3 天 · P0 功能止血与高危安全封堵，5 路正交可全并发）
  ├── [T01]  终端快捷命令双重 JSON.stringify 修复、缓存前缀失效与 api() 类型防呆
  ├── [T01b] feat/terminal-hardening 分支合入阻断项（模板注入/TOCTOU/Store原子写/herdr隔离/全屏/引用）
  ├── [T02]  本地插件 scan-local 授权封堵、worker-host error 守护与 PTY 环境白名单
  ├── [T03]  Telegram 前置配对鉴权、Bot Token 脱敏、typing 泄漏与 remote-rebuild 修复
  └── [T04]  官方示例插件旧分支 URL 修复、.tar.xz 死代码吞错与 ticket 路由 body 吞错修复
           │
           ▼
Wave 2（3–5 天 · 测试解禁、门禁闭环与核心运行时稳定化）
  ├── [T05] 修复 build-plugins-normalize __commonJS 归一化 + 刷产物 + 修 2 失败 FE 单测 + 递归测试 & CI 闭环
  ├── [T06] 前端 SSE 重连全域刷新、消除 180ms 忙等循环与 ws-client 回调隔离
  └── [T07] 双 DESIGN.md 合一、文档路径同步与静态门禁全面升级
           │
           ▼
Wave 3（1–2 周 · 安全基线单源化、Host SDK 权限矩阵与跨端契约收口）
  ├── [T08] 单源 shared/security/url-guard 沉淀与 Electron/浏览器常驻本地端口隔离（依赖 T03）
  ├── [T09] api-studio 全链路 SSRF 加固与 sqlite-store 修复（依赖 T05, T08）
  ├── [T10] Host SDK 能力矩阵、跨插件可见性、trusted-loader 与 plugin-host-services 加固（依赖 T02, T06）
  └── [T11] 跨端 DTO 去重、ResourceScope、runtime depcruise 封口与桌面补测（依赖 T07, T10）
           │
           ▼
Wave 4（2–4 周 · 结构搬迁、成熟库替换与巨型模块拆解）
  ├── [T12] branch-wave-dialog.tsx（2,074 行）Phase A 搬迁 → Phase B 拆解 + 草稿/Store/快捷键/UI a11y 收口
  ├── [T13] 引入成熟 tar-stream 仅替换 512B TAR 头解析（保留 xz -dc / gunzip）并下沉 archive-*.ts
  ├── [T14] 后端与共享层巨型模块拆解（plugin-host-services / lsp / validateUiSpec / shortcuts / shared/types）
  └── [T15] 前端超大 CSS/Monaco 桥接拆解 + 示例插件 Worker TS 化与巨型文件瘦身
```

---

## 三、全量开发任务总览表（T01 – T15，含 T01b 共 16 项）

|   编号   | 波次 / 级别 | 任务名称                                                    | 前置依赖 | 可并行文件域                                                                                                                                                                                                  | 预估规模 | 核心交付物                                                                  |
| :------: | :---------: | ----------------------------------------------------------- | :------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------: | --------------------------------------------------------------------------- |
| **T01**  | W1 / **P0** | 终端快捷命令双重序列化、缓存前缀与 `api()` 类型防呆         |    无    | `frontend/src/{api,use-query/terminal}/`, `scripts/checks/query-boundaries.mts`                                                                                                                               |  **S**   | 3 处修复 + 前缀失效 + `api()` 类型拦截 + AST 门禁                           |
| **T01b** | W1 / **P0** | `feat/terminal-hardening` 分支合入阻断项专项收口            |    无    | `shared/terminal/quick-commands.ts`, `server/modules/{terminal,runs/mcp-tools}/`, `server/http/terminal/`, `features/{terminal/index.tsx,chat/transcript/turn-parts.tsx}`, `app/workspace/composer-insert.ts` |  **M**   | 单次回调模板替换 + TOCTOU 复核 + 写锁/原子写 + herdr 隔离 + 全屏/引用修复   |
| **T02**  | W1 / **P0** | `scan-local` 门禁封堵、`worker-host` 守护与插件 PTY 隔离    |    无    | `server/modules/plugins/external/`, `server/runtime/plugin-terminal-manager.ts`, `terminal/process.ts`                                                                                                        |  **S**   | `scanLocal` 鉴权 + `child.on('error')` + PTY 环境白名单                     |
| **T03**  | W1 / **P0** | Telegram 前置配对、Token 脱敏、`typing` 与重建竞态修复      |    无    | `desktop/channels/`                                                                                                                                                                                           |  **S**   | 语音/附件前置配对 + 异常脱敏 + `stopTyping` + rebuild 锁                    |
| **T04**  | W1 / **P1** | 示例插件旧分支 URL、`.tar.xz` 死代码与 `ticket` 吞错修复    |    无    | `external-plugin-manager.tsx`, `tar-stream.ts`, `tickets/routes.ts`                                                                                                                                           |  **S**   | `main`/版本链接 + 修复 `abortedByExtractor` + 400 校验                      |
| **T05**  | W2 / **P0** | 修构建归一化、刷产物、修 2 FE 测试、递归测试与 CI 闭环      |    无    | `scripts/{build-plugins-normalize.mts,run-frontend-tests.mts}`, `package.json`, `.github/workflows/`, 2 测试                                                                                                  |  **M**   | `__commonJS` 归一化 + 122 个 FE 单测全纳管 + `check:plugins` 入主门禁/CI    |
| **T06**  | W2 / **P1** | SSE 重连全域刷新、消除 180ms 忙等与 `ws-client` 异常隔离    |    无    | `frontend/src/app/events.ts`, `host-sdk/ws-client.ts`                                                                                                                                                         |  **M**   | `meta` 自动刷新 + 无忙等补偿 + 通知水位线 + WS 隔离                         |
| **T07**  | W2 / **P1** | 双 `DESIGN.md` 合一、规则路径同步与静态门禁全面升级         |    无    | `DESIGN.md`, `frontend/DESIGN.md`, `.claude/rules/`, `scripts/checks/`                                                                                                                                        |  **S**   | 单一设计契约 + 三级行数棘轮 + 全部 rule/ui/fs.watch 门禁                    |
| **T08**  | W3 / **P1** | 单源 `url-guard` 沉淀与 Electron/浏览器常驻端口隔离         |   T03    | `shared/security/url-guard.ts`, `desktop/{host,browser}/`                                                                                                                                                     |  **M**   | `url-guard` 库 + 全分区 `onBeforeRequest` + Agent Origin 保护               |
| **T09**  | W3 / **P1** | `api-studio` 全链路 SSRF 加固与 `sqlite-store` 边界修复     | T05, T08 | `examples/plugins/api-studio/`, `tests/api-studio-*.test.ts`                                                                                                                                                  |  **M**   | 全默认拦截 + `apifox-sync` 收口 + pinned DNS + FTS/句柄修复                 |
| **T10**  | W3 / **P1** | Host SDK 能力矩阵、跨插件可见性与服务端/IDE 插件加固        | T02, T06 | `shared/plugins/capabilities.ts`, `host-sdk/`, `plugin-host-services.ts`, `code-explorer-ide/worker/`                                                                                                         |  **M**   | 权限矩阵 + `visibility` 总线 + 生命周期/ReDoS/AAD/深引收敛/原子写入         |
| **T11**  | W3 / **P1** | DTO 去重、`ResourceScope`、`runtime` `depcruise` 与桌面补测 | T07, T10 | `shared/`, `server/runtime/*.ts（不含 plugin-host-services.ts）`, `server/{http,modules}/`, `.dependency-cruiser.cjs`, `tests/`                                                                               |  **M**   | `ResourceScope` 4 处 `.unref()` + 其余 28 处深引收敛 + 桌面补测             |
| **T12**  | W4 / **P1** | `branch-wave-dialog` 迁出拆解 + 草稿/Store/快捷键/UI 收口   | T07, T10 | `frontend/src/{app,features,components}/`, `notify-hub/`                                                                                                                                                      |  **L**   | Phase A/B 拆分 + `storage-keys` + 动态终端键位 + `:focus-visible`/控件      |
| **T13**  | W4 / **P2** | 引入成熟 `tar-stream` 仅替换手写 TAR 解析并下沉归档模块     | T04, T11 | `package.json`, `server/{infra/archives,http/projects,modules/editor-extensions}/`                                                                                                                            |  **M**   | 删除 639 行两套手写 TAR + 保留 `xz`/`gunzip` + `http/projects` 回归薄路由   |
| **T14**  | W4 / **P1** | 后端与共享层巨型模块拆解                                    | T10, T11 | `server/runtime/plugin-host-services.ts`, `server/modules/lsp/`, `shared/`                                                                                                                                    |  **L**   | `plugin-host-services` / `lsp` / `validateUiSpec` / `shortcuts` / i18n 拆分 |
| **T15**  | W4 / **P2** | 前端超大 CSS/Monaco 桥接拆解与示例插件 TS 化瘦身            | T05, T09 | `chat.css`, `extensions.css`, `monaco-lsp-bridge.ts`, `examples/plugins/`                                                                                                                                     |  **L**   | 样式与桥接拆分 + `:focus-visible` 补全 + 示例 Worker TS 化                  |

---

## 四、逐任务工程实施卡（T01 – T15）

### Wave 1：P0 功能止血与高危安全封堵（1–3 天）

#### T01 · 终端快捷命令双重 `JSON.stringify` 修复、缓存前缀失效与 `api()` 类型防呆（P0 / S）

- **缺陷锚点**：[client.ts](../../frontend/src/api/client.ts#L51-L52)、[use-upsert-quick-command.ts](../../frontend/src/use-query/terminal/use-upsert-quick-command.ts#L19-L25)、[use-prepare-quick-command-run.ts](../../frontend/src/use-query/terminal/use-prepare-quick-command-run.ts#L17-L23)、[use-migrate-quick-commands.ts](../../frontend/src/use-query/terminal/use-migrate-quick-commands.ts#L41-L44)、[use-delete-quick-command.ts](../../frontend/src/use-query/terminal/use-delete-quick-command.ts#L22)、[server/http/terminal/routes.ts](../../server/http/terminal/routes.ts#L79,L93,L103)。
- **依赖**：无（独立前端 + 检查脚本文件域）。
- **文件边界**：
  - `frontend/src/use-query/terminal/{use-upsert-quick-command,use-prepare-quick-command-run,use-migrate-quick-commands,use-delete-quick-command,use-restore-builtin-quick-commands}.ts`
  - `frontend/src/api/client.ts`
  - `scripts/checks/query-boundaries.mts`
  - `frontend/src/use-query/terminal/quick-commands.test.ts`（新建）
- **实施步骤**：
  1. 移除上述 3 个 hook 中对 `options.body` 的显式 `JSON.stringify(...)`，直接传递对象；为 `use-migrate-quick-commands.ts` 补齐响应 `schema` 校验；将 `use-{upsert,delete,restore-builtin}-quick-command*.ts` 修改 `global`/`builtin` 时的缓存失效改为前缀 `['terminal', 'quick-commands']`（避免跨项目切回后看到旧全局/内置列表）。
  2. 在 `frontend/src/api/client.ts` 中使用条件类型收窄 `body`：当 `rawBody !== true` 时禁止传入 `string`（编译期阻断重复序列化）。
  3. 在 `scripts/checks/query-boundaries.mts` 增加 AST 检查，禁止向 `api(...)` 的 `body` 属性传入 `JSON.stringify(...)` 调用。
  4. 新增单测覆盖前端请求体序列化一次 + 后端 `server/http/terminal/routes.ts` Zod 解析成功。
- **验收标准**：`npm run check`、`npm test` 通过；模拟触发 3 个快捷命令接口不再返回 HTTP 400 `ZodError`。

#### T01b · `feat/terminal-hardening` 分支合入阻断项专项收口（P0 / M）

- **缺陷锚点**：[shared/terminal/quick-commands.ts](../../shared/terminal/quick-commands.ts#L363-L370)、[quick-command-tools.ts](../../server/modules/runs/mcp-tools/quick-command-tools.ts#L288-L328)、[server/modules/terminal/quick-commands.ts](../../server/modules/terminal/quick-commands.ts#L260-L310,L444-L471)、[terminal/manager.ts](../../server/modules/terminal/manager.ts#L273-L279)、[terminal/profiles.ts](../../server/modules/terminal/profiles.ts#L271-L274)、[features/terminal/index.tsx](../../frontend/src/features/terminal/index.tsx#L191-L212)、[terminal/routes.ts](../../server/http/terminal/routes.ts#L118)、[composer-insert.ts](../../frontend/src/app/workspace/composer-insert.ts#L22-L25,L141-L156)、[turn-parts.tsx](../../frontend/src/features/chat/transcript/turn-parts.tsx#L121-L158)。
- **依赖**：无（与 `T01`、`T02`、`T03`、`T04` 文件域 100% 正交，Wave 1 五路并行）。
- **文件边界**：
  - `shared/terminal/quick-commands.ts`
  - `server/modules/terminal/{quick-commands,manager,profiles}.ts`
  - `server/modules/runs/mcp-tools/quick-command-tools.ts`
  - `server/http/terminal/routes.ts`
  - `frontend/src/features/terminal/index.tsx`
  - `frontend/src/app/workspace/composer-insert.ts`、`frontend/src/features/chat/transcript/turn-parts.tsx`
  - 对应单元/安全回归测试（`tests/quick-commands-*.test.ts`、`frontend/src/app/workspace/composer-insert.test.ts` 等）
- **实施步骤**：
  1. **修复模板注入（Critical）**：将 `renderQuickCommandLine` 循环 `replaceAll` 改为基于 `/\{\{([A-Za-z_][A-Za-z0-9_]{0,47})\}\}/g` 的**单次正则函数回调**替换 `(full, name) => escapedMap.get(name) ?? full`（规避二次展开及 `String.prototype.replace` 中 `$&`/`$'` 特殊模式），并补充多参数交叉注入测试。
  2. **补齐 `target="terminal"` 审批后 TOCTOU 复核**：在 `QuickCommandsStore` 暴露 `verifyPreparedScript`（覆盖 `project | global` 脚本），`quick-command-tools.ts:288` 发送至共享终端前复核脚本正文，不一致抛 409 `QUICK_COMMAND_MODIFIED`。
  3. **加固 `QuickCommandsStore` 原子性与校验顺序**：按 `canonicalPath(dirPath)` 建立串行写队列避免并发 `upsert`/`remove`/`migrateLegacy` 丢更新；将 `writeManifest` 改为同目录 tmp + `renameSync` 原子写；`upsert` 中将 `terminalQuickCommandSchema.parse()` 提前至写 `0o755` 脚本文件之前；为 `readLayer` 读取/解析 `manifest.json` 失败补充结构化 `console.warn`。
  4. **隔离 `herdr` 会话与修路由解码**：`terminal/{manager,profiles}.ts` 使工作台拉起的全部 `herdr` pane 均显式传入独立 `--session atelier-<shortId>`（避免跨会话与外部系统终端镜像 `"default"`）；删除 `server/http/terminal/routes.ts:118` 多余二次 `decodeURIComponent(rawId)`，改用 `const id = parts[3] ?? ''`（上游 `request-handler.ts:116` 已解码并捕获 `URIError` 返 400）。
  5. **修复全屏快捷键状态同步与文件引用渲染**：在 `frontend/src/features/terminal/index.tsx` 提取共用 `toggleFullscreen()` 供快捷键与按钮调用，确保同步触发 `if (props.expanded && !fullscreen) props.onRequestExpand()`；在 `composer-insert.ts` 补 `..` 段纵深过滤与 `contextPaths`/`text` 同名 `@path` 跨源去重；在 `turn-parts.tsx:121-158` 接入 `looksLikeFileReference` 过滤避免误将 `@alice` 渲染为文件徽章。
- **验收标准**：`npm run check`、`npm test`（含新增模板注入、TOCTOU、原子写、`herdr` 隔离与文件引用测试）全通过。

#### T02 · 本地插件 `scan-local` 授权封堵、`worker-host` 守护与插件 PTY 隔离（P0 / S）

- **缺陷锚点**：[routes.ts](../../server/http/plugins/routes.ts#L101-L104)、[installer-service.ts](../../server/modules/plugins/external/installer-service.ts#L98-L106,L413-L416)、[worker-host.ts](../../server/modules/plugins/external/worker-host.ts#L680-L868,L947)、[plugin-terminal-manager.ts](../../server/runtime/plugin-terminal-manager.ts#L109-L111)、[process.ts](../../server/modules/terminal/process.ts#L44-L65)。
- **依赖**：无（独立 `server/` 文件域）。
- **文件边界**：
  - `server/modules/plugins/external/{installer-service,local-loader,worker-host}.ts`
  - `server/runtime/plugin-terminal-manager.ts`
  - `server/modules/terminal/process.ts`
  - `tests/workbench-plugins-security.test.ts`（新建）
- **实施步骤**：
  1. 在 `installer-service.ts:413` `scanLocal(rootPath)` 入口校验 `localAuth.isEnvEnabled?.()`（`ATELIER_ENABLE_LOCAL_PLUGINS === '1'`）或 `rootPath` 自身已被桌面原生目录选择器预授权（仅授权选定根目录及其合法子路径），未授权时直接抛出 `403 LOCAL_PLUGINS_DISABLED`。
  2. 在 `worker-host.ts:680-868` 注册 `child.on('error', (err) => ...)`，统一清理资源与挂起 RPC 并记录崩溃；为 L947 RPC 超时 `setTimeout` 增加 `.unref?.()`。
  3. 在 `terminal/process.ts` 新增面向插件 PTY 的严格环境白名单构造器（仅保留 `PATH`/`HOME`/`USER`/`SHELL`/`TERM`/`LANG`/`LC_*`/`TMPDIR` 等非敏感变量），由 `plugin-terminal-manager.ts` 调用，剥离 `.env` 中的 API Key 与 Token。
  4. 新增单测验证未授权 HTTP `scan-local` 返回 403、Worker `error` 事件不击溃主进程、插件 PTY 环境不含敏感密钥。
- **验收标准**：`npm run check` 与新增安全回归单测通过；原有 `tests/workbench-plugins-*.test.ts` 全绿。

#### T03 · Telegram 前置配对鉴权、Token 脱敏、`typing` 泄漏与远程重建竞态修复（P0 / S）

- **缺陷锚点**：[polling-handlers.mts](../../desktop/channels/telegram/polling-handlers.mts#L121-L204)、[adapter.mts](../../desktop/channels/telegram/adapter.mts#L218-L219,L340-L368)、[remote-rebuild.mts](../../desktop/channels/remote-rebuild.mts#L185-L192,L225-L240)、[pairing-guard.mts](../../desktop/channels/pairing-guard.mts#L35,L80-L115)。
- **依赖**：无（独立 `desktop/channels/` 文件域）。
- **文件边界**：
  - `desktop/channels/telegram/{polling-handlers,adapter,callback-codec,menu-config}.mts`
  - `desktop/channels/{remote-rebuild,pairing-guard}.mts`
  - `tests/telegram-security-and-lifecycle.test.ts`（新建）
- **实施步骤**：
  1. 在 `polling-handlers.mts` 为 `voice`/`audio`/`photo`/`document` 分支抽统一前置配对检查（复用 `admitTelegram` / 已绑定会话鉴权），未配对陌生私聊禁止触发文件下载与 `transcribeTelegramVoice`。
  2. 为 `downloadTelegramFile` 增加 `AbortSignal.timeout` 与流式累加字节限制（读流前先判断体积，不直接 `res.arrayBuffer()`）；抽取 `sanitizeTelegramError(err, trimmedToken)` 脱敏所有回传给 Telegram 聊天的异常文本。
  3. 修复 `adapter.mts:218-219`（单段回复 `part === 0` 送达后立即调用 `stopTyping`）与 `polling-handlers.mts:146-159`（`finally` 确保 `stopTyping`）；为 `adapter.mts:538` 补充 `Number.isFinite` 校验；`menu-config.mts` 改用稳定模型 ID 或校验 `ChannelExecutionMode` 白名单。
  4. 修复 `remote-rebuild.mts`: 同步置位 `inProgress = true`（放在 `await resolveSourceDir()` 之前并用 `try/finally` 释放），Windows 环境下通过安全参数传递运行 `cmd.exe /c npm ...` 避免 Node 24 `EINVAL`；为 `pairing-guard.mts` 的 `pending` Map 增加上限淘汰并去重同 `chatId` 重复弹窗广播。
- **验收标准**：`npm run check:desktop` 与新增通道安全单测通过。

#### T04 · 示例插件旧分支 URL、`.tar.xz` 死代码与 `ticket` 吞错修复（P1 / S）

- **缺陷锚点**：[external-plugin-manager.tsx](../../frontend/src/features/inspector/settings/plugins/external-plugin-manager.tsx#L90-L91)、[tar-stream.ts](../../server/modules/editor-extensions/tar-stream.ts#L234-L236,L275-L299)、[http/tickets/routes.ts](../../server/http/tickets/routes.ts#L46-L49)。
- **依赖**：无。
- **文件边界**：
  - `frontend/src/features/inspector/settings/plugins/external-plugin-manager.tsx`
  - `server/modules/editor-extensions/tar-stream.ts`
  - `server/http/tickets/routes.ts`
  - `tests/editor-extensions-tar-error.test.ts`（新建）
- **实施步骤**：
  1. 将 `external-plugin-manager.tsx:90-91` 的 `OFFICIAL_REPO_BASE` 从 `feat/workbench-plugin-system` 迁移为 `main`（或集中配置常量）。
  2. 修复 `tar-stream.ts:275-299`：将 `abortedByExtractor = true` 移出无条件 `finally`，仅在流读取抛错或提前截断时置位；补单测验证损坏 `.tar.xz` 流必抛 `AppError` 而不静默返回成功。
  3. 修复 `http/tickets/routes.ts:46-49`：移除 `.catch(() => ({}))`，仅当无请求体（空体）时允许默认 `{}`，畸形 JSON 或超限请求直接返回 400/413。
- **验收标准**：`npm run check`、`npm test` 全部通过。

---

### Wave 2：测试解禁、CI 门禁闭环与核心运行时稳定化（3–5 天）

#### T05 · 修构建归一化、重建漂移产物、修 2 失败 FE 单测、启用递归测试与 CI 闭环（P0 / M）

- **缺陷锚点**：`npm run check:plugins` 在标准检出下退出码 `1`、[scripts/build-plugins-normalize.mts](../../scripts/build-plugins-normalize.mts#L9,L22-L25)（漏归一化 esbuild `__commonJS` 路径属性键致 `/tmp/atelier-deps` 泄漏）、[run-frontend-tests.mts](../../scripts/run-frontend-tests.mts#L13-L19,L25)、[plugins.test.ts](../../frontend/src/app/plugins/plugins.test.ts#L2179)、[plugin-settings.test.ts](../../frontend/src/features/inspector/settings/plugins/plugin-settings.test.ts#L27-L96)、[dependency-checks.yml](../../.github/workflows/dependency-checks.yml#L50,L70,L123)、[openwiki-update.yml](../../.github/workflows/openwiki-update.yml#L31,L60)。
- **依赖**：无（T04 不触碰 `examples/plugins/` 构建产物，可并行或直接启动）。
- **文件边界**：
  - `scripts/build-plugins-normalize.mts`（及对应单测）
  - `examples/plugins/api-studio/worker/index.mjs`（由 `npm run build:plugins` 重建清除 85 处 `/tmp/atelier-deps`）
  - `frontend/src/app/plugins/plugins.test.ts`
  - `frontend/src/features/inspector/settings/plugins/plugin-settings.test.ts`（或拆为 `*.browser.test.ts`）
  - `scripts/run-frontend-tests.mts`、`package.json`
  - `.github/workflows/{dependency-checks,openwiki-update}.yml`
- **实施步骤**：
  1. 先修补 `scripts/build-plugins-normalize.mts`，在覆盖 `// ...` 注释行的同时归一化 `__commonJS` 打包键（如 `"../../../<any>/node_modules/..."(exports) {` -> `"node_modules/..."(exports) {`，并核对换行符归一与单测）；随后运行 `npm run build:plugins` 刷新 `api-studio/worker/index.mjs`，确保 `npm run check:plugins` 在任何工作树下稳定返回 `0`。
  2. 排查并修复 `frontend/src/app/plugins/plugins.test.ts:2179` 断言漂移；修复 `plugin-settings.test.ts` 的 `tsconfig` 路径（改为 `frontend/tsconfig.json`）及 `monaco-vim` 打包解析问题（或按 `*.browser.test.ts` 规范剥离入浏览器集成测试脚本 `test:frontend:browser`）。
  3. 修改 `scripts/run-frontend-tests.mts` 为递归 glob `['frontend/src/**/*.test.{ts,mts,tsx}']`（排除仅限真实浏览器的 `*.browser.test.*` 若做分层），并修复 L25 识别 `.tsx` 显式路径参数。
  4. 将 `npm run check:plugins` 接入 `package.json` 的 `check`（及 CI `verify`）；CI `cross-platform-checks` 改用 `npm run test:cross-platform` 覆盖全部 6 个跨平台单测；调整 CI 步骤避免 `precheck`/`prebuild` 重复跑 `build:markdown`；加固 `openwiki-update.yml` 移除自修改路径 `.github/workflows/openwiki-update.yml` 并锁定 CLI 依赖安装源/锁文件。
- **验收标准**：`npm run check && npm run check:plugins && npm test` 退出码全为 `0`，前端测试执行总数覆盖全部 122 个用例（或按单元测试 + 浏览器集成清晰分层且均被 CI 运行）。

#### T06 · 前端 SSE 重连全域刷新、消除 180ms 忙等与 `ws-client` 异常隔离（P1 / M）

- **缺陷锚点**：[events.ts](../../frontend/src/app/events.ts#L114-L152,L245-L264)、[ws-client.ts](../../frontend/src/app/plugins/host-sdk/ws-client.ts#L231,L245-L277)。
- **依赖**：无（独立前端文件域，可与 T05/T07 并行）。
- **文件边界**：
  - `frontend/src/app/events.ts`、`frontend/src/use-query/`（声明重连刷新 `meta`）
  - `frontend/src/app/plugins/host-sdk/ws-client.ts`
  - `frontend/src/app/events.test.ts`（新建）、`frontend/src/app/plugins/host-sdk/ws-client.test.ts`（新建）
- **实施步骤**：
  1. 在 `events.ts:129-142` `refreshVisible()` 补齐 `ticketKeys.all` 与 `pluginKeys.all`，并演进为基于 TanStack Query `meta: { refreshOnSseReconnect: true }` 的 predicate 自动失效。
  2. 将 `events.ts:114-123` `alreadyFetching` 的无条件重入队循环改为每个 `hash` 单次 `dirtyAfterInflight` 标记（仅当在途请求期间又有新 SSE 到达时才在结束后补发 1 次），消除 180ms 忙等空转。
  3. 推进 `onopen` 重连回放水位线保护 `notifyRunFinished` / `notifyScheduledTaskResult` / TTS；修复 `latest === 0 && id === 0` 空 `lastEventId` 静默丢弃边界。
  4. 为 `ws-client.ts` 的 `onOpened`、`onChunk`、`onEnd`、`onError` 统一包裹错误隔离，记录告警并将流错误通知 `onError` 而非击穿 WS 监听或咽下异常。
- **验收标准**：新增 `events.test.ts` 与 `ws-client.test.ts` 覆盖重连补刷、慢查询不忙等、离线不重复弹窗与 WS 异常隔离。

#### T07 · 双 `DESIGN.md` 合一、规则路径同步与静态门禁全面升级（P1 / S）

- **缺陷锚点**：根 [DESIGN.md](../../DESIGN.md) vs [frontend/DESIGN.md](../../frontend/DESIGN.md)、[repo-structure.md](../../.claude/rules/repo-structure.md#L14)、[api.md](../../.claude/rules/api.md#L31)、`scripts/checks/{architecture,import-boundaries,type-safety,query-boundaries,ui}.mts`。
- **依赖**：无（纯文档与门禁脚本域，注意在收紧 `ui.mts` 时将现有 `checkbox` 登记至棘轮基线以保证存量零报错）。
- **文件边界**：
  - `DESIGN.md`、`frontend/DESIGN.md`、`.claude/rules/{repo-structure,api,state}.md`
  - `scripts/checks/{architecture,import-boundaries,type-safety,query-boundaries,ui}.mts`、`scripts/checks/ui-legacy.json`（新建棘轮文件）
- **实施步骤**：
  1. 合并两份 `DESIGN.md` 为单一权威宿主规范（明确宿主 vs 插件规范边界，迁出 `StudioSelect`/`.as-*` 至插件文档，豁免 `monaco-theme-sync.ts` Token fallback 映射表）。
  2. 更新 `repo-structure.md:14`（删除 `rtk/`，补全 9 个实际 `shared/` 子域）、`api.md:31`（修正 3 个已迁移路径与 `shared/types.ts` 真实定位）、`state.md`（正式承认高频渲染外部 store 边界并规定订阅 `try/catch` 与 `storageKeys` 注册表）。
  3. 清理 `import-boundaries.mts` L45/L49 两条死正则，跳过 `FILE_LINE_LIMITS` 已管控文件并升级三级行数治理（`>400` info / `>800` baseline 棘轮 / `>1200` 强制上限 + `--report`）。
  4. `architecture.mts` 改为全量扫描 `.claude/rules/*.md`（覆盖 `genui.md`/`repo-structure.md`）并把裸 `fs.watch` 禁令扩展至整个 `server/`；`type-safety.mts` 纳入 `packages/markdown/src`；`query-boundaries.mts` 补 `query-legacy.json` 陈旧条目校验；`ui.mts` 禁止裸 `radio`、非 `hidden`/`sr-only` 的 `file` 及无替代焦点环的 `outline: none`/`0`，并对 16 处 `checkbox` 建立只减不增棘轮（同时覆盖 `examples/plugins/*/src/` 基础控件检查）。
- **验收标准**：`npm run check` 退出码 `0` 且 `ui.mts --self-test` 包含新规则测试。

---

### Wave 3：安全基线单源化、插件权限矩阵与跨端契约收口（1–2 周）

#### T08 · 单源 `url-guard` 沉淀与 Electron 主窗口/内嵌浏览器常驻本地端口隔离（P1 / M）

- **缺陷锚点**：[window.mts](../../desktop/host/lifecycle/window.mts#L49-L54)、[extensions.mts](../../desktop/browser/extensions.mts#L29-L38)、[controller-core.mts](../../desktop/browser/controller-core.mts#L214-L224,L321-L348,L791-L797,L850)、[tool-executor.mts](../../desktop/browser/tool-executor.mts#L276-L349)、[downloads.mts](../../desktop/browser/downloads.mts#L81-L95,L179-L196,L242-L246)。
- **依赖**：T03。
- **文件边界**：
  - 新建 `shared/security/url-guard.ts` 与 `tests/url-guard.test.ts`
  - `desktop/host/lifecycle/{window,window-permissions}.mts`
  - `desktop/browser/{extensions,controller-core,tool-executor,downloads}.mts`
- **实施步骤**：
  1. 实现 `shared/security/url-guard.ts`（`tryParseUrl`、`isLoopbackOrLocalhostHost`、`isCloudMetadataIpOrHost`、`isWorkbenchAdminTarget`），覆盖 RFC 6761 `*.localhost`、`localhost.`、`127.0.0.0/8`、`0.0.0.0`、`[::1]`、`[::ffff:127.0.0.0/104]` 及全部 IPv4/IPv6 元数据映射形式。
  2. `window.mts:49-54` 改用 `isTrustedOriginUrl`；将 `extensions.mts` 的本地工作台端口 `onBeforeRequest` 拦截抽离 Vimium 条件，挂载为所有浏览器分区的常驻安全守卫并包裹 `tryParseUrl`；`controller-core.mts:219` 改用 `isLoopbackOrLocalhostHost`。
  3. 修复 `controller-core.mts`：Agent Tab 非工具运行期间对 `window.open` 保持收紧 Origin 校验（不再因 `allowedOrigins === undefined` 放行任意导航）；`browser_handle_dialog` 移至 Origin 校验后；`browser_open_tab` 先校验 URL/Origin 再创建 `WebContentsView`。
  4. 修复 `downloads.mts` `disposeByScope` 异步竞态、`saveCompleted` `EEXIST` 最大重试次数上限及补全 Windows 危险脚本扩展名阻断列表（`.vbs/.vbe/.js/.jse/.wsf/.wsh/.hta/.reg/.msc/.pif/.chm`）。
- **验收标准**：`npm run check:desktop`、`npm run test:cross-platform` 与对抗 URL 矩阵单测全通过。

#### T09 · `api-studio` 全链路 SSRF 加固与 `sqlite-store` 边界修复（P1 / M）

- **缺陷锚点**：[http-executor.ts](../../examples/plugins/api-studio/src/worker/http-executor.ts#L322,L640,L905-L954)、[worker/index.ts](../../examples/plugins/api-studio/src/worker/index.ts#L750,L906,L2021)、[apifox-sync.ts](../../examples/plugins/api-studio/src/worker/apifox-sync.ts#L36-L69)、[ssrf.ts](../../examples/plugins/api-studio/src/shared/ssrf.ts#L64-L82)、[sqlite-store.ts](../../examples/plugins/api-studio/src/worker/storage/sqlite-store.ts#L197-L313,L513,L1361-L1432,L1500)。
- **依赖**：T05、T08（可复用 `shared/security/url-guard.ts` 算法保持同源一致）。
- **文件边界**：
  - `examples/plugins/api-studio/src/shared/ssrf.ts`
  - `examples/plugins/api-studio/src/worker/{http-executor,oauth2-service,apifox-sync,index,host-bridge}.ts`
  - `examples/plugins/api-studio/src/worker/storage/sqlite-store.ts`
  - `examples/plugins/api-studio/worker/index.mjs`（重建刷新）及 `tests/api-studio-*.test.ts`
- **实施步骤**：
  1. 将 `http-executor.ts:322` 与 `worker/index.ts:750,906,2021` 全部默认改为 `blockCloudMetadata = true`；`apifox-sync.ts` 接入安全 HTTP 执行器并禁止重定向携带 `Authorization`。
  2. `ssrf.ts` 补全 IPv4-translated / IPv4-compatible / NAT64 / 6to4 地址拦截；对标 `sse-client.ts` 采用 pinned DNS `lookup` 消除 `fetch()` 二次解析 TOCTOU；3xx 跳转移除未消费 `res.body?.cancel()` 并剥离自定义 `apikey` Header。
  3. 修复 `sqlite-store.ts`：DDL 失败时确保 `db.close()`；`upsertCollectionInternal` 改为 `ON CONFLICT(collection_id, id)` 或显式清理关联 `schemas_fts`；`searchSchemasFts` 纯标点查询改走 `LIKE` 降级而非返回全量；`appendHistory` 增加 `rowid DESC` 排序；`host-bridge.ts` 为 `pendingHostCalls` 增加超时与断开清理。
  4. 执行 `npm run build:plugins` 刷新 `api-studio/worker/index.mjs`。
- **验收标准**：`npm run check:plugins`、`tests/api-studio-*.test.ts` 全通过，新增 SSRF 绕过与 FTS5 边界测试全绿。

#### T10 · Host SDK 声明式权限矩阵、跨插件可见性、`trusted-loader` 泄漏与服务端/IDE 插件加固（P1 / M）

- **缺陷锚点**：[trusted-loader.ts](../../frontend/src/app/plugins/host-sdk/trusted-loader.ts#L507-L591,L825-L1100)、[cross-plugin-bus.ts](../../frontend/src/app/plugins/host-sdk/cross-plugin-bus.ts#L65-L194)、[workbench-bridge.ts](../../frontend/src/app/plugins/host-sdk/workbench-bridge.ts#L43-L49,L240-L249)、[use-workbench-plugin-bridge.ts](../../frontend/src/app/workspace/use-workbench-plugin-bridge.ts#L71-L106,L279-L303)、[workbench-shell.tsx](../../frontend/src/app/plugins/workbench/workbench-shell.tsx#L214-L223,L479-L480)、[package-validator.ts](../../server/modules/plugins/external/package-validator.ts#L221-L239,L301-L302)、[trusted-asset-route.ts](../../server/http/plugins/trusted-asset-route.ts#L117-L135)、[plugin-host-services.ts](../../server/runtime/plugin-host-services.ts#L621-L647,L1287-L1317,L1431-L1437)、[code-explorer-ide/worker/{index,search-utils}.mjs](../../examples/plugins/code-explorer-ide/worker/search-utils.mjs)。
- **依赖**：T02、T06。
- **文件边界**：
  - 新建 `shared/plugins/capabilities.ts`
  - `frontend/src/app/plugins/host-sdk/{trusted-loader,cross-plugin-bus,workbench-bridge}.ts`、`frontend/src/app/workspace/use-workbench-plugin-bridge.ts`、`frontend/src/app/plugins/workbench/workbench-shell.tsx`
  - `server/modules/plugins/external/package-validator.ts`、`server/http/plugins/trusted-asset-route.ts`、`server/runtime/plugin-host-services.ts`
  - `examples/plugins/code-explorer-ide/worker/{index,search-utils}.mjs`
- **实施步骤**：
  1. 在 `shared/plugins/capabilities.ts` 定义声明式能力矩阵，并在 `trusted-loader.ts` 为 `files`/`editorExtensions`/`setEditorKeymapMode`/`git`/`browser` 统一套用 Fail-Closed 守卫；`getRawUrl` 复用 `sanitizeWorkbenchFilePath`；修补 `onDidChangeShortcutPreferences` `bindDisposable` 泄漏、`getShortcutPreferences` `isDisposed` 守卫、`loadedRealmDigests` 写入时机延后至 `importModule` 成功之后、取消激活补调 `toastStore.dismissByPlugin`、`disposeAll()` 完整复位，以及 `use-workbench-plugin-bridge.ts` 补调 `returnToChat()` / 统一 `terminal.isAvailable` 判断、`workbench-bridge.ts` 入口拦截 `\x1b`/控制字符。
  2. `cross-plugin-bus.ts` 增加命令/事件 `visibility: 'public' | 'internal'`（默认 `'internal'`）与 `callerPluginId` 权限校验；统一 `*`/`onSlot:*` 延迟激活命令发现。
  3. 服务端修复 `package-validator.ts` 原子备份覆盖回滚与 `networkAllowlist` 禁内网/元数据域名；`trusted-asset-route.ts` 将 `readFile` 纳入 `try/catch` + `O_NOFOLLOW` + 大小限制；`plugin-host-services.ts` 加密绑定 `setAAD(pluginId)`、`fs.rename` 补 `assertTargetDoesNotContainDataDir`、`workspace.emit` 加 `try/catch`，**并顺手将该文件第 130 行 `#server/modules/terminal/process.js` 内部深引收敛回 `#server/modules/terminal/index.js`（避免与 T11 重叠并提前满足 `depcruise` 规则）**。
  4. `code-explorer-ide/worker/` 串行化 `reconcileWatchedFiles` 并加代际校验、为正则与 glob 增加长度/回溯防护、补齐 `normalizeRelativePath` / `oid` 与 `pendingHostCalls` 超时；`workbench-shell.tsx` 对含空格路径的 tab key 编码再用于 HTML ID，并为禁用崩溃插件失败补 UI 错误提示。
- **验收标准**：`npm run check`、`npm test`、新增安全与生命周期回归测试全通过。

#### T11 · 跨端 DTO 去重、`ResourceScope`、`server/runtime` `depcruise` 封口与桌面补测（P1 / M）

- **缺陷锚点**：[shared/voice.ts](../../shared/voice.ts#L39-L45)、[server/modules/voice/transcribe.ts](../../server/modules/voice/transcribe.ts#L25-L29)、[server/modules/lsp/types.ts](../../server/modules/lsp/types.ts#L32-L37)、[server/db/repositories/telegram.ts](../../server/db/repositories/telegram.ts#L45-L51)、[panel-sdk.ts](../../frontend/src/panel-sdk.ts#L8,L20)、`use-query/` 5 处无校验响应 + 2 处裸 `fetch`、`server/runtime/` 29 处深引、4 处缺 `.unref()` 定时器、[discussion.ts](../../server/modules/runs/side-chat/discussion.ts#L207-L209)、[git/changes.ts](../../server/http/git/changes.ts#L69-L79,L152)、[desktop/host/files/service.mts](../../desktop/host/files/service.mts#L58-L164)、[desktop/bootstrap/ipc-and-window.mts](../../desktop/bootstrap/ipc-and-window.mts)。
- **依赖**：T07、T10（T10 先收敛 `plugin-host-services.ts:130` 深引，确保本任务开启 `depcruise` 新规则时 CI 全绿且文件域互不冲突）。
- **文件边界**：
  - `shared/voice.ts`、`server/modules/voice/transcribe.ts`、`server/modules/lsp/types.ts`、`server/db/repositories/telegram.ts`
  - `frontend/src/panel-sdk.ts`、`frontend/src/api/client.ts`、`frontend/src/use-query/{attachments,sessions,terminal,preview}/`
  - 新建 `server/infra/lifecycle/resource-scope.ts`、`server/http/feature-routes.ts`
  - `server/runtime/*.ts`（**显式排除 `plugin-host-services.ts`，由 T10 独占收口**）、`.dependency-cruiser.cjs`、`server/http/{events/routes,git/changes}.ts`、`server/modules/runs/{run-transcript-ledger,side-chat/discussion}.ts`、`server/modules/{branch-orchestration/scheduler,projects/service}.ts`
  - `desktop/host/files/service.mts`、`tests/desktop-files-and-bootstrap.test.ts`（新建）
- **实施步骤**：
  1. 复用 `#shared/*` 消除 `VoiceTranscribeResult` / `LspLogEntry` 重复定义，DB 侧重命名为 `TelegramDeliveryPersistencePatch`；`voiceTranscribeResultSchema` 改为 `z.looseObject`；泛化 `panel-sdk.ts` 为 `string`；抽 `apiRawResponse()` 收口 `use-query/preview/` 裸 `fetch` 并补全 5 处 mutation 响应校验。
  2. 新建 `ResourceScope` 并接管全 `server/` 4 处缺 `.unref()` 定时器，修复 `discussion.ts:207-209` `finally` 顺序与 `git/changes.ts` Watcher 异常回滚；为 `branch-orchestration/scheduler.ts:487` 与 `projects/service.ts:28` 补齐诊断日志而非空吞错。
  3. 收敛除 `plugin-host-services.ts` 外其余 `server/runtime/` 10 文件 28 处深引回 `modules/*/index.ts`（必要符号通过模块 `index.ts` 显式导出），将 3 处路由挂载抽入独立 `server/http/feature-routes.ts`（避免撑破 `server/app.ts` 360 行上限），并在 `.dependency-cruiser.cjs` 启用 `no-runtime-to-server-module-internals`。
  4. 修复 `desktop/host/files/service.mts`（`saveArtifact` 流式限额预检、`revealGitFile` `encodeURIComponent`、`exportDiagnostics` 原子写入），补齐 `files/service.mts` 5/6 未测方法与 `desktop/bootstrap/ipc-and-window.mts` 单测。
- **验收标准**：`npm run check`（含 `depcruise` 新规则）与 `npm test` 全通过。

---

### Wave 4：结构搬迁、成熟库替换与巨型模块拆解（2–4 周）

#### T12 · `branch-wave-dialog.tsx` 迁出拆解 + 前端草稿/Store/快捷键/UI a11y 收口（P1 / L）

- **缺陷锚点**：[branch-wave-dialog.tsx](../../frontend/src/app/browser/branch-wave-dialog.tsx#L92-L2074)、[drafts.ts](../../frontend/src/app/drafts.ts)、[plugin-layout-store.ts](../../frontend/src/app/plugins/slots/plugin-layout-store.ts#L265)、[terminal-client.ts](../../frontend/src/features/terminal/terminal-client.ts#L281-L323)、[terminal-theme.ts](../../frontend/src/features/terminal/terminal-theme.ts#L36-L73)、`ssh-hosts-menu.tsx` / `stash-panel.tsx` / `commit-area.tsx`、`notify-hub` `<select>`、`external-plugin-manager.tsx` / `genui/registry.tsx` / `markdown-extension-form.tsx` 原生控件。
- **依赖**：T07、T10。
- **实施步骤（严格分 Phase A / Phase B 提交）**：
  1. **Phase A（纯搬迁）**：`git mv` 将 `branch-wave-dialog.tsx` 及其私有辅助迁移至 `frontend/src/features/branch-orchestration/`，更新 `desktop-browser.tsx` 走 `@features/branch-orchestration` barrel，门禁过检后独立提交。
  2. **Phase B（拆解与收口）**：按阶段/列表/弹窗拆分子组件与 Hook；新建 `frontend/src/app/storage-keys.ts` 登记全部 `localStorage` Key，为 `plugin-layout-store.ts` 订阅分发补 `try/catch`，为 `drafts.ts` 引入单调 `revision` 收敛四副本写入竞争；`terminal-client.ts` 动态读取运行时快捷键表并消除 `terminal-theme.ts` 空转 `MutationObserver`；为 `ssh-hosts-menu`、`stash-panel`、`commit-area` 补错误反馈；替换 `notify-hub` 裸 `<select>`、`markdown-extension-form.tsx` 可见 `file` 与 `external-plugin-manager`/`genui/registry` 中的原生 `radio`/`checkbox`。
- **验收标准**：`npm run check`（含 `check:ui` 棘轮下降）与相关单测全通过。

#### T13 · 引入成熟 `tar-stream` 仅替换手写 512B TAR 解析并下沉归档模块（P2 / M）

- **缺陷锚点**：[archive-tar.ts](../../server/http/projects/archive-tar.ts#L1-L338)（338 行）、[tar-stream.ts](../../server/modules/editor-extensions/tar-stream.ts#L1-L301)（301 行）、[archive-{preview,common}.ts](../../server/http/projects/archive-preview.ts)（合计 832 行位于 `server/http/`）。
- **依赖**：T04、T11（遵循 `.claude/rules/technical-decisions.md` 记录选型对比或复用本 ADR）。
- **实施步骤**：
  1. **Phase A**：引入 `tar-stream`（及 `@types/tar-stream`）并先将 `archive-{tar,preview,common}.ts` 下沉至 `server/infra/archives/`，`server/http/projects/` 保留纯薄 HTTP 适配器。
  2. **Phase B**：用 `tar-stream` 仅替换两处重复手写的 **512 字节 TAR 归档流解析层**（删除 639 行手写 USTAR/PAX/LongLink 头解析代码），保留 `.tar.gz` 的 `createGunzip()` 与 `.tar.xz` 的 `spawn('xz', ['-dc', archivePath])` 外部流式解压管道、进程退出码校验及路径/字节预算守卫。
- **验收标准**：原有 `tests/` 归档预览与扩展安装测试全过，补充 GNU base-256 与超大归档预算拦截测试。

#### T14 · 后端与共享层巨型模块拆解（P1 / L）

- **缺陷锚点**：[plugin-host-services.ts](../../server/runtime/plugin-host-services.ts)（1,505 行）、[lsp/jsonrpc-client.ts](../../server/modules/lsp/jsonrpc-client.ts)（2,167 行）、[lsp/manager.ts](../../server/modules/lsp/manager.ts)（1,505 行）、[branch-orchestration/service.ts](../../server/modules/branch-orchestration/service.ts)（1,420 行）、[worker-host.ts](../../server/modules/plugins/external/worker-host.ts)（1,218 行）、[shared/ui-catalog/validate.ts](../../shared/ui-catalog/validate.ts#L227-L579)（353 行单函数 `validateUiSpec`）、[shared/shortcuts.ts](../../shared/shortcuts.ts)（683 行）、[shared/types.ts](../../shared/types.ts)（298/300 行）、4 个 `>1,400` 行 i18n catalog。
- **依赖**：T10、T11。
- **实施步骤**：
  1. 按天然边界拆解 `plugin-host-services.ts` → `server/runtime/plugin-host/{fs,git,credentials,workspace}-adapter.ts`；拆解 `lsp/jsonrpc-client.ts`（按生命周期/文档同步/导航补全/格式化）与 `lsp/manager.ts`。
  2. 拆解 `validateUiSpec`（353 行 → element/action/security 校验子模块）与 `shared/shortcuts.ts`（默认映射/冲突校验/DOM 匹配）；将 `shared/types.ts` 内 268 行域定义下沉使入口回归薄 barrel；超大 i18n catalog 按子域拆分再由原入口聚合（**仅合并 9 个同译通用 key，严禁合并 `common.source` 等 39 个上下文异义词**）。
- **验收标准**：`npm run check`、`npm test` 全通过；上述目标全部退出 `>800` 行高危区。

#### T15 · 前端超大 CSS / Monaco 桥接拆解与示例插件工程化瘦身（P2 / L）

- **缺陷锚点**：[chat.css](../../frontend/src/features/chat/chat.css)（3,740 行）、[extensions.css](../../frontend/src/features/extensions/extensions.css)（1,934 行）、[monaco-lsp-bridge.ts](../../frontend/src/components/code/monaco-lsp-bridge.ts)（1,580 行）、4 个高频缺失 `:focus-visible` 的样式表、6 个手写 `worker/*.mjs` 与 `api-studio`/`code-explorer-ide` 巨型文件、[tests/api-studio-core.test.ts](../../tests/api-studio-core.test.ts)（7,093 行）。
- **依赖**：T05、T09。
- **实施步骤**：
  1. 拆分 `chat.css`、`extensions.css`、`monaco-lsp-bridge.ts`，并为 `git/styles/history-and-overlays.css`、`preview/pro-archive-pptx.css`、`schedules/styles/history-and-runs.css`、`terminal/terminal.css` 补齐 `:focus-visible`（同时清理 `pro-archive-pptx.css:253` 无替代 `outline: none`）。
  2. 将 `code-explorer-ide/worker/` 等手写 `.mjs` 逐步迁入 `src/worker/*.ts` 纳管编译；抽出 `@atelier/plugin-sdk` 共享 Worker 通信/SSRF 底座；分批拆解 `api-studio`（`styles.css`/`store.ts`/`worker/index.ts`）、`code-explorer-ide`（`FileTreeSidebar.tsx`/`CodeViewerSurface.tsx`）与 7,093 行 `tests/api-studio-core.test.ts`。
- **验收标准**：`npm run check`、`npm run check:plugins`、`npm run build`、`npm test` 全通过。

---

## 五、全局防回归与收尾自检清单

每次任务完成后、提交前必须执行以下统一检查：

1. **路径与静态引用全扫**（移动/重命名文件时必查）：`scripts/checks/import-boundaries.mts`、`scripts/checks/architecture.mts`、`scripts/checks/i18n-exceptions.json`、`.claude/rules/*.md`、`AGENTS.md`、`package.json`、`frontend/src/styles.css`、`scripts/smoke/*.mts`、`tests/` 字符串路径。
2. **文件维护头与格式化**：更新改动源文件头部 `@file`、`@implementation`、`@updated` 时间戳，执行：
   ```bash
   npx prettier --check <changed-files>
   npm run check:headers -- --base <变更前提交>
   npm run check
   npm run check:plugins
   npm test
   ```
3. **跨平台与桌面真机验证**：涉及 `desktop/`、`server/infra/`、`scripts/` 或浏览器隔离边界的任务（T03、T08、T11），补充执行 `npm run test:cross-platform` 与隔离 `ATELIER_DATA_DIR` 桌面冒烟验证。
