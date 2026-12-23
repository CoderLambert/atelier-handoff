# Atelier 并行分支编排工作台（Parallel Branch Orchestration Workbench）设计文档

> **状态**：设计草案（底层云端会话发射链路已于 `feat/parallel-cloud-session-launcher` 分支实测验证通过）
> **最后更新**：2026-12-22
> **适用范围**：Atelier Desktop（Electron）+ Runtime Server + 宿主工作台 UI

---

## 1. 产品定位与边界（JTBD & Anti-Theater Gate）

### 1.1 一句话 JTBD
当开发者在一个父分支（如 `test/m1` 或 `feat/epic-x`）下依据 Agent 设计文档拆出 2~6 个并行子任务时，**在一个统一工作台内完成「任务拆分支 → 派发到本地 Agent 或云端 Web 会话（如 Gemini Web）→ 审批与多轮协同 → 单分支隔离拉取验证 → 多分支预合并回父分支统一验收」的完整闭环**，消除手工建分支、反复复制 Prompt、切窗口盯进度与合并冲突踩坑的日常摩擦。

### 1.2 Week-2 存活测试与核心原则
- **原生优先、安静表面**：直接作为 Atelier 宿主工作台的编排视图（与现有 `git worktree`、内置浏览器、终端共用状态），不新增常驻噪音侧边栏；各分支正常执行时仅展示轻量状态点，只在 **冲突预警、等待审批、测试失败、合并阻塞** 时主动高亮提醒。
- **Plan-First + Optimistic Apply + Checkpoint Rollback**：拆分阶段先对齐分支边界（`ownedPaths`）再派发；执行阶段允许子分支在独立 worktree 或云端远端分支上直接修改与验证；合并回父分支前自动记录 `checkpointCommit`，一键可回滚。
- **人机边界清晰**：不追求危险的“全自动盲目批准”，对不可逆或高风险动作强制 **审批冒泡（Human-in-the-Loop）**；对登录过期 / 验证码不尝试绕过，直接转人工接管。

### 1.3 明确的非目标（Out of Scope）
- 不替代 GitHub / GitLab 的团队 PR Review 流程（本工作台聚焦单人/小团队本地高并发开发编排与预验收）。
- 不做跨仓库分布式事务合并（单次波次绑定单一 Git 仓库与单一父分支）。
- 不做针对特定网站混淆 DOM class 的硬编码爬虫；云端交互统一基于无障碍语义快照（Accessibility Tree）+ CDP，并内置剪贴板降级兜底。

---

## 2. 总体架构与已验证底座

### 2.1 分层架构图

```mermaid
flowchart TB
  subgraph UI["Frontend Workbench (Operate Mode)"]
    WaveBoard["Parallel Branch Wave Board\n(分支卡片 / 冲突雷达 / 审批队列 / 预合并面板)"]
    BrowserPanel["Desktop Browser Panel\n(多标签 WebContentsView / 默认主页设置)"]
    PreviewDrawer["Preview & Diff Drawer\n(单分支启停 / 合并冲突矩阵)"]
  end

  subgraph Server["Runtime Server"]
    Orchestrator["BranchOrchestrationService\n(Wave / TaskCard / ownedPaths 冲突检测)"]
    LocalExec["Local Worktree Executor\n(server/modules/git worktree + 本地 Agent Session)"]
    CloudLauncher["CloudSessionLauncher & Providers\n(server/modules/cloud-sessions/)"]
    CloudWatcher["CloudSessionWatcher\n(多轮判停 / 审批冒泡 / Git Fetch 终态检测)"]
    MergeCoord["MergeCoordinator & PreviewRunner\n(临时 Worktree Dry-Run 预合并 / Checkpoint 回滚)"]
  end

  subgraph Desktop["Electron Desktop Host"]
    BrowserCtrl["desktop/browser/controller.mts\n(persist:atelier-browser-* / 多标签 tabId 寻址)"]
    CdpDriver["cdp-driver.mts & cdp-snapshot.mts\n(AXTree 语义查询 / Input.insertText / Click)"]
  end

  WaveBoard --> Orchestrator
  Orchestrator --> LocalExec
  Orchestrator --> CloudLauncher
  CloudLauncher --> CloudWatcher
  Orchestrator --> MergeCoord
  CloudLauncher --> BrowserCtrl
  CloudWatcher --> BrowserCtrl
  BrowserCtrl --> CdpDriver
  BrowserPanel --> BrowserCtrl
```

### 2.2 已在 `feat/parallel-cloud-session-launcher` 实测验证的底层基线
通过真实 Electron + Gemini Web 联调，以下 5 项高风险技术假设已全部验证落地并沉淀关键工程约束：

1. **多标签隔离与持久登录态**：`shared/desktop/browser.ts` 与 `desktop/browser/controller.mts` 新增 `browser_open_tab` 与可选 `tabId` 寻址，每条子分支独占一个 `WebContentsView` 标签页，共享项目级 `persist:atelier-browser-*` 登录分区，无需重复登录 Google。
2. **长 Prompt 注入**：`browser_type.text` 上限提升至 `32,000` 字符，底层通过 CDP `Input.insertText` 注入，完整触发 SPA 前端状态同步并点亮发送按钮。
3. **自动切换「任务」模式**：在注入前通过无障碍树自动匹配并点击 `对话 | 任务` 中的 `任务` 控件，避免默认落在普通对话模式。
4. **自动发送与会话 URL 回绑**：补齐中文 `提交`/`发送`/`提问` 匹配、跳过 `[disabled]` 按钮、注入后 250ms 稳定等待及 Enter 重聚焦兜底，发送后自动捕获 `/app/<chat_id>` 并回绑到分支卡片。
5. **桌面端硬约束（已实测踩坑修复）**：
   - **弹窗遮挡导致 `WebContentsView` 卸载**：Electron 弹窗打开时会卸载原生网页视图，导致 CDP 鼠标点击和 Enter 失效；因此**所有触发 CDP 点击/发送的动作必须在无遮挡、视图已挂载状态下执行**（弹窗触发前先关闭并等待 250ms 挂载，进度改在非阻塞状态条展示）。
   - **控制权切换**：自动操作期间必须处于 Agent 模式（触发前自动 `release`），人工操作时再 `take`。
   - **首次注入清框**：向新建或复用标签注入 Prompt 时默认 `clear: true`，避免残留草稿造成消息重复。

---

## 3. 核心领域模型（Data Contract）

所有领域对象使用 Zod 在 `shared/branch-orchestration/` 定义，并持久化于工作台本地 SQLite（确保重启 Atelier 后仍可一键恢复各分支对应的本地 worktree 与云端 `sessionUrl`）。

```ts
export type ExecutorKind = 'local-worktree' | 'cloud-web';

export type BranchTaskStatus =
  | 'draft'              // 刚从设计文档拆出，尚未启动
  | 'conflict_blocked'   // ownedPaths 与同波次其他分支重叠，待调整
  | 'launching'          // 正在创建 worktree 或打开云端标签并注入 Prompt
  | 'running'            // 本地 Agent 或云端会话执行中
  | 'needs_human_auth'   // 云端跳转到登录/验证页，等待人工接管
  | 'needs_approval'     // 云端或本地弹出审批/确认请求，等待决策
  | 'fallback_clipboard' // 云端前端改版未找到输入框，已降级保留 Prompt
  | 'ready_for_verify'   // 已产生新 commit，等待单分支验证
  | 'verified'           // 单分支验收通过
  | 'merged'             // 已合并回父分支
  | 'failed';

export interface OrchestrationWave {
  id: string;
  projectId: string;
  title: string;
  parentBranch: string;          // 例如 test/m1
  checkpointCommit: string;      // 合并前自动记录的父分支 HEAD，用于一键回滚
  designDocPath?: string;        // 来源设计文档 / ADR 路径
  status: 'planning' | 'active' | 'verifying' | 'merged' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface BranchTaskCard {
  id: string;
  waveId: string;
  title: string;
  branchName: string;            // 例如 feat/ide-media-preview
  executor: ExecutorKind;
  status: BranchTaskStatus;
  ownedPaths: string[];          // 声明独占的目录/文件 glob，用于冲突雷达
  verificationCommands: string[];// 例如 ["npm test -- tests/media.test.ts"]
  promptText: string;            // 结构化任务 Prompt
  dependsOnTaskIds: string[];    // 串行依赖（可选）

  // 本地 Worktree 绑定（executor === 'local-worktree'）
  localBinding?: {
    worktreePath: string;
    sessionId?: string;
  };

  // 云端 Web 会话绑定（executor === 'cloud-web'）
  cloudBinding?: {
    providerId: string;          // 例如 'gemini-web'
    entryUrl: string;
    sessionKind: 'task' | 'chat';
    launchMode: 'prefill' | 'auto-send';
    tabId?: string;
    sessionUrl?: string;         // 回绑后的 https://gemini.google.com/app/<id>
    turnCount: number;
    maxTurns: number;            // 默认 3，防止死循环
    lastAssistantDigest?: string;
  };

  // 审批冒泡上下文（status === 'needs_approval' 时存在）
  pendingApproval?: CloudApprovalRequest;

  // 远端/本地同步状态
  gitState?: {
    latestCommit?: string;
    aheadOfParent: number;
    behindParent: number;
    lastFetchedAt?: string;
  };
}

export interface CloudApprovalRequest {
  id: string;
  detectedAt: string;
  summary: string;               // 从页面快照提取的待审批操作摘要
  riskLevel: 'low' | 'high' | 'unknown';
  actions: Array<{
    label: string;               // 例如 "允许" / "拒绝" / "继续"
    ref: string;                 // 当前快照按钮 ref
    kind: 'approve' | 'reject' | 'other';
  }>;
}
```

---

## 4. 任务切分与冲突雷达

### 4.1 从设计文档拆分子任务
1. 用户指定当前父分支与设计文档（或直接从当前会话的 Plan / ADR 导入）。
2. 调用本地规划 Agent 解析文档，生成一组结构化 `BranchTaskCard` 草案，每张卡片强制包含：
   - 分支名（遵循 `feat/<slug>` / `fix/<slug>`）；
   - `ownedPaths`（精确到子模块目录或具体文件 glob）；
   - 推荐执行器（纯逻辑/本地调试密集 → 推荐 `local-worktree`；独立探索/长上下文功能实现 → 可选 `cloud-web`）；
   - 结构化 Prompt（复用项目规范：严禁越界修改非 `ownedPaths`、必须补单测并推送到指定子分支）；
   - 验收命令列表。
3. 用户可在波次看板上自由拖动/切换每张卡片的执行器（本地 ↔ 云端）与编辑 Prompt。

### 4.2 `ownedPaths` 冲突雷达（启动前防冲突）
- 在点击「一键启动波次」前，对同波次所有未设置 `dependsOnTaskIds` 的并行卡片执行 glob 交集计算：
  - 若 `Task A` 与 `Task B` 的 `ownedPaths` 存在重叠（例如共同触及 `shared/desktop/browser.ts`），卡片立即标记为 `conflict_blocked` 并展示重叠路径清单。
  - 提供两个一键解决动作：**收窄某方路径** 或 **将两者设为串行依赖**（A 合并后再自动启动 B）。
- 运行时补充守卫：当某子分支远端 push 了新 commit，拉取 diff 检查实际改动文件是否越出 `ownedPaths`，越界则在卡片上标黄提示，避免合并时意外覆盖其他分支。

---

## 5. 双通道执行引擎与多轮协同

### 5.1 本地执行通道（`local-worktree`）
- 复用现有 `server/modules/git/` worktree 管理器，从 `parentBranch` 检出独立目录 `.worktrees/<waveId>/<branch-slug>`。
- 为该 worktree 创建独立的 Atelier 本地 Agent 会话并自动灌入 `promptText`。
- 完成后分支留在本地或按配置 push 到 `origin`，直接进入 `ready_for_verify`。

### 5.2 云端 Web 执行通道（`cloud-web`，首发 `gemini-web`）
复用 `server/modules/cloud-sessions/` 的 Provider Adapter 架构，支持扩展其他 Web Coding Agent（如 ChatGPT / Claude Web / 内部云端开发台）。

#### 启动流水线（批量错峰）
- 串行错峰队列（默认 `staggerMs = 2000ms`），单任务失败或遇登录墙隔离处理，不中断同波次其他分支。
- 单任务状态流转：
  `open_tab` → `auth_wall 检查` → `切换任务模式(任务)` → `clear & Input.insertText` → `prefill 停住 / auto-send 点击提交` → `轮询捕获 sessionUrl`。

#### 多轮自动交互状态机（`CloudSessionWatcher`）
对于已发送并绑定 `tabId` 的云端会话，后台以低频轮询（默认 4~6 秒，仅对 `running` 态活跃标签采样）驱动多轮闭环：

```mermaid
stateDiagram-v2
  [*] --> Running: 已发送 Prompt
  Running --> NeedsAuth: 检测到登录/验证跳转
  Running --> NeedsApproval: 检测到审批/确认按钮组
  Running --> TurnSettled: 停止按钮消失 + 输入框可编辑 + 文本连续2次稳定
  NeedsAuth --> Running: 人工登录完成并点击继续
  NeedsApproval --> Running: 用户批准/拒绝（远程点击或切标签接管）
  TurnSettled --> Verifying: 检测到远端分支新 commit (git fetch)
  TurnSettled --> Running: Supervisor 生成追问/报错回灌 (turnCount < maxTurns)
  TurnSettled --> ReadyForHuman: 达到 maxTurns 或需要人工决策
  Verifying --> Verified: 本地验收命令全部通过
  Verifying --> Running: 验收失败且 turnCount < maxTurns (自动回灌失败日志)
```

- **三信号判停**：
  1. 页面快照中不再出现「停止生成 / Stop」按钮；
  2. 底部输入框（如「接着提问」）恢复 `[editable]`；
  3. 最新一条助手回复文本在连续两次采样（间隔 2.5s）中完全一致。
- **自动回灌闭环**：
  - 当检测到远端分支有新 commit，自动在本地临时 worktree `git fetch` 并运行卡片的 `verificationCommands`；
  - 若测试/类型检查失败且 `turnCount < maxTurns`（默认上限 3 轮），将精简后的错误摘要（限 4,000 字符内）自动注入同一 `tabId` 发送给云端修复；
  - 达到 `maxTurns` 后强制停止自动推进，转为人工介入，杜绝无限循环烧额度。

#### 审批冒泡与分级策略（解决任务中途需要审批）
当 `CloudSessionWatcher` 在页面快照中识别到确认/审批控件（如 `允许` / `批准` / `确认` / `拒绝` / `继续` / `Approve` / `Confirm` / `Allow`）时，按动作风险分级处理：

| 风险级别 | 典型场景 | 默认策略 | 用户可选项 |
| --- | --- | --- | --- |
| **Low（可逆/只读）** | 继续执行计划、读取仓库文件、运行只读检索 | 冒泡提醒（默认保守） | 可按波次开启「低风险自动继续」 |
| **High（外部/写/破坏性）** | 执行命令、修改权限、推分支、`git push --force`、删文件、外发请求 | **强制同步确认门（Confirm Gate）** | 不可跳过 |
| **Unknown（未识别意图）** | 网页改版出现未知确认弹窗或选择题 | **强制冒泡人工处理** | 不可跳过 |

**两种无缝审批方式**：
1. **卡片内远程审批**：Watcher 将待审批上下文摘要与按钮列表推送到分支卡片，用户直接在工作台卡片点 **「批准」/「拒绝」**，后端对对应 `tabId` 的目标 `ref` 派发 `browser_click`（确保视图挂载可见）。
2. **一键切标签人工接管**：点 **「切到页面处理」**，前端自动 `select-tab(tabId)` + `take` 切入人工接管，用户看完完整上下文手动点完后，点「交还」恢复 Watcher 监听。

---

## 6. 单分支验证与多分支统一合并验收

### 6.1 单分支隔离拉取与托管预览（`PreviewRunner`）
- 任一子分支进入 `ready_for_verify` 后，用户点击卡片上的 **「单分支拉取验收」**：
  1. 后端在独立预览 worktree 中 `git fetch origin <branch> && git checkout -B preview/<branch> FETCH_HEAD`（不污染当前主工作区）；
  2. 自动跑卡片绑定的 `verificationCommands` 并展示结果；
  3. 若需启动本地服务（如 `npm run dev` / `npm run desktop`），由 `PreviewRunner` 分配空闲端口启动并挂载日志流，支持一键停止与清理。

### 6.2 多分支 Dry-Run 预合并与 Checkpoint 回滚（`MergeCoordinator`）
复用并产品化现有 `scripts/sync-branches.mts` 的临时 worktree 隔离策略：
1. **Dry-Run 预合并**：勾选所有 `verified` 的子分支，点击 **「预合并检测」**。后端在临时 worktree 中基于最新 `parentBranch` 依次试合并各子分支，生成 **合并矩阵**（无冲突绿灯 / 冲突文件清单与涉及的双方分支），**零污染真实父分支**。
2. **统一集成测试**：在预合并后的临时 worktree 中一键运行全局检查与测试（`npm run check` / `npm test`），确保多分支合在一起没有语义回归。
3. **Checkpoint 保护提交与一键回滚**：
   - 点击 **「合并到父分支」** 前，记录父分支当前 `HEAD` 到 `wave.checkpointCommit`；
   - 执行合并并支持推送到 `origin/<parentBranch>`；
   - 合并后若发现问题，波次顶部提供 **「回滚到合并前 Checkpoint」**（带二次确认与 diff 预览），快速恢复父分支现场。

---

## 7. UI 架构与交互规范（对齐 `DESIGN.md`）

### 7.1 Surface Mode、多窗口并行监控墙与分支停止/关闭
- **Surface Mode**：**Operate**（高信息密度、清晰对齐、克制装饰、健康态安静）。
- **顶部波次控制条**（单行 `white-space: nowrap`）：
  - 展示父分支标识、波次进度统计（`tabular-nums`，如 `1/4 已完成 · 1 项待审批`）、**活跃浏览器视图配额指示**（如 `活跃浏览器视图 3/8`，接近上限时转琥珀色预警）。
  - **布局模式分段切换**：`看板` / `2 分屏监控` / `2×2 监控墙`（`role="radiogroup"`），支持同屏并行挂载多个云端 `WebContentsView` 实时监控进度。
  - **主操作按钮**：`预合并检测`、`一键清理已合并`（批量停止并关闭所有 `merged` 分支的会话与临时资源，附 5 秒撤销 Toast）、以及按阶段切换的主 CTA。
  - **独立监控窗口回收条**：当有云端会话被弹出为独立 Electron 窗口时，顶部自动出现轻量条，列出对应分支名并提供一键「收回主屏」与「关闭会话」。
- **主区域（看板 / 监控墙自适应）**：
  - 左侧/主区为 `BranchTaskCard` 队列：展示标题、分支名、执行器徽标、轮次/commit 计数、`ownedPaths`、审批冒泡内联区（仅 `needs_approval` 时展开），以及 **「停止并关闭」/「重新打开」** 与「切到监控格」动作。
  - 右侧 **多窗口并行监控墙**（分屏/2×2 模式下展开）：每个浏览器监控格均具备完整状态头（状态徽标、分支名、会话模式、`人工接管 / 交还 Agent` 独立切换、`放大聚焦 / 还原`、`弹出独立窗口`、`关闭`），保持对应 `WebContentsView` 持续挂载可见以保障 CDP 点击与按键生效。
- **单分支「停止并关闭」与资源回收生命周期**：
  - 点击任意运行中/已验收/已合并分支的 **「停止并关闭」**，弹出确认框（默认勾选安全项）：
    1. 停止 Watcher / 本地 Agent 并关闭关联的云端浏览器标签或独立监控窗口（立即释放 `tabId` 配额）；
    2. 清理临时预览进程或本地 Git Worktree（保留远端分支历史记录）；
    3. 将卡片状态置为 `closed`（**仍保留 `sessionUrl`**，随时可点「重新打开」恢复回溯）。
  - 每次关闭与「一键清理已合并」操作均弹出 **5 秒撤销 Toast**，防止误关正在进行的会话。

### 7.2 组件原语与可访问性约束
- 100% 复用宿主 `@components/ui/*`（`Button`、`Input`、`Textarea`、`Dialog`）与分段胶囊控件（`role="radiogroup"` + 方向键导航），**零原生 `<select>` / `<input type="radio">`**。
- 严格遵循语义 CSS 变量（`--ui-background`、`--ui-card`、`--ui-foreground`、`--ui-border`），确保亮/暗双主题对比度 $\ge 4.5:1$。
- **三段式错误展示**：所有失败卡片均展示「发生了什么 + 根因 + 一键动作（重试 / 切标签接管 / 复制 Prompt 降级）」，绝不丢失用户已编辑的 Prompt。

---

## 8. 分阶段 MVP 实施路线图

| 阶段 | 目标与核心交付 | 验收标准 |
| --- | --- | --- |
| **M1（已完成）** | 桌面浏览器多标签协议（`browser_open_tab` / `tabId` / 32K Prompt）、默认主页设置、`geminiWebProvider`、任务模式自动切换、自动发送与会话 URL 回绑 | 已在 `feat/parallel-cloud-session-launcher` 通过 13 项单测与真实 Gemini Web 端到端实测 |
| **M2（编排核心 + 看板）** | `shared/branch-orchestration/` 模型 + SQLite 持久化；`BranchOrchestrationService`；设计文档拆任务与 `ownedPaths` 冲突雷达；波次看板 UI 与本地 Worktree / 云端统一一键派发 | 支持从文档拆出 3 条分支，2 条本地 + 1 条 Gemini Web 一键启动，重启后绑定关系不丢失 |
| **M3（多轮 Watcher + 审批冒泡）** | `CloudSessionWatcher` 三信号判停；审批控件识别与卡片内远程批准/切标签接管；远端 commit 自动检测 + 失败日志自动回灌（带 `maxTurns` 上限） | 云端触发审批时卡片秒级冒泡提醒；单测失败可自动回灌云端修复并在绿灯后停机 |
| **M4（预览与安全合并）** | 单分支隔离 `PreviewRunner`（自动端口 + 日志流）；产品化 `MergeCoordinator`（Dry-Run 预合并矩阵 + 集成测试 + Checkpoint 回滚） | 3 条并发分支在临时 worktree 完成冲突检测与集成验收后一键合并回父分支，支持一键回滚 |

---

## 9. 风险与应对清单

| 风险 | 影响 | 应对机制 |
| --- | --- | --- |
| Gemini Web 前端改版导致按钮或输入框定位失效 | 自动发送或切模式失败 | 全程无障碍语义定位 + 多语言候选词 + 定位失败自动降级 `fallback_clipboard`，永不阻断人工继续 |
| Electron 弹窗遮挡卸载 `WebContentsView` | CDP 点击与按键静默失效 | 所有触发浏览器自动化的 UI 入口先收起弹窗并等待视图挂载，状态改由非阻塞状态条展示 |
| 短时间并发拉起多个云端会话触发风控 | 出现人机验证或限流 | 强制串行错峰队列（默认 2s 间隔），触发验证立即切 `needs_human_auth` 转人工 |
| 云端会话跑偏修改非约定文件 | 合并时大面积冲突 | 启动前 `ownedPaths` 冲突雷达 + 拉取后越界文件 diff 告警 + 临时 worktree Dry-Run 预合并 |
| 多轮自动交互死循环 | 浪费额度与时间 | 强制 `maxTurns` 上限 + 单轮超时 + 连续两次无新 commit 自动暂停转人工 |

---

## 10. 浏览器控制能力边界、人工插话与性能/Token 评估

### 10.1 能力边界
- **擅长且稳定的操作**：多标签隔离建页与持久登录态复用、语义定位输入框/按钮（Accessibility Tree）、长文本注入（`Input.insertText`，支持 32K 字符）、点击/按键/滚动、读取回复文本与状态变化、捕获并回绑 `sessionUrl`、多窗口并排/弹出监控。
- **明确受限或需要人工接管**：
  - 登录过期、2FA、人机验证码（CAPTCHA）及平台风控：一律标记 `needs_human_auth` 转人工处理，不尝试绕过。
  - 复杂 Canvas / 拖拽拼图 / 非标准无障碍控件：无障碍树无法稳定定位，需人工接管。
  - 弹窗遮挡陷阱：原生 `WebContentsView` 在模态框覆盖被卸载时无法派发 CDP 点击与按键，自动化操作必须在视图可见挂载态执行。
  - 标签/窗口并发上限：默认单项目最多 8 个活跃视图、全局 16 个（受 Electron 内存与平台限流约束），通过「一键清理已合并」控制活跃水位。

### 10.2 人工插入指令与中途接管
支持两种随时介入方式，互不阻塞：
- **方式 A（原地打字/接管）**：点击该监控格的 **「人工接管」**，自动暂停该标签的 Watcher 并切换控制权；你直接在页面里补充描述、改选项、拖文件或点审批，完成后点 **「交还 Agent」** 继续自动监听。
- **方式 B（卡片内插话下发）**：在分支卡片或 Watcher 暂停态直接输入新的补充指令并点发送，后端以固定前缀注入该 `tabId`（不切换你的主工作区），且支持打断当前轮次或排队到本轮稳定后发出。

### 10.3 新目标更新时的 IDE 自动控制
完全支持：当你在 Atelier 中更新了设计文档、提出了新需求或修改了验收标准时：
1. 你只需对 IDE/编排台下达新目标（例如「把 media-preview 改成支持 HEIC 格式并补单测」）；
2. 本地 `BranchOrchestrationService` 生成增量指令，通过已绑定的 `sessionUrl` / `tabId` 路由到对应云端会话；
3. 自动注入并发送新指令，同时重置或顺延该分支的 `maxTurns` 配额，由 `CloudSessionWatcher` 继续跟踪新 commit 与本地验收。

### 10.4 准确性、速度与 Token 消耗评估
| 维度 | 当前机制表现 | 关键影响因素与优化手段 |
| --- | --- | --- |
| **操作准确性** | **中高（标准 Web/聊天页面稳定）** | 采用无障碍角色语义定位（`role="textbox"` / `role="button"`）+ 跳过 `[disabled]` + `Input.insertText`，远比硬编码 CSS 类名稳定；遇页面大改版会安全降级到剪贴板兜底而非误点。 |
| **执行速度** | **秒级（单次注入与发送约 2~6 秒）** | 速度瓶颈主要在 **网页本身加载与 SPA 水合**（1~3 秒）以及主动错峰等待（`staggerMs = 2000ms`），而非本地 CDP 通信（单次 IPC 通常 < 50ms）。 |
| **Token 消耗** | **默认极低（常规轮询近乎 0 Token）** | 关键优势在于 **确定性流程（开标签、切任务模式、定位输入框、填 Prompt、判停、检测 URL/commit）全部由纯本地 TS 代码 + CDP 完成，不消耗大模型 Token**。只有两种情况会消耗 Token：（1）派发任务与多轮追问时云端模型本身的处理；（2）若开启「本地 AI 读长回复后自动决策下一步/改写指令」，才会按摘要长度调用一次本地轻量模型（且只传精简后的回复摘要和报错片段，不传整页 HTML/截图）。 |
