# ADR：共享人工终端的 Agent 结构化观测与受控交互架构

- **日期**：2026-12-24
- **状态**：已定稿（Phase 1/2 实施依据）
- **关联文档**：`docs/agent-terminal-architecture-design.md`、`docs/decisions/2026-11-26-terminal-workbench.md`、`docs/decisions/2026-12-06-unified-native-execution-and-approval.md`
- **涉及模块**：`server/modules/terminal/`、`server/modules/runs/mcp-tools/terminal-tools.ts`、`server/infra/tools/output-context.ts`、`shared/plugins/`

---

## 1. 问题与范围

Atelier 已提供无状态原生 `Bash` 工具（适合单次命令与精确退出码采集）以及右侧会话级人工终端（`node-pty@1.1.0` + `@xterm/headless@6.0.0` + 前端 `@xterm/xterm@6.0.0`）。在真实协作场景中，Agent 需要观测乃至受控操作人工终端中已建立的长驻服务、虚拟环境、`ssh` 会话与全屏 TUI（`nvim`、`herdr`、`tmux`、`btop`），但首版最小只读原型（`05b3d262`）与初版草案（`424b599a`）经源码级架构评审暴露出以下关键技术问题：

1. **全屏 TUI 空白噪声与坐标系失配**：`161×61` 的 `nvim`（`alternate` 缓冲）中间存在数十行空白行，同时 `@xterm/headless` 的 `buffer.cursorX` 在行末待折行态可达 `cols`（`1-based` 直接 `+1` 会越界至 `cols + 1`），且折叠空行在 `viewport`（视口网格）与 `tail`（历史滚屏）下对行号语义影响完全不同。
2. **语义边界缺失与静默等待缺陷**：纯 `quietMs` 无法区分静默编译与回到 Prompt；同时现行 `observer.ts` 仅在收到**新** `output` 事件后才启动 `quietTimer`（若调用前已输出完毕会空等 5s 超时），而在 Windows ConPTY 或带时钟刷新的 TUI 下又会被纯控制序列无限重置。
3. **长回执被 6KB 通用摘要器破坏结构**：`server/modules/runs/mcp-tools/index.ts` 对自定义工具结果执行单行 `JSON.stringify` 后交由 `output-context.ts`（`inlineOutputLimit = 6000`）截断，一旦快照超过 6,000 字符，单行 JSON 会被首尾硬切为残缺文本，丢失 `cursor`、`commandPhase` 等结构化字段。
4. **工程门禁与权限/插件边界约束**：
   - `server/modules/terminal/manager.ts` 已达 **792 / 820 行**，`server/infra/agent/agent.ts` 已达 **848 / 850 行**，且 `terminal` 已单向依赖 `runs/index.ts`；
   - `atelier.terminal` 属于 `toggleable: true` 内置插件，缺少与 `atelier.browser` 对齐的注册期 + 执行期双重停用门禁；
   - 全局 `PermissionService.canAutoAllow` 有意不对 `executor === 'native-v1'`（`trusted` 档位）自动放行，以保留 `browser-tools` 等高风险 UI/外部交互弹窗，不能通过修改全局 `PermissionService` 来适配终端输入。

**范围**：定义进程内共享终端的 Agent 观测（Phase 1：`terminal_list` + `terminal_snapshot`）与受控交互（Phase 2：`terminal_input`）完整技术契约、模块边界与安全护栏；不改变现有前端 WebSocket 终端流控协议与原生 `Bash` 执行链路。

---

## 2. 查阅来源

- **仓库锁定依赖与本机实测（Node 24 + `@xterm/headless@6.0.0` + `node-pty@1.1.0`）**：
  - `node_modules/@xterm/headless/typings/xterm-headless.d.ts`：核查 `Terminal.modes: IModes`（公开稳定属性 `bracketedPasteMode`、`applicationCursorKeysMode`）、`IBuffer.cursorX`（`0..cols` 含 `cols`）与 `IBuffer.cursorY`（`0..rows-1` 相对 `baseY`）、`IParser.registerOscHandler(ident, callback)`。
  - 本机隔离脚本实测验证：`write('\x1b[?2004h\x1b[?1h')` 后 `t.modes.bracketedPasteMode === true` 且 `t.modes.applicationCursorKeysMode === true`；10 列终端写满 10 字符后 `cursorX === 10`；跨 chunk 写入 `\x1b]133;A\x07`、`\x1b]633;P;Cwd=/tmp/test\x1b\\`、`\x1b]7;file://host/path\x07` 时 `t.parser.registerOscHandler` 均按序精确触发回调。
- **VS Code Terminal Shell Integration**：`microsoft/vscode`，OSC 633（`A`/`B`/`C`/`D;exitCode` 及 `P;Cwd=` 的 `\x3b`/`\\` 属性转义规范）与 FinalTerm OSC 133 / OSC 7 `file://host/path` URL 规范。
- **Cline / `terminal-use` / CoWork OS 工具面范式**：语义标记优先 + 无头终端静默降级；将碎片化 `read` + `wait` 合并为带 1-based 光标与模式元数据的 `snapshot`，将按键/文本/粘贴编排为受控批处理 `input`。
- **仓内既有实现对照**：`server/modules/runs/mcp-tools/browser-tools.ts`、`ticket-tools.ts`、`schedule-tools.ts`（插件双重门禁与审批调用模式）、`server/infra/agent/permissions.ts`、`server/infra/tools/output-context.ts`、`scripts/checks/import-boundaries.mts`、`.dependency-cruiser.cjs`。

---

## 3. 候选对比

| 决策维度                       | 候选方案                                                                                                                                                                             | 结论       | 理由                                                                                                                                                                                                                |
| :----------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **OSC 解析实现**               | A. 手写 4KB 字节流状态机 `oscTracker.feed(chunk)`<br>B. 复用 `@xterm/headless` `parser.registerOscHandler(7\|133\|633)`                                                              | **采纳 B** | `@xterm/headless` 已启用 `allowProposedApi: true`，内置完整 ECMA-48 解析器，天然处理跨 chunk `ST`（`\x1b\\`）、`CAN`/`SUB` 中断并与异步 `screen.write(chunk)` 保持严格同一时序，符合 `AGENTS.md` 成熟方案优先原则。 |
| **空行折叠格式**               | A. 全部使用 `... [rows X..Y blank] ...`<br>B. 全部使用 `... (N blank lines) ...`<br>C. `viewport` 用 `[rows X..Y blank]`，`tail` 用 `(N blank lines)`                                | **采纳 C** | `viewport`（全屏 TUI）行号与 `cursor.row`（`1..rows`）同属物理视口坐标系，标注行区间可直接消除定位心算；`tail` 含滚出视口的历史行，若印行区间会与视口 `cursor.row` 混淆。                                           |
| **`settleMs` 抗假输出去抖**    | A. 每次 `pty.onData` chunk 同步跑 `screen.readText()` 比对<br>B. 热路径仅置 dirty，仅在定时器到期边界采样轻量视口/光标指纹                                                           | **采纳 B** | 高吞吐命令（如 `npm install`）每秒上百个 chunk，逐 chunk 读屏会阻塞事件循环；定时器边界采样把热路径开销降为 `O(1)`，同时有效过滤 ConPTY 空重绘与 `\x1b[?25l/h` 光标闪烁。                                           |
| **敏感密码提示检测**           | A. 扫描屏幕尾部多行匹配 `Password:` 等正则<br>B. 仅匹配光标当前行 `0..cursorX` 前缀 + 行尾冒号锚定（含中文 `密码：`）+ 排除 `osc.phase === 'prompt'`                                 | **采纳 B** | A 在浏览含 `Password:` 的源码/测试日志或历史残留行时会误报甚至锁死输入，且漏判中文 Linux `[sudo] user 的密码：`；B 兼顾高精度与双语覆盖，并在 Phase 2 保留 `Ctrl+C`/`Escape` 中断能力。                             |
| **Phase 2 `trusted` 审批对齐** | A. 修改全局 `PermissionService.canAutoAllow` 放行 `native-v1`<br>B. 不动全局 `PermissionService`，在 `terminal_input` 入口按 `!host.native` 局部调用 `host.approve(kind: 'command')` | **采纳 B** | A 会连带绕过 `browser_click`、`workbench-action-tools` 与外部受控 MCP 在 `trusted` 模式下刻意保留的弹窗护栏；B 局部对齐且保持每次批处理审批（不做跨调用标签页免审缓存）。                                           |
| **Shell Integration 注入**     | A. Phase 1 自动劫持 `ZDOTDIR` / `--rcfile` 注入脚本<br>B. Phase 1 零侵入被动解析 + 静默降级                                                                                          | **采纳 B** | 终端支持 `herdr`/`tmux`/`zellij` 复用器及 4 种 Windows Shell，强注 `ZDOTDIR` 易污染复用器子进程并与用户自定义 `.zshenv`/p10k 冲突；被动解析 + 可靠降级风险最低。                                                    |

---

## 4. 结论与理由

1. **子目录模块化与零环边界**：在 `server/modules/terminal/agent/` 下组织 `osc-tracker.ts`、`prompt-detector.ts`、`observer.ts` 与 Phase 2 `input-driver.ts`。`TerminalManager` 的 HTTP `list()` 维持 `TerminalListResponse`（`z.strictObject`）不变，另设薄委托方法服务 `TerminalToolService`，确保 `manager.ts <= 800` 行且 `server/infra/agent/agent.ts` **0 新增行**；`server/modules/runs/**` 严禁（含 `import type`）导入 `#server/modules/terminal/*`。
2. **工具面一步收口与插件门禁**：Phase 1 直接将未合入主线的 `terminal_read` / `terminal_wait` 收口为 `terminal_list` + `terminal_snapshot`；补齐 `atelier.terminal` 插件在注册期与执行期的 `isPluginEnabled` 双重校验，并在 `shared/plugins/types.ts` 与 `manifests/tools.ts` 登记 `'terminal'` MCP 工具组。
3. **6KB 回执摘要保护**：在 `server/infra/tools/output-context.ts` 的 `customOutputSummary` 中专门处理终端快照/交互工具，超 `6,000` 字符时保留结构化 JSON 元数据字段并提供 `read_tool_output` 分页指针。
4. **Phase 2 受控交互护栏**：`terminal_input` 限定主 Agent、`run.mode === 'edit'`、`host.allowed('command')`、`!run.retryOf` 且目标 PTY 处于 `running` 态；支持基于 `terminal.modes` 的 DECCKM（SS3/CSI）按键切换与防逃逸 Bracketed Paste，并在审批前、120s 审批唤醒后及步间执行三段式密码提示阻断。

---

## 5. 验证与回退

### 验证计划

1. **静态门禁**：`npm run check`（`check:architecture` 校验 `manager.ts`/`agent.ts` 行数上限与 `ROOT_FILE_ALLOWLIST`，`check:deps` 校验零循环依赖，`check:type-safety`、`check:i18n`、全仓 `tsc`）与 `npx prettier --check` 全绿。
2. **单元与集成测试**：
   - 跨 chunk OSC 133/633/7 解析、远端 SSH host `OSC 7` 隔离、Windows `file:///C:/...` 还原、OSC 633 `\x3b` 转义；
   - `nvim` 61 行 `alternate` 视口 `[rows X..Y blank]` 折叠与 `normal` 滚屏 `(N blank lines)` 折叠、`cursorX === cols` 钳制、折叠前 `pattern` 防假阳性；
   - `alternate` 模式 `waitForIdle` 自动降级、无新输出时 `settleMs` 入场即计时、ConPTY 空控制序列在定时器边界指纹去抖下不超时；
   - 中英双语光标行密码提示检测（覆盖 `[sudo] user 的密码：` 且不误判代码正文/历史行）、`atelier.terminal` 插件停用 `403 PLUGIN_DISABLED` 拦截、超 6,000 字符回执结构化摘要保留。
3. **桌面联调（Phase 2）**：在隔离 `ATELIER_DATA_DIR` 的真实 Electron 窗口中核验 `herdr` / `nvim` / `zsh` 观测、审批弹窗与 `sudo` 人工接管。

### 回退条件

- 若 Phase 2 `terminal_input` 在特定复用器或第三方 TUI 下出现按键兼容问题，可独立移除 `terminal_input` 注册项回退至纯只读 Phase 1（`terminal_list` + `terminal_snapshot`），无任何 SQLite Schema 变更或持久化状态迁移负担。
- 若需整体回退 Agent 终端能力，可在 `server/modules/runs/mcp-tools/index.ts` 移除 `registerTerminalTools` 并还原 `terminal/agent/` 子目录，不影响右侧人工终端本身的 HTTP/WebSocket 运行。
