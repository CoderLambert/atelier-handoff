# ADR / RFC：并行分支编排工作台（v2.2）——通用实时任务日志流、波次演进时间线与父分支主工作区统一协调

- **日期**：2026-12-26
- **状态**：已拍板实施（Phase 1 → Phase 2 → Phase 3 分阶段落地）
- **适用分支与基线**：`feat/terminal-hardening`（`6a3adcaf`）
- **关联主设计文档**：[`docs/parallel-branch-workbench-design.md`](../parallel-branch-workbench-design.md)
- **前置关联决策**：[`2026-12-23-parallel-branch-workbench.md`](./2026-12-23-parallel-branch-workbench.md)、[`2026-12-23-branch-wave-scheduler-and-control-bar.md`](./2026-12-23-branch-wave-scheduler-and-control-bar.md)

---

## 1. 问题与范围

### 1.1 真机波次验收（Wave 2）暴露的 3 个核心痛点

1. **黑盒阻塞式验收与结果易失**：
   - 现网 `POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/verify` 与 `dry-run-merge` 包裹在 `withClientDisconnect` 同步长连接中，`runIsolatedShellCommands` 跑完所有命令才一次性返回尾部 `16KB` 文本。
   - **可观察故障**：多步门禁（`git fetch` → `npm run check` → `npm run test:frontend`）耗时 1–3 分钟期间无步骤进度与实时滚动输出；一旦关闭波次弹窗或连接重连，`AbortSignal` 会直接杀死正在运行的验收进程；结果仅保存在 `BranchWaveDialog` 组件内 `useState`（`verifyResultsByTask`，截断最后 `600` 字符），重跑期间残留上一次失败红框，关闭弹窗或经 MCP 触发验收后日志彻底不可见。
2. **父分支基线/共性故障缺少统一协调与反向同步闭环**：
   - **可观察故障**：Wave 2 中 T05 单分支验收暴露出 `frontend/src/features/session-deletion/session-deletion.test.ts` 的历史 `/api/bootstrap` mock 过期，以及 `merge-coordinator.ts` 漏传 `userCommitConfig: true`。两者均属**父分支基线共性缺陷**且位于子分支 `exclusivePaths` 之外。
   - 现网仅提供「回灌失败日志」至子分支：若盲目回灌，子分支修改公共文件会触发 `outOfScopeFiles` 越界拦截并与其他子分支产生合并冲突；而在父分支修复后，工作台缺少一键将最新 `parentBranch` 同步合入各活跃子分支的入口。
3. **只有原地覆盖态、缺少可追溯的时间线台账**：
   - `branch_orchestration_waves` 与 `branch_orchestration_tasks` 仅保存最新状态快照，`scheduler.ts` 的 `eventsByProject` 纯内存保存且重启即丢。多轮提交演进、历次验收门禁快照、父分支协调修复与合并/回滚缺少按时间顺序组织的持久化证据链。

### 1.2 架构红线与范围约束（核实事实）

- **大文件棘轮约束**：`scripts/checks/import-boundaries.mts` 已将 `frontend/src/app/browser/branch-wave-dialog.tsx`（`2635` 行）与 `server/modules/branch-orchestration/service.ts`（`1626` 行）纳入只减不增棘轮、`server/app.ts` 锁定 `360` 行上限。所有新增逻辑必须拆入职责清晰的子模块，同步给存量大文件瘦身。
- **宿主通用组件库优先**：实时日志查看器不能做成编排弹窗私有组件，必须下沉至 `frontend/src/components/log-stream/` 并经 `sdk.ui.components`（`AtelierHostUiPrimitives`）透出给宿主其他模块与 Tier 2 插件复用。
- **前端高频状态边界**：遵循 `.claude/rules/state.md` 与 `.claude/rules/api.md`，所有 HTTP 调用归入 `frontend/src/use-query/<领域>/`（响应侧统一 `z.looseObject`），高频 stdout 增量缓冲采用独立外部 Store（`useSyncExternalStore`，回调 `try/catch` 异常隔离 + 缓存不可变快照引用），不刷全局 Redux 或整棵 Query 树。

---

## 2. 查阅来源与方案对比

### 2.1 查阅来源

- **仓内源码与既有模式**：
  - 工具长输出分页契约：`frontend/src/use-query/tools/use-tool-output.ts`、`frontend/src/features/inspector/tools/output-dialog.tsx`（基于 `offset/limit` 字节/字符游标的增量与落盘读取）；
  - 瞬态 SSE 通道与外部事件总线：`server/http/events/routes.ts`（`store.events.emit('ephemeral', ...)`）、`frontend/src/app/events.ts`（`lsp.progress` / `branch_orchestration.updated` 监听与 SSE 重连补偿）、`frontend/src/app/lsp/events-bus.ts`；
  - 宿主插件 UI 原语：`shared/plugins/host-sdk-contract.ts`（`AtelierHostUiPrimitives`）、`frontend/src/app/plugins/host-sdk/ui-primitives.tsx`；
  - 隔离工作树命令与多分支同步：`server/modules/branch-orchestration/{preview-runner,merge-coordinator,service}.ts`、`scripts/sync-branches.mts`（独立临时 worktree 下 `fetch -> merge --no-ff -> push` 零主区污染模式）。
- **外部成熟参考对比**：
  - GitHub Actions / GitLab CI Web Log Viewer（按 Step 分组 + 字节偏移增量拉取 + SGR ANSI 轻量着色 + 贴底自动滚动与上滚悬停）；
  - VS Code Task Output / Output Channel（非交互构建/测试任务与交互式 PTY 终端分离：只读任务流采用虚拟文本行而非完整 PTY/WebGL 终端，避免多卡片并发 WebGL 上下文耗尽并保留原生文本搜索与复制）。

### 2.2 候选方案取舍

| 决策维度                     | 备选方案（排除）                                       | 采纳方案（v2.2）                                                                                                                                   | 核心依据                                                                                                          |
| ---------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **只读日志渲染引擎**         | 每张卡片挂载 `@xterm/xterm` 实例                       | **纯 DOM 轻量虚拟窗口 + ANSI SGR（16 色/粗体/`\r` 覆写）解析组件 `LogStreamViewer`**                                                               | 非交互 CI 日志无需 PTY；轻量组件体积 <10KB、无 WebGL 上下文上限、原生支持选择复制与关键词过滤，且可直接透出给插件 |
| **验收执行生命周期**         | 继续使用同步长 HTTP POST 或流式 chunked POST 绑死请求  | **后台托管 `LogStreamService` + 立即返回/绑定 `streamId` + 瞬态 SSE 唤醒 `offset` 增量拉取 + 显式 `/cancel`**                                      | 关闭弹窗、切换页面或网络抖动均不中断验收；刷新重开自动按 `offset` 续传；MCP 与 UI 触发共享同一实时日志流          |
| **共性问题“验收主分支”拓扑** | 在 `parentBranch` 与子分支之间新建第三层永久“验收分支” | **保持两层 Git 拓扑（`wave.parentBranch` 即唯一基线主分支），协调会话直接绑定当前主工作区 + 一键 `git merge --no-ff <parentBranch>` 同步至子分支** | 避免三层分支与云端已派发分支失步；不改写云端会话历史（无需 `push --force`），与用户主工作区修复习惯完全一致       |
| **波次时间线采集粒度**       | 记录每次 15s/30s 调度心跳或仅留内存数组                | **SQLite STRICT 追加表 `branch_orchestration_events`，仅采集状态/提交/验收/协调边沿事件，并外键关联 `logStreamId` 与 `commitSha`**                 | 零轮询噪音、重启持久保留，重跑后仍可精确回放任意一次历史失败验收的完整终端日志                                    |

---

## 3. 核心架构设计（分三阶段闭环）

### 3.1 Phase 1：通用实时任务日志流引擎与异步验收进度（本轮首发落地）

1. **共享契约 `shared/log-streams/`**：
   - `LogStreamStatus`: `'running' | 'succeeded' | 'failed' | 'cancelled'`；
   - `LogStreamStep`: `{ id, index, total, label, command?, status: 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'cancelled', startedAt?, finishedAt?, durationMs?, exitCode?, timedOut? }`；
   - `LogStreamMeta`: `{ streamId, projectId?, scopeKind, scopeId, title, status, steps, activeStepIndex, totalChars, truncated, createdAt, updatedAt, finishedAt?, error? }`；
   - `LogStreamChunkPage`: `{ streamId, text, offset, nextOffset, totalChars, status, eof }`。
2. **服务端通用日志流管理器 `server/modules/log-streams/` + 路由 `server/http/log-streams/routes.ts`**：
   - 统一管理活跃与近期已完结任务的步骤进度与 UTF-8 文本日志（内存缓存活跃窗口 + 落盘 `<ATELIER_DATA_DIR>/log-streams/<streamId>.log`，支持历史回放与 TTL/容量淘汰）；
   - 输出写入按 `100ms` 节流合并发射瞬态 SSE `log_stream.updated`（仅携带 `{ streamId, status, activeStepIndex, totalChars, updatedAt }` 轻量信标，零大包广播风暴）；
   - 标准 REST 接口：
     - `GET /api/log-streams/:streamId`：读取结构化进度元数据 `LogStreamMeta`；
     - `GET /api/log-streams/:streamId/output?offset=0&limit=32000`：按字符/代码单元安全游标增量读取日志片段（`download=1` 支持原始 `.log` 下载）；
     - `POST /api/log-streams/:streamId/cancel`：安全终止关联 `AbortController` 与子进程组。
3. **单分支验收与 Dry-Run 接入实时流（向后兼容 + 后台异步启动）**：
   - `PreviewRunner.runIsolatedShellCommands` 增加 `onStepChange` 与 `onOutputChunk` 流式回调，覆盖 `git fetch / worktree checkout` 与每条 `verificationCommands`；
   - 新增后台启动接口 `POST /api/branch-orchestration/waves/:waveId/tasks/:taskId/verify-start`（以及在任务运行时元数据透出 `activeVerifyStreamId` / `lastVerifyStreamId` 与结构化摘要），点击「单分支验收」毫秒级返回 `streamId`，关掉弹窗后台继续跑完并自动落盘任务状态；保留原同步 `POST .../verify` 供 MCP 工具与既有契约无缝调用（内部同样挂接 `LogStreamService`，UI 打开即可看到 MCP 正在跑的实时日志！）。
4. **前端独立查询层 `frontend/src/use-query/log-streams/` 与宿主通用组件 `LogStreamViewer`**：
   - `useLogStream(streamId)`：结合外部增量缓冲 Store（监听 `log_stream.updated` 瞬态 SSE 自动追尾拉取 `offset`，SSE 重连自动补偿）与 TanStack Query 元数据同步；
   - `frontend/src/components/log-stream/log-stream-viewer.tsx`（同步透出至 `sdk.ui.components.LogStreamViewer`）：
     - 支持 `variant="compact"`（卡片内嵌步骤进度条、动态计时、最近行自动贴底滚动、一键展开全屏日志/取消）与 `variant="full"`（步骤列表跳转、ANSI SGR 着色、`\r` 进度行折叠、关键词搜索过滤、上滚暂停贴底 +「回到最新」、复制与下载）。

### 3.2 Phase 2：波次全生命周期时间线（Wave Timeline）

- 新增 SQLite STRICT 迁移表 `branch_orchestration_events`，按 `(wave_id, id DESC)` 与 `(wave_id, task_id, id DESC)` 建索引；
- 仅在 `git`（建基线、远端新提交推进、父分支推进与同步、Dry-Run、Checkpoint、合并、回滚）、`verify`（验收启动/结束，绑定 `log_stream_id` + `commit_sha`）、`execution`（批量发射、关键状态跃迁、审批、回灌、追问）、`coordination`（转主工作区协调会话、人工排查备注）4 类边沿写入；
- 波次工作台提供 `任务卡片 | 时间线` 视图切换、按分支/类别过滤、历史验收日志一键回看及 Markdown 波次验收摘要导出。

### 3.3 Phase 3：父分支主工作区统一协调与子分支同步闭环

- **故障归因提示**：当验收报错路径落在子分支 `changedFiles` / `exclusivePaths` 之外或同波次多分支同命令失败时，卡片提示「疑似父分支基线/共性问题」，引导转主分支处理而非盲目回灌；
- **绑定当前主工作区的协调会话**：`branch_orchestration_waves` 新增可选 `coordinator_session_id`，点「转主分支协调排查」直接绑定当前项目主工作区（校验 `parentBranch` 检出状态），创建或跳转本地协调会话并自动预填结构化故障上下文包；
- **一键同步父分支至子分支**：当 `parentBranch` HEAD 领先活跃子分支时，在托管临时 worktree 中逐个执行 `git merge --no-ff <parentBranch>` 并推送远端（全程接入 Phase 1 `LogStreamViewer` 与 Phase 2 时间线记录，不改写云端会话历史）。

---

## 4. 验证计划与回退路径

- **验证计划**：
  1. 单元与集成测试：覆盖 ANSI/`\r` 日志解析、外部增量 Store 断线续传与异常回调隔离、`LogStreamService` 多步实时写入/落盘分页/取消终止、后台异步单分支验收（客户端断开后继续完结并更新任务状态）以及 `sdk.ui.components.LogStreamViewer` 冻结暴露；
  2. 全量门禁：`npm run check`（架构行数棘轮、依赖无环、Query 边界、类型安全、双语 i18n、UI 规范、全套 `tsc`）、`npm run check:headers` 与前后端单测全绿。
- **回退路径**：
  - `LogStreamService` 与原同步 `POST .../verify` 完全兼容；若流式增量通道异常，前端 `LogStreamViewer` 自动退化为终态结果读取，不影响既有单分支验收、Dry-Run 与 Checkpoint 合并核心链路。
