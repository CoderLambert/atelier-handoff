# Atelier 共享终端与 Agent 观测/交互子系统架构设计

- **文档状态**：Draft（待架构评审）
- **目标分支**：`feat/editor-split-groups`
- **日期**：2026-12-24
- **关联现有实现**：
  - `server/modules/terminal/manager.ts` / `process.ts` / `profiles.ts` / `screen.ts` / `observer.ts` / `terminal-instance.ts`
  - `server/modules/runs/mcp-tools/terminal-tools.ts` / `types.ts` / `index.ts`
  - `shared/terminal.ts` / `shared/terminal/profiles.ts`
  - `frontend/src/features/terminal/index.tsx` / `profile-menu.tsx` / `hooks/use-terminal-workspace.ts`

---

## 1. 背景与当前已暴露的问题清单

在 Atelier 桌面端（Electron + `node-pty` + `@xterm/headless` + 前端 `xterm.js`）的实际使用中，Agent 与人工终端协作暴露出以下 6 类系统性问题，不适合再以“单点补丁”方式零碎修补，必须从整个模块视角统一设计：

1. **宿主环境污染与本地终端形态受限（已初步解决，需纳入统一规范）**
   - 从宿主 `herdr` / `tmux` / `zellij` 会话启动 Electron 时，子 PTY 会继承 `HERDR*`、`TMUX*`、`ZELLIJ*`、`STY` 等变量，导致在内置终端中启动本地复用器直接报错（如 `error: nested herdr is disabled by default`）。
   - 用户需要将本机已安装的 shell（`zsh`/`bash`/`fish`/`nu`/`pwsh`/`git-bash`）或复用器（`herdr`/`tmux`/`zellij`/`screen`）设为默认终端。
2. **Agent 与人工终端割裂（双轨未打通）**
   - Agent 现有的 `Bash` 工具是无状态子进程，无法复用人工终端里已建立的目录、虚拟环境（`conda`/`nvm`/`direnv`）、`ssh` 跳板连接或正在运行的 `dev server` / `herdr` 工作区。
3. **TUI 全屏缓冲读屏噪声严重（已实际踩坑）**
   - 在 `161×61` 终端中运行 Neovim（`alternate` buffer）时，第 1 行是正文，第 60 行是底部状态栏，中间夹杂 58 行空白行（及少量带背景填充空格的行）。
   - 仅裁掉末尾空行时，返回的 JSON 字符串里会充斥数十个连续 `\n` 与纯空格行，既浪费上下文 Token，又缺少**光标坐标（`cursor: { row, col }`）**与区域结构信息。
4. **缺少语义级命令边界与运行状态感知**
   - 仅靠 `quietMs`（静默等待）无法可靠区分“命令已执行完毕回到 Prompt”、“命令正在静默编译中”与“交互式程序正在等待用户输入”，也无法直接得知实时 `cwd` 和上一条命令的精确退出码。
5. **交互式写入与按键控制尚未设计统一协议**
   - 若未来开放 Agent 写入人工终端，如果让模型手拼裸 ANSI 转义符（`\x1b[A`、`\x03`）或直接写入多行文本（未处理 Bracketed Paste），在 `create-vite` 菜单、`nvim`、`herdr`、`psql` 中极易误操作。
6. **敏感输入（`sudo` / 密码 / Token）与人机接管边界缺失**
   - 共享终端里可能随时出现 `[sudo] password`、`Enter passphrase`、`Password:` 或打印敏感环境变量。必须确保密码绝不进入 LLM 上下文、不自动改系统 `sudoers`，且人机交接路径明确。

---

## 2. 社区成熟方案调研与选型取舍

本设计综合参考以下生产级终端与 Agent 架构，取其共识、规避已知坑点：

| 参考来源 | 核心成熟实践 | Atelier 采用结论 |
| :--- | :--- | :--- |
| **VS Code Shell Integration (OSC 633 / 133 + OSC 7)** | 通过标准语义转义序列标记 Prompt 起止（`A`/`B`）、命令开始（`C`）、命令结束及退出码（`D;exitCode`）与实时 `cwd`（OSC 7）。 | **采纳**：在服务端 PTY 输出管道挂载轻量非侵入式 OSC 解析器，优先消费标准语义事件。 |
| **Cline / `sshs3` 双层降级策略** | Shell Integration 在自定义 prompt（Starship/p10k）或全屏 TUI 下可能缺失；当语义标记不可用时，自动降级到无头终端快照 + 静默等待。 | **采纳**：OSC 语义优先，无 OSC 或处于 `alternate` TUI 模式时自动降级到 `@xterm/headless` + `settleMs`。 |
| **`terminal-emulator-mcp` / `terminal-use`** | 极简正交工具面：`list` / `snapshot`（合并读屏与等待，附带 1-based `cursor`、缓冲模式与折叠文本）/ `input`（有序动作批处理 `text`/`paste`/`key`/`wait`，遵守 Bracketed Paste）。 | **采纳**：将零散的 `read`/`wait`/`send` 收口为正交原语，减少多轮工具调用往返。 |
| **CoWork OS Terminal Tabs** | 明确区分结构化命令工具与人工终端标签页；敏感信息统一脱敏；读写权限分层（按会话/标签页授权）。 | **采纳**：保持 `Bash` + `Terminal` 双轨分工；读屏默认脱敏，写入走现有权限审批体系。 |

### 明确拒绝的反模式（Anti-Patterns）
1. **不引入外部独立 PTY MCP Server（如 `mcp-terminal`）**：独立 MCP Server 起的 PTY 与前端 `xterm.js` 完全割裂，破坏“人机共享”与现有 worktree/背压/重连保障；复用其 Tool Schema，全部实现留在 Atelier 现有 `TerminalManager` 内。
2. **不在共享人工终端中注入 `echo "__CMD_DONE_$?__"`**：一旦终端处于 `nvim`/`herdr`/`btop`/`psql` 或交互菜单，强行注入命令会直接破坏用户当前编辑内容或触发误操作。
3. **不修改 `/etc/sudoers.d/` 配置 `NOPASSWD`**：桌面应用自动放宽系统提权规则风险过高；遇 `sudo` / 密码提示直接暂停工具并引导用户在右侧真实 `xterm` 中手动输入。
4. **不在人类终端全局强注 `PAGER=cat`**：避免破坏用户自己使用 `git log` / `man` 的分页体验；仅在 Agent 主动发送非交互命令时按需考虑。

---

## 3. 目标架构设计

### 3.1 总体分层与数据流

```text
                       ┌───────────────────────────────────────────┐
                       │         Frontend (xterm.js Tabs)          │
                       │  实时渲染 / 人工随时接管 / 状态角标(cwd等)  │
                       └─────────────────────▲─────────────────────┘
                                             │ WebSocket (output / input / state)
┌────────────────────────────────────────────┼──────────────────────────────────────┐
│                      Server: TerminalManager (Session-Scoped)                     │
│                                            │                                      │
│  node-pty ──▶ Output Pipeline ──┬──▶ TerminalScreen (@xterm/headless)             │
│  (Profile &                     │      └─ Structured Snapshot (cursor/折叠/TUI)   │
│   Env Isolation)                ├──▶ TerminalOscTracker (OSC 133/633 + OSC 7)     │
│                                 │      └─ commandState / exitCode / liveCwd       │
│                                 ├──▶ SensitivePromptDetector (sudo / password)    │
│                                 └──▶ Observer Hub (pattern / settle / idle / exit)│
└────────────────────────────────────────────▲──────────────────────────────────────┘
                                             │ Narrow Interface (TerminalToolService)
                                             │ Zero Circular Deps (check:deps clean)
┌────────────────────────────────────────────┼──────────────────────────────────────┐
│                    Agent Runtime: server/modules/runs/mcp-tools                   │
│                                                                                   │
│  Track A: Bash Tool (无状态单次命令、精确 stdout/stderr/exitCode)                  │
│  Track B: Shared Terminal MCP Tools (长驻服务 / TUI / 交互式 CLI / 已登录环境)     │
│           - terminal_list     (只读)                                              │
│           - terminal_snapshot (只读：读屏 + 等待 + 光标 + OSC 语义状态)            │
│           - terminal_input    (受审批：有序批处理 text/paste/key/wait + 密码拦截)  │
└───────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 模块划分与依赖约束（严格遵循仓库工程门禁）
为避免 `server/modules/terminal/manager.ts` 超过 820 行硬上限以及 `check:deps` 循环依赖，按职责拆分为独立小模块：

| 文件路径 | 职责说明 |
| :--- | :--- |
| `server/modules/terminal/osc-tracker.ts` | **新增**：增量流式解析 OSC 133 / OSC 633（`A`/`B`/`C`/`D`）与 OSC 7（`file://host/path` 解码为实时 `cwd`），维护 `shellIntegrationActive`、`commandPhase`（`prompt` / `executing` / `unknown`）、`lastExitCode`、`liveCwd`。 |
| `server/modules/terminal/prompt-detector.ts` | **新增**：纯函数检测交互式敏感输入提示（`[sudo] password`、`Password:`、`Enter passphrase`、SSH/GPG pinentry 提示等），供观察与写入护栏复用。 |
| `server/modules/terminal/screen.ts` | **升级**：在 `readText()` 基础上提供结构化屏幕快照：提取 1-based `cursor: { row, col }`、检测 Bracketed Paste 模式（供 `terminal_input` 使用）、每行 `trimEnd()`、将连续 $\ge 3$ 行空白折叠为 `... (N blank lines) ...` 并返回原始总行数与折叠统计。 |
| `server/modules/terminal/observer.ts` | **升级**：支持 `waitForIdle`（OSC 133 `D`/`A` 或 `settleMs` 兜底）、`pattern`（字面量/正则）、`settleMs`（0 表示立即截屏）、命中敏感密码提示提前收敛（`reason: 'awaiting_password'`）。 |
| `server/modules/terminal/input-driver.ts` | **新增（Phase 2）**：将语义化动作序列 `actions: TerminalInputAction[]` 编排为受控 PTY 写入（支持 `text`、`paste` 按 Bracketed Paste 包裹 `\x1b[200~...\x1b[201~`、`key` 标准按键映射表、`wait`），执行前/中检测敏感密码提示并立即中止交由用户。 |
| `server/modules/terminal/manager.ts` | **薄编排层**：在 `output()` 中串接 `oscTracker.feed(chunk)` 与 `screen.write(chunk)`；对外暴露 `list` / `snapshot` / `sendInput`（Phase 2），所有方法强制 `this.owned(sessionId, terminalId)` 会话隔离。 |
| `server/modules/runs/mcp-tools/types.ts` | 仅通过纯接口 `TerminalToolService` 引用 `#shared/terminal.js` 类型，严禁反向 import `#server/modules/terminal/index.js`（杜绝循环依赖）。 |
| `server/modules/runs/mcp-tools/terminal-tools.ts` | 装配 `terminal_list`、`terminal_snapshot`（Phase 1）与 `terminal_input`（Phase 2），统一执行 `redactSecrets(text, 'diagnostic')` 与 24K 字符上限保护。 |

---

## 4. 核心子系统详细规格

### 4.1 结构化屏幕快照算法（解决 `nvim` 满屏 `\n` 与光标缺失）
针对 `@xterm/headless` 的 `buffer.active`：
1. **视图选择**：
   - `buffer.type === 'alternate'`（如 `nvim`、`herdr`、`btop`）：默认 `view: 'viewport'`，仅采集 `baseY .. baseY + rows - 1`。
   - `buffer.type === 'normal'`（普通 shell）：默认 `view: 'tail'`，从 `0 .. buffer.length - 1` 取尾部 `maxLines` 行（默认 120，上限 500）。
2. **空白清洗与折叠**：
   - 每行执行 `line.translateToString(true).trimEnd()`，消除 TUI 背景填充产生的纯空格行。
   - 裁掉首尾多余空行（`alternate` 模式保留首行前相对偏移或直接记录 `startRow`；`normal` 模式裁掉尾部空行）。
   - 扫描连续空行：连续 1～2 行原样保留；连续 $N \ge 3$ 行折叠为单行 `... (${N} blank lines) ...`。
3. **光标与语义元信息**：
   - 返回 `cursor: { row: buffer.cursorY + 1, col: buffer.cursorX + 1 }`（1-based，与 TUI 行列直觉一致）。
   - 返回 `osc: { integrationActive: boolean, phase: 'prompt' | 'executing' | 'unknown', lastExitCode: number | null, liveCwd: string | null }`。
   - 返回 `awaitingPasswordPrompt: boolean`（当尾部可见行命中密码提示时为 `true`）。

### 4.2 OSC 133 / 633 + OSC 7 流式解析状态机
- 支持跨越 chunk 边界的转义序列缓冲（带最大单条 OSC 长度上限 4KB，防止异常流导致内存泄漏）。
- 终止符同时兼容 `BEL (\x07)` 与 `ST (\x1b\\)`。
- 解析规则：
  - `OSC 133;A` / `OSC 633;A` → `phase = 'prompt'`, `integrationActive = true`
  - `OSC 133;B` / `OSC 633;B` → `phase = 'prompt'`（用户开始输入）
  - `OSC 133;C` / `OSC 633;C` → `phase = 'executing'`, `integrationActive = true`
  - `OSC 133;D[;exitCode]` / `OSC 633;D[;exitCode]` → `phase = 'prompt'`, 记录 `lastExitCode`
  - `OSC 7;file://<host>/<urlencoded-path>` / `OSC 633;P;Cwd=<path>` → 解码并更新 `liveCwd`

### 4.3 MCP 工具契约（最终收口版）

#### Tool 1：`terminal_list`（只读，`readOnlyHint: true`）
- **输入**：`{}`
- **输出**：当前 `sessionId` 内所有保留终端列表：
  - `terminalId`, `shellName`, `title?`, `state`, `cols`, `rows`, `initialCwd`, `liveCwd`, `bufferType`, `commandPhase`, `lastExitCode`, `exitCode`, `awaitingPasswordPrompt`, `createdAt`

#### Tool 2：`terminal_snapshot`（只读，`readOnlyHint: true`，取代碎片化的 `read` + `wait`）
- **输入**：
  - `terminalId?: uuid`（仅 1 个终端时可省略自动选中）
  - `view?: 'tail' | 'viewport'`
  - `maxLines?: int (1..500, default 120)`
  - `settleMs?: int (0..5000, default 0)`（`0` 为立即读取；`> 0` 等待输出静默后返回）
  - `pattern?: string (1..200)` + `isRegex?: boolean`（可选：等待屏幕命中该文本/正则）
  - `waitForIdle?: boolean`（可选：若开启 OSC 133/633 则等待 `D`/`A` 事件，否则自动降级为 `settleMs`）
  - `timeoutMs?: int (100..30000, default 5000)`
- **输出**：
  - `terminalId`, `shellName`, `title?`, `state`, `reason`（`'immediate' | 'matched' | 'idle' | 'quiet' | 'exited' | 'awaiting_password' | 'timeout'`）, `matched`, `bufferType`, `cols`, `rows`, `cursor`, `liveCwd`, `commandPhase`, `lastExitCode`, `awaitingPasswordPrompt`, `totalLines`, `returnedLines`, `collapsedBlankLines`, `truncated`, `text`（脱敏且折叠后）

> 兼容策略：若已有外部/旧提示词引用 `terminal_read` / `terminal_wait`，可在过渡期内直接移除替换为 `terminal_snapshot`（当前分支尚未合入主线，可直接一步到位保持工具面最干净）。

#### Tool 3：`terminal_input`（Phase 2，受权限审批管控，`readOnlyHint: false`）
- **输入**：
  - `terminalId?: uuid`
  - `actions: Array<TextAction | PasteAction | KeyAction | WaitAction>`（1..20 步）
    - `{ type: 'text', value: string }`
    - `{ type: 'paste', value: string }`（根据终端模式自动决定是否包裹 Bracketed Paste）
    - `{ type: 'key', key: 'Enter' | 'Tab' | 'Escape' | 'Backspace' | 'Up' | 'Down' | 'Left' | 'Right' | 'Home' | 'End' | 'PageUp' | 'PageDown' | 'Space' | 'Ctrl+C' | 'Ctrl+D' | 'Ctrl+Z' | 'Ctrl+L' }`
    - `{ type: 'wait', ms: int (50..5000) }`
  - `settleMs?: int (0..5000, default 500)`
  - `timeoutMs?: int (100..30000, default 5000)`
- **安全与护栏**：
  - 必须经过 `host.approve(...)` 权限审批（遵循用户当前的权限模式：普通模式弹窗确认 / 本机信任自动放行）。
  - 执行前若检测到 `awaitingPasswordPrompt === true`，**拒绝写入**并立即返回 `reason: 'awaiting_password'`，提示用户直接在右侧终端手动输入密码。
  - 执行完成后自动等待 `settleMs` 并返回最新结构化快照，减少工具调用轮次。

---

## 5. 安全与权限边界清单

1. **会话强隔离**：所有工具强制绑定 `host.run.sessionId`，经 `TerminalManager.owned(sessionId, terminalId)` 校验，无法跨会话窥探或操控其他会话终端。
2. **凭据脱敏**：所有返回给模型的文本均通过 `redactSecrets(text, 'diagnostic')` 清洗，并限制最大 24,000 字符。
3. **密码不入模型**：检测到 `sudo` / SSH passphrase / 登录密码提示时主动中止写入并交由人类在前端 `xterm` 直接输入。
4. **防 DoS 与流控**：OSC 缓冲上限 4KB；`terminal_snapshot` 单次等待上限 30s 且严格绑定 `AbortSignal`；`terminal_input` 单次动作数组上限 20 步，总文本上限 16KB。

---

## 6. 分阶段实施与 TDD 验证计划

### Phase 1（只读观测完整版 — 优先交付）
1. 新增 `osc-tracker.ts` 与 `prompt-detector.ts`（TDD 单测覆盖跨 chunk OSC 133/633/7 解析、畸形序列边界、各类 sudo/ssh 密码提示）。
2. 升级 `screen.ts` 与 `observer.ts`（TDD 单测覆盖 `nvim` 61 行 alternate 缓冲空行折叠、行尾空格清理、1-based 光标坐标、`waitForIdle` OSC 优先与静默降级、密码提示提前收敛）。
3. 将 `terminal-tools.ts` 收口升级为 `terminal_list` + `terminal_snapshot`（脱敏 + 折叠 + 结构化字段）。
4. 全量执行 `npm run check` + 全部 `tests/terminal-*.test.ts`（含真实 `node-pty` 与 HTTP/WebSocket 测试）。

### Phase 2（受控双向交互 — 待 Phase 1 评审通过并试用确认后启动）
1. 新增 `input-driver.ts`（语义按键映射表、Bracketed Paste 支持、敏感提示阻断）。
2. 在 `terminal-tools.ts` 接入 `terminal_input`，绑定 `host.approve(...)` 权限审批。
3. 前端终端标签页增加轻量化状态指示（如显示实时 `liveCwd` / Agent 正在交互提示，用户可随时点击接管）。
4. 全量 TDD 单测 + `npm run check` + 真实桌面端联调验证。

---

## 7. 待评审确认的开放问题

1. **工具命名收口**：Phase 1 是否直接将刚上线的 `terminal_read` + `terminal_wait` 合并收口为单一 `terminal_snapshot`（减少工具数量与模型选择成本）？
2. **Phase 2 审批粒度**：`terminal_input` 在非“本机信任”模式下，是采用“每次写入审批”还是参考 CoWork OS 采用“按终端标签页授权一次（当前任务有效）”？
3. **Shell Integration 注入策略**：是否先做到“被动解析已有 OSC 133/633/7（零侵入用户 `~/.zshrc`）”，还是同时支持可选的自动注入脚本（类似 VS Code `ZDOTDIR` 包装）？
