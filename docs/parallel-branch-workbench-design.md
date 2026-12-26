# Atelier 并行分支编排工作台（Parallel Branch Orchestration Workbench）设计文档

> **状态**：M1–M5（独立后台调度、有效事件门控、主会话轻量工具与多宫格任务控制栏）已落地；当前进入 **M6（v2.2 通用实时任务日志流、波次演进时间线与父分支主工作区统一协调）**，详见 ADR [`docs/decisions/2026-12-23-parallel-branch-workbench.md`](./decisions/2026-12-23-parallel-branch-workbench.md)、[`docs/decisions/2026-12-23-branch-wave-scheduler-and-control-bar.md`](./decisions/2026-12-23-branch-wave-scheduler-and-control-bar.md) 与 [`docs/decisions/2026-12-26-live-verification-log-stream-and-wave-coordination.md`](./decisions/2026-12-26-live-verification-log-stream-and-wave-coordination.md)
> **最后更新**：2026-12-26
> **适用范围**：Atelier Desktop（Electron）+ Runtime Server + 宿主工作台 UI

---

## 1. 产品定位与边界（JTBD & Anti-Theater Gate）

### 1.1 一句话 JTBD

当开发者在一个父分支（如 `test/m1` 或 `feat/epic-x`）下依据 Agent 设计文档拆出 2~6 个并行子任务时，**在现有 `atelier.tickets` 与托管 Worktree 体系之上，在一个统一工作台内完成「任务拆分支 → 派发到本地 Agent 或云端 Web 会话（如 Gemini Web）→ 审批冒泡与单标签人工接管 → 单分支隔离拉取验证 → 多分支预合并回父分支统一验收」的完整闭环**，消除手工建分支、反复复制 Prompt、切窗口盯进度与合并冲突踩坑的日常摩擦。

### 1.2 Week-2 存活测试与核心原则

- **复用现有底座、原生优先**：直接构建在现有 `atelier.tickets`（已具备 `baseBranch` / `branch` / `useWorktree` / `worktreeId` / `worktreeCleaned` / `attentionKind` / `sessionRefs`）与 `<ATELIER_DATA_DIR>/worktrees/` 托管工作树之上，定位为 **Wave 编排层 + `cloud-web` 执行器 + Dry-Run 预合并层**，不另起一套重复工单看板。各分支正常执行时仅展示轻量状态点，只在 **冲突预警、等待审批、测试失败、合并阻塞** 时主动高亮提醒。
- **Plan-First + Optimistic Apply + Checkpoint Rollback**：拆分阶段先对齐独占路径边界（`exclusivePaths`）再派发；执行阶段允许子分支在独立托管 worktree 或云端远端分支上直接修改与验证；合并回父分支前自动记录 `checkpointCommit`，一键可回滚（已推送/已合入场景提供 `git revert -m 1` 选项）。
- **人机边界清晰**：不追求危险的“全自动盲目批准”，MVP 阶段对审批请求统一 **冒泡并一键切到对应标签人工接管**；对登录过期 / 验证码不尝试绕过，直接转人工接管。

### 1.3 明确的非目标（Out of Scope）

- 不替代 GitHub / GitLab 的团队 PR Review 流程（本工作台聚焦单人/小团队本地高并发开发编排与预验收）。
- 不做跨仓库分布式事务合并（单次波次绑定单一 Git 仓库与单一父分支）。
- 不做针对特定网站混淆 DOM class 的硬编码爬虫；云端交互统一基于无障碍语义快照（Accessibility Tree）+ CDP，并内置剪贴板降级兜底。
- 不弹出独立 Electron 多窗口（受 `ownsTab` 单窗口归属约束；同窗口内已支持 `1×1` / `2×1` / `2×2` 多槽位 `WebContentsView` 并行实景挂载与父容器裁剪）。
- 不将云端网页的高频过程态轮询推送进主对话 LLM 上下文，也不向主会话自动化工具暴露 `approve_low_risk`、`merge`、`rollback` 等高风险人工确认动作。

---

## 2. 总体架构与已验证底座

### 2.1 分层架构图

```mermaid
flowchart TB
  subgraph UI["Frontend Workbench (Operate Mode)"]
    WaveBoard["Parallel Branch Wave Board\n(复用 atelier.tickets / 冲突雷达 / 审批冒泡 / 预合并面板)"]
    BrowserPanel["Desktop Browser & 1x1/2x1/2x2 Multi-Slot Live Grid\n(多宫格分支任务顶栏 / 未处理事件计数点 / 弹层遮挡自动隐藏)"]
    PreviewDrawer["Preview & Diff Drawer\n(单分支隔离验收 / 合并冲突矩阵)"]
  end

  subgraph Server["Runtime Server"]
    Orchestrator["BranchOrchestrationService & McpTools\n(Wave 编排 / active-summary / branch_wave_status & act)"]
    Scheduler["BranchWaveScheduler (M5 Control Plane)\n(15s->30s 分层退避 / 有效事件指纹门控 / 瞬态 SSE 刷新)"]
    LocalExec["Local Worktree Executor\n(<ATELIER_DATA_DIR>/worktrees/ + 本地 Agent Session)"]
    CloudLauncher["CloudSessionLauncher & Providers\n(读写源分级白名单 + rootRef 前缀指纹防重注入)"]
    CloudWatcher["CloudSessionWatcher (M4/M5)\n(CDP 减负 >=10s 静默判停 / 分场景 stalled / Git Fetch)"]
    MergeCoord["MergeCoordinator & PreviewRunner (M3)\n(托管临时 Worktree Dry-Run 预合并 / Checkpoint & Revert 回滚)"]
  end

  subgraph Desktop["Electron Desktop Host"]
    BrowserCtrl["desktop/browser/controller-core.mts\n(tabId 级控制锁 / release 防劫持 / 多槽位裁剪挂载 / 1280x800 离屏视口)"]
    CdpDriver["cdp-driver.mts & cdp-snapshot.mts\n(AXTree 语义与选中态查询 / Input.insertText / Click)"]
  end

  WaveBoard --> Orchestrator
  Orchestrator --> Scheduler
  Scheduler --> CloudWatcher
  Orchestrator --> LocalExec
  Orchestrator --> CloudLauncher
  CloudLauncher --> CloudWatcher
  Orchestrator --> MergeCoord
  CloudLauncher --> BrowserCtrl
  CloudWatcher --> BrowserCtrl
  BrowserCtrl --> CdpDriver
  BrowserPanel --> BrowserCtrl
  Scheduler -. "ephemeral SSE (0 LLM Token)" .-> BrowserPanel
```

### 2.2 已在 `feat/parallel-cloud-session-launcher` 实测验证的底层基线

通过真实 Electron + Gemini Web 联调，以下 5 项高风险技术假设已验证落地并沉淀关键工程约束：

1. **多标签隔离与持久登录态**：`shared/desktop/browser.ts` 与 `desktop/browser/controller.mts` 新增 `browser_open_tab` 与可选 `tabId` 寻址，每条子分支独占一个 `WebContentsView` 标签页，共享项目级 `persist:atelier-browser-*` 登录分区，无需重复登录 Google。单项目上限 8 标签、全局上限 16 标签。
2. **长 Prompt 注入**：`browser_type.text` 上限提升至 `32,000` 字符，底层通过 CDP `Input.insertText` 注入，完整触发 SPA 前端状态同步并点亮发送按钮。
3. **自动切换「任务」模式**：在注入前通过无障碍树自动匹配并点击 `对话 | 任务` 中的 `任务` 控件，避免默认落在普通对话模式。
4. **自动发送与会话 URL 回绑**：补齐中文 `提交`/`发送`/`提问` 匹配、跳过 `[disabled]` 按钮、注入后 250ms 稳定等待及 Enter 重聚焦兜底，发送后自动捕获 `/app/<chat_id>` 并回绑到分支卡片。
5. **桌面端硬约束与 M2 协议边界**：
   - **基于 `rootRef` 前缀指纹的防重注入与按需清框**：通过 `browser_snapshot({ rootRef })` 检查输入框子树现存文本——若已命中目标 Prompt 前 160 字符指纹则直接跳过 `browser_type`（杜绝重试重复拼接）；若为空框则保持 `clear: false` 直走 `Input.insertText`（规避 `cdp-driver.mts` 中 `clear: true` 派发 `Ctrl/Cmd+A` 等待 `before-input-event` 在非聚焦离屏标签上的阻塞风险）；仅在存在非匹配旧草稿或多轮追问时传 `clear: true`。
   - **控制锁粒度下沉到 `tabId` 且 `release` 防劫持**：`desktop/browser/controller-core.mts` 的 `human` / `transferring` 为 `Set<tabId>`；单槽位 `release` 归还控制权时仅释放 `human` 锁，不劫持其他槽位正在使用的 `agentTarget`；`provider` 严格分离 `navigationOrigins`（允许登录重定向识别 `needs_human_auth`）与 `writeOrigins`（限制写工具仅作用于 `https://gemini.google.com`）。
   - **弹层矩形相交防误卸载（防全屏遮罩穿透）**：`useNativeBrowserSlot` 从全局 `[role="dialog"]` 一刀切卸载改为 `rectsIntersect(slotRect, overlayRect)` 相交检测，并覆盖全屏模态遮罩 `[data-slot="dialog-overlay"]`、`[role="alertdialog"]` 与浮层 `[data-radix-popper-content-wrapper]`——与浏览器槽位相交时仍须 `publish(null)` 隐藏原生视图（防止 Electron 原生图层 Z-order 穿透盖住遮罩/菜单），而左侧不带全屏遮罩的行内确认（Inline Confirm）或局部 Popover 与槽位不相交时实现 100% 零卸载、零闪烁。
   - **后台标签初始非零视口**：`createTab` 时为尚未挂载的后台 `WebContentsView` 预设初始离屏尺寸（`{ x: 0, y: 0, width: 1280, height: 800 }`）并关闭后台节流（`setBackgroundThrottling(false)`），挂载到真实槽位时由 `show()` 覆盖为实际 `bounds`，避免未挂载标签截出空白或 `DOM.getContentQuads` 返回零面积坐标。

---

## 3. 核心领域模型与持久层规范（Data Contract）

所有领域对象使用 Zod 在 `shared/branch-orchestration/` 定义；SQLite 持久化严格遵循 `.claude/rules/database.md` 拆分为 `server/db/schema/`、`server/db/migrations/` 与具名 `server/db/repositories/`（通过 `npm run check:architecture` 门禁）。

```ts
export type ExecutorKind = 'local-worktree' | 'cloud-web';

export type BranchTaskStatus =
  | 'draft' // 刚从设计文档拆出，尚未启动
  | 'conflict_blocked' // exclusivePaths 与同波次其他分支重叠，待调整
  | 'launching' // 正在创建托管 worktree 或打开云端标签并注入 Prompt
  | 'prefilled' // launchMode === 'prefill' 已填框待人工确认发送
  | 'running' // 本地 Agent 或云端会话执行中
  | 'needs_human_auth' // 云端跳转到登录/验证页，等待人工接管
  | 'needs_approval' // 云端或本地弹出审批/确认请求，等待人工处理
  | 'fallback_clipboard' // 云端前端改版未找到输入框，已降级保留 Prompt
  | 'ready_for_verify' // 已产生新 commit，等待单分支验证
  | 'verifying' // 本地隔离 worktree 正在跑单测/检查命令
  | 'verified' // 单分支验收通过
  | 'needs_human_review' // 达到 maxTurns 仍未通过或需人工裁决
  | 'merged' // 已合并回父分支
  | 'closed' // 已停止并关闭（保留 sessionUrl 与历史记录，可重新打开）
  | 'failed';

export interface OrchestrationWave {
  id: string;
  projectId: string;
  title: string;
  parentBranch: string; // 例如 test/m1
  baseCommit: string; // 波次启动瞬间的 parentBranch HEAD SHA，用于越界 diff 与 ahead/behind 计算
  checkpointCommit?: string; // 合并前自动记录的父分支 HEAD，用于一键回滚
  designDocPath?: string; // 来源设计文档 / ADR 路径
  status: 'planning' | 'active' | 'verifying' | 'merged' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface BranchTaskCard {
  id: string;
  waveId: string;
  ticketId?: string; // 关联已有 atelier.tickets.id，复用 worktree/branch 生命周期
  title: string;
  branchName: string; // 预期分支名，例如 feat/ide-media-preview
  baseCommit: string; // 该分支检出基线 SHA（串行依赖合入后可高于 wave.baseCommit）
  executor: ExecutorKind;
  status: BranchTaskStatus;
  exclusivePaths: string[]; // 强拦截的独占目录/文件 glob，用于冲突雷达
  sharedAppendPaths: string[]; // 允许并行追加的白名单路径（如 shared/i18n/*, runtime-routes.ts），预合并统一解决
  verificationCommands: string[]; // 例如 ["npm test -- tests/media.test.ts"]
  promptText: string; // 结构化任务 Prompt
  dependsOnTaskIds: string[]; // 串行依赖（可选）

  // 本地 Worktree 绑定（executor === 'local-worktree'）
  localBinding?: {
    worktreeId: string; // 关联 <ATELIER_DATA_DIR>/worktrees/ 托管 worktree
    worktreePath: string;
    sessionId?: string;
  };

  // 云端 Web 会话绑定（executor === 'cloud-web'）
  cloudBinding?: {
    providerId: string; // 例如 'gemini-web'
    entryUrl: string;
    sessionKind: 'task' | 'chat';
    launchMode: 'prefill' | 'auto-send';
    repoConnected: boolean; // 是否已确认关联 GitHub 仓库；false 降级为人工提取补丁模式
    remoteBranchName?: string; // 云端实际推送的远端分支名（支持提取或手动改绑，如 jules/...）
    tabId?: string;
    sessionUrl?: string; // 回绑后的 https://gemini.google.com/app/<id>
    turnCount: number;
    maxTurns: number; // 默认 3，防止死循环
    lastAssistantDigest?: string;
  };

  // 审批冒泡上下文（status === 'needs_approval' 时存在）
  pendingApproval?: CloudApprovalRequest;

  // 远端/本地同步状态
  gitState?: {
    latestCommit?: string;
    aheadOfParent: number;
    behindParent: number;
    outOfScopeFiles?: string[]; // 基于 git diff <baseCommit>...<branchHead> 检出的越界改动
    lastFetchedAt?: string;
  };
}

export interface CloudApprovalRequest {
  id: string;
  detectedAt: string;
  summary: string; // 从页面快照提取的待审批操作摘要
  riskLevel: 'low' | 'high' | 'unknown';
  // 不持久化瞬态 AXTree ref（导航/刷新/交还控制权后即失效），仅存语义指纹，执行时实时二次核验
  actions: Array<{
    role: string; // 例如 "button"
    name: string; // 例如 "允许" / "拒绝" / "继续"
    contextSummary?: string;
    kind: 'approve' | 'reject' | 'other';
  }>;
}
```

---

## 4. 任务切分与冲突雷达

### 4.1 从设计文档拆分子任务

1. 用户指定当前父分支与设计文档（或直接从当前会话的 Plan / ADR 导入），系统记录当前 `parentBranch` HEAD 为 `wave.baseCommit`。
2. 调用本地规划 Agent 解析文档，生成一组结构化 `BranchTaskCard` 草案（并映射到对应 `atelier.tickets` 记录），每张卡片包含：
   - 分支名（遵循 `feat/<slug>` / `fix/<slug>`）；
   - `exclusivePaths`（精确到子模块目录或具体文件 glob）与可选 `sharedAppendPaths`；
   - 推荐执行器（纯逻辑/本地调试密集 → `local-worktree`；独立探索/长上下文功能实现 → 可选 `cloud-web`）；
   - 结构化 Prompt（复用项目规范：严禁越界修改非约定路径、必须补单测并推送到指定子分支）；
   - 验收命令列表。
3. 用户可在波次看板上自由切换每张卡片的执行器（本地 ↔ 云端）与编辑 Prompt。

### 4.2 `exclusivePaths` 冲突雷达（启动前防冲突）

- 在点击「一键启动波次」前，对同波次所有未设置 `dependsOnTaskIds` 的并行卡片执行 `exclusivePaths` glob 交集计算（`sharedAppendPaths` 白名单路径不触发阻塞，在预合并阶段统一处理）：
  - 若 `Task A` 与 `Task B` 的 `exclusivePaths` 存在重叠，卡片标记为 `conflict_blocked` 并展示重叠路径清单。
  - 提供两个一键解决动作：**收窄某方路径** 或 **将两者设为串行依赖**（A 合入后再更新 B 的 `baseCommit` 并启动 B）。
- 运行时越界守卫：当子分支有新 commit 时，基于 `git diff --name-only <card.baseCommit>...<branchHead>` 检查实际改动是否越出 `exclusivePaths ∪ sharedAppendPaths`，越界则在卡片上标黄提示。

---

## 5. 双通道执行引擎与多轮协同

### 5.1 本地执行通道（`local-worktree`）

- 复用现有 `server/modules/git/worktree/` 与 `defaultManagedWorktreeRoot(dataDirectory)`，将 linked worktree 统一托管在 `<ATELIER_DATA_DIR>/worktrees/`（严禁在项目目录内创建 `.worktrees/`，严格遵守 `GIT_DIRECTORY_OVERLAP` 约束）。
- 为该 worktree 创建关联的 Atelier 本地 Agent 会话并自动灌入 `promptText`。
- 完成后分支留在本地或按配置 push 到 `origin`，进入 `ready_for_verify`。

### 5.2 云端 Web 执行通道（`cloud-web`，首发 `gemini-web`）

复用 `server/modules/cloud-sessions/` 的 Provider Adapter 架构，支持扩展其他 Web Coding Agent。

#### 启动前 Git Preflight 与仓库绑定前提

1. **Git Preflight（强制）**：派发 `cloud-web` 前校验 `parentBranch` 在 `origin/<parentBranch>` 存在且已同步本地最新提交；若未推送，提示用户一键 `git push` 后再启动，避免云端拉不到基线。
2. **仓库连接前提**：`cloud-web` 自动化验收闭环仅适用于已在云端页面关联目标 GitHub 仓库的 Coding Agent 会话；普通纯对话模式（无 Git 直推权限）自动标记 `repoConnected: false` 并降级为「人工提取补丁模式」。
3. **远端分支名改绑**：部分云端平台会自动创建带前缀的分支名（如 `jules/...`），卡片支持从页面提取或手工改绑 `cloudBinding.remoteBranchName`，供后续 `git fetch` 与预合并使用。

#### 启动流水线（批量错峰）

- 串行错峰队列（默认 `staggerMs = 2000ms`），单任务失败或遇登录墙隔离处理，不中断同波次其他分支。
- 单任务状态流转：
  `Git Preflight` → `open_tab (activate: false，初始 1280×800 离屏视口)` → `auth_wall 检查` → `切换任务模式(任务)` → `clear: false & Input.insertText` → `prefill 停住 (status: prefilled) / auto-send 点击提交 (status: running)` → `轮询捕获 sessionUrl`。

#### 多轮自动交互状态机（`CloudSessionWatcher`，M4 落地）

对于已发送并绑定 `tabId` 的云端会话，后台以低频轮询（默认 6~8 秒，仅对 `running` 态活跃标签采样）驱动多轮闭环：

```mermaid
stateDiagram-v2
  [*] --> Running: 已发送 Prompt
  Running --> NeedsAuth: 检测到登录/验证跳转
  Running --> NeedsApproval: 检测到审批/确认控件
  Running --> TurnSettled: 停止按钮消失 + 输入框可编辑 + 文本连续静默 >= 10s
  NeedsAuth --> Running: 人工登录完成并点击继续
  NeedsApproval --> Running: 切到单标签人工处理并交还 Agent
  TurnSettled --> Verifying: 检测到远端分支新 commit (git fetch)
  TurnSettled --> Running: 追问/报错回灌 (clear: true, turnCount < maxTurns)
  TurnSettled --> NeedsHumanReview: 达到 maxTurns 或需人工裁决
  Verifying --> Verified: 本地验收命令全部通过
  Verifying --> Running: 验收失败且 turnCount < maxTurns (自动回灌失败日志)
  Verifying --> NeedsHumanReview: 验收失败且达到 maxTurns
```

- **保守三信号判停**：
  1. 页面快照中不再出现「停止生成 / Stop」按钮；
  2. 底部输入框恢复 `[editable]`；
  3. 最新助手回复文本在连续采样中 **静默稳定 $\ge 10\text{s}$**（避免云端思考/工具调用间隙的短暂停顿误判）。
- **审批冒泡策略**：
  - 识别到审批/确认控件时，提取语义指纹（`role` + `name` + 上下文摘要）并按风险分级（Low / High / Unknown）在分支卡片高亮冒泡；
  - **MVP（M4）统一采用「一键切到单标签人工接管」**：点击后仅 `select-tab(tabId)` + `take(tabId)`（由于控制锁已下沉到 `tabId`，不影响同项目其他后台标签继续采样），用户确认完整上下文并手动点完后点击「交还 Agent」恢复监听；
  - **Post-MVP** 再评估为 Low 风险动作引入「实时 `snapshot(find)` 二次核验后的远程批准」。

---

## 6. 单分支验证与多分支统一合并验收（M3 优先落地）

### 6.1 单分支隔离拉取与托管预览（`PreviewRunner`）

任一子分支进入 `ready_for_verify` 后，用户点击 **「单分支拉取验收」**（状态置为 `verifying`）：

1. 后端在 `<ATELIER_DATA_DIR>/worktrees/` 下检出独立预览 worktree 并 `git fetch origin <remoteBranchName || branchName> && git checkout -B preview/<slug> FETCH_HEAD`（不污染当前主工作区）；
2. **环境隔离护栏**：为预览子进程分配独立端口与隔离的 `ATELIER_DATA_DIR` 临时数据目录（避免与主工作台 SQLite 锁冲突）；检查 `package-lock.json` 与主工作区一致性，若依赖有变化则提示/执行独立 `npm ci` 而非盲目复用主工作区 `node_modules`；
3. 自动运行卡片绑定的 `verificationCommands`，全部通过进入 `verified`，失败则保留日志并可回灌修复或转 `needs_human_review`。

### 6.2 多分支 Dry-Run 预合并与安全回滚（`MergeCoordinator`）

复用并产品化现有 `scripts/sync-branches.mts` 的临时 worktree 隔离策略：

1. **Dry-Run 预合并**：勾选所有 `verified` 子分支，在 `<ATELIER_DATA_DIR>/worktrees/` 临时目录基于最新 `parentBranch` 依次试合并，生成 **合并矩阵**（绿灯 / 冲突文件清单及涉及分支），零污染真实父分支。
2. **统一集成测试**：在预合并临时 worktree 中运行全局检查与测试（`npm run check` / `npm test`），验证多分支合入后无语义回归。
3. **Checkpoint 保护与安全回滚**：
   - 点击 **「合并到父分支」** 前记录 `parentBranch` 当前 `HEAD` 到 `wave.checkpointCommit`；
   - 未推送到远端前提供本地 **Checkpoint 重置回滚**；若已推送到远端或父分支已有后续提交，默认提供非破坏性的 **`git revert -m 1`** 安全回滚选项（附 diff 预览与二次确认）。

---

## 7. UI 架构与交互规范（对齐 `DESIGN.md`）

### 7.1 Surface Mode、渐进式监控墙与分支停止/关闭

- **Surface Mode**：**Operate**（高信息密度、清晰对齐、克制装饰、健康态安静）。
- **顶部波次控制条**（单行 `white-space: nowrap`）：
  - 展示父分支标识、波次进度统计（`tabular-nums`，如 `1/4 已完成 · 1 项待审批`）、**活跃标签配额指示**（如 `活跃标签 3/8`，接近上限时转琥珀色预警）。
  - **布局模式分段切换**：`看板` / `分屏监控` / `2×2 监控墙`（`role="radiogroup"` + `role="radio"`，完整键盘方向键支持）。
  - **主操作按钮**：`预合并检测`、`一键清理已合并` 及按阶段切换的主 CTA。
- **渐进式多分支监控墙（MVP）**：
  - 左侧为 `BranchTaskCard` 队列（复用 `atelier.tickets` 视图结构）：展示标题、分支名、执行器徽标、轮次/commit 计数、`exclusivePaths`、审批冒泡内联区（仅 `needs_approval` 时展开）以及 **「停止并关闭」/「重新打开」** 与「切到聚焦格」动作。
  - 右侧监控墙在 `分屏监控` / `2×2 监控墙` 模式下，**仅 1 个当前聚焦格挂载真实 `WebContentsView`**，其余监控格展示低频 CDP 截图与最新状态摘要；点击任意监控格秒切为当前聚焦挂载格，且每个监控格头部支持 **单标签级 `人工接管 / 交还 Agent`** 独立切换。
- **单分支「停止并关闭」与真实撤销体验**：
  - **已合并（`merged`）分支与「一键清理已合并」**：采用 **5 秒软隐藏 + 延迟释放**（卡片先移入已关闭折叠区并弹出 5 秒撤销 Toast，撤销期内尚未销毁标签与 worktree，点撤销 100% 原样恢复；超时后真正执行资源释放）。
  - **活跃或含未提交改动的分支**：不提供假 Undo Toast，改为 **明确的二次确认弹窗**（说明将停止 Agent/Watcher、关闭标签并清理临时预览资源，保留远端分支与 `sessionUrl` 以便日后重新打开），确认后直接执行并将卡片置为 `closed`。
  - 轻量单步操作（如取消等待、移除草稿卡片）优先使用不带全屏遮罩的 **行内确认（Inline Confirm）**，避免遮挡右侧原生浏览器视图。

### 7.2 组件原语、i18n 与可访问性约束

- 100% 复用宿主 `@components/ui/*`（`Button`、`Input`、`Textarea`、`Dialog`）与分段胶囊控件（`role="radiogroup"` + `role="radio"`，M2 同步修正 M1 联调弹窗的硬编码中文与 `role="group"`），**零原生 `<select>` / `<input type="radio">`**。
- 所有新增用户可见文案双语入典，通过 `npm run check:i18n` 与 `npm run check:ui`。
- 严格遵循语义 CSS 变量（`--ui-background`、`--ui-card`、`--ui-foreground`、`--ui-border`），确保亮/暗双主题对比度 $\ge 4.5:1$。
- **三段式错误展示**：所有失败卡片均展示「发生了什么 + 根因 + 一键动作（重试 / 切标签接管 / 复制 Prompt 降级）」，绝不丢失用户已编辑的 Prompt。

---

## 8. 分阶段 MVP 实施路线图

| 阶段                            | 目标与核心交付                                                                                                                                                                                                                                                                                                                                                                                                              | 验收标准                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **M1（已完成）**                | 桌面浏览器多标签协议（`browser_open_tab` / `tabId` / 32K Prompt）、默认主页设置、`geminiWebProvider`、任务模式自动切换、自动发送与会话 URL 回绑                                                                                                                                                                                                                                                                             | 已在 `feat/parallel-cloud-session-launcher` 通过 13 项单测与真实 Gemini Web 端到端实测                                                  |
| **M2（底座解耦 + 编排核心）**   | 1) `tabId` 级控制锁 + 后台初始 `1280×800` 离屏视口 + 弹层矩形相交防误卸载；2) `shared/branch-orchestration/` + Drizzle SQLite 仓储（关联 `atelier.tickets`）；3) `BranchOrchestrationService`、`exclusivePaths` 冲突雷达、Git Preflight 与本地/云端统一派发；4) i18n 与无障碍修正                                                                                                                                           | 单标签接管不阻塞同项目后台标签采样；左侧无遮罩行内确认零卸载右侧浏览器；支持从设计文档拆出 3 条分支并一键派发，重启后绑定不丢失         |
| **M3（单分支验收 + 安全合并）** | 1) `PreviewRunner`（`<ATELIER_DATA_DIR>/worktrees/` 隔离检出 + 独立 `ATELIER_DATA_DIR` + lockfile 护栏 + 日志流）；2) `MergeCoordinator`（Dry-Run 预合并矩阵 + 集成测试 + Checkpoint / `git revert -m 1` 回滚）                                                                                                                                                                                                             | 3 条并发分支完成单分支隔离验证与 Dry-Run 冲突矩阵后一键合并回父分支，支持安全回滚                                                       |
| **M4（已完成）**                | `CloudSessionWatcher`（$\ge 10\text{s}$ 静默判停 + 远端 commit 检测 + 报错回灌）；审批语义指纹冒泡与单标签接管；渐进式监控墙                                                                                                                                                                                                                                                                                                | 云端审批冒泡并可一键单标签接管；单测失败自动回灌修复并在绿灯或达到 `maxTurns` 后停机                                                    |
| **Post-MVP 首批（已完成）**     | 低风险审批实时二次核验远程放行；设计文档 Git Diff 增量派发；任务关闭/恢复与 5s 撤销清理；`1×1` / `2×1` / `2×2` 多槽位并行实景 `WebContentsView` 网格                                                                                                                                                                                                                                                                        | 已在 `feat/parallel-cloud-session-launcher`（`19ad3c96`）通过单测与桌面实测                                                             |
| **M5（v2.1 · 已完成）**         | 1) Batch 0：`release` 防劫持、读写源白名单、`rootRef` 防重注入与任务模式防反选；2) Batch 1：常驻 `BranchWaveScheduler`（`15s→30s` 退避、分场景 `stalled`、4 类指纹去重 `ActionableEvent`、瞬态 SSE）；3) Batch 1.5：按需挂载 `branch_wave_status` / 受限 `branch_wave_act`；4) Batch 2：多宫格 `28px` 分支任务控制顶栏、单格 `×` 关闭与未处理计数点                                                                         | 过程态 **0 LLM Token**；主会话查进度毫秒级返回；`2×2` 每格直显分支名/状态并支持一键刷新、定位干预与单格关闭（详见 v2.1 ADR 第 4–5 节）  |
| **M6（v2.2 · 当前实施）**       | 1) Phase 1：通用后台 `LogStreamService` + `useLogStream` 游标增量 Store + 宿主共享组件 `LogStreamViewer`（透出 `sdk.ui.components`），单分支验收与 Dry-Run 升级为后台异步执行 + 步骤进度 + 实时滚动终端日志；2) Phase 2：`branch_orchestration_events` 波次时间线、历史验收日志回放与 Markdown 验收摘要导出；3) Phase 3：共性故障归因分流、绑定主工作区的父分支协调会话与一键 `git merge --no-ff <parentBranch>` 子分支同步 | 关闭弹窗不中断后台验收；卡片与抽屉实时滚动步骤进度和 ANSI 日志；历次提交与验收失败可回溯；父分支共性修复一键同步全波次（详见 v2.2 ADR） |

---

## 9. 风险与应对清单

| 风险                                                                  | 影响                                               | 应对机制                                                                                                                                                                      |
| --------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gemini Web 前端改版导致按钮或输入框定位失效                           | 自动发送或切模式失败                               | 全程无障碍语义定位 + 多语言候选词 + 定位失败自动降级 `fallback_clipboard`，永不阻断人工继续                                                                                   |
| 模态弹层全屏遮罩被原生 `WebContentsView` 穿透，或非遮挡控件误卸载视图 | 菜单被挡住或 CDP 点击中断                          | `useNativeBrowserSlot` 采用矩形相交检测（覆盖 `[data-slot="dialog-overlay"]` / `[role="alertdialog"]` / `[data-radix-popper-content-wrapper]`），左侧轻量确认用无遮罩行内确认 |
| 后台未挂载标签视口为 `0×0` 或遭 Chromium 后台节流                     | 截图空白、AXTree 不刷新或 `getContentQuads` 零面积 | `createTab` 预设 `1280×800` 离屏 bounds + `setBackgroundThrottling(false)`                                                                                                    |
| 云端会话未同步父分支或平台自动重命名远端分支                          | 云端拉不到代码或本地 `git fetch` 找不到分支        | 启动前强制 Git Preflight 校验 `origin/<parentBranch>`；支持卡片提取/手动改绑 `remoteBranchName`                                                                               |
| 短时间并发拉起多个云端会话触发风控                                    | 出现人机验证或限流                                 | 强制串行错峰队列（默认 2s 间隔），触发验证立即切 `needs_human_auth` 转人工                                                                                                    |
| 多轮自动交互死循环                                                    | 浪费额度与时间                                     | 强制 `maxTurns` 上限 + $\ge 10\text{s}$ 保守静默判停 + 连续两次无新 commit 自动转 `needs_human_review`                                                                        |

---

## 10. 浏览器控制能力边界、人工插话与性能/Token 评估

### 10.1 能力边界

- **擅长且稳定的操作**：多标签隔离建页与持久登录态复用、语义定位输入框/按钮（Accessibility Tree）、长文本注入（`Input.insertText`，支持 32K 字符）、点击/按键/滚动、读取回复文本与状态变化、捕获并回绑 `sessionUrl`、渐进式单聚焦实景 + 低频截图监控墙。
- **明确受限或需要人工接管**：
  - 登录过期、2FA、人机验证码（CAPTCHA）及平台风控：一律标记 `needs_human_auth` 转人工处理，不尝试绕过。
  - 复杂 Canvas / 拖拽拼图 / 非标准无障碍控件：无障碍树无法稳定定位，需人工接管。
  - 原生图层 Z-order 限制：当全屏遮罩或跨界浮层与浏览器槽位相交时，原生 `WebContentsView` 会主动隐藏以防遮挡 UI，自动化写操作在无遮挡挂载态执行。
  - 标签并发上限：单项目最多 8 个活跃标签、全局 16 个，通过「一键清理已合并」控制水位。

### 10.2 人工插入指令与中途接管

得益于 M2 下沉到 `tabId` 的控制锁，支持两种随时介入方式且不阻塞同项目其他分支：

- **方式 A（原地打字/单标签接管）**：点击该监控格的 **「人工接管」**，仅锁定并暂停该 `tabId` 的自动化操作；你直接在页面里补充描述、改选项、拖文件或点审批，完成后点 **「交还 Agent」** 恢复监听。
- **方式 B（卡片内插话下发）**：在分支卡片直接输入新的补充指令并发送，后端通过同一 `tabId`（`clear: true`）注入并发送，不切换你的主工作区。

### 10.3 新目标更新时的 IDE 控制

- **MVP（M2~M4）**：在编排台对指定分支卡片下达增量指令后，通过已绑定的 `sessionUrl` / `tabId` 路由到对应云端会话自动注入发送，并顺延 `maxTurns` 配额继续跟踪新 commit 与本地验收。
- **Post-MVP**：监听设计文档 Diff 自动识别受影响分支并生成增量指令草案。

### 10.4 准确性、速度与 Token 消耗评估

| 维度           | 当前机制表现                         | 关键影响因素与优化手段                                                                                                                                                                                          |
| -------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **操作准确性** | **中高（标准 Web/聊天页面稳定）**    | 采用无障碍角色语义定位（`role="textbox"` / `role="button"`）+ 跳过 `[disabled]` + `Input.insertText`，远比硬编码 CSS 类名稳定；遇页面大改版会安全降级到剪贴板兜底而非误点。                                     |
| **执行速度**   | **秒级（单次注入与发送约 2~6 秒）**  | 速度瓶颈主要在 **网页本身加载与 SPA 水合**（1~3 秒）以及主动错峰等待（`staggerMs = 2000ms`），而非本地 CDP 通信（单次 IPC 通常 < 50ms）。                                                                       |
| **Token 消耗** | **默认极低（常规轮询近乎 0 Token）** | 确定性流程（开标签、切任务模式、定位输入框、填 Prompt、判停、检测 URL/commit）全部由纯本地 TS 代码 + CDP 完成，不消耗大模型 Token。仅在云端模型处理任务，或用户显式开启本地 AI 摘要改写时才消耗少量摘要 Token。 |
