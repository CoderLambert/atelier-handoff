# ADR / RFC：并行分支编排工作台——独立后台任务调度、有效事件门控、主会话结构化工具与多宫格任务控制栏

- **日期**：2026-12-23
- **状态**：已定稿待实施（v2.1，含并行分支任务拆分与完整验收方案）
- **适用分支与基线**：`feat/parallel-cloud-session-launcher`（仓内当前提交 `19ad3c96`）
- **关联主设计文档**：[`docs/parallel-branch-workbench-design.md`](../parallel-branch-workbench-design.md)
- **前置关联决策**：[`2026-12-23-parallel-branch-workbench.md`](./2026-12-23-parallel-branch-workbench.md)、[`2026-12-06-unified-native-execution-and-approval.md`](./2026-12-06-unified-native-execution-and-approval.md)

---

## 1. 问题与范围

### 1.1 目标

在并行分支编排工作台（M1–M4、Post-MVP 与多槽位 `1×1` / `2×1` / `2×2` 实景视图已落地）的基础上，消除主会话 LLM 轮询云端网页带来的长延迟与上下文爆炸，建立「**1 个分支任务 = 1 个独立后台跟踪调度**」的确定性控制面；同时补齐合入前的并发/安全边界，并在多宫格实景单元顶栏提供分支身份、状态徽章、单格关闭与快捷干预能力。

### 1.2 真机验收与源码审计暴露的 6 个核心问题

1. **P1 — 主会话同步阻塞与上下文爆炸**：主对话 Agent 通过原始浏览器工具串行执行 `browser_snapshot → browser_click → browser_wait_for(textGone: "停止回答", timeoutMs: 25000)`，在长思考模型（如 Gemini Neon）下频繁触发 25s 超时，单轮耗时达 **2 分 26 秒**、会话累积 **63 次工具调用**，整页无障碍树（AXTree）持续灌入主会话上下文。
2. **P2 — 缺少服务端任务级后台调度且不可直推主会话**：现有 `CloudSessionWatcher.pollCloudTasks` 仅支持手动触发或依赖弹窗内 8s `autoWatch` 定时器（而打开弹窗会隐藏原生 `WebContentsView`，与多宫格监控互斥）；若简单将过程态轮询直推主会话，又会造成二次上下文污染与 Token 浪费。
3. **P3 — 多宫格实景单元与任务编排割裂**：`2×2` 网格单元顶栏仅显示网页标题（多个标签均叫 `Google Gemini`）和「人工接管」，无法一眼分辨分支名与当前状态，缺少单格关闭按钮（`×`）和快捷刷新/干预入口。
4. **P4 — 云端 Prompt 重复注入**：`server/modules/cloud-sessions/launcher.ts` 首轮 `browser_type` 传入 `clear: false` 且缺少注入前内容幂等校验与任务级并发锁，重试时会将同一段 Prompt 粘贴两遍并触发云端拒答。
5. **P5 — 并发竞态：`release` 全局劫持 `agentTarget`（合入前必修）**：`desktop/browser/controller-core.mts:713-716` 在任意槽位归还时无条件执行 `agentTarget.set(projectId, released.id)`；`2×2` 并行时归还 B 槽会把正在 A 槽运行的无 `tabId` Agent 自动化劫持到 B 槽。
6. **P6 — 安全越权写面：`gemini-web` 缺少源校验（合入前必修）**：`shared/desktop/cloud-sessions.ts` 允许任务传入任意 `http(s)` `entryUrl`，且 `server/http/cloud-sessions/routes.ts` 创建 `desktop-driver.ts` 时传递 `allowedOrigins = undefined`，跳过 `tool-executor` 源校验，存在向任意已登录站点注入文本的写面风险。

### 1.3 源码基线约束（核实事实）

- **组合根与生命周期**：参照 `server/runtime/ticket-runtime.ts` 模式新增 `server/runtime/branch-orchestration-runtime.ts`，将 `BranchOrchestrationService` 与 `BranchWaveScheduler` 统一装配至 `server/app.ts` 单例组合根并接入 `createAppLifecycle` 优雅停机（保持 `server/app.ts` 精简零膨胀）；`server/db/repositories/branch-orchestration.ts` 新增 `listActiveWaves()` 供冷启动恢复。
- **15 态枚举严格对齐**：实际持久化状态包含 `needs_approval` 与 `failed`（无 `waiting_approval`、`verify_failed`、`stalled`）；`stalled`、`stalledSince`、`pausedByHuman`、`tabDetached`、`lastError` 作为非终态运行时元数据附着，不破坏持久化枚举。
- **`prefilled` 安全边界**：`pollCloudTasks` 仅扫描 `running | needs_approval | needs_human_auth`；`prefilled` 禁止进入 3 信号 10s 判停，避免未发送草稿被误判为 `ready_for_verify`。
- **CDP 快照、读值与非聚焦标签清框边界**：
  - `desktop/browser/cdp-snapshot.mts` 中 `findAccessibilityRefs()` 目前既不输出 `value`，也未输出 `[checked]` / `[selected]` / `[pressed]` 状态标签（全树 `extractAttrs` 也暂缺 `pressed`）；
  - 全树 `node.value` 受 `MAX_VALUE_CHARS = 200` 截断，富文本输入框（`contenteditable`）内容位于子节点 `StaticText`；
  - `desktop/browser/cdp-driver.mts` 中 `clear: true` 会派发原生 `Ctrl/Cmd+A` 并等待 `before-input-event` 钩子，在 `activate: false` 新建空白离屏标签上若盲目触发易引发按键等待超时——因此**仅当 `rootRef` 检测到非空且不匹配的残留草稿时才传 `clear: true`，空白框保持 `clear: false` 直走 `Input.insertText`**；
  - 单轮 `pollTask` 最多 7 次全树抓取，需先优化减负。
- **瞬态 SSE 与前端冲突定时器**：复用 `server/http/events/routes.ts` 的 `ephemeral` SSE 帧驱动 `frontend/src/app/events.ts` 180ms 合并失效 `branchWaveKeys.all`，并移除 `branch-wave-dialog.tsx` 的 8s `autoWatch` 定时器避免双端抢锁。

### 1.4 明确 Non-Goals（本轮不做）

- 不改动 Electron 主进程多槽位 `WebContentsView` 挂载协议与全隐藏遮挡策略（遮挡全隐藏可防止原生视图浮在半透明 `dialog-overlay` 之上）；
- 不对后台不可见云端标签开启 `backgroundThrottling`（防止切回 `1×1` 时长思考断流或 CDP 超时）；
- 不做复杂人工 Cron 配置 UI；
- 不向主会话自动推送任何过程态心跳；
- 不开启低风险审批后台全自动放行，也不向主会话暴露 `approve_low_risk`、`merge`、`rollback`。

---

## 2. 查阅来源与方案对比

### 2.1 查阅来源

- **仓内源码**：`desktop/browser/{controller-core,tool-executor,cdp-driver,cdp-snapshot}.mts`、`shared/desktop/{browser,cloud-sessions}.ts`、`shared/branch-orchestration/{types,api}.ts`、`server/modules/cloud-sessions/{providers,launcher,desktop-driver}.ts`、`server/modules/branch-orchestration/{service,cloud-watcher}.ts`、`server/db/repositories/branch-orchestration.ts`、`server/runtime/{ticket-runtime,lsp-runtime}.ts`、`server/http/{runtime-routes,events/routes,cloud-sessions/routes,branch-orchestration/routes}.ts`、`server/app.ts`、`server/modules/runs/mcp-tools/{index,types,schedule-tools,ticket-tools,browser-tools}.ts`、`frontend/src/app/{events.ts,browser/*}`。
- **工程规则与参考模式**：`.claude/rules/{technical-decisions,api,desktop,state,component-ui,repo-structure}.md`、`DESIGN.md`；复用仓内 `schedules/scheduler.ts` 常驻生命周期管理、`lsp-runtime.ts` 瞬态 SSE 失效通知、`ticket-runtime.ts` 运行时封装与 `schedule-tools.ts` 按需挂载 + `host.approve` 权限治理模式。

### 2.2 关键取舍对比摘要

| 决策维度               | 备选方案（排除）                                        | 采纳方案（v2.1）                                                                            | 核心依据                                                                |
| ---------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **云端进度监控平面**   | 主会话调低 `browser_wait_for` 超时自查 / 前后端双定时器 | **服务端单例 `BranchWaveScheduler` + CDP 减负 + 分层退避 + 下线弹窗 8s 定时器**             | 过程态 0 LLM Token；消除前后端并发争抢同一标签 CDP 锁                   |
| **源白名单安全边界**   | 读写共用同一宽松白名单或无源校验                        | **读/导航源（含 Google 登录域）与写操作源（仅 `https://gemini.google.com`）分离校验**       | 既允许 SSO 跳转落地触发 `needs_human_auth`，又杜绝向登录页误注入 Prompt |
| **防重注入与清框策略** | 无脑全局 `clear: true` 或用 `find` 读 `value`           | **`rootRef` 子树前缀指纹：匹配则跳过、空框 `clear: false`、非空残留草稿 `clear: true`**     | 兼顾离屏后台标签免 `before-input-event` 阻塞与重试/追问幂等防重         |
| **低风险审批与合并权** | 允许后台自动放行或暴露给主会话 `branch_wave_act`        | **仅发去重 `ActionableEvent` + UI 人工确认，主会话工具显式剔除 `approve_low_risk`/`merge`** | 避免启发式风险分类与 LLM 决策双重非确定性越过人工信任边界               |
| **`stalled` 停滞检测** | 单一阈值或复用 DB `updatedAt` 算超时                    | **内存派生字段 + 冷启动首测起算 + 分场景阈值（有停止按钮 `8–10m` / 冻结态 `3m`）**          | 兼容长思考静默窗口，防止服务重启瞬间将历史任务批量误报为停滞            |

---

## 3. 核心架构决策与实施细则

### 3.1 Batch 0：前置并发、安全与防重注入底座（合入前必修）

1. **`release` 保护 `agentTarget`**（`desktop/browser/controller-core.mts`）：
   - 归还标签时仅在 `!agentTarget.has(projectId)`（或当前 `agentTarget` 指向已销毁标签）或 `agentTarget.get(projectId) === released.id` 时保留/设置，否则仅执行 `human.delete(released.id)` 与 `released.refs.clear()`，不篡改其他槽位正在使用的默认 `agentTarget`。
2. **`gemini-web` 读写源分级白名单与 `allowedOrigins` 透传**（`providers.ts`、`launcher.ts`、`cloud-sessions/routes.ts`、`desktop-driver.ts`）：
   - 在 `CloudSessionProvider` 显式声明：
     - **`writeOrigins`**（同时校验入参 `entryUrl` 同源，并绑定 `browser_type` / `browser_click` / `browser_press_key`）：`['https://gemini.google.com']`；
     - **`navigationOrigins`**（绑定 `browser_open_tab` 重定向落地与只读 `browser_snapshot` / `browser_take_screenshot` 登录墙识别）：`['https://gemini.google.com', 'https://accounts.google.com', 'https://myaccount.google.com']`。
3. **API 纪律、AXTree 状态输出、陈旧槽位清理与 `rootRef` 防重注入守卫**：
   - `shared/desktop/cloud-sessions.ts` 响应解码侧（`cloudSessionLaunchResultItemSchema` / `cloudSessionLaunchResponseSchema`）改用 `z.looseObject()` 并放宽响应侧 `tabId` 的 `.uuid()` 强耦合（对齐 `.claude/rules/api.md`）；
   - `desktop/browser/controller-core.mts` 在 `removeTab` / `show` 中同步剔除 `publishedLayout.slots` 里的陈旧 `tabId`（当剩余有效槽位 `< 2` 时自动退回 `slots: undefined` 全幅单槽）；
   - `desktop/browser/cdp-snapshot.mts` 在 `extractAttrs` 与 `findAccessibilityRefs` 中补齐 `[checked]`、`[selected]`、`[pressed]` 属性输出，`launcher.ts` 点击「任务」模式前先校验若已处于选中/按下态则跳过点击，防止反选取消；
   - 在 `server/modules/cloud-sessions/launcher.ts` 导出共享函数 `inspectEditablePromptState(driver, tabId, inputRef, promptText, signal)`：调用 `browser_snapshot({ rootRef: inputRef })` 提取子树 `StaticText` 与 `value`，归一化空白后返回 `'already_present' | 'empty' | 'has_other_text'`——`'already_present'`（命中前 160 字符前缀指纹）直接跳过 `browser_type`，`'empty'` 传 `clear: false`，`'has_other_text'` 传 `clear: true`。

### 3.2 Batch 1：Control Plane 独立后台调度与有效事件门控

1. **组合根封装与 CDP 减负（`server/runtime/branch-orchestration-runtime.ts` & `scheduler.ts`）**：
   - 新增 `createBranchOrchestrationRuntime({ store, runner })` 装配 `BranchOrchestrationService` + `BranchWaveScheduler`，在 `server/app.ts` 单例挂载并通过 `createAppLifecycle` 优雅 `close()`；
   - 精简重排 `providers.ts` 停止按钮查询（高命中子串 `停止`、`Stop` 置顶）并优先复用首轮 `fullSnap` 提取信号，将单任务单轮全树抓取压降至 1–3 次；追问 `sendCloudFollowUpPrompt` 复用 `inspectEditablePromptState` 防重守卫 + `service.ts` 任务级 `inFlightLaunch` 锁。
2. **自动启停与分层动态退避**：
   - **自动启停**：存在活跃云端任务（`running` / `needs_approval` / `needs_human_auth` / `prefilled`，且未处于 `tabDetached`）时自动激活；全部终态或失联暂停后自动停表。
   - **分层退避**：活跃态 `15s`；连续 $\ge 4$ 轮无变化或等待人工介入退避至 `30s`（人工交还、追问、手动刷新立即重置回 `15s` 并触发单次巡检）；同项目存在进行中的 `verifyTask` / `dryRunMergeWave` / `mergeWave` 时退避至 `30s` 且跳过后台 `git fetch`。
   - **硬护栏**：单波次防重入锁、波次内任务串行 + `200ms` 错峰、全局并发波次巡检上限 `1`、单任务 `pollTask` 硬超时 `10s`。
3. **有效事件门控（Actionable Transition Gate）与指纹去重**：

| 任务状态 / 运行时条件                        | 写 SQLite & 瞬态 SSE 刷新 UI | 发射 `ActionableEvent`      | 去重指纹键                                  |
| -------------------------------------------- | ---------------------------- | --------------------------- | ------------------------------------------- |
| `running`（思考 / 流式生成 / 无变化）        | 是（仅状态变化时广播 SSE）   | **否（静默消化，0 Token）** | —                                           |
| `needs_approval`（新审批控件）               | 是                           | **是**                      | `(taskId, 'needs_approval', approval.id)`   |
| `needs_human_auth`（登录墙）                 | 是                           | **是**                      | `(taskId, 'needs_human_auth', authHost)`    |
| `ready_for_verify`（3 信号稳定 + 新 commit） | 是                           | **是**                      | `(taskId, 'ready_for_verify', commitSha)`   |
| `failed` / `needs_human_review` / `stalled`  | 是                           | **是**                      | `(taskId, 'failed'\|'stalled', digest/err)` |

4. **运行时边界规则（防误报与自愈）**：
   - **分场景 `stalled` 判定**：非终态运行时派生字段；有停止按钮时连续静默 `9 分钟`（`540_000ms`，可配置区间 `8–10 分钟`）触发，无停止按钮且输入框不可编辑时静默 `3 分钟`（`180_000ms`）触发；摘要恢复变化或检测到新 commit 自动清除。
   - **冷启动不误报 `stalled`**：服务重启恢复活跃波次时，基准时间从**本进程首次成功采样到该任务的时间点**起算，绝不直接用数据库历史 `task.updatedAt` 计算超时。
   - **人工接管暂停**：CDP 返回 `浏览器由用户控制` 时标记 `pausedByHuman: true`，不写 `lastError`、暂停/重置 `stalled` 计时、不发告警；交还后下轮自动恢复。
   - **失联标签回收与自愈**：用户通过单格 `×` 关闭标签导致 CDP 返回 `该标签不属于当前项目` 时，标记 `tabDetached: true` 停止无效重试；当用户后续重新打开会话并回绑新 `tabId` 时，自动清除 `tabDetached` 并重新纳入调度。
   - **`prefilled` 轻量探测**：不走 3 信号 10s 判停，仅在检测到停止按钮出现或 `sessionUrl` 变为具体会话地址时自动转为 `running`。

### 3.3 Batch 1.5：主会话极简结构化 MCP 工具（按需挂载）

- **按需注册条件**：`projectId` 非空、内置浏览器插件启用、非定时子任务，且当前项目存在未归档波次或本轮意图命中分支编排。
- **`branch_wave_status(waveId?, projectId?, refresh?)`**（`plan` + `edit`，`READ_ONLY_LOCAL_ANNOTATIONS` 免审批）：直接读取摘要（每任务 ~30–50 tokens，含 `taskId`、`branchName`、`status`、`commitSha`、`pendingApproval`、`turnCount/maxTurns`、`stalled`、`pausedByHuman`、`tabDetached`、`lastError`、`autoScheduled`、`nextPollInSec`）；`refresh: true` 设服务端 `5–10s` 冷却防循环刷接口。
- **`branch_wave_act(taskId, action, payload?)`**（仅 `edit`）：
  - 允许 `follow_up`（复核浏览器授权 + `maxTurns` + 防重注入）、`verify`（强制经由 `host.approve(...)` + 触发调度退避）、`close` / `reopen`（软状态变更）；
  - **显式禁止** `approve_low_risk`、`merge`、`rollback`（schema 层排除，保留在 UI 人工点击确认）。

### 3.4 Batch 2：多宫格实景任务控制栏与无弹窗告警出口

1. **轻量汇总与实时刷新**：前端新增 `useActiveBranchWaveSummary` 消费 `GET /api/branch-orchestration/active-summary?projectId=...` 与 `actionable-events`，经瞬态 SSE `branch_orchestration.updated` 自动失效；移除 `branch-wave-dialog.tsx` 的 8s `autoWatch`；同步将 `desktop-browser.tsx` 的 `gridLayout` 按 `projectId` 隔离防串布局。
2. **弹窗关闭时的有效事件可见出口**：
   - 顶部工具栏 **分支图标** 显示未处理有效事件计数徽点（汇总 `needs_approval` / `needs_human_auth` / `ready_for_verify` / `stalled` 待介入任务数）；
   - 多宫格对应单元的 **顶栏状态徽章** 同步高亮，无需打开弹窗或污染主会话即可一眼定位待介入格。
3. **多宫格 `28px` 顶栏布局（`desktop-browser.tsx` & `browser.css`）**：
   - **左侧**：绑定任务时显示分支图标 + 截断 `branchName` + 语义状态徽章（未绑定标签回退显示网页标题）；
   - **右侧**：绑定任务显示 ① **刷新进度**（单任务触发 `poll-cloud`）、② **打开任务卡/干预**（受控打开 `BranchWaveDialog` 并定位到 `{ waveId, taskId }`）；所有标签均显示 ③ **人工接管 / 交还**、④ **单格关闭（`×`）**（调用 `command('close-tab', tab.id)`，不隐式关闭分支任务；补齐双语 `aria-label` 与 `title`）。

---

## 4. 结构化任务拆分方案（Wave Task Breakdown）

本任务拆分已按 `exclusivePaths` 零重叠原则设计，可直接拆为 4 张任务卡导入并行分支编排台（或按 `T0 → T1 → (T2 ∥ T3 并行)` 顺序执行）：

```mermaid
flowchart LR
  T0["T0 (Batch 0)\n桌面浏览器并发锁、源白名单\n与 rootRef 防重注入底座"] --> T1["T1 (Batch 1)\nBranchWaveScheduler 后台调度\n有效事件门控与 SSE/API 摘要"]
  T1 --> T2["T2 (Batch 1.5 · 可并行)\n主会话轻量 MCP 工具\nbranch_wave_status / act"]
  T1 --> T3["T3 (Batch 2 · 可并行)\n多宫格实景任务控制顶栏\nSSE 联动、计数点与双语 UI"]
```

### Task T0（Batch 0）：桌面浏览器并发收口、读写源分级白名单与防重注入底座

- **建议分支名**：`fix/browser-slot-and-cloud-guardrails`
- **前置依赖（`dependsOnTaskIds`）**：`[]`
- **推荐执行器**：`local-worktree`
- **`exclusivePaths`**：
  - `desktop/browser/controller-core.mts`
  - `desktop/browser/cdp-snapshot.mts`
  - `shared/desktop/cloud-sessions.ts`
  - `server/modules/cloud-sessions/*`
  - `server/http/cloud-sessions/routes.ts`
  - `tests/desktop-browser-multi-slot.test.ts`
  - `tests/desktop-browser-find.test.ts`
  - `tests/cloud-session-launcher.test.ts`
- **`sharedAppendPaths`**：`[]`
- **子任务清单（Checklist）**：
  1. `controller-core.mts`：`release` 仅在无现存有效 `agentTarget` 或 `agentTarget === released.id` 时更新 `agentTarget`；`removeTab` 与 `show` 自动剔除 `publishedLayout.slots` 中的已关闭 `tabId`（剩余 `< 2` 时回退 `slots: undefined`）。
  2. `cdp-snapshot.mts`：`extractAttrs` 与 `findAccessibilityRefs` 同步补齐 `[checked]`、`[selected]`、`[pressed]` 输出。
  3. `providers.ts` & `desktop-driver.ts` & `cloud-sessions/routes.ts`：定义 `writeOrigins`（`https://gemini.google.com`）与 `navigationOrigins`（含 `accounts.google.com`、`myaccount.google.com`），校验 `entryUrl` 属于 `writeOrigins` 并按工具读写类型透传 `allowedOrigins`。
  4. `shared/desktop/cloud-sessions.ts`：响应解码 schema 改用 `z.looseObject()` 并移除响应侧 `tabId` 的 `.uuid()` 强约束。
  5. `launcher.ts`：切换「任务」模式前检测已选中/按下态防反选；实现并导出 `inspectEditablePromptState(rootRef)` 前缀指纹守卫（命中跳过、空框 `clear: false`、非空异文 `clear: true`）。
- **单分支验收命令（`verificationCommands`）**：
  - `node --import tsx --test tests/desktop-browser-multi-slot.test.ts tests/desktop-browser-find.test.ts tests/cloud-session-launcher.test.ts`
  - `npm run check:desktop`
  - `npm run check:type-safety`

### Task T1（Batch 1）：`BranchWaveScheduler` 独立后台调度、有效事件门控与轻量摘要 API

- **建议分支名**：`feat/branch-wave-scheduler-and-event-gate`
- **前置依赖（`dependsOnTaskIds`）**：`["T0"]`
- **推荐执行器**：`local-worktree`
- **`exclusivePaths`**：
  - `shared/branch-orchestration/*`
  - `server/db/repositories/branch-orchestration.ts`
  - `server/modules/branch-orchestration/*`
  - `server/runtime/branch-orchestration-runtime.ts`
  - `server/http/branch-orchestration/routes.ts`
  - `server/http/runtime-routes.ts`
  - `server/app.ts`
  - `tests/branch-orchestration-scheduler.test.ts`
- **`sharedAppendPaths`**：`[]`
- **子任务清单（Checklist）**：
  1. `shared/branch-orchestration/{types,api}.ts`：补充非终态运行时元数据（`stalled`、`stalledSince`、`pausedByHuman`、`tabDetached`、`lastError`）、`ActionableEvent` 以及 `active-summary` / `actionable-events` 契约（响应 schema 使用 `z.looseObject()`，不改 15 态持久化枚举）。
  2. `server/db/repositories/branch-orchestration.ts`：新增 `listActiveWaves()` 跨项目查询未归档波次。
  3. `cloud-watcher.ts`：复用 `inspectEditablePromptState` 与分级 `allowedOrigins`；优化单轮 AXTree 采样次数（1–3 次）；增加 `prefilled` 已发送只读探测；结构化区分 `human` 控制暂停与 `tabDetached` 错误。
  4. `scheduler.ts` & `service.ts`：实现自动启停、单波次互斥锁、`15s → 30s` 分层退避、本地 `verify`/`dryRunMerge`/`merge` 高负载退避与跳过 `git fetch`、冷启动首测起算 `stalled`（`9m` / `3m`）、4 类指纹去重 `ActionableEvent`、任务级 `inFlightLaunch` 并发锁、`refresh` `5–10s` 冷却。
  5. `branch-orchestration-runtime.ts` & `app.ts` & `routes.ts`：接入单例组合根、`createAppLifecycle` 停机清理、`store.events.emit('ephemeral', { type: 'branch_orchestration.updated', ... })` 瞬态广播，以及 `GET /api/branch-orchestration/active-summary` 和 `GET /api/branch-orchestration/actionable-events` 路由。
- **单分支验收命令（`verificationCommands`）**：
  - `node --import tsx --test tests/branch-orchestration-scheduler.test.ts tests/branch-orchestration-m4.test.ts tests/branch-orchestration-post-mvp.test.ts tests/branch-orchestration-repository.test.ts`
  - `npm run check:architecture`
  - `npm run check:type-safety`

### Task T2（Batch 1.5，与 T3 并行）：主会话极简结构化 MCP 工具

- **建议分支名**：`feat/branch-wave-mcp-tools`
- **前置依赖（`dependsOnTaskIds`）**：`["T1"]`
- **推荐执行器**：`local-worktree` 或 `cloud-web`（路径完全独立于 T3）
- **`exclusivePaths`**：
  - `server/modules/runs/mcp-tools/branch-orchestration-tools.ts`
  - `server/modules/runs/mcp-tools/index.ts`
  - `server/modules/runs/mcp-tools/types.ts`
  - `server/modules/runs/runner.ts`
  - `tests/branch-orchestration-mcp-tools.test.ts`
- **`sharedAppendPaths`**：`[]`
- **子任务清单（Checklist）**：
  1. `mcp-tools/types.ts` & `runner.ts`：定义窄宿主接口 `BranchOrchestrationToolService` 并接入 `RunMcpToolHost`。
  2. `branch-orchestration-tools.ts` & `mcp-tools/index.ts`：实现按需挂载判定 `shouldRegisterBranchOrchestrationTools`（有未归档波次或 prompt 命中分支编排意图，且内置浏览器启用、非定时运行）。
  3. 注册只读工具 `branch_wave_status`（`READ_ONLY_LOCAL_ANNOTATIONS`，支持受冷却保护的 `refresh?: boolean`，单任务输出控制在 ~30–50 tokens，附带 `autoScheduled` 与 `nextPollInSec` 提示模型勿循环轮询）。
  4. 仅在 `run.mode === 'edit'` 下注册 `branch_wave_act`（严格限定 `action: 'follow_up' | 'verify' | 'close' | 'reopen'`，schema 层剔除 `approve_low_risk` / `merge` / `rollback`；`verify` 强制走 `host.approve(...)`，`follow_up` 复核 `browserAccess.verify`）。
- **单分支验收命令（`verificationCommands`）**：
  - `node --import tsx --test tests/branch-orchestration-mcp-tools.test.ts`
  - `npm run check:tools`
  - `npm run check:type-safety`

### Task T3（Batch 2，与 T2 并行）：多宫格实景任务控制栏、瞬态 SSE 联动与无弹窗告警出口

- **建议分支名**：`feat/multi-slot-branch-control-bar`
- **前置依赖（`dependsOnTaskIds`）**：`["T1"]`
- **推荐执行器**：`local-worktree` 或 `cloud-web`（路径完全独立于 T2）
- **`exclusivePaths`**：
  - `frontend/src/app/events.ts`
  - `frontend/src/use-query/browser/use-branch-orchestration.ts`
  - `frontend/src/app/browser/desktop-browser.tsx`
  - `frontend/src/app/browser/branch-wave-dialog.tsx`
  - `frontend/src/app/browser/browser.css`
  - `shared/i18n/catalogs/browser.ts`
- **`sharedAppendPaths`**：`[]`
- **子任务清单（Checklist）**：
  1. `frontend/src/app/events.ts` & `use-branch-orchestration.ts`：监听 `branch_orchestration.updated` 瞬态 SSE 触发 180ms 合并失效 `branchWaveKeys.all`；新增 `useActiveBranchWaveSummary(projectId, enabled)`。
  2. `branch-wave-dialog.tsx`：移除前端 8s `autoWatch` `setInterval` 定时器；新增受控定位支持（`open` / `onOpenChange` / `focusTarget: { waveId, taskId } | null`），从宫格顶栏点击干预可自动打开对应波次并滚动高亮目标任务卡。
  3. `desktop-browser.tsx` & `browser.css`：
     - 将 `gridLayout` 按 `projectId` 隔离存储，切换项目不串布局；
     - 顶部工具栏分支触发按钮叠加未处理有效事件计数点（汇总待审批/待登录/待验收/停滞数）；
     - 升级多宫格 `28px` 顶栏：已绑定任务左侧展示分支图标 + 截断 `branchName` + 语义状态徽章（未绑定标签回退网页标题），右侧提供紧凑 `icon-xs`「刷新进度」「打开任务卡/干预」、人工接管/交还与单格 `×` 关闭（`command('close-tab', tab.id)`，不隐式关闭任务卡）。
  4. `shared/i18n/catalogs/browser.ts`：补齐中英文类型化词条、无障碍 `aria-label` 与 `title`。
- **单分支验收命令（`verificationCommands`）**：
  - `npm run check:query && npm run check:i18n && npm run check:ui`
  - `npx tsc -p frontend/tsconfig.json --noEmit`
  - `npm run test:frontend`

---

## 5. 完整验收与测试方案（Acceptance & Verification Plan）

### 5.1 自动化单测验收矩阵（逐条对应 P1–P6 与核心边界）

| 用例编号  | 验证目标与对应问题               | 所在测试文件                                      | 断言通过标准                                                                                                                                                     |
| --------- | -------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UT-01** | P5 `release` 不劫持他槽目标      | `tests/desktop-browser-multi-slot.test.ts`        | A 槽为当前 `agentTarget` 时，人工接管并归还 B 槽后，`agentTarget` 仍保持为 A 槽；关闭 B 槽自动从 `publishedLayout.slots` 清理                                    |
| **UT-02** | P6 读写源白名单分级拦截          | `tests/cloud-session-launcher.test.ts`            | 非 `https://gemini.google.com` 的 `entryUrl` 直接拒绝；登录重定向至 `accounts.google.com` 可识别 `needs_human_auth`，写工具拒绝跨源                              |
| **UT-03** | 任务模式防反选与 AXTree 状态标签 | `tests/desktop-browser-find.test.ts` & `launcher` | `find` 快照输出 `[checked]`/`[selected]`/`[pressed]`；「任务」控件已选中时 `launchCloudSession` 不二次点击                                                       |
| **UT-04** | P4 `rootRef` 防重复注入守卫      | `tests/cloud-session-launcher.test.ts`            | 输入框已含目标 Prompt 前 160 字指纹时跳过 `browser_type`；空框传 `clear: false`；含异文旧草稿传 `clear: true`；并发双发互斥                                      |
| **UT-05** | FR-1 调度器自动启停与优雅停机    | `tests/branch-orchestration-scheduler.test.ts`    | 出现活跃任务自动启动 tick，全部终态或 `tabDetached` 后自动清除 timer；调用 `stop()` 后无悬空定时器或未中止请求                                                   |
| **UT-06** | Q1 分层退避与高负载跳过 `fetch`  | `tests/branch-orchestration-scheduler.test.ts`    | 连续 4 轮无变化退避至 `30s`，交还/追问重置回 `15s`；`verifyTask` 进行期间同项目退避 `30s` 且不触发后台 `git fetch`                                               |
| **UT-07** | `prefilled` 防 10s 稳态误判      | `tests/branch-orchestration-scheduler.test.ts`    | `prefilled` 任务连续静默 >15s 仍保持 `prefilled`（不误转 `ready_for_verify`）；出现停止按钮或会话 URL 后自动转 `running`                                         |
| **UT-08** | Q3 冷启动保护与分场景 `stalled`  | `tests/branch-orchestration-scheduler.test.ts`    | 重启后历史旧 `updatedAt` 不触发 `stalled`；有停止按钮静默满 `9m` / 无按钮不可编辑满 `3m` 触发一次 `stalled`，恢复变化即清除                                      |
| **UT-09** | NFR-2 人工接管暂停与失联自愈     | `tests/branch-orchestration-scheduler.test.ts`    | `浏览器由用户控制` 标 `pausedByHuman: true`、零 `lastError`、暂停 `stalled`；标签关闭标 `tabDetached` 停试，重绑新 `tabId` 自愈                                  |
| **UT-10** | FR-2 4 类有效事件指纹去重        | `tests/branch-orchestration-scheduler.test.ts`    | `running` 过程态零 `ActionableEvent`；`needs_approval`、`needs_human_auth`、`ready_for_verify`、`failed`/`stalled` 同指纹只发 1 次                               |
| **UT-11** | FR-3 & Q4 主会话工具契约与权限   | `tests/branch-orchestration-mcp-tools.test.ts`    | 无波次普通会话不挂载；`branch_wave_status(refresh: true)` 冷却生效；`plan` 模式不暴露 `act`；`act` 拒绝 `approve_low_risk`/`merge`，`verify` 触发 `host.approve` |

### 5.2 全量静态与架构门禁（合入父分支前必过）

在波次 Dry-Run 预合并或合入前依次执行并要求 0 错误、0 新增豁免：

```bash
# 1. 代码与文档格式检查
npm run format:check
npx prettier --check docs/parallel-branch-workbench-design.md docs/decisions/2026-12-23-branch-wave-scheduler-and-control-bar.md

# 2. 全量静态门禁（架构分层、循环依赖、Query 边界、零新增 ! / as unknown as、双语词条、UI 规范、TS 全工程编译、Desktop 与 MCP 工具校验）
npm run check

# 3. 文件维护头检查（核对所有职责/关键实现变更文件的 @file / @implementation / @updated）
npm run check:headers -- --base 19ad3c96

# 4. 前后端全量单测与前端生产构建
npm test
npm run build
```

### 5.3 真实 Electron 桌面窗口端到端验收手册（隔离项目与独立 `userData`）

按 `AGENTS.md` 隔离验收规范，使用独立测试仓库与临时 `ATELIER_DATA_DIR` / `--user-data-dir` 启动真实 Electron 窗口（`npm run desktop`）完成以下 6 步真机走查：

1. **多宫格混合挂载与向后兼容（验证 FR-4、NFR-3、NFR-4）**
   - 创建含 3 个 `cloud-web`（`gemini-web`）分支任务的波次并批量启动，再额外新建 1 个普通网页标签（如项目文档页），切换至 `2×2` 布局。
   - **预期**：3 个任务格顶栏左侧清晰显示各自 `branchName` 与状态徽章，右侧显示「刷新进度」「打开任务卡」「人工接管」与 `×` 关闭；第 4 格普通标签显示网页标题、「人工接管」与 `×` 关闭；缩放右侧面板至窄宽、切换亮/暗双主题及中/英文界面，顶栏 `28px` 单行截断不换行，tooltip 与 `aria-label` 双语准确。
2. **防重复注入与任务模式防反选（验证 P4、Batch 0）**
   - 在已处于「任务」模式或已预填 Prompt 的标签上触发重试派发 / 追问发送。
   - **预期**：「任务」模式不会被二次点击取消；输入框不会拼接双份 Prompt。
3. **后台自动跟踪与主会话零阻塞查询（验证 P1、P2、FR-1、FR-3、NFR-1）**
   - 让云端 Gemini Web 运行长思考任务，期间保持主对话聊天框正常问答，并让主会话调用一次 `branch_wave_status`。
   - **预期**：后台每 `15s`（稳定后 `30s`）自动刷新多宫格徽章与 SQLite 状态，主对话聊天流**零过程态插入**；`branch_wave_status` 毫秒级返回极简 JSON（单任务 ~40 tokens），无 25s `browser_wait_for` 卡顿。
4. **单槽位人工接管/交还并发隔离（验证 P5、NFR-2）**
   - 对格 B 点击「人工接管」并在页面内手动输入，同时观察格 A/C 后台自动巡检或主会话在格 A 的操作，随后点击格 B「交还」。
   - **预期**：格 B 接管期间显示暂停态且零报错、不累加 `stalled`，格 A/C 巡检不受阻塞；格 B 交还后不会劫持格 A 的 `agentTarget`，且格 B 自动恢复 `15s` 巡检。
5. **无弹窗告警出口、精准定位与遮挡全隐藏（验证 FR-2、Batch 2、NFR-4）**
   - 关闭 `BranchWaveDialog`，等待任一云端任务进入 `needs_approval` 或 `ready_for_verify`。
   - **预期**：顶部工具栏分支图标亮起未处理有效事件计数点，对应宫格状态徽章同步高亮，且同一事件不重复刷屏；点击该格顶栏「打开任务卡」按钮时，全部 4 个原生 `WebContentsView` 自动隐藏（零图层穿透），弹窗直接打开并滚动定位到该任务卡；关闭弹窗后 `2×2` 原生视图原位恢复。
6. **单格 `×` 关闭与重绑自愈（验证 Batch 1/2 自愈闭环）**
   - 点击格 C 顶栏的 `×` 关闭按钮。
   - **预期**：格 C 标签页关闭、剩余标签布局无半宽残留；对应分支任务卡**不会**被隐式标为 `closed`，而是标记标签已分离并停止后台无效轮询；随后在波次弹窗重新打开该任务的 `sessionUrl` 回绑新标签后，多宫格与后台调度自动恢复跟踪。

### 5.4 回退条件与应急开关演练

- **调度器降级开关**：验证设置 `ATELIER_BRANCH_WAVE_SCHEDULER=0`（或服务配置项 `autoSchedule: false`）重启后，后台定时器完全静默，手动点击单格「刷新进度」、波次面板「轮询进度」及 `branch_wave_status(refresh: true)` 仍 100% 正常工作。
- **防重注入安全回退**：当目标站点无障碍树改版导致 `rootRef` 读取异常时，自动 catch 并按默认清框策略正常输入，不阻塞任务启动。
- **多宫格回退**：当项目无波次或 `active-summary` 返回空时，`2×2` 顶栏平滑回退为纯浏览器标题栏 + 人工接管 + `×` 关闭。
