# Atelier 共享终端与 Agent 观测/交互子系统架构设计

- **文档状态**：Approved（已完成架构评审与源码边界对齐，待按阶段实施）
- **目标分支**：`feat/editor-split-groups`
- **日期**：2026-12-24
- **关联决策记录**：
  - [共享终端与 Agent 观测/交互架构决策](decisions/2026-12-24-agent-shared-terminal-observation-and-interaction.md)
  - [工作台面板契约与人工交互终端](decisions/2026-11-26-terminal-workbench.md)
  - [执行模式与审批管线统一方案](decisions/2026-12-06-unified-native-execution-and-approval.md)
- **关联现有实现**：
  - `server/modules/terminal/manager.ts` / `process.ts` / `profiles.ts` / `screen.ts` / `observer.ts` / `terminal-instance.ts`
  - `server/modules/runs/mcp-tools/terminal-tools.ts` / `types.ts` / `index.ts`
  - `server/infra/tools/output-context.ts` / `secret-redaction.ts`
  - `shared/terminal.ts` / `shared/terminal/profiles.ts` / `shared/plugins/types.ts` / `shared/plugins/manifests/tools.ts`
  - `frontend/src/features/terminal/index.tsx` / `profile-menu.tsx` / `hooks/use-terminal-workspace.ts`

---

## 1. 背景与当前已暴露的问题清单

在 Atelier 桌面端（Electron + `node-pty` + `@xterm/headless` + 前端 `xterm.js`）的实际使用中，Agent 与人工终端协作暴露出以下 6 类系统性问题，不适合再以“单点补丁”方式零碎修补，必须从整个模块视角统一设计：

1. **宿主环境污染与本地终端形态受限（已初步解决，纳入统一规范）**
   - 从宿主 `herdr` / `tmux` / `zellij` 会话启动 Electron 时，子 PTY 会继承 `HERDR*`、`TMUX*`、`ZELLIJ*`、`STY` 等变量，导致在内置终端中启动本地复用器直接报错（如 `error: nested herdr is disabled by default`）。
   - 用户需要将本机已安装的 shell（`zsh`/`bash`/`fish`/`nu`/`pwsh`/`git-bash`）或复用器（`herdr`/`tmux`/`zellij`/`screen`）设为默认终端。
2. **Agent 与人工终端割裂（双轨未打通）**
   - Agent 现有的 `Bash` 工具是无状态子进程，无法复用人工终端里已建立的目录、虚拟环境（`conda`/`nvm`/`direnv`）、`ssh` 跳板连接或正在运行的 `dev server` / `herdr` 工作区。
3. **TUI 全屏缓冲读屏噪声严重（已实际踩坑）**
   - 在 `161×61` 终端中运行 Neovim（`alternate` buffer）时，第 1 行是正文，第 60 行是底部状态栏，中间夹杂 58 行空白行（及少量带背景填充空格的行）。
   - 仅裁掉末尾空行时，返回的 JSON 字符串里会充斥数十个连续 `\n` 与纯空格行，既浪费上下文 Token，又缺少**光标坐标（`cursor: { row, col }`）**与物理行区间对齐信息。
4. **缺少语义级命令边界与运行状态感知**
   - 仅靠固定静默等待无法可靠区分“命令已执行完毕回到 Prompt”、“命令正在静默编译中”与“交互式程序正在等待用户输入”，也无法直接得知实时 `cwd` 和上一条命令的精确退出码。
5. **交互式写入与按键控制尚未设计统一协议**
   - 若未来开放 Agent 写入人工终端，如果让模型手拼裸 ANSI 转义符（`\x1b[A`、`\x03`）或直接写入多行文本（未处理 `bracketedPasteMode` 与 `applicationCursorKeysMode` DECCKM），在 `create-vite` 菜单、`nvim`、`herdr`、`psql` 中极易误操作。
6. **敏感输入（`sudo` / 密码 / Token）与人机接管边界缺失**
   - 共享终端里可能随时出现 `[sudo] password`、`[sudo] <user> 的密码：`、`Enter passphrase`、`Password:` 或打印敏感环境变量。必须确保密码绝不进入 LLM 上下文、不自动改系统 `sudoers`，且人机交接路径明确。

---

## 2. 社区成熟方案调研与选型取舍

本设计综合参考以下生产级终端与 Agent 架构，取其共识、规避已知坑点：

| 参考来源                                              | 核心成熟实践                                                                                                                                                                              | Atelier 采用结论                                                                                                                              |
| :---------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| **VS Code Shell Integration (OSC 633 / 133 + OSC 7)** | 通过标准语义转义序列标记 Prompt 起止（`A`/`B`）、命令开始（`C`）、命令结束及退出码（`D;exitCode`）与实时 `cwd`（OSC 7 / `633;P;Cwd=`）。                                                  | **采纳**：直接复用 `@xterm/headless` 内置的 `terminal.parser.registerOscHandler(7 \| 133 \| 633)`，零手写字节流切分器，被动消费标准语义事件。 |
| **Cline / `sshs3` 双层降级策略**                      | Shell Integration 在自定义 prompt（Starship/p10k）、Windows 默认 Shell 或全屏 TUI 下可能缺失；当语义标记不可用时，自动降级到无头终端快照 + 静默等待。                                     | **采纳**：`normal` 缓冲下 OSC 语义优先；无 OSC 或处于 `alternate` TUI 模式时强制降级到 `@xterm/headless` + 定时器边界视口指纹去抖静默等待。   |
| **`terminal-emulator-mcp` / `terminal-use`**          | 极简正交工具面：`list` / `snapshot`（合并读屏与等待，附带 1-based `cursor`、缓冲模式与折叠文本）/ `input`（有序动作批处理 `text`/`paste`/`key`/`wait`，遵守 Bracketed Paste 与 DECCKM）。 | **采纳**：将零散的 `read`/`wait`/`send` 收口为正交原语，减少多轮工具调用往返。                                                                |
| **CoWork OS Terminal Tabs**                           | 明确区分结构化命令工具与人工终端标签页；敏感信息统一脱敏；读写权限分层。                                                                                                                  | **采纳**：保持 `Bash` + `Terminal` 双轨分工；读屏默认脱敏，写入在工具入口层对齐 Atelier 四档权限体系。                                        |

### 明确拒绝的反模式（Anti-Patterns）

1. **不引入外部独立 PTY MCP Server（如 `mcp-terminal`）**：独立 MCP Server 起的 PTY 与前端 `xterm.js` 完全割裂，破坏“人机共享”与现有 worktree/背压/重连保障；复用其正交 Tool Schema 思路，全部实现留在 Atelier 现有 `TerminalManager` 子系统内。
2. **不手写裸字节流 OSC 转义状态机**：`@xterm/headless@6.0.0` 已开启 `allowProposedApi: true` 并内置完整 ECMA-48 `parser.registerOscHandler`，手写状态机既违反仓库“成熟方案优先”原则，又易在跨 chunk `ST`（`\x1b\\`）、`CAN`/`SUB` 中断、`OSC 52` 大剪贴板载荷或流控异步排队时与 `screen.write` 发生时序撕裂。
3. **不在共享人工终端中注入 `echo "__CMD_DONE_$?__"`**：一旦终端处于 `nvim`/`herdr`/`btop`/`psql` 或交互菜单，强行注入命令会直接破坏用户当前编辑内容或触发误操作。
4. **不修改 `/etc/sudoers.d/` 配置 `NOPASSWD`**：桌面应用自动放宽系统提权规则风险过高；遇 `sudo` / 密码提示直接暂停工具并引导用户在右侧真实 `xterm` 中手动输入。
5. **不在人类终端全局强注 `PAGER=cat` 或劫持复用器 `ZDOTDIR`**：避免破坏用户自己使用 `git log` / `man` 的分页体验，也避免污染 `herdr`/`tmux` 派生的子 shell 环境。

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
│  node-pty ──▶ Ordered Screen Queue ──▶ TerminalScreen (@xterm/headless 6.0.0)     │
│  (Profile &    (entry.enqueue)          ├─ active buffer + terminal.modes         │
│   Env Isolation)                        │   (bracketedPaste / DECCKM / cursor)    │
│                                         ├─ parser.registerOscHandler(7|133|633)   │
│                                         │   └─▶ TerminalOscTracker                │
│                                         ├─ SensitivePromptDetector (光标行前缀)    │
│                                         └─ Observer Hub (定时器边界指纹静默/匹配)   │
└────────────────────────────────────────────▲──────────────────────────────────────┘
                                             │ Narrow Interface (TerminalToolService)
                                             │ Zero Circular Deps (check:deps clean)
┌────────────────────────────────────────────┼──────────────────────────────────────┐
│                    Agent Runtime: server/modules/runs/mcp-tools                   │
│                                                                                   │
│  Track A: Bash Tool (无状态单次命令、精确 stdout/stderr/exitCode)                  │
│  Track B: Shared Terminal MCP Tools (受 atelier.terminal 插件启停双重门控)         │
│           - terminal_list     (只读)                                              │
│           - terminal_snapshot (只读：读屏 + 等待 + 光标 + OSC + 6KB 摘要保护)      │
│           - terminal_input    (Phase 2，主 Agent edit+command 门控 + 密码拦截)     │
└───────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 模块划分、行数红线与依赖门禁（严格对齐 `check:architecture` / `check:deps`）

经核查 `scripts/checks/import-boundaries.mts` 与 `.dependency-cruiser.cjs`：

- `server/modules/terminal/manager.ts` 当前 **792 / 820 行**（仅余 28 行）；
- `server/infra/agent/agent.ts` 当前 **848 / 850 行**（仅余 2 行）；
- `server/modules/terminal/manager.ts` 已单向导入 `#server/modules/runs/index.js`（`requireConsumerWorkspace`），且 `depcruise` 开启 `tsPreCompilationDeps: true`（包含 `import type` 循环检测）；
- `shared/` 与 `server/modules/runs/` 根目录均受 `ROOT_FILE_ALLOWLIST` 保护，严禁在根目录新增未授权平铺文件。

因此按 `.claude/rules/repo-structure.md`（子域满 3 个关联文件直接建子目录，单文件目标 `<= 350–400` 行）做如下物理切分：

| 文件路径                                           | 职责说明与边界约束                                                                                                                                                                                                                                                                                                   |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/terminal/agent.ts`                         | **新增（按需）**：纯类型与常量契约（如 `TerminalCommandPhase`、`TerminalOscSnapshot`、`TerminalInputAction`），绝不放在 `shared/` 根目录；零运行时依赖。                                                                                                                                                             |
| `shared/plugins/types.ts` & `manifests/tools.ts`   | **升级**：`pluginMcpToolGroups` 增补 `'terminal'`，`atelier.terminal` 清单声明 `mcpToolGroups: ['terminal', 'ui-actions']`，与 `atelier.browser` 对齐。                                                                                                                                                              |
| `server/modules/terminal/agent/osc-tracker.ts`     | **新增**：纯语义状态机，消费 `TerminalScreen` 通过 `parser.registerOscHandler(7 \| 133 \| 633)` 回调转发的已解析载荷（单条载荷处理上限 4KB），维护 `integrationActive`、`phase`（`'prompt' \| 'executing' \| 'unknown'`）、`lastExitCode`、`liveCwd`、`remoteHost`。                                                 |
| `server/modules/terminal/agent/prompt-detector.ts` | **新增**：纯函数检测光标活跃行前缀的交互式敏感输入提示（中英双语 `sudo` / `Password:` / `密码：` / SSH passphrase / PIN / OTP），排除 `phase === 'prompt'` 与普通编辑器正文行。                                                                                                                                      |
| `server/modules/terminal/agent/observer.ts`        | **迁移升级**（替代原 `server/modules/terminal/observer.ts`）：提供 `listAgentTerminals`、`captureTerminalSnapshot`（合并立即读屏、折叠前 `pattern` 匹配、`waitForIdle`、定时器边界轻量视口指纹 `settleMs` 去抖及 `awaiting_password` 提前收敛）。                                                                    |
| `server/modules/terminal/agent/input-driver.ts`    | **新增（Phase 2）**：将 `actions: TerminalInputAction[]` 编排为受控 PTY 写入（读取 `screen.modes` 自动适配 `bracketedPasteMode` 与 `applicationCursorKeysMode` DECCKM），在入口与每步 `Enter`/`wait` 后复核敏感密码提示并支持安全中断。                                                                              |
| `server/modules/terminal/screen.ts`                | **升级**：在构造函数内绑定 `this.terminal.parser.registerOscHandler(7 \| 133 \| 633)`；暴露 `modes`（`bracketedPasteMode`、`applicationCursorKeysMode`）、钳制后的 1-based `cursor`、光标行前缀文本、轻量视口指纹及区分 `viewport` / `tail` 双坐标系的空行折叠快照。                                                 |
| `server/modules/terminal/manager.ts`               | **薄委托（行数不增反降）**：HTTP `list(sessionId): TerminalListResponse` 保持严格匹配 `terminalRecordSchema`（`z.strictObject`）绝不混入额外字段；仅以极薄委托方法暴露 Agent 侧 `listForAgent` / `snapshot` / `sendInput`（均复用 `this.owned(sessionId, terminalId)`），确保总行数控制在 800 行以内。               |
| `server/infra/agent/agent.ts`                      | **零新增行**：复用现有 `terminals: this.terminals` 注入通道，不在 `agent.ts` 内添加任何新字段或辅助逻辑。                                                                                                                                                                                                            |
| `server/modules/runs/mcp-tools/types.ts`           | 仅通过窄接口 `TerminalToolService` 引用 `#shared/terminal.js`（及 `#shared/terminal/agent.js`），**严禁 `import` 或 `import type` `#server/modules/terminal/*`**。                                                                                                                                                   |
| `server/modules/runs/mcp-tools/terminal-tools.ts`  | 装配 `terminal_list`、`terminal_snapshot`（Phase 1）与 `terminal_input`（Phase 2），强制 `atelier.terminal` 插件注册期 + 执行期双重门禁、能力校验与 `redactSecrets(text, 'diagnostic')`。                                                                                                                            |
| `server/infra/tools/output-context.ts`             | **升级**：在 `customOutputSummary` 中为 `mcp__atelier__terminal_snapshot`（及 Phase 2 `mcp__atelier__terminal_input`）定制超 `inlineOutputLimit`（6,000 字符）时的结构化摘要，完整保留 `cursor`、`commandPhase`、`reason`、`awaitingPasswordPrompt` 等 JSON 元数据字段，防止单行 JSON 被通用 `logExcerpt` 切成残片。 |

---

## 4. 核心子系统详细规格

### 4.1 结构化屏幕快照与双坐标系空行折叠算法

针对 `@xterm/headless@6.0.0` 的 `this.terminal.buffer.active` 与 `this.terminal.modes`：

1. **视图选择**：
   - `buffer.type === 'alternate'`（如 `nvim`、`herdr`、`btop`）：默认 `view: 'viewport'`，采集当前物理屏幕 `baseY .. Math.min(buffer.length, baseY + rows) - 1`。
   - `buffer.type === 'normal'`（普通 shell）：默认 `view: 'tail'`，从 `0 .. buffer.length - 1` 清洗后取尾部 `maxLines` 行（默认 120，上限 500）。
2. **空白清洗与双坐标系折叠（严禁混淆视口行号与历史行号）**：
   - 每行执行 `line.translateToString(true).trimEnd()`，消除 TUI 背景色填充产生的纯空格行。
   - **`view === 'viewport'`（1-based 物理视口坐标系 `1..rows`）**：
     - **不静默裁掉顶部空行**（防止下方内容物理行号整体漂移）；
     - 连续 1～2 行空行原样保留；连续 $N \ge 3$ 行空行（含首尾）折叠为单行 **`... [rows X..Y blank] ...`**（`X`、`Y` 为 1-based 物理视口行号）。模型无需心算即可直接得知紧随其后的状态栏或浮动弹窗位于物理第几行，与 `cursor.row` 同坐标系严格对齐。
   - **`view === 'tail'`（普通滚动历史切片）**：
     - 裁掉缓冲区末尾多余空行；
     - 连续 1～2 行空行原样保留；连续 $N \ge 3$ 行空行折叠为单行 **`... (N blank lines) ...`**（仅标注折叠行数，**绝不输出 `[rows X..Y]`**，避免模型将 scrollback 历史偏移与视口 `cursor.row` 混为一谈）。
   - **匹配前置不变式**：`observer.ts` 的 `pattern`（字面量/正则）匹配必须在**未插入折叠占位符的原始清洗文本**上执行，杜绝占位符词汇（`blank`、`lines`、`rows`、`...`）引发假阳性命中或打断跨行正则。
3. **1-based 光标钳制与终端模式提取**：
   - `@xterm/headless` 中 `buffer.cursorY` 范围为 `0 .. rows - 1`（相对 `baseY`），而 `buffer.cursorX` 范围为 **`0 .. cols`（含 `cols`，行末待折行 Pending Wrap 时 `cursorX === cols`）**。
   - 统一返回钳制后的 1-based 坐标：
     `cursor: { row: Math.min(rows, Math.max(1, buffer.cursorY + 1)), col: Math.min(cols, Math.max(1, buffer.cursorX + 1)) }`。
   - 从 `this.terminal.modes` 读取公开稳定状态：`bracketedPasteMode: boolean`（`CSI ? 2004 h/l`）与 `applicationCursorKeysMode: boolean`（`CSI ? 1 h/l` DECCKM），供 `input-driver.ts` 按键与粘贴编码直接消费。

### 4.2 基于 `parser.registerOscHandler` 的语义跟踪与边界防护

在 `TerminalScreen` 初始化时注册 `this.terminal.parser.registerOscHandler(ident, callback)`（覆盖 `133`、`633`、`7`；回调返回 `false` 或不阻断默认处理，单条 `data.length > 4096` 时安全忽略防异常大载荷）：

1. **命令阶段（OSC 133 / OSC 633）**：
   - `133;A` / `633;A` → `phase = 'prompt'`, `integrationActive = true`
   - `133;B` / `633;B` → `phase = 'prompt'`, `integrationActive = true`
   - `133;C` / `633;C` → `phase = 'executing'`, `integrationActive = true`
   - `133;D[;exitCode]` / `633;D[;exitCode]` → `phase = 'prompt'`, 解析整数更新 `lastExitCode`（无参数时置 `null`）
2. **实时工作目录与远程主机隔离（OSC 7 vs OSC 633 `P;Cwd=`）**：
   - **严禁混用解码器**：
     - `OSC 7`（`file://<host>/<urlencoded-path>`）：解析 URL `<host>`。仅当 `<host>` 为空、`'localhost'` 或等于本机 `os.hostname()`（忽略大小写）时，通过 `fileURLToPath`（兼容 POSIX `/path` 与 Windows `file:///C:/Users/...` 还原为 `C:\Users\...`）更新本机 `liveCwd` 并置 `remoteHost = null`；若 `<host>` 为远端主机（例如终端内已 `ssh prod`），记录 `remoteHost = <host>` 且不覆盖为本机路径（或明确标记远端路径），防止误导 Agent 拿远端路径调用本机 `Read` 工具。
     - `OSC 633;P;Cwd=<escaped-path>`：按 VS Code 属性转义规则反转义（`\x3b` → `;`、`\\` → `\`、`\x0a` → `\n`），**绝不调用 `decodeURIComponent`**（防止含字面量 `%` 的目录名抛出 `URIError`）。
3. **TUI / 复用器降级与定时器边界 `settleMs` 去抖**：
   - **`alternate` 模式强制降级**：当用户在开启了 OSC 133 的 shell 中进入 `nvim` / `btop` / `herdr`，外层 shell 停留在 `phase = 'executing'` 且退出 TUI 前永不发出 `133;D/A`；或以 `herdr`/`tmux` Profile 直接启动时后台 pane 可能透传干扰事件。因此**只要 `bufferType === 'alternate'`，`waitForIdle` 一律忽略 `integrationActive`，强制降级为静默等待（取 `settleMs > 0 ? settleMs : 800`）**。
   - **已空闲即时收敛**：在 `bufferType === 'normal'` 且 `integrationActive === true` 时，若调用 `waitForIdle: true` 当下已满足 `phase === 'prompt'`，立即以 `reason: 'idle'` 返回，不空等超时。
   - **`settleMs` 入场即计时 + 定时器边界轻量指纹去抖（零 chunk 热路径开销）**：
     - 当 `settleMs > 0`（或 `waitForIdle` 降级静默等待）时，**进入等待即刻启动初始 `quietTimer`**（修复旧 `observer.ts` 在无后续输出时空等 5s `timeout` 的问题）。
     - `pty.onData` / `notifyObservers` 热路径**仅递增 `seq` 与置 `dirty = true`，绝不在每个 chunk 上调用 `screen.readText()`**（避免 `npm install` 等高吞吐输出下的 CPU 抖动）。
     - 仅在定时器边界（`quietTimer` 到期点，或最小 `100ms` 节流检查点）计算一次**轻量视口指纹**（当前底页 `rows` 行文本哈希 + `baseY` + 钳制后 `cursorX`/`cursorY`）：若自上次采样后无 `dirty`，或虽有 `dirty` 但视口/光标指纹未发生可见变化（如 Windows ConPTY 重绘空帧、`\x1b[?25l/h` 光标闪烁、标题刷新），直接判定静默收敛（`reason: 'quiet'`）；若指纹有实质变化，则更新基线指纹并顺延下一静默窗口（总时长受 `timeoutMs` 硬上限保护）。

### 4.3 多信号敏感输入检测（`SensitivePromptDetector`）

为彻底消除“浏览含 `Password:` 的源码/测试日志/历史滚屏误报锁死终端”与“中文 Linux `sudo` 漏报”：

1. **严格限定光标活跃行前缀**：仅提取当前光标所在物理行（`baseY + buffer.cursorY`）从列 `0` 到 `Math.min(cols, buffer.cursorX)` 的前缀子串做匹配，**绝不扫描屏幕尾部多行历史**。一旦密码输入完成换行或日志滚过，旧文本立即脱离光标前缀。
2. **状态与缓冲模式排除**：
   - 当 `bufferType === 'normal'` 且 `osc.phase === 'prompt'`（已明确回到用户 Shell 提示符）时，直接返回 `false`；
   - 当 `bufferType === 'alternate'`（如 `nvim` / `less` 浏览代码）时，普通代码区行不判定为 shell 密码提示；即便在 Phase 2 命中敏感输入护栏，也**仅阻断 `text` / `paste` / `Enter`，始终允许发送 `{ type: 'key', key: 'Ctrl+C' | 'Escape' }` 中断信号**，确保交互永不死锁。
3. **中英双语行尾锚定规则**（前缀 `trimEnd()` 后必须以半角/全角冒号 `[:：]` 结尾）：
   - `sudo` / `su` / `doas`：`/\[sudo\][^\r\n]*?(?:password|密码)[^\r\n]*[:：]$/iu`、`/^(?:Password|密码)\s*[:：]$/iu`、`/\bdoas\s*\([^)]+\)\s*password\s*:$/iu`
   - `ssh` / `gpg` / 凭据提示：`/(?:passphrase|password)\s+for\b[^\r\n]*[:：]$/iu`、`/\b[\w.-]+@[\w.-]+'s password\s*:$/iu`、`/\bEnter (?:PIN|OTP|passcode|verification code)\b[^\r\n]*[:：]$/iu`

### 4.4 MCP 工具契约与权限/插件/摘要门禁（最终收口版）

#### 公共门禁（所有终端 MCP 工具共享）

1. **`atelier.terminal` 插件启停双重门禁**：
   - 注册期：`Boolean(host.terminals && host.projectId) && (!host.isPluginEnabled || host.isPluginEnabled('atelier.terminal', host.projectId))`；
   - 执行期（含 Phase 2 `await host.approve(...)` 返回后）：复核 `host.isPluginEnabled('atelier.terminal', host.projectId)`，若已停用立即抛出 `new AppError('PLUGIN_DISABLED', '内置终端插件已停用。', 403)`。
2. **会话强隔离与脱敏**：
   - 所有调用绑定 `host.run.sessionId`，经 `TerminalManager.owned(sessionId, terminalId)` 强校验；
   - 输出文本一律经 `redactSecrets(text, 'diagnostic')` 清洗，单次 `text` 上限 `24,000` 字符；
   - `server/infra/tools/output-context.ts` 对超过 `6,000` 字符的回执保留完整结构化 JSON 元数据头并附 `read_tool_output` 分页指引，绝不产出残缺 JSON 字符串。

#### Tool 1：`terminal_list`（只读，`readOnlyHint: true`）

- **暴露条件**：公共门禁 + `(host.allowed('read') || host.allowed('command'))`。
- **输入**：`{}`
- **输出**：当前 `sessionId` 内所有保留终端（`isTerminalRetained(state)`）列表：
  - `terminalId`, `shellName`, `title?`, `state`, `cols`, `rows`, `initialCwd`, `liveCwd`, `remoteHost`, `bufferType`, `commandPhase`, `lastExitCode`, `exitCode`, `awaitingPasswordPrompt`, `createdAt`

#### Tool 2：`terminal_snapshot`（只读，`readOnlyHint: true`，一步到位取代 `terminal_read` + `terminal_wait`）

- **暴露条件**：同 `terminal_list`。
- **输入**：
  - `terminalId?: uuid`（会话内仅 1 个终端时可省略自动选中）
  - `view?: 'tail' | 'viewport'`
  - `maxLines?: int (1..500, default 120)`
  - `settleMs?: int (0..5000, default 0)`（`0` 且无 `pattern`/`waitForIdle` 时立即快照；`> 0` 时入场即启动定时器，等待视口指纹静默收敛）
  - `pattern?: string (1..200)` + `isRegex?: boolean`（在折叠前清洗文本上匹配；初始屏幕已命中则立即返回 `'matched'`）
  - `waitForIdle?: boolean`（`normal` 缓冲且 OSC 激活时等待 `D`/`A`，已处于 `'prompt'` 立即返回 `'idle'`；无 OSC 或 `alternate` 缓冲自动降级为 `settleMs || 800` 静默等待）
  - `timeoutMs?: int (100..30000, default 5000)`
- **输出**：
  - `terminalId`, `shellName`, `title?`, `state`, `reason`（`'immediate' | 'matched' | 'idle' | 'quiet' | 'exited' | 'awaiting_password' | 'timeout'`）, `matched`, `bufferType`, `cols`, `rows`, `cursor`, `liveCwd`, `remoteHost`, `commandPhase`, `lastExitCode`, `awaitingPasswordPrompt`, `totalLines`, `returnedLines`, `collapsedBlankLines`, `truncated`, `text`

#### Tool 3：`terminal_input`（Phase 2，受控写入，`readOnlyHint: false`）

- **暴露与执行门禁**：
  - 公共门禁 + `host.run.mode === 'edit'`（执行时经 `host.getCurrentRun?.().mode === 'edit'` 二次复核）+ `host.allowed('command')` + `!host.run.retryOf`；
  - **仅限主 Agent 调用**：若 `host.getTool(toolCallId).subagentId` 存在，拒绝执行（防止多并发子代理向同一人工 PTY 交叉写入按键）；
  - 目标终端必须已附着启动且存活（`isTerminalRunning(record, observedExit) && Boolean(entry.process)`；若仍处于 `'awaiting-attach'` 或 `'exited'`，明确返回 `TERMINAL_NOT_RUNNING`）。
- **输入**：
  - `terminalId?: uuid`
  - `actions: Array<TextAction | PasteAction | KeyAction | WaitAction>`（1..20 步，总文本字节上限 16KB）
    - `{ type: 'text', value: string }`
    - `{ type: 'paste', value: string }`（当 `modes.bracketedPasteMode === true` 时剥离内嵌 `\x1b[200~`/`\x1b[201~` 防逃逸并包裹 `\x1b[200~...\x1b[201~`）
    - `{ type: 'key', key: 'Enter' | 'Tab' | 'Escape' | 'Backspace' | 'Up' | 'Down' | 'Left' | 'Right' | 'Home' | 'End' | 'PageUp' | 'PageDown' | 'Space' | 'Ctrl+C' | 'Ctrl+D' | 'Ctrl+Z' | 'Ctrl+L' }`（方向键与 `Home`/`End` 按 `modes.applicationCursorKeysMode` 自动切换 SS3 `\x1bOA..F` 与 CSI `\x1b[A..F`）
    - `{ type: 'wait', ms: int (50..5000) }`
  - `settleMs?: int (0..5000, default 500)`
  - `timeoutMs?: int (100..30000, default 5000)`
- **审批与安全护栏（不动全局 `PermissionService.canAutoAllow`）**：
  - **工具入口局部裁决**：为避免修改全局 `PermissionService.canAutoAllow` 误伤 `browser-tools`、`workbench-action-tools` 与外部 MCP 在 `trusted` 档位下的人工确认护栏，仅在 `terminal_input` 入口判断：当 `!host.native` 时调用 `await host.approve({ toolCallId, kind: 'command', command: formattedActionsPreview, reason }, signal)`（在 `approval` 与 `auto_edits` 档位下逐批弹审批卡展示目标终端与可读动作清单，`approvalMode === 'automatic'` 自动放行；`trusted` 本机信任档位 `host.native === true` 与原生 `Bash` 对齐免弹窗）。
  - **三段式密码阻断（防 120s 审批挂起 TOCTOU）**：在发起 `host.approve` **之前**、审批通过唤醒**之后**（复核 `verifyDispatch()` + `assertEnabled()` + 终端运行态），以及 `actions` 每步 `Enter`/`wait` **之间**均检测 `awaitingPasswordPrompt`；一旦命中非中断输入，立即停止写入剩余步骤并返回最新快照与 `reason: 'awaiting_password'`，引导用户在右侧终端面板直接输入密码。

---

## 5. 安全与权限边界汇总

1. **会话与插件双重隔离**：`TerminalManager.owned(sessionId, terminalId)` 防跨会话越权；`isPluginEnabled('atelier.terminal', projectId)` 在注册期与执行期双重拦截已停用插件。
2. **凭据脱敏与密码零入模**：输出经 `redactSecrets(text, 'diagnostic')` 清洗；光标行前缀密码提示拦截确保 `sudo`/SSH/GPG 密码只由人类在前端 `xterm` 输入；`paste` 动作过滤内嵌 `\x1b[201~` 防 Bracketed Paste 逃逸。
3. **权限档位零越权**：`readonly` 模式、无 `command` 能力的绑定智能体及后台子代理均无法调用 `terminal_input`；不改动全局 `PermissionService.canAutoAllow`。
4. **防 DoS 与流控**：单条 OSC 语义处理上限 4KB；`settleMs` 去抖在定时器边界采样（chunk 热路径 `O(1)` 零读屏）；`terminal_snapshot` 单次等待上限 30s 且严格绑定 `AbortSignal`；`terminal_input` 单批上限 20 步 / 16KB。

---

## 6. 分阶段实施与 TDD 验证计划

### Phase 1（只读观测完整版 — 优先交付）

1. 在 `shared/plugins/types.ts` 与 `shared/plugins/manifests/tools.ts` 补齐 `'terminal'` MCP 工具组声明。
2. 新增 `server/modules/terminal/agent/osc-tracker.ts` 与 `prompt-detector.ts`（TDD 覆盖 OSC 133/633/7 解析、OSC 7 远端 host 隔离与 Windows 盘符还原、OSC 633 `\x3b` 转义、中英双语光标行前缀密码提示与代码/历史日志防误报）。
3. 升级 `screen.ts` 与 `server/modules/terminal/agent/observer.ts`（接入 `parser.registerOscHandler`、1-based `cursorX` 钳制、`modes` 暴露、`viewport` `[rows X..Y blank]` 与 `tail` `(N blank lines)` 双坐标系折叠、折叠前 `pattern` 匹配、`alternate` 模式 `waitForIdle` 强制降级、入场启动 `quietTimer` + 定时器边界视口指纹去抖），保持 `manager.ts <= 800` 行、`agent.ts` 零改动。
4. 升级 `terminal-tools.ts` 收口为 `terminal_list` + `terminal_snapshot`（补齐 `atelier.terminal` 插件双重门禁），并在 `server/infra/tools/output-context.ts` 补齐超 6,000 字符结构化元数据摘要保护。
5. 全量通过 `npm run check`（含 `check:architecture`、`check:deps`、`check:type-safety`、`tsc`）与全部 `tests/terminal-*.test.ts`。

### Phase 2（受控双向交互 — 待 Phase 1 验收后启动）

1. 新增 `server/modules/terminal/agent/input-driver.ts`（`applicationCursorKeysMode` SS3/CSI 切换、`bracketedPasteMode` 安全包裹、三段式敏感提示阻断与 `Ctrl+C`/`Escape` 逃生放行）。
2. 在 `terminal-tools.ts` 接入 `terminal_input`（主 Agent + `edit` + `allowed('command')` + `!host.native` `host.approve(kind: 'command')` + 审批唤醒后 TOCTOU 复核）。
3. 前端终端标签页增加轻量化状态指示（如实时 `liveCwd` / Agent 交互提示，用户可随时按键接管）。
4. 全量 TDD 单测 + `npm run check` + 真实 Electron 窗口联调验收。

---

## 7. 已敲定的架构评审决策（Resolved Decisions）

1. **工具命名一步收口**：当前分支尚未合入主线，检索全仓无外部/历史持久化依赖，Phase 1 直接移除过渡性的 `terminal_read` / `terminal_wait`，收口为 `terminal_list` + `terminal_snapshot`。
2. **Phase 2 审批粒度与 `trusted` 局部对齐**：在 `approval` 与 `auto_edits` 档位下采用“按每次 `terminal_input` 批处理调用（1..20 步）审批”，不做跨调用标签页免审缓存（防止首步低风险按键获批后在同一终端的 `ssh` 会话内零审批执行高危命令，同时遵守运行中途实时切换审批档位的契约）；`trusted`（`host.native === true`）在 `terminal_input` 入口局部免弹窗，**严禁修改全局 `PermissionService.canAutoAllow`**。
3. **Shell Integration 零侵入策略**：Phase 1 严格采用 `@xterm/headless` `parser.registerOscHandler` 被动解析已有 OSC 133/633/7 + 静默降级，不注入或篡改用户 `~/.zshrc` / `ZDOTDIR`；后续若评估可选自动注入，仅允许针对 `kind === 'shell'` 的直启 shell 另立开关与 ADR，绝不对 `herdr`/`tmux`/`zellij`/`screen` 复用器注入。
