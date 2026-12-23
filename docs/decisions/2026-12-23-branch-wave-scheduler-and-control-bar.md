# ADR / RFC v2：并行分支编排工作台——独立后台任务调度、有效事件门控、主会话结构化工具与多宫格任务控制栏

- **日期**：2026-12-23
- **状态**：已修订待实施（RFC v2，吸收架构审计结论）
- **适用分支与基线**：`feat/parallel-cloud-session-launcher`（仓内当前基线提交 `19ad3c96`）
- **前置关联决策**：[`2026-12-23-parallel-branch-workbench.md`](./2026-12-23-parallel-branch-workbench.md)、[`2026-12-06-unified-native-execution-and-approval.md`](./2026-12-06-unified-native-execution-and-approval.md)

---

## 1. 问题与范围

### 1.1 用户目标

在并行分支编排工作台（M1–M4 与多槽位 `1×1` / `2×1` / `2×2` 实景视图已落地）的基础上，消除主会话 LLM 轮询云端网页导致的严重延迟与上下文爆炸，建立「**1 个分支任务 = 1 个独立后台跟踪调度**」的确定性控制面，并在多宫格实景单元顶栏提供清晰的分支身份、状态徽章、单格关闭与快捷干预能力。

### 1.2 真机验收暴露的可观察证据与根因

在 macOS 桌面端真机联调（`2×2` 多宫格同时挂载 3 个 Gemini Web 会话）中，观察到 4 个核心问题：

1. **P1 — 主会话同步阻塞与上下文爆炸**
   - **可观察现象**：主对话 Agent 通过原始浏览器工具串行执行 `browser_snapshot → browser_click → browser_wait_for(textGone: "停止回答", timeoutMs: 25000) → browser_snapshot`。使用长思考模型（如 Gemini Neon）时，`browser_wait_for` 多次触发 25s 超时报错；单轮耗时 **2 分 26 秒**，累计工具调用滚雪球至 **63 次**。
   - **根因**：把“持续监控长耗时云端网页”交给了主会话 LLM（Reasoning Plane），每轮均将整页无障碍树（AXTree）灌入推理上下文。
2. **P2 — 缺少服务端任务级后台自动调度，且直推主会话会造成二次污染**
   - **可观察现象**：服务端已有 `CloudSessionWatcher`（`pollCloudTasks`），但只能靠用户手动点「轮询进度」或在弹窗打开时靠前端 `BranchWaveDialog` 内的 8s `autoWatch` 定时器触发（而弹窗打开时恰会触发原生 `WebContentsView` 隐藏，与多宫格实景监控互斥）。
   - **衍生约束**：若把后台每次轮询的中间态推送至主会话上下文，会再次污染推理窗口并消耗额外 Token。
3. **P3 — 多宫格实景单元与任务编排割裂，缺少单格关闭与快捷干预**
   - **可观察现象**：`2×2` 网格中每个实景单元顶栏仅显示网页标题（多个 Gemini 会话全为 `Google Gemini`）与「人工接管」，既无法分辨所属分支与当前阶段，也缺少单格关闭（`×`）与直达任务干预入口。
4. **P4 — 云端 Prompt 重复注入导致模型拒答**
   - **可观察现象**：左下角会话输入框被连续注入两遍相同 Prompt，引发云端模型拒答。
   - **根因**：`server/modules/cloud-sessions/launcher.ts` 首轮 `browser_type` 显式传入 `clear: false` 且无注入前内容幂等校验与并发防重入锁。

### 1.3 已有模块及源码审计发现的 6 处约束（事实与边界）

逐行审计 `19ad3c96` 源码确认以下关键约束（均为读源码核实的事实）：

1. **真实目录与组合根位置**：
   - 编排模块位于 `server/modules/branch-orchestration/*`，云端启动器位于 `server/modules/cloud-sessions/*`，HTTP 路由位于 `server/http/branch-orchestration/routes.ts`，主会话 MCP 工具统一位于 `server/modules/runs/mcp-tools/*`。
   - 当前 `server/http/runtime-routes.ts`（L138–L144）在路由装配时匿名内联调用 `createBranchOrchestrationService(...)`，尚未提升至 `server/app.ts` 单例组合根，也未接入优雅停机流程（`createAppLifecycle`）。
   - 仓储 `server/db/repositories/branch-orchestration.ts` 仅有 `listWavesByProject(projectId)`，尚无跨项目扫描活跃波次的查询方法。
2. **现有 15 态枚举命名与 `prefilled` 语义边界**：
   - `shared/branch-orchestration/types.ts` 定义的实际状态包含 `needs_approval` 与 `failed`（无 `waiting_approval`、`verify_failed`、`stalled`）。
   - `service.ts`（L774–L780）的 `pollCloudTasks` 仅扫描 `running | needs_approval | needs_human_auth`，不包含 `prefilled`。若直接把 `prefilled` 交给现有 3 信号判停（无停止按钮 + 输入框可编辑 + 10s 摘要静止），尚未发送的草稿会在 10s 后被误判为 `ready_for_verify`。
3. **CDP 快照与输入框读值限制**：
   - `desktop/browser/cdp-snapshot.mts` 中 `findAccessibilityRefs()`（即 `browser_snapshot({ find })`）**不输出元素 `value`**；全树/子树快照中 `node.value` 受 `MAX_VALUE_CHARS = 200` 截断，且 Gemini Web 富文本输入框（`contenteditable`）文本通常位于子节点 `StaticText` 而非 `value`。
4. **单轮 `pollTask` 的 CDP 调用放大**：
   - `server/modules/branch-orchestration/cloud-watcher.ts`（L254–L280）每任务单轮先抓 1 次全树快照，再串行执行最多 4 次 `stopButtonFindQueries` + 2 次 `inputFindQueries`（均为 `Accessibility.getFullAXTree`），单任务单轮最多 7 次全树抓取，4 标签即 28 次/轮。
5. **人工接管与标签销毁时的 CDP 错误语义**：
   - `desktop/browser/controller-core.mts`（L774–L775）在标签处于人工控制（`human.has(tab.id)`）时抛 `浏览器由用户控制`，标签并发忙时抛 `该浏览器标签正在处理上一条操作，请稍后重试`，标签关闭后抛 `该标签不属于当前项目`。
6. **现有 SSE 瞬态推送通道与前端冲突定时器**：
   - `server/http/events/routes.ts` 已原生支持不落库的 `store.events.emit('ephemeral', { type, payload })` 瞬态 SSE 推送（供 `lsp.diagnostics`、`editor-extensions.updated` 驱动前端更新），但尚未接入 `branchWaveKeys` 失效。
   - `frontend/src/app/browser/branch-wave-dialog.tsx`（L666–L672）存在前端 8s `autoWatch` 定时器，与后端常驻调度器并存会引发双端抢锁。

### 1.4 需求范围与明确 Non-Goals

- **核心功能需求**：
  - **FR-1 独立后台调度**：服务端常驻 `BranchWaveScheduler` 自动按活跃波次巡检云端任务，无活跃任务时自动休眠。
  - **FR-2 确定性状态提取与有效事件门控**：纯函数提取状态与跃迁判定，仅在需要人工或主会话决策的 4 类边界节点按指纹去重发射 `ActionableEvent`，过程态静默消化。
  - **FR-3 主会话极简结构化工具**：在 `server/modules/runs/mcp-tools/` 按需注册 `branch_wave_status` 与受限 `branch_wave_act`，单任务摘要控制在 ~30–50 tokens。
  - **FR-4 多宫格任务控制顶栏**：实景单元顶栏关联波次任务，展示 `branchName` + 语义状态徽章，提供刷新进度、打开任务卡干预、人工接管/交还与单格关闭（`×`）。
  - **FR-5 防重复注入守卫**：基于 `rootRef` 子树文本前缀指纹校验 + `clear: true` + 任务级并发锁杜绝 Prompt 重复拼接。
- **非功能约束**：
  - **NFR-1 零过程态 LLM 开销**：后台轮询、流式生成中、无变化心跳严禁触发主会话 LLM 推理或注入聊天流。
  - **NFR-2 单任务故障隔离**：单标签崩溃、人工接管、登录墙、超时或已关闭不得阻塞同波次其他任务。
  - **NFR-3 向后兼容**：不改动 `desktopBrowserLayoutSchema`（`1×1/2×1/2×2`）协议；未绑定波次的普通标签保持原有显示并补齐单格 `×` 关闭。
  - **NFR-4 UI 稳定性**：多宫格 `28px` 顶栏在窄屏与双主题下不换行、不挤压原生视图；打开任意弹窗仍自动触发 `bounds: null` 隐藏原生视图。
- **明确 Non-Goals（本轮不做）**：
  - 不改动 Electron 主进程多槽位 `WebContentsView` 挂载与裁剪协议；
  - 不做复杂人工 Cron 配置 UI；
  - 不向主会话自动推送任何过程态心跳；
  - 本轮**不开启**低风险审批后台全自动放行（保留人工一键远程放行），且**不向主会话暴露** `merge` / `rollback` / `approve_low_risk`。

---

## 2. 查阅来源

### 2.1 仓内源码（已直接阅读核实）

- `shared/branch-orchestration/types.ts`、`shared/branch-orchestration/api.ts`
- `server/modules/branch-orchestration/service.ts`、`cloud-watcher.ts`
- `server/modules/cloud-sessions/launcher.ts`、`providers.ts`、`desktop-driver.ts`
- `server/db/repositories/branch-orchestration.ts`
- `server/http/branch-orchestration/routes.ts`、`server/http/runtime-routes.ts`、`server/http/events/routes.ts`
- `server/app.ts`（组合根与 `createAppLifecycle` 优雅停机）
- `server/modules/runs/mcp-tools/index.ts`、`types.ts`、`builtin-tools.ts`、`browser-tools.ts`、`ticket-tools.ts`、`schedule-tools.ts`
- `desktop/browser/controller-core.mts`、`tool-executor.mts`、`cdp-driver.mts`、`cdp-snapshot.mts`
- `frontend/src/app/browser/desktop-browser.tsx`、`branch-wave-dialog.tsx`、`browser.css`
- `frontend/src/app/events.ts`、`frontend/src/use-query/browser/use-branch-orchestration.ts`

### 2.2 成熟模式与架构对照

- **Atelier 内置调度与事件失效模式**：`server/modules/schedules/scheduler.ts` + `server/runtime/lsp-runtime.ts`（`ephemeral` SSE 帧）+ `frontend/src/app/events.ts`（180ms 合并 `queryClient.invalidateQueries`）——避免轮询写库后前端状态脱节，同时不向聊天流写事件。
- **Atelier 按需 MCP 工具治理模式**：`server/modules/runs/mcp-tools/schedule-tools.ts`（`shouldRegisterScheduleTools` 按需挂载 + `host.approve(...)` 分级审批）与 `ticket-tools.ts`（只读列表 + 低风险写操作隔离）。
- **控制面与推理面解耦（Control Plane vs Reasoning Plane）**：长耗时外部作业状态机由确定性后台循环维护，LLM 仅通过窄边界、带冷却护栏的结构化摘要工具按需读取或发起有界动作（对照 Temporal / Kubernetes Controller 水平触发巡检 + 边沿触发告警模式）。

---

## 3. 候选对比与核心决策裁决

### 3.1 决策 1：监控架构与后台轮询背压策略

| 候选方案                                                          | 优点                                     | 缺点与风险                                                               | 结论     |
| ----------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------ | -------- |
| A. 主会话调低 `browser_wait_for` 超时并定时自查                   | 无需新增服务端调度器                     | 仍反复吞吐 AXTree 与完整对话历史，无法消除 63 次工具调用雪球与阻塞       | **排除** |
| B. 固定 `15s` 无退避轮询 + 保留前端 8s `autoWatch`                | 实现简单                                 | 单任务 7 次 AXTree 放大叠加双端抢锁，本地 Worktree 测试期竞争 CPU/Git 锁 | **排除** |
| **C. 服务端单例 `BranchWaveScheduler` + CDP 减负 + 分层动态退避** | 0 过程态 Token；彻底消除前后端抢锁与过载 | 需将服务提升到 `server/app.ts` 组合根并维护每任务/波次退避状态           | **采纳** |

**背压与调度细则（回应评审 Q1）**：

1. **先做 CDP 减负**：精简/重排 `providers.ts` 停止按钮查询（将高命中短语 `停止`、`Stop` 置于首位），并优先从首轮 `fullSnap` 文本提取可判定信号，将单任务每轮 AXTree 抓取次数从最多 7 次压降至 1–3 次。
2. **分层周期与动态退避**：
   - **活跃态（`15s`）**：`running` 刚发生摘要变更、刚发送追问/交还控制权、或处于 `10s` 稳态确认窗口内；
   - **空闲/等待态（退避至 `30s`）**：连续 $\ge 4$ 轮（1 分钟）无变化的 `running`，或等待人工介入的 `needs_approval` / `needs_human_auth`；用户点击「交还」「刷新进度」或发送追问时立刻重置回 `15s` 并立即巡检一次；
   - **宿主高负载态（退避至 `30s` 且跳过 `git fetch`）**：同项目存在进行中的 `verifyTask` / `dryRunMergeWave` / `mergeWave` 时，自动将后台巡检退避至 `30s` 并暂停后台 `git fetch`，避免与 Worktree 构建/测试争抢磁盘与 Git 锁。
3. **硬护栏**：单波次防重入互斥锁；波次内任务串行 + `200ms` 错峰；全局并发波次巡检上限 `1`（可配置至 `2`）；单任务 `pollTask` 硬超时 `10s`；进程退出时统一 `stop()` 清理所有 timer 与 `AbortController`。

### 3.2 决策 2：有效事件门控、低风险审批边界与 `stalled` 判定

| 决策子项               | 候选 A                                 | 候选 B（**采纳**）                                                                                    | 理由                                                                                             |
| ---------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **事件通知粒度**       | 每次轮询有变化即推送通知               | **维护 `(taskId, kind, fingerprint)` 去重集，仅 4 类边界跃迁发一次 `ActionableEvent`**                | 过程态静默消化，避免刷屏与噪音                                                                   |
| **低风险审批自动化**   | 波次开关允许后台自动调 `remoteApprove` | **本轮默认仅发有效提醒，由用户在 UI 一键点击远程放行**（Q2 裁决）                                     | `classifyApprovalRisk` 目前为正则启发式 + 仅看上方 6 行文本，存在误判为 `low` 风险；先保人工确认 |
| **`stalled` 停滞判定** | 统一 `8 分钟` 静态计时并新增任务终态   | **非终态派生标记 + 分场景阈值（有停止按钮 `8–10 分钟`，无停止按钮且框不可编辑 `3 分钟`）**（Q3 裁决） | 与既有 3 信号 10s 稳态不冲突；兼容 Gemini Neon 2–5 分钟静默思考；恢复输出或有新 commit 自动清除  |

**有效事件门控矩阵（严格对齐仓内 15 态枚举）**：

| 任务状态 / 运行时条件                                    | 写 SQLite & SSE 刷新 UI | 发射 `ActionableEvent` | 去重指纹键                                  |
| -------------------------------------------------------- | ----------------------- | ---------------------- | ------------------------------------------- |
| `running`（思考中 / 流式生成 / 无变化）                  | 是（仅变更时广播 SSE）  | **否（静默消化）**     | —                                           |
| `needs_approval`（出现新审批控件）                       | 是                      | **是**                 | `(taskId, 'needs_approval', approval.id)`   |
| `needs_human_auth`（触发登录/验证墙）                    | 是                      | **是**                 | `(taskId, 'needs_human_auth', authHost)`    |
| `ready_for_verify`（3 信号稳定 + 检测到远端新 commit）   | 是                      | **是**                 | `(taskId, 'ready_for_verify', commitSha)`   |
| `failed` / `needs_human_review` / 运行时 `stalled: true` | 是                      | **是**                 | `(taskId, 'failed'\|'stalled', digest/err)` |

**人工接管与 `prefilled` 特殊规则**：

- **人工接管暂停态**：若 CDP 返回 `浏览器由用户控制`（`human.has(tabId)`），标记运行时状态 `pausedByHuman: true`：**不记入 `lastError`、暂停/重置 `stalled` 计时、不发告警**；交还后下轮自动恢复。
- **失联标签回收**：若 CDP 返回 `该标签不属于当前项目`，标记 `tabDetached: true`（或解绑 `tabId`），停止无效重试。
- **`prefilled` 安全探测**：不走 3 信号 10s 判停；仅做只读“已发送探测”（检测到停止按钮出现或 `sessionUrl` 变为具体会话地址时自动转为 `running`），彻底杜绝未发送草稿被误判为 `ready_for_verify`。

### 3.3 决策 3：主会话轻量结构化工具与权限安全边界（回应评审 Q4）

| 工具 / 动作                     | 可用模式           | 权限与审批策略                                                                   | 护栏设计                                                                                      |
| ------------------------------- | ------------------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `branch_wave_status`            | `plan` + `edit`    | 只读（`READ_ONLY_LOCAL_ANNOTATIONS`），免审批                                    | `refresh: true` 设服务端 `5–10s` 冷却；返回 `autoScheduled` + `nextPollInSec`，提示勿循环调用 |
| `branch_wave_act(follow_up)`    | 仅 `edit`          | 复核 `browserAccess.verify` + 沿用会话浏览器审批策略                             | 受 `maxTurns` 上限 + 防重复注入守卫保护                                                       |
| `branch_wave_act(verify)`       | 仅 `edit`          | **走 `host.approve(...)`**（按会话权限档位裁决，因执行 Worktree 验收命令）       | 受波次锁保护，并触发后台巡检负载退避                                                          |
| `branch_wave_act(close/reopen)` | 仅 `edit`          | 软状态变更（不删分支/Worktree），低风险放行                                      | 返回 `closedTabId` 提示前端/用户关闭标签，不静默破坏本地 Git 状态                             |
| `approve_low_risk`              | **不暴露给主会话** | 仅保留 UI 人工一键点击远程放行（防 LLM 决策 + 正则分类双重非确定性穿透信任边界） | 若二期开放，必须强制人工 `host.approve(...)` 且禁止 `automaticApproval` 跳过                  |
| `merge` / `rollback`            | **不暴露给主会话** | 仅保留 UI 人工 Dry-Run 确认后触发                                                | 保护父分支历史与 Checkpoint 一致性                                                            |

**按需挂载条件**（遵循 `schedule-tools.ts` 惯例）：仅在 `projectId` 非空、内置浏览器插件启用、非定时子任务，且“当前项目存在未归档波次 **或** 本轮 prompt 命中分支编排意图”时注册，零污染普通代码会话。

### 3.4 决策 4：多宫格实景顶栏任务化与 `rootRef` 防重注入守卫

1. **防重复注入守卫（`server/modules/cloud-sessions/launcher.ts` & `cloud-watcher.ts`）**：
   - 抽取共享纯辅助函数 `normalizePromptPrefix(text, maxChars = 160)` 与 `checkInputAlreadyContainsPrompt(driver, tabId, inputRef, promptText, signal)`：
     - 调用 `browser_snapshot({ rootRef: inputRef })` 读取输入框子树 `StaticText` 与 `value`；
     - 归一化空白后，若现存文本已包含目标 Prompt 的前 160 字符指纹（短 Prompt 则完整匹配），直接跳过 `browser_type` 进入确认/发送分支；
     - 否则在首次/重试注入时显式传入 `clear: true`，并由 `service.ts` 维护任务级 `inFlightLaunch` 互斥锁防止重复点击并发注入。
2. **多宫格任务控制顶栏（`frontend/src/app/browser/desktop-browser.tsx`、`browser.css`、`shared/i18n/catalogs/browser.ts`）**：
   - 新增项目级轻量汇总端点 `GET /api/branch-orchestration/active-summary?projectId=...`（由 TanStack Query `useActiveBranchWaveSummary` 消费，SSE `branch_orchestration.updated` 自动触发失效），按 `cloudBinding.tabId === tab.id` 建立 $O(1)$ `Map<tabId, ActiveBranchTaskSummary>` 映射，避免 N+1 查询。
   - **顶栏左侧（`28px` 固定高，单行不换行）**：
     - 已绑定任务：分支图标 + 截断 `branchName`（`title` 展示完整分支名、波次标题与最新提示）+ 紧凑语义状态徽章（复用既有语义 token：`--ui-info` / `--ui-warning` / `--ui-success` / `--ui-destructive`；`stalled` 与 `needs_approval` / `needs_human_auth` 重点高亮）。
     - 未绑定任务：完全回退现有网页标题显示（向后兼容 NFR-3）。
   - **顶栏右侧（紧凑图标组 + 接管按钮）**：
     - 仅绑定任务显示：① **刷新进度**（`icon-xs` 按钮，单次触发 `poll-cloud` 仅针对该 `taskId`）、② **打开任务卡/干预**（`icon-xs` 按钮，通过受控 `focusTarget: { waveId, taskId }` 打开 `BranchWaveDialog` 并滚至对应任务卡）；
     - 所有标签均显示：③ **人工接管 / 交还**、④ **单格关闭（`×`）**（调用 `command('close-tab', tab.id)`，不隐式将分支任务标为 `closed`；所有图标按钮补齐双语 `aria-label` 与 `title`）。

---

## 4. 修订后实施蓝图（涉及模块与接口）

| 模块 / 文件                                                                                                                   | 变更内容                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/branch-orchestration/types.ts` & `api.ts`                                                                             | 新增 `BranchTaskRuntimeMeta`（`stalled`、`stalledSince`、`pausedByHuman`、`tabDetached`、`lastError`）、`ActionableEvent` 与 `active-summary` / `events` Zod 契约（不改动现有 15 态枚举） |
| `server/db/repositories/branch-orchestration.ts`                                                                              | 新增 `listActiveWaves()` 跨项目扫描未归档波次，供调度器冷启动恢复                                                                                                                         |
| `server/modules/cloud-sessions/launcher.ts` & `providers.ts`                                                                  | 落地 `rootRef` 前缀指纹防重注入守卫 + `clear: true`；优化 Gemini `stopButtonFindQueries` 命中顺序降低 CDP 开销                                                                            |
| `server/modules/branch-orchestration/cloud-watcher.ts`                                                                        | 复用防重注入守卫；优化单轮 AXTree 次数；新增 `prefilled` 轻量已发送探测；支持 `human` 暂停与 `tabDetached` 分类                                                                           |
| `server/modules/branch-orchestration/scheduler.ts`（新增）                                                                    | `BranchWaveScheduler`：自动启停、单波次防重入锁、分层动态退避（`15s→30s`）、高负载跳过 `git fetch`、分场景 `stalled` 判定、指纹去重 `ActionableEvent`、瞬态 SSE 广播                      |
| `server/modules/branch-orchestration/service.ts`                                                                              | 接入运行时态合并、高负载计数（`verify`/`dryRunMerge`/`merge` 期间通知调度器退避）、任务级发射防重入锁、单任务/波次轻量摘要与 `refresh` 冷却                                               |
| `server/app.ts` & `server/http/runtime-routes.ts` & `server/http/branch-orchestration/routes.ts`                              | 将 `BranchOrchestrationService` + `BranchWaveScheduler` 提升至 `server/app.ts` 单例组合根并接入 `createAppLifecycle` 停机清理；暴露 `active-summary` 与 `actionable-events` 端点          |
| `server/modules/runs/mcp-tools/branch-orchestration-tools.ts`（新增）& `index.ts` & `types.ts`                                | 按需注册 `branch_wave_status` 与受限 `branch_wave_act`（`follow_up` / `verify` / `close` / `reopen`，不含 `approve_low_risk` 与 `merge`）                                                 |
| `frontend/src/app/events.ts` & `frontend/src/use-query/browser/use-branch-orchestration.ts`                                   | 订阅 `branch_orchestration.updated` 瞬态 SSE 失效 `branchWaveKeys.all`；新增 `useActiveBranchWaveSummary`                                                                                 |
| `frontend/src/app/browser/desktop-browser.tsx` & `branch-wave-dialog.tsx` & `browser.css` & `shared/i18n/catalogs/browser.ts` | 多宫格顶栏绑定分支名、状态徽章、单格刷新/干预/`×` 关闭；受控打开 `BranchWaveDialog` 定位任务卡；移除弹窗 8s `autoWatch` 定时器并补齐双语词条                                              |
| `tests/branch-orchestration-scheduler.test.ts`（新增）                                                                        | 覆盖调度器自动启停、退避与互斥、人工接管暂停、`prefilled` 防误判、分场景 `stalled`、去重门控、`rootRef` 防重注入、MCP 工具契约与权限边界                                                  |

---

## 5. 验证计划与回退条件

### 5.1 自动化测试与门禁

- **后端单测**（`tests/branch-orchestration-scheduler.test.ts` + 既有 `branch-orchestration` / `cloud-sessions` 测试）：
  1. 调度器在存在活跃任务时自动启动、全部进入终态后自动休眠、`stop()` 后零残留 timer；
  2. 同波次互斥锁跳过重叠 tick；高负载（`verify` 进行中）退避至 `30s` 且跳过 `git fetch`；
  3. 人工接管（`浏览器由用户控制`）标记 `pausedByHuman`、暂停 `stalled` 计时且不产生 `lastError`；标签关闭自动解绑停止空转；
  4. `prefilled` 状态下 10s 无变化**不会**误判为 `ready_for_verify`；检测到开始生成后正确切入 `running`；
  5. 有停止按钮 `8–10m` 静默 / 无停止按钮且框不可编辑 `3m` 静默分别正确触发一次去重 `stalled` 事件，摘要恢复变化后清除；
  6. `needs_approval`、`needs_human_auth`、`ready_for_verify`、`failed`/`stalled` 均按指纹严格去重；
  7. `rootRef` 检测到输入框已含 Prompt 前缀指纹时跳过 `browser_type`（零重复注入）；
  8. `branch_wave_status` 冷却生效且摘要精简；`branch_wave_act` 拒绝 `approve_low_risk`/`merge`，在 `plan` 模式不暴露，`verify` 经由 `host.approve`。
- **仓内全量门禁**：`npx prettier --check <changed>`、`npm run check`（含 `check:architecture`、`check:deps`、`check:query`、`check:type-safety`、`check:i18n`、`check:ui`、`tsc`、`check:desktop`、`check:tools`）、`npm test`、`npm run check:headers -- --base <基线>`。

### 5.2 真实 Electron 窗口验收清单

- 在 `2×2` 多宫格挂载 3 个 Gemini Web 任务标签 + 1 个普通网页标签：
  1. **零阻塞验证**：主会话调用 `branch_wave_status` 毫秒级返回（每任务 < 60 tokens），后台持续跟踪期间主会话无过程态消息注入、无 25s 等待超时；
  2. **防重注入验证**：故意触发重试或在预填后重复派发，输入框内容仅出现 1 份 Prompt；
  3. **多宫格顶栏验证**：3 个任务格分别显示各自 `branchName` 与状态徽章，普通标签回退显示网页标题；窄屏与明/暗主题下顶栏不换行；点击单格刷新/定位任务卡/接管/交还/`×` 关闭均工作正常；打开 `BranchWaveDialog` 时仍自动隐藏全部原生 `WebContentsView`；
  4. **中英文双语验证**：切换中英文核对顶栏按钮 `aria-label`、tooltip、状态徽章与错误文案无缺失。

### 5.3 回退条件与策略

- **调度器紧急降级**：若后台轮询在特定机型引发明显桌面卡顿，可通过配置项/环境变量关闭 `BranchWaveScheduler` 自动启动，退回手动点击「刷新进度」或按需 `branch_wave_status(refresh: true)`，不破坏数据库与前端渲染。
- **防重注入降级**：`rootRef` 前缀匹配仅做保守跳过（只在前缀明确命中时跳过，读取失败则回退 `clear: true` 正常注入），不会导致无法输入。
- **多宫格顶栏向后兼容**：若 `active-summary` 请求失败或项目无波次，所有多宫格单元无感回退为网页标题 + 人工接管 + `×` 关闭，不影响原有浏览器使用。
