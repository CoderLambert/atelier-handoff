# 零依赖轻量声明式 Desktop Typed RPC 架构决策

- **日期**：2026-12-03
- **分支**：`feat/desktop-typed-rpc`（基线 `origin/feat/builtin-anthropic-bridge` @ `5e5c9bb`）
- **关联记录**：承接 [2026-11-27 桌面浏览器控制器拆分与可信 IPC 收口决策](./2026-11-27-desktop-browser-and-ipc-decoupling.md)

## 1. 问题与范围

当前桌面端（Electron 45 + `sandbox: true` + `contextIsolation: true` + `esbuild` CJS preload 单文件打包）通过 `desktop/preload.cts` 向渲染进程暴露了 **10 个全局桥接对象**、共 **54 条 IPC 通道**。在 [2026-11-27 决策](./2026-11-27-desktop-browser-and-ipc-decoupling.md) 中，偏好类通道已收口到 `desktop/host/trusted-ipc.mts`，但随着桌面能力扩展（通知、剪贴板、Git、消息通道、浏览器扩展等），仍存在以下结构性痛点：

1. **三端样板重复与漂移风险**：每新增一条 `invoke/handle` 通道，需同步修改 `shared/desktop-*.ts`、`desktop/host/*-ipc.mts`、`desktop/preload.cts`、`frontend/src/types/env.d.ts` 及前端包装函数；`desktop/preload.cts` 已增长至 499 行。
2. **传输层与业务逻辑混杂**：
   - `desktop/host/ui-notifications-ipc.mts` 在 IPC 绑定文件内直接混入了 Electron `Notification` 构造、点击回焦及 Linux `notify-send` 子进程回退逻辑；
   - `desktop/host/git-ipc.mts`（23 条通道）多数仍使用手写 `parseCwd` 与 `as` 断言，未做到入参/出参全量 Zod 校验；
   - `desktop/host/files.mts`（5 条通道）尚无对称 `unbind()` 清理句柄；
   - 多个 `*-ipc.mts` 文件中存在硬编码英文报错文案，未统一走 `shared/i18n/catalogs/desktop.ts` 双语词条。
3. **前端业务模块泄漏宿主桥接细节**：`frontend/src/notifications/index.ts`、`notification-settings.tsx` 等业务模块直接判断 `window.atelierUiNotifications`，若再混入新旧 RPC 兼容回退分支，会让业务代码掺杂大量非业务传输细节。

### 现有 54 条 IPC 通道全量盘点

| 分类 | 通道数 | 所属域与通道清单 | 现状特征与迁移定位 |
|---|---:|---|---|
| **偏好读写（Preference Get/Set）** | 6 | `ui-language`（`atelier-ui-language:get`, `set`）、`ui-theme`（`atelier-ui-theme:get`, `set`）、`ui-notifications`（`atelier-ui-notifications:get`, `set`） | 已统一走 `bindTrustedPreferenceIpc`（含 `connectionChanged` 校验）；可作为声明式 RPC 的高复用模式纳入。 |
| **通用请求-响应（Request-Response）** | 43 | `ui-notifications`（`atelier-window:focus`, `atelier-ui-notifications:show`）、`clipboard`（`atelier-clipboard:write-text`）、`files`（`files:pick-directory`, `save-artifact`, `reveal-artifact`, `reveal-git-file`, `export-diagnostics`）、`git`（23 条 `git:*`）、`channels`（8 条 `channels:*`）、`browser`（`browser:command`, `browser:read-download`）、`browser-extensions`（`browser:vimium`）、`shortcuts`（`atelier-shortcuts:update`） | **Typed RPC 核心收口目标**。其中 `shortcuts:update` 含专用 `documentFrame` 校验，迁移时需保留自定义守卫钩子。 |
| **单向高频发送（Fire-and-Forget）** | 1 | `browser`（`browser:layout`） | 高频原生视图几何同步（`ipcRenderer.send` -> `ipcMain.on`），无需回执，**不纳入 `invoke` 型 RPC**。 |
| **主进程事件推送（Main -> Renderer Push）** | 4 | `browser`（`browser:state`）、`shortcuts`（`atelier-shortcuts:command`）、`channels`（`channels:status-changed`, `channels:pairing-requested`） | `webContents.send` -> `ipcRenderer.on` 订阅模型，Phase 1 保持现有桥接不变，后续按需抽象独立的类型化事件订阅层。 |

**本次决策范围**：建立零外部依赖、职责清晰分层的声明式请求-响应 Typed RPC 骨架，并以 `ui-notifications`（4 条通道）完成 Phase 1 试点迁移（同时将 OS 系统通知与窗口唤醒逻辑下沉到独立宿主服务）；保留所有现有 `window.atelier*` 桥接 100% 共存。

## 2. 查阅来源

1. **项目源码与门禁**：
   - `desktop/main.mts`、`desktop/preload.cts`、`desktop/host/trusted-ipc.mts`、`desktop/host/window.mts`、`desktop/host/*-ipc.mts`、`desktop/host/ui-notifications.mts`、`desktop/channels/channels-ipc.mts`、`desktop/browser/controller.mts`、`desktop/browser/extensions.mts`、`desktop/shortcuts.mts`
   - `shared/desktop-*.ts`、`shared/channels.ts`、`shared/i18n/catalogs/desktop.ts`
   - `scripts/check-import-boundaries.mts`、`scripts/build-desktop.mts`、`package.json`（Electron `45.4.1`、Zod `4.6.7`、TypeScript `7.0.2`、esbuild `0.28.2`）
2. **外部成熟方案与官方规范**：
   - [`jsonnull/electron-trpc`](https://github.com/jsonnull/electron-trpc)（`electron-trpc@1.0.0`，要求 Electron >= 35 与 tRPC v11）
   - [`mat-sz/trpc-electron`](https://github.com/mat-sz/trpc-electron)（面向 tRPC v11 的社区维护分支）
   - Electron 官方文档：[`contextBridge`](https://electronjs.org/docs/latest/api/context-bridge) 与 [`ipcRenderer`](https://electronjs.org/docs/latest/api/ipc-renderer)（禁止直接暴露 `ipcRenderer` 或未受限的任意通道调用，要求在隔离 preload 中封装窄接口）

## 3. 候选对比

| 维度 | 方案 A：零依赖轻量声明式 Desktop RPC（采用） | 方案 B：引入 `electron-trpc` + `@trpc/server` + `@trpc/client` |
|---|---|---|
| **新增依赖** | **0**（复用已有 `zod@4.6.7` 与 TypeScript 类型推导） | 至少新增 `electron-trpc`、`@trpc/server`、`@trpc/client`（及可选 `superjson`） |
| **模块边界兼容性** | 完全符合 `frontend -> shared <- desktop` 单向边界与 `scripts/check-import-boundaries.mts` 门禁 | tRPC 典型模式要求前端 `import type { AppRouter } from '../../desktop/...'`，直接触碰 `frontend` 禁止导入 `desktop` 的静态门禁，需额外抽离契约层或豁免规则 |
| **安全模型贴合度** | 原生复用 `assertTrustedIpc`（`owner` + `connection` + 异步期间 `connectionChanged` + `isStopping()`）与 `desktopT` 双语错误 | `electron-trpc` 仅提供粗粒度 `allow(event)` 回调，仍需自行封装 `connectionChanged`、关停态与双语错误适配 |
| **打包与沙箱风险** | 纯 TS 编译进 `dist/desktop/main.mjs` 与 `dist/desktop/preload.cjs`（`sandbox: true`），无额外 preload 路径打包陷阱 | `createIPCHandler` 默认依赖包内 preload 文件路径，在自定义 `esbuild` 打包与安装态下需关闭默认注入并手动桥接 |
| **渐进迁移成本** | 复用现有 IPC channel 名称，新旧 `window.atelier*` 与 `window.atelierRpc` 共享同一主进程 handler，零双份注册、零协议破坏 | 走单一 `electron-trpc` 内部通道，与现有 54 条原生通道长期双轨运行 |
| **维护成本与局限** | 仅覆盖请求-响应 RPC，高频 `send` 与主进程 Push 事件保持独立；核心层可纯 Node 单测 | 自带 subscription/query 生态，但上游维护节奏与 Zod v4 / Electron 45 升级耦合度高 |

## 4. 结论与理由

**决定采用方案 A（零依赖轻量声明式 Desktop RPC）**，并按**“重逻辑下沉、按职责分文件、业务模块去基础设施化”**原则组织分层：

### 4.1 目录规划与职责边界

严格遵循 `frontend -> shared <- desktop`（无环、无 Node/Electron 运行时泄漏到 `shared/` 或 `frontend/`）：

```text
shared/desktop-rpc/
  ├── types.ts              # 纯类型与声明原语：defineRpcProcedure / RpcRouter / 输入输出类型推导 / DesktopRpcBridge
  ├── ui-notifications.ts   # Phase 1 试点域契约（复用 shared/desktop-ui-notifications.ts 现有 Zod schema 与 channel）
  ├── index.ts              # 静态聚合 desktopRpcContract、方法白名单 isDesktopRpcMethod 与推导类型
  └── bridge.ts             # 纯函数工厂 createDesktopRpcBridge(invokeChannel)：白名单 + 双端 Zod 校验（零 Electron 依赖，可直接单测）

desktop/host/
  ├── trusted-ipc.mts       # 专注来源信任原语（createTrustedSenderPredicate / createTrustedIpcGuard / 既有 bindTrustedPreferenceIpc）
  ├── rpc-core.mts          # 纯 Node 可测的声明式 RPC 绑定引擎：守卫链、connectionChanged 复核、Zod I/O 校验、双语错误、对称 unbind()
  ├── rpc.mts               # 极薄 Electron 装配层（绑定 ipcMain 与 createTrustedIpcGuard -> bindTrustedRpcProcedures）
  ├── ui-notifications.mts  # 纯 Node 偏好文件持久化（保持零 Electron 依赖，兼容现有纯 Node 单测）
  ├── system-notifications.mts  # 下沉 OS 原生通知投递（Electron Notification + Linux notify-send 回退）与窗口唤醒/闪烁逻辑
  └── ui-notifications-ipc.mts  # 极薄声明式 IPC 适配层（仅声明式映射 contract -> preferences / system-notifications 服务）

desktop/preload.cts         # 3 行接入 createDesktopRpcBridge 暴露 window.atelierRpc，完整保留既有 10 个 window.atelier*

frontend/src/desktop-rpc/
  ├── client.ts             # 通用强类型 RPC 运行时：isDesktopRpcAvailable / callDesktopRpc / tryCallDesktopRpc / DesktopRpcUnavailableError
  └── ui-notifications.ts   # 领域传输适配器：封装 desktopRpc 优先 + 旧 window.atelierUiNotifications 回退 + 纯 Web 模式判断

frontend/src/notifications/index.ts & notification-settings.tsx
                            # 纯业务模块：只消费 desktopUiNotificationsClient，不出现任何 window.atelierRpc / 迁移回退分支
```

### 4.2 关键分层收益

1. **重逻辑下沉，适配层极薄**：
   - 主进程侧：`system-notifications.mts` 承接原生弹窗、`notify-send` 子进程回退和窗口唤醒；`ui-notifications-ipc.mts` 剥离全部系统调用，退化为 ~30 行的纯声明式绑定。
   - Preload 侧：`createDesktopRpcBridge` 下沉到 `shared/desktop-rpc/bridge.ts`，`desktop/preload.cts` 只保留 3 行 `contextBridge.exposeInMainWorld` 接线，后续迁移新域无需改动 `preload.cts`。
2. **业务模块与传输/迁移细节解耦**：
   - `frontend/src/notifications/index.ts` 与 `notification-settings.tsx` 只依赖 `frontend/src/desktop-rpc/ui-notifications.ts` 暴露的领域客户端；新旧桥接共存回退逻辑完全隔离在适配器内部，未来清理旧 `window.atelierUiNotifications` 时业务代码零改动。
3. **纯 Node 可测性与运行时零耦合**：
   - `desktop/host/rpc-core.mts` 仅使用 `import type` 引用 Electron 类型，不产生运行期 `electron` 依赖，允许 `tests/*.test.ts` 在纯 Node 环境下毫秒级覆盖非法来源、连接切换、关停态、Zod 校验与 `unbind()` 清理；
   - `desktop/host/ui-notifications.mts` 继续保持纯 Node 实现，不破坏既有 `tests/ui-notifications.test.ts`。

### 4.3 安全守卫与双语错误

`desktop/host/rpc-core.mts` 在每次调用中强制执行：
1. **入口来源守卫**：`assertTrustedIpc(event)` 校验 `!isStopping()`、`owner` 未销毁、`event.sender === contents`、`event.senderFrame === contents.mainFrame`、`event.senderFrame.origin === connection.origin`。
2. **入参 Zod 校验**：`procedure.input.safeParse(rawInput)` 失败时抛出双语 `desktopT('host.rpc.invalidInput')`。
3. **异步期间与返回后连接稳定性校验**：向 handler 注入 `ctx.assertCurrentConnection()`（供持久化写入等异步节点调用），并在 handler `await` 返回后默认再次复核连接未切换且未进入关停态，否则抛出 `desktopT('host.rpc.connectionChanged')`。
4. **出参 Zod 校验**：`procedure.output.safeParse(result)` 失败时抛出双语 `desktopT('host.rpc.invalidOutput')`。
5. **对称释放**：`unbind()` 幂等注销全部已绑定通道，并在 `desktop/main.mts` 的 `app.once('will-quit', ...)` 中显式调用。

### 4.4 渐进迁移路线

1. **Phase 1（当前分支）**：落地核心框架（`shared/desktop-rpc/`、`desktop/host/rpc-core.mts`、`desktop/host/rpc.mts`、`desktop/preload.cts`、`frontend/src/desktop-rpc/`）与 `ui-notifications` 试点迁移（含 `system-notifications.mts` 下沉），补齐单元测试并通过全套门禁。
2. **Phase 2**：迁移 `ui-language`、`ui-theme`、`clipboard`、`files`（为 `files.mts` 补齐对称 `unbind()` 并将文件对话框/落盘逻辑与 IPC 绑定解耦）。
3. **Phase 3**：迁移 `git`（23 条通道，以 Zod 契约替代手写 `parseCwd`/`as`）、`channels`（8 条请求-响应通道）与 `browser-extensions`（1 条）。
4. **Phase 4（非 RPC 通道边界）**：`browser:layout` 保持单向 `send`；4 条主进程推送事件按需单独抽象类型化事件订阅层。
5. **清理阶段**：仅在某域全部前端调用方与测试完成迁移并通过真实 Electron 窗口验收后，再移除该域旧 `window.atelier*` 全局桥接。

## 5. 验证与回退条件

### 验证计划

- **单元测试**：
  - `tests/desktop-rpc.test.ts`：覆盖 `createDesktopRpcBridge`（白名单拦截、入参/出参 Zod 校验）与 `bindRpcProcedures`（非法来源、非 `mainFrame`、错误 `origin`、`isStopping()`、异步期间 `connectionChanged`、Zod 校验与双语文案、`unbind()` 对称清理）。
  - `frontend/src/desktop-rpc/client.test.ts`：覆盖桌面态强类型调用、纯 Web 模式安全降级（`isDesktopRpcAvailable` / `tryCallDesktopRpc` / `DesktopRpcUnavailableError`）及 `ui-notifications` 适配器的新旧桥接回退。
- **仓库门禁与构建**：
  - `npm run check:headers`
  - `npm run check`（覆盖 `check:architecture` 导入边界、`check:i18n` 双语词条、`tsc`、`check:desktop`、`check:tools`）
  - `npm test`（`tests/` 与 `frontend` 单元测试）
  - `npm run desktop:build`（验证 `esbuild` 打包 `dist/desktop/main.mjs`、CJS `dist/desktop/preload.cjs` 及前端产物）

### 回退与重新评估条件

- **回退策略**：Phase 1 完整保留 `window.atelierUiNotifications` 且复用既有 IPC 通道名称；若出现任何兼容异常，仅需回切 `ui-notifications-ipc.mts` 与 `frontend/src/desktop-rpc/ui-notifications.ts` 并移除 `window.atelierRpc` 暴露，即可零数据风险回退。
- **重新评估条件**：若未来出现高频双向流式通信、大量跨窗口多订阅推送或跨进程共享 RPC 协议需求，可重新评估引入专用传输层或事件总线框架。

## 6. 实施记录（2026-12-03）

- **Phase 1（`7308b95`）**：落地 `shared/desktop-rpc/`、`desktop/host/{trusted-ipc-guard,rpc-core,rpc,system-notifications}.mts`、`window.atelierRpc` 与 `frontend/src/desktop-rpc/`，完成 `ui-notifications`（4 条）试点迁移。
- **Phase 2（`42fbb10`）**：迁移 `ui-language`、`ui-theme`、`clipboard`、`files`（10 条），下沉 `file-actions-service.mts` 并补齐 `files.mts` 对称 `unbind()`。
- **Phase 3（`96bb6e8`）**：迁移 `git`（23 条，移除手写 `parseCwd`/`as` 断言）、`channels`（8 条请求-响应）与 `browser-extensions`（1 条），通过 `desktop/rpc-types.mts` 保持 `desktop/host` 私有边界。
- **Phase 4（`4c881a3`）**：新增 `shared/desktop-rpc/events.ts` 与受控 `bridge.subscribe`，覆盖全部 4 条主进程推送事件（`browser.state`、`shortcuts.command`、`channels.statusChanged`、`channels.pairingRequested`）。
- **Phase 5（本次提交）**：移除 `desktop/preload.cts` 中 8 个已迁移域的冗余 `exposeInMainWorld` 样板（文件由 512 行精简至 98 行），清理 `desktop/host/trusted-ipc.mts` 中已无调用方的 `bindTrustedPreferenceIpc`，并升级相关 smoke 脚本优先走 `window.atelierRpc`；前端适配器继续保留对既有测试 mock 的只读兼容回退。
