# 共享终端 Agent 能力统一增强设计（Phase 2.5：长任务低 Token 监控 + 交互人体工学）

- **日期**：2026-12-24
- **前置基线**：Phase 1（`f63b6027`）+ Phase 2（`827e166a`）+ 逐字符/全量按键增强（`3cd06bad`）
- **关联文档**：`docs/agent-terminal-architecture-design.md`、`docs/decisions/2026-12-24-agent-shared-terminal-observation-and-interaction.md`

---

## 1. 问题背景（来自真实 Electron 实机压测）

在 `nvim` 交互编辑与 `omarchy-update`（Arch/pacman 全量系统更新）两类真实场景中，当前实现暴露出 4 个明确的效率与体验瓶颈：

1. **长任务高频轮询与上下文 Token 膨胀**
   - `terminal_snapshot` 的 `timeoutMs` 硬上限仅为 `30_000ms`（默认 `5_000ms`）。遇到 2–5 分钟的系统更新、`docker build`、`npm install`，Agent 被迫连续循环调用 10+ 次 `terminal_snapshot` 接力等待。
   - 只要单次回执低于 `6,000` 字符，整屏历史输出都会重复进入模型上下文；同时 `pacman` 进度条每秒刷新会持续重置 `settleMs`，导致每次轮询都硬等满超时并把几乎相同的屏幕重复喂给大模型。
2. **写入与等待被迫拆成两轮**
   - `terminal_input` 目前只支持 `settleMs`（默认 `500ms`），不支持 `waitForIdle` 或 `pattern`。发一条命令再等它就绪/结束必须拆成两次 MCP 调用 + 两轮大模型推理。
3. **TUI 高频导航与功能键缺口**
   - 方向键翻选单或移动 10 行需要写 10 个 `{ type: 'key', key: 'Down' }`，极易撞上 `20 步` 上限；`htop`/`btop` 常用的 `F1..F12` 与 Shell 常用的 `Ctrl+Left/Right`、`Alt+Backspace` 尚未覆盖。
4. **冷启动工具发现摩擦**
   - `server/infra/agent/native-harness.ts` 的工作台路由指引尚未提及 `terminal_list` / `terminal_snapshot` / `terminal_input`，导致模型在首轮容易误判“没有写终端工具”或绕路走 `Bash`。

---

## 2. 总体架构约束（守住既有红线）

- **`server/modules/terminal/manager.ts`**：**0 新增行**（当前 799 / 820 行，全部逻辑留在 `server/modules/terminal/agent/`）。
- **`server/infra/agent/agent.ts`**：**0 新增行**（当前 848 / 850 行，路由指引写入 `server/infra/agent/native-harness.ts`）。
- **零循环依赖与契约向后兼容**：新增参数均为可选；旧 `pattern` 字段继续保留，不破坏现有单测与调用方。

---

## 3. 五大增强设计

### 3.1 长任务低 Token 监控与智能早醒（`osc-tracker.ts` + `prompt-detector.ts` + `observer.ts` + `terminal-tools.ts`）

#### (1) 放宽长任务等待上限（`timeoutMs`: `100..300_000ms`）

- 默认值仍为 `5_000ms`，硬上限由 `30_000ms` 放宽至 **`300_000ms`（5 分钟）**。
- 严格绑定 `toolSignal()`（`AbortSignal`）：用户点击界面「停止」时立即清理全部定时器与监听并中断等待，不阻塞会话取消。

#### (2) 多条件提前唤醒（`patterns?: string[]`）

- 在保留单个 `pattern?: string` 的基础上，新增 `patterns?: string[]`（最多 8 条，每条 1..200 字符，共用 `isRegex` 标志）。
- 在折叠前原始文本 `rawText` 上检测，任一条件命中立即收敛返回：
  - `reason: 'matched'`
  - `matched: true`
  - `matchedPattern: string`（返回实际命中的那条模式，方便模型直接判断是遇到 `[Y/n]` 确认、报错还是完成标志）。
- 依然自动叠加 `awaiting_password` 与 `exited` 提前收敛。

#### (3) 意外交互提示早醒 + 静默卡住早醒（防止长超时干等）

- **通用交互提示早醒（`reason: 'awaiting_input'`）**：在 `prompt-detector.ts` 增加 `isInteractiveInputPrompt`，仅检查非密码、非 alternate、非 Shell Prompt 态的光标行尾（如 `[Y/n]`、`[y/N]`、`(yes/no)`、`[default=...]`、`Press any key`、`按回车继续`）。当该提示在屏幕静默稳定约 `350ms`（避免刚发完 `y\r` 还没回显时的竞态误触）后仍停留在光标行，即使调用方未传对应 `patterns` 也提前唤醒返回。
- **连续静默兜底早醒（`maxSilenceMs?: number` → `reason: 'stalled'`）**：范围 `1_000..120_000ms`。只要 PTY 仍在持续产生输出（例如 `pacman` 进度条每秒刷新），静默定时器持续重置，全程零 Token 静默等到底；一旦连续 `maxSilenceMs` 无任何新输出，立即早醒返回 `reason: 'stalled'`。
- **运行时长与活跃度信号**：
  - `commandElapsedMs?: number`：OSC 133/633 `C` 标记启动以来当前前台命令已运行的毫秒数；
  - `sinceLastOutputMs?: number`：距离最后一次 PTY 输出已过去的毫秒数。

#### (4) 未变化去重与增量游标（`sinceHash` → `unchanged: true`，省 95%+ Token）

- `TerminalSnapshotResult` 新增两个轻量字段：
  - `screenHash: string`：对折叠后 `text` 计算短 SHA-256（前 12 位 hex）；
  - `unchanged?: boolean`：当调用方传入 `sinceHash` 且本次返回结果的 `screenHash === sinceHash` 时，置为 `true` 并将 `text` 置为空字符串 `""`（仅返回状态元数据约 ~250 字节，避免整屏重复进上下文）。

---

### 3.2 `terminal_input` 透传等待条件（回合减半）

- `TerminalInputOptions` 与 `terminal_input` 工具入参新增可选字段：
  - `waitForIdle?: boolean`
  - `pattern?: string`
  - `patterns?: string[]`
  - `isRegex?: boolean`
  - `maxSilenceMs?: number`
- `timeoutMs` 上限同步放宽至 `300_000ms`（默认 `5_000ms`）。
- 当显式传入 `waitForIdle` / `pattern` / `patterns` 且未显式传 `settleMs` 时，不强塞默认 `500ms` 静默回退，让 `observer.ts` 按完整事件驱动条件等待到底。
- 安全边界不变：所有参数校验（包括正则合法性、键击上限）在 `host.approve` **之前**完成，不浪费审批弹窗。

---

### 3.3 按键人体工学补全（`input-driver.ts` + `terminal-tools.ts`）

1. **`key.repeat` 重复次数**：
   - `{ type: 'key', key: string, repeat?: number }`（`1..50`，默认 `1`）。
   - 单批累计总按键次数上限 `100` 次（`sum(repeat) <= 100`），审批前校验；每次重复间保持 `15ms` 节拍并响应 `AbortSignal` 与进程退出。
   - 审批卡片可读展示：`[key: Down x8]`。
2. **补齐功能键与修饰方向键**（`encodeTerminalKey`）：
   - **功能键 `F1..F12`**：`F1`..`F4`（`\x1bOP`..`\x1bOS`）、`F5`..`F12`（`\x1b[15~`..`\x1b[24~`）；
   - **修饰方向键**：`Ctrl+Up/Down/Left/Right`（`\x1b[1;5A..D`）、`Alt+Up/Down/Left/Right`（`\x1b[1;3A..D`）；
   - **词删除**：`Alt+Backspace`（`\x1b\x7f`）。
3. **密码态安全不降级**：`isEscapeInterruptAction` 仍仅放行 `Ctrl+C` 与 `Escape`。

---

### 3.4 Agent 系统级路由指引（`server/infra/agent/native-harness.ts`）

在 `nativeSdkOptions` 与 `controlledPresetSystemPrompt` 共同引入 2 句精炼指引（约 120 字）：

- 无状态单次命令优先使用原生 `Bash`；
- 涉及右侧终端、交互式 TUI（`nvim`/`tmux`）、长驻服务或持续任务监控时，直接使用 `terminal_list` / `terminal_snapshot` / `terminal_input`；监控长耗时命令时优先一次传入 `waitForIdle: true`、`patterns`、`sinceHash`、`maxSilenceMs` 与较大的 `timeoutMs`（如 `60000–180000`）减少轮询；遇 `awaiting_password` 立即停手并请用户在右侧终端输入密码。

---

### 3.5 前端轻量协作提示（可选 Phase 3，`frontend/src/features/terminal/`）

- 本次先以 **3.1–3.4 后端与工具层** 为第一批落地；前端右侧终端顶栏密码提示条列为独立 Phase 3，按需再启动。

---

## 4. 变更文件与 TDD 验证清单

| 文件                                                                           | 变更内容                                                                                                                                                             | 行数/边界影响                                     |
| :----------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| `shared/terminal/agent.ts`                                                     | 扩充 `patterns`/`sinceHash`/`screenHash`/`unchanged`/`matchedPattern`/`maxSilenceMs`/`commandElapsedMs`/`sinceLastOutputMs`/`awaiting_input`/`stalled`、`key.repeat` | 纯类型，零运行时依赖                              |
| `server/modules/terminal/agent/osc-tracker.ts`                                 | 记录 `commandStartedAtMs`（支持注入 `now` 便于单测）                                                                                                                 | 零侵入 `manager.ts`                               |
| `server/modules/terminal/agent/prompt-detector.ts`                             | 新增 `isInteractiveInputPrompt`（`[Y/n]`、`(yes/no)`、`Press any key`、中文继续提示）                                                                                | 严格光标行尾锚定，零误报                          |
| `server/modules/terminal/terminal-instance.ts` & `screen.ts`                   | 记录 `lastOutputAtMs`、暴露 `isAwaitingInputPrompt()`                                                                                                                | `manager.ts` 0 改动                               |
| `server/modules/terminal/agent/observer.ts`                                    | 300s 上限、多 `patterns` + `matchedPattern`、`screenHash`/`sinceHash` 去重、`awaiting_input` 早醒、`maxSilenceMs` 静默早醒、`commandElapsedMs` / `sinceLastOutputMs` | 零侵入 `manager.ts`                               |
| `server/modules/terminal/agent/input-driver.ts`                                | `key.repeat`（总键击 `<=100`）、`F1..F12`、`Ctrl/Alt+方向键`、`Alt+Backspace`、末尾快照透传 `waitForIdle`/`patterns`/`maxSilenceMs`                                  | 零侵入 `manager.ts`                               |
| `server/modules/runs/mcp-tools/terminal-tools.ts`                              | 同步 Zod Schema、审批前正则/键击/16KB 校验、`[key: Down x8]` 预览、长任务低 Token 引导描述                                                                           | 保持双重门禁与脱敏                                |
| `server/infra/agent/native-harness.ts`                                         | 在 `nativeSdkOptions` 与 `controlledPresetSystemPrompt` 注入 `terminalRoutingGuidance`                                                                               | `agent.ts` 0 改动                                 |
| `tests/terminal-agent-observer.test.ts` & `tests/terminal-agent-input.test.ts` | 覆盖 `sinceHash`、`patterns`、`awaiting_input`、`maxSilenceMs`、`commandElapsedMs`、300s+`AbortSignal`、`terminal_input` 透传、`key.repeat`、`F1..F12` 与修饰方向键  | 全量 `npm run check` + `tests/terminal-*.test.ts` |
