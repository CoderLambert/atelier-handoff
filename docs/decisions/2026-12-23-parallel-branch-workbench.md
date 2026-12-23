# ADR：并行分支编排工作台架构与 `tabId` 级原生浏览器控制边界

- **日期**：2026-12-23
- **状态**：已采纳（对应 `feat/parallel-cloud-session-launcher` 分支 M2~M4 实施）
- **关联文档**：[`docs/parallel-branch-workbench-design.md`](../parallel-branch-workbench-design.md)

---

## 1. 问题与范围

### 1.1 用户目标

在 Atelier Desktop 中基于单个父分支与设计文档并发推进 2~6 条子分支（混合本地 Worktree Agent 与云端 Web Coding Agent 如 Gemini Web），并在不打断多分支后台轮询/监控的前提下，支持单标签人工接管、单分支隔离验收以及多分支 Dry-Run 预合并与安全回滚。

### 1.2 当前限制与可观察证据

对 `feat/parallel-cloud-session-launcher` 现有代码审计确认 4 处底层架构边界：

1. **浏览器控制锁与可见视图均为项目级/全局单实例**：`desktop/browser/controller.mts` 中 `visible` 为全局单标签，`human` 与 `transferring` 均为 `Set<projectId>`。用户接管单分支标签会 `abort` 同项目其他所有标签的运行中 CDP 操作，并拒绝后台标签的 `runTool` 调用。
2. **原生槽位对 `[role="dialog"]` 一刀切卸载**：`frontend/src/app/browser/use-native-browser-slot.ts` 只要检测到任意宽度 > 0 的 `[role="dialog"]` 即发送 `bounds: null` 卸载 `WebContentsView`，导致左侧轻弹层误中断右侧浏览器自动化；而若完全取消遮挡检测，Electron 原生视图的系统级 Z-order 又会穿透盖住全屏遮罩和下拉菜单。
3. **后台未挂载标签默认视口可能为 `0×0` 且受后台节流**：`createTab` 尚未为离屏 `WebContentsView` 设置初始非零 bounds 或关闭 `backgroundThrottling`，导致未挂载后台标签执行 CDP 截图或 `DOM.getContentQuads` 时出现空白/零面积风险。
4. **Worktree 托管路径与工单模型重叠风险**：`server/modules/git/worktree/managed-root.ts` 强制所有 linked worktree 位于 `<ATELIER_DATA_DIR>/worktrees/`（禁止项目内 `.worktrees/` 以防 `GIT_DIRECTORY_OVERLAP`）；`shared/tickets/types.ts` 已具备 `baseBranch`、`branch`、`worktreeId`、`worktreeCleaned`、`attentionKind` 等字段，若另建独立看板将导致状态双写割裂。

### 1.3 事实、假设与边界

- **已验证事实**：M1 已在真实 Electron + Gemini Web 跑通多标签 `browser_open_tab`、任务模式切换、`clear: false` 首轮注入、自动发送与 `sessionUrl` 回绑。
- **环境约束**：单项目最多 8 个标签、全局最多 16 个标签；`ownsTab` 强校验 `tab.owner === host.getWindow()`。

---

## 2. 查阅来源

### 2.1 仓内源码与规则

- `desktop/browser/controller.mts`（`visible`、`human`、`transferring`、`createTab`、`takeControl`、`runTool`、`downloads` 回调）
- `shared/desktop/browser.ts`（`desktopBrowserCommandSchema`、`desktopBrowserStateSchema`、`desktopBrowserCallSchema`）
- `desktop/preload.cts`（`atelierDesktop.command` 参数透传）
- `frontend/src/app/browser/use-native-browser-slot.ts`（`observeNativeBrowserSlot` 与 `dialogSelector` 监听）
- `desktop/browser/cdp-driver.mts`（`clear: true` 的原生按键派发与 `before-input-event` 确认逻辑）
- `server/modules/cloud-sessions/launcher.ts`（首轮 `clear: false` 注入与错峰调度）
- `server/modules/git/worktree/managed-root.ts`（`defaultManagedWorktreeRoot` 与 `GIT_DIRECTORY_OVERLAP` 硬约束）
- `shared/tickets/types.ts`（现有 `Ticket` 领域模型）
- `.claude/rules/database.md`、`.claude/rules/technical-decisions.md`、`DESIGN.md`

### 2.2 官方文档与成熟模式参考

- **Electron `WebContentsView` & `WebContents` 官方文档**（`electron/electron` v33+ `WebContentsView.setBounds`、`WebContents.setBackgroundThrottling(false)`）：确认原生视图始终位于主渲染进程 DOM 之上（Z-order 独立于 CSS `z-index`），离屏/未挂载视图需显式设置非零 bounds 并关闭后台节流以维持稳定布局与 CDP 采样。
- **Playwright / Chrome DevTools Protocol 实践**（`microsoft/playwright` 页面后台节流处理与无障碍语义定位）：避免持久化瞬态 AXTree 节点 ref，改用语义指纹并在交互当下重新定位校验。

---

## 3. 候选对比

### 3.1 编排层与现有工单/Worktree 的关系

| 候选方案                                                                                           | 优点                                                    | 缺点与风险                                                         | 结论     |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------ | -------- |
| A. 独立并行看板 + 项目内 `.worktrees/`                                                             | 设计文档自包含                                          | 违反 `GIT_DIRECTORY_OVERLAP` 硬约束；与 `atelier.tickets` 双写割裂 | **排除** |
| **B. 复用 `atelier.tickets` + `<ATELIER_DATA_DIR>/worktrees/`，叠加 Wave 编排与 Dry-Run 预合并层** | 零重复造轮子，完全符合仓内 Worktree 与 Drizzle 架构门禁 | 需在 `BranchTaskCard` 中维护 `ticketId` 关联                       | **采纳** |

### 3.2 多标签人工接管与监控墙方案

| 候选方案                                                                                                                                 | 优点                                                                | 缺点与风险                                                                | 结论     |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------- |
| A. 维持 `projectId` 级控制锁 + 同屏挂载 4 个 `WebContentsView` + 弹出独立 Electron 窗口                                                  | 视觉上四格全实时                                                    | 内存开销极高；破坏 `ownsTab` 单窗口归属；单标签接管杀死同项目其余后台标签 | **排除** |
| **B. 控制锁下沉到 `tabId` + 渐进式监控墙（1 活跃聚焦 `WebContentsView` + 其余低频 CDP 截图格，点击秒切挂载）+ 初始 `1280×800` 离屏视口** | 零破坏现有单面板 UI；内存可控；单标签人工接管完全不阻塞后台标签采样 | 非聚焦格为低频快照而非 60fps 视频流（点击任意格即可秒切实时）             | **采纳** |

### 3.3 原生浏览器槽位弹层遮挡检测

| 候选方案                                                                                                                                                                             | 优点                                                                       | 缺点与风险                                              | 结论     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------- | -------- |
| A. 保持全局 `[role="dialog"]` 一刀切卸载                                                                                                                                             | 实现简单                                                                   | 左侧任意轻弹窗都会中断右侧浏览器 CDP 操作               | **排除** |
| B. 完全移除弹层检测                                                                                                                                                                  | 不会误卸载                                                                 | 原生 `WebContentsView` 会穿透盖住全屏遮罩和跨界下拉菜单 | **排除** |
| **C. 矩形相交检测 `rectsIntersect(slotRect, overlayRect)`（覆盖 `[role="dialog"]`、`[role="alertdialog"]`、`[data-slot="dialog-overlay"]`、`[data-radix-popper-content-wrapper]`）** | 既防全屏遮罩与浮层穿透，又让左侧无遮罩行内确认/局部 Popover 零卸载右侧视图 | 需维护统一遮挡选择器与 `ResizeObserver` 监听            | **采纳** |

---

## 4. 结论与理由

1. **底座复用**：并行分支工作台以 Wave 编排层、`cloud-web` 执行器与 `MergeCoordinator` 形态叠加在 `atelier.tickets` 与 `<ATELIER_DATA_DIR>/worktrees/` 之上，新增持久化走 Drizzle `schema/migrations/repositories` 分层。
2. **`tabId` 级控制锁（向后兼容）**：
   - `desktop/browser/controller.mts` 将 `human` 与 `transferring` 改为 `Set<tabId>`，同步修正下载链接标题判定与 `removeTab` / `disposeByScope` 清理逻辑；
   - `shared/desktop/browser.ts` 的 `take` / `release` 命令支持可选 `tabId`（缺省作用于当前 `activeTabId`）；`desktopBrowserStateSchema.tabs[]` 新增 `control: z.boolean()`，顶层 `control` / `transferring` 派生为 `activeTabId` 状态，保障既有单面板 UI 零破坏；
   - `browser_open_tab` 在 `activate: false` 时不抢夺用户当前 `selected` 可见标签。
3. **后台离屏非零视口**：`createTab` 创建 `WebContentsView` 时立即设置初始离屏尺寸 `{ x: 0, y: 0, width: 1280, height: 800 }` 并按需调用 `setBackgroundThrottling(false)`，在 `show()` 挂载到真实槽位时覆盖为实际 `bounds`。
4. **矩形相交弹层检测**：`frontend/src/app/browser/use-native-browser-slot.ts` 仅当可见遮挡层（含全屏遮罩与跨界弹出菜单）的 bounding rect 与浏览器槽位 rect 严格相交时才 `publish(null)` 隐藏原生视图。
5. **实施顺序**：M2 先落地 `tabId` 控制锁 + 矩形相交修复 + Wave 编排与 Git Preflight；M3 优先落地单分支隔离验收与 Dry-Run 预合并/安全回滚；M4 再交付低频 `CloudSessionWatcher`（$\ge 10\text{s}$ 静默判停）、语义指纹审批冒泡与渐进式监控墙。

---

## 5. 验证和回退条件

### 5.1 验证标准

- **协议与控制锁单测**：验证对标签 A 执行 `take(tabA)` 后，标签 A 的 `runTool` 被拒绝，而同项目标签 B 的 `runTool` 正常执行；`browser_open_tab(activate: false)` 不切换用户当前查看的标签；`tabs[].control` 与顶层 `control` 派生正确；`createTab` 预设初始非零 `1280×800` bounds 并关闭后台节流。
- **弹层相交单测**：验证不与槽位相交的左侧 Popover/行内确认不会触发 `publish(null)`；与槽位相交的 Dialog、全屏 `[data-slot="dialog-overlay"]`、`[role="alertdialog"]` 或跨界 `[data-radix-popper-content-wrapper]` 立即触发 `publish(null)`，移除后恢复原 `bounds`。
- **仓内门禁**：通过 `npx prettier --check`、TypeScript 类型检查、`npm run check:desktop`、`npm run check:ui`、`npm run check:i18n`、`npm run check:type-safety`、`npm run check:headers` 及目标单测。

### 5.2 回退条件与策略

- 若 `setBackgroundThrottling(false)` 在开启 6~8 个重型 SPA 标签时导致明显 CPU/内存飙升，则回退为仅在活跃 `CloudSessionWatcher` 采样窗口或 `runTool` 期间临时关闭节流，空闲标签恢复默认节流。
- 若部分第三方组件库弹层未使用标准 ARIA role 或 Radix overlay 属性导致原生视图穿透，可在 `use-native-browser-slot.ts` 追加自定义 `data-browser-overlay` 选择器或临时回退为全局检测。
- `tabId` 级控制锁对未传 `tabId` 的旧调用完全向后兼容，出现异常时可仅将默认策略切回项目级锁而不破坏前端桥接协议。
