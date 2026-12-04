# Linux / macOS / Windows 三端跨平台改造方案与架构决策

状态：架构设计完成（待按阶段落地）；目标分支基线 `chore/path-aliases-and-dep-guard`（Node `24.21.0`、Electron `45.4.1`、`@anthropic-ai/claude-agent-sdk@0.3.332`、`node-pty@1.1.0`、`@napi-rs/keyring@2.1.2`）。本文档取代或扩展早期仅覆盖候选归档验证的 [Windows 与 macOS 候选包](./2026-11-20-desktop-platform-packaging.md) 与仅覆盖 Linux 用户级切换的 [Linux 用户级桌面一键更新](./2026-11-29-local-desktop-update.md)，作为全仓三端演进的单一架构依据。

---

## 一、问题与范围

### 1.1 用户目标与业务边界

Atelier 当前在 Linux x64 桌面环境完成了核心功能闭环（原生 Agent SDK 执行、内置 RTK、受控命令与 Skill 沙盒、终端工作台、Git 多提交与工作树、桌面托盘与本地一键更新），但大量运行时逻辑、桌面宿主和打包发布流水线硬编码了 Linux/POSIX 假设。目标是在**不破坏现有 Linux x64 验收基线与安全边界**的前提下，将 Atelier 演进为 Linux x64、macOS（Apple Silicon `arm64` 优先，兼顾 `x64`）与 Windows x64 三端可用的桌面工作台，并建立可持续的三端打包、更新与 CI 门禁。

### 1.2 全仓现状盘点（已读源码事实）

以下清单均来自对当前工作区源码的直接检索与通读，标注精确文件路径与行号：

#### （1）受控命令沙盒与 `bwrap` 耦合

| 文件路径 | 精确行号 | 现状与耦合细节 |
| --- | --- | --- |
| `server/infra/tools/commands.ts` | L17-26, L80-87, L101-138, L161-175 | `commandsAvailable()` 硬拦截 `process.platform !== 'linux'`（L80）并执行 `spawnSync('bwrap', ...)` 探测 `/usr/bin/true`（L81-85）；`runCommand()` 挂载 `/usr`、`/bin`、`/lib`、`/lib64`、`/proc`、`/dev`、`/tmp`、`/home`、`/opt/node` 并通过 `--ro-bind /dev/null` 与 `--tmpfs` 遮蔽敏感文件（L42-50, L101-130），以 `/bin/sh -c` 启动（L131），超时/中止时调用 `process.kill(-child.pid, 'SIGTERM'/'SIGKILL')`（L165, L171）。 |
| `server/infra/skills/package-execution.ts` | L40-49, L83-98, L159-237, L252-261 | `runPackagePython()` 硬拦截 `process.platform !== 'linux'`（L83）与 `/usr/bin/python3`（L91）；内嵌 Python bootstrap 强制使用 `socket.AF_UNIX` 连接 `/broker/http.sock`（L40-44）；通过 `bwrap --unshare-all --cap-drop ALL --ro-bind ...` 挂载 `/skill`、`/state`、`/output` 及 `/broker/http.sock`（L159-229）；终止时调用 `process.kill(-child.pid, 'SIGKILL')`（L257）。 |
| `server/infra/skills/search-broker.ts` | L153, L158-169, L313-332 | `startSearchSkillBroker()` 在临时目录创建 `join(directory, 'http.sock')`（L153），以 `http.createServer().listen(socketPath)` 监听 Unix Domain Socket（L158, L315），随后执行 `chmod(socketPath, 0o600)`（L326-327）。 |
| `server/modules/runs/mcp-tools/schedule-tools.ts` | L37, L48, L64 | `create_scheduled_task` 工具描述硬编码说明脚本任务在「host user's login Bash environment」运行而非「run_command's bubblewrap sandbox」，并举例 `systemctl/systemd`（L64）。跨平台后需同步将描述泛化为平台中性的命令沙盒与宿主 Shell 语义。 |
| `server/modules/runs/acceptance/html.ts`（补充发现） | L15, L54-89, L184-266, L377 | 除上述 4 处外，HTML/PDF 验收同样硬依赖 `/usr/bin/bwrap`（L15）、`/usr/bin/timeout`（L68）、`/usr/bin/prlimit`（L79, L191）、`/usr/bin/pdfinfo`（L184, L254）、`/usr/bin/pdftoppm`（L184, L266）及 `process.platform !== 'linux' \|\| process.arch !== 'x64'`（L377）。需纳入二期或明确声明仅 Linux/按能力降级。 |

#### （2）终端 PTY 与 Shell 耦合

| 文件路径 | 精确行号 | 现状与耦合细节 |
| --- | --- | --- |
| `server/modules/terminal/process.ts` | L56-62, L68-83, L93-125 | Shell 探测仅检查 `[options.shell ?? loginShell, '/bin/bash', '/bin/sh']` 并要求 `isAbsolute(candidate)` 与 `accessSync(candidate, constants.X_OK)`（L74-82），Windows 下 `userInfo().shell` 恒为 `null` 且无 `/bin/bash` 会直接抛 `TERMINAL_UNAVAILABLE`；环境变量未过滤 Windows 大小写无关的 `Path`/`PATH` 冲突（L56-57）；`node-pty` `spawn()` 未区分 ConPTY 参数（`useConpty`、Windows `encoding` 与参数格式，L94-102）；`kill(signal)` 直接透传 POSIX 信号（L120）。 |
| `server/modules/terminal/manager.ts` | L612-625 | `closeEntry()` 按固定 POSIX 阶梯发送 `SIGHUP` → 2s 后 `SIGTERM` → 3s 后 `SIGKILL`（L622-624）。Windows `node-pty` ConPTY 对 `kill(signal)` 忽略信号名或触发直接销毁，且部分子进程无法仅靠单次 `kill()` 释放句柄。 |
| `server/app.ts` | L118-128 | `TerminalManager` 的 `supported` 硬编码 `nativeExecution && process.arch === 'x64'` 与 `process.platform !== 'linux' \|\| process.arch !== 'x64'`（L121, L124），导致 macOS arm64 与 Windows 即使具备 `node-pty` 也无法开启终端。 |
| `scripts/linux/terminal-resources.mts` | L17-18, L29-44, L50-54, L90-112 | 硬编码只收取 `build/Release/pty.node` 且用 ELF 魔数 `0x7f ELF` 校验 Linux x64（L99-106）。**关键隐患**：`node-pty@1.1.0` 在 macOS 额外依赖 `spawn-helper`（且官方 npm 包中 `prebuilds/darwin-*/spawn-helper` 存在 `0644` 缺执行位缺陷），在 Windows 依赖 `conpty.node` / `conpty_console_list.node`（及 `winpty-agent.exe` 回退）。 |

#### （3）进程树、IPC 与 POSIX 文件语义耦合

| 类别 | 文件路径与精确行号 | 现状与跨平台冲突 |
| --- | --- | --- |
| **进程组强杀 `process.kill(-pid)`** | `server/infra/tools/commands.ts:165,171`<br>`server/infra/skills/package-execution.ts:257`<br>`server/modules/schedules/script-runner.ts:106-117,149`<br>`desktop/host/lifecycle/runtime.mts:52,156`<br>`scripts/evals/harness.mts:418,497` | Windows 不支持负数 PID 进程组信号（`process.kill(-pid)` 抛 `ESRCH`/`ENOSYS`），且 `detached: true` 在 Windows 会弹出控制台窗口或脱离父作业。`script-runner.ts`（L109）和 `runtime.mts`（L53）在 Windows 仅 `process.kill(pid)` 会遗留孙进程（如 `cmd.exe` / `bash.exe` 派生出的子进程）。 |
| **`/proc` 进程树与会话隔离** | `server/infra/agent/harness-process.ts:91,134,170,213-215,398` | 依赖 `/proc/<pid>/stat` 与 `/proc/<pid>/task/<tid>/children` 追踪原生 SDK 后代；非 Linux 自动降级为 `containment: 'child-only'`（L126, L358）。macOS 可用 `pgrep`/`ps` 组追踪，Windows 需 Job Object 或 `taskkill /T /F`。 |
| **Unix Domain Socket (`.sock`)** | `shared/desktop/local-update.ts:16`<br>`desktop/host/lifecycle/local-update.mts:30,104-122`<br>`server/infra/skills/search-broker.ts:153,315,327` | `local-update.mts` 检查 `folder.uid`、`mode & 0o077`、`previous.isSocket()` 和 108 字节 `sun_path` 上限（L105-115）；Windows Node `net.createServer` 应使用 Named Pipe `\\.\pipe\<hashed-name>` 且无法对其 `lstat`/`chmod`/`unlink`。 |
| **`O_NONBLOCK` / `O_NOFOLLOW` / `O_DIRECTORY` / `O_PATH` / `/proc/self/fd`** | `server/modules/git/git-safe-io.ts:10-13`<br>`server/modules/git/worktree/snapshots.ts:81,268`<br>`server/modules/runs/plan/proposal-sdk.ts:102,133-134,158,206`<br>`server/modules/git/commit-journal.ts:67,95,293`<br>`server/modules/git/commit-plan/execution.ts:222,296`<br>`server/modules/git/commit-plan/recovery.ts:285,293`<br>`server/modules/sessions/owned-files.ts:50,76,100,173`<br>`server/infra/attachments/artifacts.ts:53,70-76`<br>`server/infra/attachments/files.ts:117`<br>`server/infra/tools/bash-log-capture.ts:20-25,74,139,144,264,337`<br>`server/infra/agent/native-harness.ts:76`<br>`server/infra/skills/local-catalog.ts:29`<br>`server/infra/rtk/builtin.ts:47`<br>`server/data-migration.ts:72`<br>`desktop/browser/downloads.mts:257` | Windows 上 `fs.constants.O_NONBLOCK`、`O_NOFOLLOW`、`O_DIRECTORY` 可能为 `undefined`（按位或变为 `0` 或在 `open()` 传目录 flag 时报 `EISDIR`/`EINVAL`）；更严重的是 **6 个核心模块直接拼装 Linux 专属路径 `/proc/self/fd/${fd}`（及 `O_PATH = 0x200000`、`fdinfo`）**，在 macOS 和 Windows 上均不存在 `/proc`！ |
| **`chmod` 与权限位** | 全仓 114 处（如 `server/store.ts:96`、`server/data-migration.ts:132,399`、`server/infra/attachments/files.ts:434`、`server/infra/skills/search-broker.ts:327`、`server/modules/git/worktree/snapshots.ts:355`、`server/modules/git/staged-commit.ts:262`） | Windows `chmod` 仅影响只读位，忽略 `0o700`/`0o600`/`0o111`；`server/infra/rtk/builtin.ts:36` 校验 `(stat.mode & 0o111n) === 0n` 在 Windows 必失败。 |
| **`symlink` / `link`** | `server/infra/skills/run-skills.ts:82-86`<br>`server/modules/git/worktree/snapshots.ts:350`<br>`server/infra/attachments/files.ts:451` | Windows 非管理员且未开启开发者模式时，`symlink()` 创建文件符号链接会抛 `EPERM`（目录可用 `'junction'` 免提权，文件需降级复制或硬链接）；`files.ts:451` 用 `link(temporary, target)` 实现 `O_EXCL` 语义，跨卷或某些网络/虚拟文件系统可能报 `EXDEV`/`EPERM`。 |
| **路径分隔符、盘符大小写与 APFS `/private/tmp`** | `server/modules/git/git-cli.ts:112,161-165`<br>`server/modules/git/git-file-discard.ts:59`<br>`server/modules/runs/plan/proposal-sdk.ts:95,121,153,203`<br>`server/infra/attachments/files.ts:61,85`<br>`server/infra/skills/package-execution.ts:56-59,138`<br>`server/modules/schedules/script-runner.ts:29-30,45-56` | 1) macOS 上 `os.tmpdir()` 返回 `/var/folders/...` 或 `/tmp`，而 `realpath('/tmp') === '/private/tmp'`，任何直接比较 `(await realpath(p)) !== p` 若输入未经规范化会误报；2) Windows 上 `git rev-parse --show-toplevel` 返回正斜杠 `C:/repo` 且盘符大小写可能与 Node `resolve()`（`c:\repo`）不一致，导致 `git-cli.ts:162` 的 `root !== top` 误判非仓库；3) Windows NTFS / macOS APFS 默认大小写不敏感，直接 `===` 比较路径或 `relative()` 易误判。 |
| **分散的 `process.platform === 'linux'` 门控** | `server/main.ts:78`、`server/app.ts:50,124,176`、`server/http/runtime-routes.ts:100`、`server/infra/agent/agent.ts:211`、`server/modules/runs/plan/proposal-sdk.ts:63`、`server/modules/runs/side-chat/discussion-sdk.ts:51`、`server/modules/git/commit-journal.ts:95`、`server/modules/git/commit-plan/execution.ts:222`、`server/modules/git/commit-plan/recovery.ts:285`、`server/runtime/session-deletion-runtime.ts:109`、`server/infra/attachments/project-picker.ts:12` | 十余处业务模块直接硬编码 `process.platform === 'linux'`，导致即使底层原语已跨平台，macOS/Windows 仍被顶层开关静默禁用（原生执行、规划模式、侧栏讨论、Git 多提交、终端、内置 RTK）。 |

#### （4）桌面宿主体验与环境耦合

| 文件路径 | 精确行号 | 现状与缺口 |
| --- | --- | --- |
| `desktop/bootstrap/environment.mts` | L37-45, L76-89 | `packagedData` 已区分 Linux `XDG_DATA_HOME` 与非 Linux `app.getPath('appData')`（L39-44），但：1) macOS 从 Finder/Dock 启动时未补全用户 login-shell `PATH`（导致 `git`、Homebrew `/opt/homebrew/bin`、`node`、`python3` 找不到）；2) Windows 未自动探测 Git for Windows `bash.exe` 并注入 `CLAUDE_CODE_GIT_BASH_PATH`；3) 开发态 `resources` 硬编码 `dist/linux/atelier/resources`（L78），`shuntBinary` 硬限 `linux`（L81），`rtkBinary` 仅匹配单一 `rtkRelease`（L87）。 |
| `desktop/main.mts` | L113-117, L223-225, L282-285 | 1) 未在 macOS 安装包含 `Edit` 角色（`copy`/`paste`/`cut`/`selectAll`/`undo`/`redo`）的 `Menu.setApplicationMenu()`，导致 macOS 上 `Cmd+C/V/X/A/Z` 在输入框与 WebView 中失效；2) `window-all-closed`（L282-285）仅看 `desktopTray?.shouldKeepAliveOnAllClosed()`，未按 macOS 惯例（即使未开托盘最小化，关闭最后窗口也不退出应用）处理；3) `activate`（L223-225）仅在 `window && !window.isDestroyed()` 时聚焦，若窗口已被关闭销毁则不会重建窗口。 |
| `desktop/host/lifecycle/tray.mts` & `tray-policy.mts` | `tray.mts:21-24,31-35`<br>`tray-policy.mts:7-8,17-24` | `createTrayIcon()` 对 `darwin` 仅做了 `resize({ width: 18, height: 18 })`（L23），**未调用 `setTemplateImage(true)` 且图标为彩色 PNG**，在 macOS 浅色/深色菜单栏均无法自适应反色；此外 `tray.on('click')` 与 `tray.setContextMenu(menu)` 在 macOS 上会冲突（点击托盘只弹菜单或重复触发）。 |
| `desktop/shortcuts.mts` | L30, L105-132 | 已按 `process.platform === 'darwin' ? 'mac' : 'other'` 区分快捷键映射（L30），但 macOS 上如果应用菜单未注册标准 `Edit` 项，快捷键与原生编辑动作衔接不完整；且 guest 视图中 `Cmd+Q` / `Cmd+H` / `Cmd+W` 需确保不被错误吞掉或漏透传。 |
| `desktop/host/credential-store.mts` & `scripts/desktop-credential-release.mts` | `credential-store.mts:18-23`<br>`desktop-credential-release.mts:7-20` | 已引入 `@napi-rs/keyring@2.1.2` 且预先声明了 `linux-x64`、`win32-x64`、`darwin-arm64` 三个原生包目标；但 `credential-store.mts` 仅配置了 `linux: { store: 'secret-service' }`（L21），尚未验证 macOS Keychain 签名访问提示、未声明 `darwin-x64`（如需 Intel 兼容），且 Windows Credential Manager 单条凭据存在 2560 字节（`CRED_MAX_CREDENTIAL_BLOB_SIZE`）上限需校验。 |
| `desktop/bootstrap/ipc-and-window.mts` | L108 | `bindLocalUpdate` 硬编码 `process.platform === 'linux'`（L108）。 |
| `desktop/host/lifecycle/system-notifications.mts` | L11-21, L29-47 | Electron `Notification` 已跨平台，但 Windows 打包态需设置 `app.setAppUserModelId('app.atelier.desktop')` 否则 Toast 通知不显示或无图标；macOS 需声明通知权限并处理打包态唤醒。 |

#### （5）内置 RTK、三端打包、更新与 CI 现状

| 文件路径 | 精确行号 | 现状与瓶颈 |
| --- | --- | --- |
| `shared/rtk/builtin-rtk.ts` & `server/infra/rtk/builtin.ts` | `builtin-rtk.ts:6-52`<br>`builtin.ts:24-57` | `rtkRelease` 仅锁定单一 `linux`/`x64` 条目（`x86_64-unknown-linux-musl`）；`rtkLauncher` 为 POSIX `#!/bin/sh` 脚本（Windows 原生无 `/bin/sh`，且路径判断 `/*)` 不兼容 `C:\...`）；`builtinRtkAvailable()` 硬编码 `process.platform !== 'linux' \|\| process.arch !== 'x64'` 与 `(stat.mode & 0o111n) === 0n`。 |
| `scripts/linux/package.mts` & `scripts/package-platform-preview.mts` | `package.mts:54-152`<br>`package-platform-preview.mts` | `package.mts`（1443 行）手工组装 Linux 解包目录、tarball、Arch `PKGBUILD`、license 校验、SHA-256 manifest 和 `node-pty`/`better-sqlite3`/`@napi-rs/keyring`/`claude-agent-sdk`/`shunt`/`rtk` 资源；`package-platform-preview.mts` 仅用 `@electron/packager@20.3.0` 生成未签名预览 ZIP 且明确裁剪了 `node-pty`（`terminal-resources.mts:128-143`）。 |
| `scripts/linux/local-update/apply.mts` & `scripts/linux/update-local.mts` | `apply.mts:98-114,148`<br>`update-local.mts:169` | 强依赖 `systemd-run --user`、`gtk-launch`、`.desktop` 文件校验和 `/proc/${old.pid}`，无法在 macOS/Windows 工作。 |
| `.github/workflows/dependency-checks.yml` | L17-88 | 仅有单个 `ubuntu-24.04` job，硬编码 `apt-get install bubblewrap xvfb`、`google-chrome`、`/usr/bin/python3`、`commandsAvailable()` 断言和 `xvfb-run`。 |

### 1.3 事实、假设与待验证环境条件区分

- **已确认事实（已读源码 / 已查官方文档）**：上述全部文件行号与行为均已通过源码通读核实；`node-pty@1.1.0` macOS `spawn-helper` 权限问题、`rtk-ai/rtk` 三端发布资产、Claude Code `CLAUDE_CODE_GIT_BASH_PATH` 规则、`electron-builder` 公证机制均已核对上游文档或 Issue。
- **环境假设**：
  - 当前沙盒开发机为 Linux x64，无法在本地直接运行 macOS Seatbelt、macOS Electron 签名公证或 Windows ConPTY / NSIS 安装包。
  - 目标用户环境：macOS 14+（Apple Silicon 为主）、Windows 10 1903+ / Windows 11 x64（内置 ConPTY）。
- **需在目标机 / CI 验证的条件**：
  - macOS `sandbox-exec` 在当前 macOS 版本的实际拦截行为（含 `/private/tmp`、Homebrew `/opt/homebrew`、Node 24 运行时读取权限）。
  - `node-pty@1.1.0` 在 macOS arm64 与 Windows x64 Node 24.21.0 + Electron 45.4.1 ABI 下的预编译二进制加载与 `spawn-helper` 签名/公证通过率。
  - Windows 上 `better-sqlite3@13.2.0` 与 `@napi-rs/keyring@2.1.2` 在 Electron + 随包 Node 24 下的运行表现及文件锁（`EBUSY`/`EPERM`）行为。

---

## 二、查阅来源

按 `.claude/rules/technical-decisions.md` 要求，区分**官方文档**与**代表性开源实现**，并标注来源性质：

1. **命令沙盒（macOS Seatbelt / Linux bwrap / Windows 隔离）**：
   - OpenAI Codex 沙盒架构说明：[Inside the Codex sandbox](https://openai.com/index/inside-the-codex-sandbox/) 与 `openai/codex` 源码讨论 [openai/codex#215](https://github.com/openai/codex/issues/215)（`codex-cli/src/utils/agent/sandbox/macos-seatbelt.ts` 调用 `/usr/bin/sandbox-exec` + SBPL profile，Linux 使用 bubblewrap + seccomp，Windows 演进到原生进程隔离）。*（查阅文档与 Issue 摘要，未克隆整仓运行）*
2. **终端 PTY（`node-pty@1.1.0` 跨平台）**：
   - macOS `spawn-helper` 缺执行位根因分析：[Fix node-pty Error: posix_spawnp failed on macOS (spawn-helper)](https://getcodeman.com/guides/node-pty-posix-spawnp-failed-macos) 与 `NousResearch/hermes-agent` 实测修复 [NousResearch/hermes-agent#61396](https://github.com/NousResearch/hermes-agent/issues/61396)（确认 `node-pty@1.1.0` npm tarball 内 `prebuilds/darwin-*/spawn-helper` 模式为 `0644`，打包与 staging 必须显式 `chmod 0o755`）。
   - macOS Hardened Runtime 签名约束：[microsoft/vscode#313690](https://github.com/microsoft/vscode/issues/313690)（确认 `spawn-helper` 不可携带多余受限 entitlements，否则会被 `amfid` `SIGKILL`）。
3. **桌面宿主、Git Bash 与系统钥匙环**：
   - Claude Code Windows 环境官方要求：[Advanced setup - Claude Code Docs](https://code.claude.com/docs/en/setup)、[环境变量 - Claude Code Docs](https://code.claude.com/docs/zh-CN/env-vars)、[排查安装和登录问题](https://code.claude.com/docs/zh-CN/troubleshoot-install)（明确 `CLAUDE_CODE_GIT_BASH_PATH` 仅接受文件名为 `bash.exe`、`sh.exe`、`bash` 或 `sh` 的路径，传 `git-bash.exe` 会被静默忽略）。
   - `@napi-rs/keyring` 跨平台后端与错误码：[Brooooooklyn/keyring-node](https://github.com/Brooooooklyn/keyring-node)（基于 `keyring-rs`，Linux 使用 Secret Service、macOS 使用 Keychain `Security.framework`、Windows 使用 Credential Manager，提供统一 `NoStorageAccess`/`PlatformFailure`/`NoEntry` 错误码）。
   - Electron 官方分发与生命周期文档：[Application Distribution](https://www.electronjs.org/docs/latest/tutorial/application-distribution) 与 [Electron `app` API](https://www.electronjs.org/docs/latest/api/app)（已在现有 ADR `2026-11-20-desktop-platform-packaging.md`、`2026-11-29-local-desktop-update.md` 引用）。
4. **内置 RTK 与三端打包公证**：
   - RTK 官方安装与发行资产：[Installation | RTK](https://www.rtk-ai.app/docs/getting-started/installation/) 与 [Releases · rtk-ai/rtk](https://github.com/rtk-ai/rtk/releases)（确认官方同时发布 `rtk-oss-x86_64-unknown-linux-musl.tar.gz`、`rtk-oss-aarch64-apple-darwin.tar.gz`、`rtk-oss-x86_64-apple-darwin.tar.gz`、`rtk-oss-x86_64-pc-windows-msvc.zip`，且 Windows 原生可用 `rtk.exe` 无需 WSL）。
   - `electron-builder` macOS 打包与公证官方文档：[macOS | electron-builder](https://www.electron.build/docs/mac) 与 [macOS Notarization - electron-builder](https://www.electron.build/docs/notarization/)（确认 `dmg`+`zip` 双目标配合 Squirrel.Mac / `electron-updater`，App Store Connect API Key 自动公证与 `stapler` 钉票，支持 `hardenedRuntime` + `entitlements` / `entitlementsInherit`）。

---

## 三、五大核心模块架构设计与候选对比

### 模块 1：受控命令沙盒（统一 `command-sandbox` 抽象）

#### 1.1 候选对比

| 平台 | 方案 A（推荐） | 方案 B（备选 / 排除） | 取舍理由 |
| --- | --- | --- | --- |
| **Linux** | 保留 `bwrap`（`--unshare-all --die-with-parent --new-session --clearenv` + 凭据遮蔽） | Landlock / 容器运行时（Podman/Docker） | 现有 `bwrap` 已通过 P1 冒烟与 AppArmor 验收，零破坏且无需守护进程。 |
| **macOS** | `/usr/bin/sandbox-exec`（Seatbelt SBPL profile） | 1) 依赖 Docker/Colima；2) 放弃隔离直接宿主机执行 | `sandbox-exec` 虽在 man 手册标注 DEPRECATED，但 macOS 15/26 仍内置且为 `openai/codex` 等主流 CLI Agent 采用；零外部依赖、毫秒级启动、内核强制拦截网络与越界写。 |
| **Windows** | **首版优雅降级**（`commandsAvailable()` 返回 `false`，与现有 fail-closed 策略一致，引导使用桌面原生执行或审批提示）+ **二期双轨**：优先 WSL2 内复用 Linux `bwrap`，无 WSL2 时提供 Win32 Job Object（进程树+资源限额）+ Restricted Token / AppContainer 隔离 | 首版直接退回无限制 PowerShell/cmd | 仓库安全红线明确规定「不会退回无限制 shell」（`commands.ts:97`）。首版 fail-closed 保证不引入安全退化；二期 WSL2 可复用 Linux 完整语义，Job Object 兜底无 WSL2 机器。 |

#### 1.2 统一抽象设计：`server/infra/platform/command-sandbox/`

为严格遵守 `.dependency-cruiser.cjs` 边界规则（`server/infra/` 不循环依赖 `server/modules/`，`shared/` 保持纯协议），新建 `server/infra/platform/command-sandbox/`：

- **`types.ts`**：定义统一契约：
  ```ts
  export type SandboxBackendKind = 'linux-bwrap' | 'macos-seatbelt' | 'windows-wsl2' | 'unavailable';

  export interface SandboxCapabilities {
    readonly backend: SandboxBackendKind;
    readonly available: boolean;
    readonly networkIsolation: boolean;
    readonly filesystemReadIsolation: boolean;
    readonly filesystemWriteIsolation: boolean;
    readonly reason?: string;
  }

  export interface CommandSandboxRequest {
    root: string;              // 规范化后的工作区绝对路径
    command: string;           // 待执行命令
    nodeBinDir: string;        // 随包 Node bin 目录
    maskedPaths: readonly MaskedPath[]; // 敏感凭据文件/目录列表
    timeoutMs: number;
    maxOutputBytes: number;
    signal: AbortSignal;
    beforeSpawn?: () => void;
  }

  export interface PythonPackageSandboxRequest {
    root: string;
    entryRelative: string;
    args: readonly string[];
    stateDir: string;
    outputDir: string;
    brokerEndpoint?: IpcEndpoint; // Unix socket (Linux/macOS) 或后续 Named Pipe/Loopback
    brokerHost?: string;
    brokerPort?: number;
    timeoutMs: number;
    maxOutputBytes: number;
    signal: AbortSignal;
  }
  ```
- **`linux-bwrap.ts`**：从现有 `server/infra/tools/commands.ts` 与 `server/infra/skills/package-execution.ts` 无损迁入，完全保留现有参数、`/dev/null` 遮蔽与 `--cap-drop ALL`。
- **`macos-seatbelt.ts`**：
  - 探测逻辑：`spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], { timeout: 3000 })`。
  - SBPL Profile 生成规则（通过 `-D WORKSPACE=...` 等参数注入，避免字符串拼接注入，所有路径先经 `normalizePath` / `realpath` 解析 `/private/tmp` 与 `/private/var`）：
    - `(version 1)` + `(deny default)`。
    - 允许进程执行与基础读取：`(allow process-fork process-exec)`、只读系统目录 `/usr`、`/bin`、`/sbin`、`/System`、`/Library/Frameworks`、`/opt/homebrew`（按存在性）、随包 Node 目录、`dev/null`、`dev/urandom`。
    - 工作区读写：`(allow file-read* file-write* (subpath (param "WORKSPACE")))` + 独立临时目录 `(param "TMPDIR")`。
    - 敏感凭据遮蔽：对 `collectSensitivePaths(root)` 收集到的 `.env`、`.git`、私钥等路径，在 SBPL 中置于工作区规则之后追加 `(deny file-read* file-write* (subpath "..."))`（Seatbelt 采用**最后匹配优先**原则，后声明的 `deny` 可覆盖先前的 `allow`）。
    - 网络隔离：默认 `(deny network*)`；Skill Python 包需要 `search-broker` 时仅放行 `(allow network-outbound (remote unix-socket (path-literal (param "BROKER_SOCK"))))`。
    - 路径映射差异：Seatbelt 不改变文件系统命名空间（无 Linux `--bind root /workspace` 的挂载点重映射），因此 `runCommand` 的 `cwd` 直接设为 `realpath(root)`；`runPackagePython` 需将 `/skill`、`/state`、`/output` 参数解析为真实路径或通过环境变量 `ATELIER_SKILL_ROOT` / `ATELIER_STATE_DIR` / `ATELIER_OUTPUT_DIR` 传入（`search-broker.ts:348` 的 `--state /state` 需参数化为 `stateDir`）。
- **`windows-unavailable.ts`（首版）与二期路线**：
  - 首版 `capabilities()` 返回 `{ backend: 'unavailable', available: false, reason: 'Windows 受控命令沙盒首版未启用，请使用桌面原生模式或等待二期 WSL2/Job Object 支持' }`，保持 `commands.ts` 与 `package-execution.ts` 的 fail-closed 行为。
  - 二期方案：优先检测 `wsl.exe --status`（存在可用发行版且内置 `bwrap` 时，通过 `wslpath` 映射目录并在 WSL2 内运行 `bwrap`）；无 WSL2 时通过原生 N-API/PowerShell 包装 Win32 Job Object（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` + 内存/进程数限额）配合 Restricted Token。
- **调用方改造**：
  - `server/infra/tools/commands.ts`：瘦身为门面，委托 `commandSandbox.runCommand()`，敏感路径扫描逻辑保持跨平台共享。
  - `server/infra/skills/package-execution.ts`：Python 探测从硬编码 `/usr/bin/python3` 改为 `resolvePythonExecutable()`（Linux `/usr/bin/python3`；macOS `/usr/bin/python3` → `/opt/homebrew/bin/python3` → `/usr/local/bin/python3`）；bootstrap 中 `connection.connect(broker_socket_path)` 从硬编码 `'/broker/http.sock'` 改为读取 `sys.argv` 传入路径以同时兼容 Linux 挂载路径与 macOS 真实临时 socket 路径。
  - `server/infra/skills/search-broker.ts`：使用 `server/infra/platform/ipc.ts` 抽象创建监听端点，非 Windows 执行 `chmod 0o600`。
  - `server/modules/runs/mcp-tools/schedule-tools.ts:64`：将工具说明中的 `bubblewrap`、`login Bash`、`systemctl/systemd` 泛化为「受控命令沙盒」与「当前宿主默认 Shell 环境」。

---

### 模块 2：终端 PTY 与 Shell（`node-pty@1.1.0` 三端适配）

#### 2.1 核心耦合与风险点

1. **Shell 探测失败**：`server/modules/terminal/process.ts:74-82` 硬编码 `/bin/bash` 与 `/bin/sh` 且要求 `constants.X_OK`（Windows 下 `X_OK` 与可执行语义不同于 POSIX）。
2. **macOS `node-pty@1.1.0` `spawn-helper` 缺陷**：上游已确认 `node-pty@1.1.0` 的 `prebuilds/darwin-{arm64,x64}/spawn-helper` 打包权限为 `0644`，且打包签名时若继承主应用受限 entitlements 会被 macOS `amfid` 杀掉（`microsoft/vscode#313690`、`NousResearch/hermes-agent#61396`）。
3. **Windows ConPTY 特性**：
   - Windows 10 1903+ 必须启用 `useConpty: true`（`node-pty@1.1.0` 默认开启，但显式传入并校验 `os.release()` 构建号 >= 18362 可避免退回已废弃的 WinPTY）。
   - Windows 环境变量键名大小写不敏感（常见 `Path` 与 `PATH` 并存），`terminalEnvironment()`（L53-57）在剔除 `runtimeBin` 时需按不区分大小写查找并合并去重，避免重复键导致子进程 `PATH` 异常。
   - `LANG ??= 'C.UTF-8'`（L61）在 Windows PowerShell/cmd 无效，应改为仅 POSIX 注入，Windows 通过 `chcp 65001` / PowerShell `$OutputEncoding` 或 ConPTY UTF-8 模式保障编码。
4. **信号与销毁策略**：`server/modules/terminal/manager.ts:622-624` 的 `SIGHUP → SIGTERM → SIGKILL` 仅对 POSIX 有效。

#### 2.2 跨平台设计方案

- **Shell 探测抽象（`server/infra/platform/shell.ts`）**：
  - **Linux**：`options.shell` → `userInfo().shell` → `/bin/bash` → `/bin/sh`（保留现状）。
  - **macOS**：`options.shell` → `userInfo().shell` → `process.env.SHELL` → `/bin/zsh` → `/bin/bash` → `/bin/sh`；交互终端默认以登录参数 `['-l']` 启动（仅当 `shell` 为 `zsh`/`bash`/`fish` 且未显式覆盖 args 时），确保加载用户 `~/.zprofile`。
  - **Windows**：按优先级探测 `options.shell` → `pwsh.exe`（PowerShell 7，通过 `ProgramFiles\PowerShell\7\pwsh.exe` 与 `PATH`）→ `powershell.exe`（`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`）→ `%COMSPEC%` / `cmd.exe`；可选支持用户显式指定 Git Bash（`bash.exe`）。检测存在性使用 `statSync(candidate).isFile()` 而非 `accessSync(..., X_OK)`。
- **PTY 启动与销毁策略（`server/modules/terminal/process.ts` & `manager.ts`）**：
  - **macOS**：确保 `spawn-helper` 启动前自检（开发态/打包态均在 `scripts/checks/` 或 postinstall / 打包脚本中强制 `chmod 0o755`）；退出沿用 `SIGHUP → SIGTERM (2s) → SIGKILL (3s)`。
  - **Windows**：
    - `spawn(shell, args, { cwd, cols, rows, name: 'xterm-256color', env, useConpty: true, conptyInheritCursor: false })`。
    - 销毁策略分支：`closeEntry()` 在 Windows 上先调用 `pty.kill()`（不传 POSIX 信号名，让 `node-pty` 关闭 ConPTY 伪控制台句柄并终止直接进程），等待 1500ms 若 `exitDone` 未触发，再调用 `killProcessTree(pty.pid, 'SIGKILL')`（底层走 `taskkill /PID <pid> /T /F`）兜底清理所有子进程，防止 `cleanup-failed` 残留句柄锁住项目工作树。
- **能力门控放开**：
  - `server/app.ts:121-126` 移除 `process.platform !== 'linux' || process.arch !== 'x64'` 硬编码，改为调用 `platformCapabilities().terminal`（支持 `linux-x64`、`darwin-arm64`、`darwin-x64`、`win32-x64`）。
  - `scripts/linux/terminal-resources.mts` 演进为 `scripts/packaging/terminal-resources.mts`，按平台分别收集并校验原生文件：
    - Linux：`build/Release/pty.node`（ELF 校验）
    - macOS：`prebuilds/darwin-{arch}/pty.node` + `prebuilds/darwin-{arch}/spawn-helper`（Mach-O 校验 + 强制 `0o755`）
    - Windows：`prebuilds/win32-x64/conpty.node`、`conpty_console_list.node`（PE 校验）

---

### 模块 3：进程树、IPC 与 POSIX 文件语义（`server/infra/platform/` 底层原语）

#### 3.1 设计原则与依赖边界

在 `server/infra/platform/` 下收口所有 OS 差异原语，并通过 `.dependency-cruiser.cjs`（后续可增补规则）约束业务模块不再散落手写 `process.platform === 'linux'`、`-pid` 或 `/proc/self/fd`。对 `desktop/` 侧同样需要的纯 Node 原语（如 `killProcessTree`、`ipcEndpoint`、`normalizePath`），可通过 `#server/infra/platform/...` 或 `shared/platform/`（注意 `shared/` 需保持不依赖 `server/desktop/frontend`，仅可放纯路径/协议/平台类型；依赖 `node:fs`/`node:child_process` 的运行时原语放在 `server/infra/platform/` 或独立供 `server/` 与 `desktop/` 共用的无 DOM 工具层）。

#### 3.2 六大底层原语设计

| 原语模块 | 导出 API | Linux 实现 | macOS 实现 | Windows 实现 | 替换的现有耦合点 |
| --- | --- | --- | --- | --- | --- |
| **`process.ts`** | `spawnDetachedOption()`<br>`killProcessTree(pid, signal)`<br>`isProcessAlive(pid)` | `detached: true`；`process.kill(-pid, signal)` 回退 `process.kill(pid, signal)`；`process.kill(pid, 0)` | 同 Linux（POSIX 进程组）；`harness-process.ts` 扩展 `ps -eo pid=,ppid=,pgid=,lstart=` 追踪后代 | `detached: false`（加 `windowsHide: true` 防闪黑框）；`SIGTERM` 先尝试 `child.kill()` 或 `taskkill /PID <pid> /T`，`SIGKILL` 强制 `taskkill /PID <pid> /T /F`（异步非阻塞 + 3s 超时） | `commands.ts:165,171`、`package-execution.ts:257`、`script-runner.ts:106-117,149`、`runtime.mts:52,156`、`harness-process.ts:134-215` |
| **`ipc.ts`** | `createIpcEndpoint(dir, name)`<br>`prepareIpcEndpoint(endpoint)`<br>`cleanupIpcEndpoint(endpoint, identity)` | Unix Domain Socket `join(dir, name)`；校验目录 `uid`/`0o077` 与 `sun_path < 108` 字节；监听后 `chmod 0o600` | 同 Linux（注意 macOS `sun_path` 上限为 **104 字节**，`Buffer.byteLength(path) < 104`！） | Named Pipe `\\.\pipe\atelier-${sha256(normalizePath(dir) + ':' + name).slice(0, 24)}`；无需 `lstat`/`chmod`/`unlink`，由内核随句柄自动回收 | `desktop/host/lifecycle/local-update.mts:30,104-122`、`server/infra/skills/search-broker.ts:153,315,327` |
| **`fs-safe.ts`** | `openReadOnly(path, opts)`<br>`openReadOnlySync(path)`<br>`ensurePrivateMode(path, mode)`<br>`isExecutableFile(path)`<br>`readRegularFileNoFollow(...)` | 保留 `O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK` 与 `/proc/self/fd` 防 TOCTOU 通道；`chmod 0o700/0o600`；`(mode & 0o111n) !== 0n` | `O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK`；**去除 `/proc/self/fd` 依赖**，改为 `open(path, O_RDONLY \| O_NOFOLLOW \| O_NONBLOCK)` + `fstat` 与父目录 `lstat` 双向 `dev:ino` + `mtimeNs/ctimeNs` 校验 | 掩码安全合并 `O_RDONLY \| (O_NOFOLLOW ?? 0)`（不传 `O_NONBLOCK` 与 `O_DIRECTORY`）；通过 `lstat().isSymbolicLink()` 拒绝符号链接/重解析点；`ensurePrivateMode` 为 no-op（依赖 `%APPDATA%` 用户目录 NTFS ACL）；`isExecutableFile` 校验文件存在且扩展名为 `.exe`/`.cmd`/`.bat` 或跳过模式位 | `git-safe-io.ts:10-13`、`snapshots.ts:81,268`、`proposal-sdk.ts:102,133-158,206`、`commit-journal.ts:67,95`、`execution.ts:222,296`、`recovery.ts:285,293`、`owned-files.ts:50,76,100,173`、`artifacts.ts:53,70-76`、`bash-log-capture.ts:20-25,139,144`、`native-harness.ts:76`、`local-catalog.ts:29`、`rtk/builtin.ts:36,47`、`data-migration.ts:72`、`store.ts:96` |
| **`link.ts`** | `linkOrCopy(src, dst, kind)`<br>`atomicPublishNewFile(tmp, dst)` | 直接 `symlink(src, dst)`；`link(tmp, dst)` 实现 `O_EXCL` | 同 Linux | 目录优先 `symlink(src, dst, 'junction')`（免管理员权限），文件或 `EPERM`/`EXDEV` 时自动降级 `cp(src, dst, { recursive: true })`；新建发布遇到 `EXDEV`/`EPERM` 时回退 `open(dst, 'wx')` + 写入 | `server/infra/skills/run-skills.ts:82-86`、`server/modules/git/worktree/snapshots.ts:350`、`server/infra/attachments/files.ts:451` |
| **`path.ts`** | `normalizePath(p)`<br>`canonicalPath(p)`<br>`pathsEqual(a, b)`<br>`isPathInside(parent, child)`<br>`toPosixRelative(parent, child)` | `resolve(p)`；大小写敏感比较 | `realpath` 解析 `/tmp` → `/private/tmp`、`/var` → `/private/var`；默认 APFS 大小写不敏感比较（必要时用 `realpath.native` 规范大小写） | 统一反斜杠 `resolve(p)`、规范盘符大写（`c:\` → `C:\`）、剥离 UNC 前缀 `\\?\`（如需要）；大小写不敏感比较；Git 路径比对时先 `normalizePath(top)` 与 `normalizePath(root)` 再 `pathsEqual` | `git-cli.ts:112,161-165`、`git-file-discard.ts:59`、`proposal-sdk.ts:95,121,153,203`、`files.ts:61,85`、`package-execution.ts:56-59`、`script-runner.ts:45-56` |
| **`capabilities.ts`** | `getPlatformCapabilities(opts)` | 统一导出 `nativeExecution`、`desktopPlan`、`commandSandbox`、`terminal`、`gitMultiCommit`、`rtk`、`localUpdate` | 按阶段开启 macOS 全部能力（`nativeExecution`、`desktopPlan`、`terminal`、`gitMultiCommit`、`commandSandbox: seatbelt`、`rtk`） | 按阶段开启 Windows 原生执行、终端、Git、凭据；`commandSandbox` 首版返回 `unavailable`；`htmlAcceptance` 标记按需降级 | 集中替换 `server/main.ts:78`、`server/app.ts:50,124,176`、`runtime-routes.ts:100`、`agent.ts:211`、`proposal-sdk.ts:63`、`discussion-sdk.ts:51` 等 12+ 处硬编码 |

> **关于 `/proc/self/fd` 安全边界说明**：Linux 上 `commit-journal.ts`、`commit-plan/execution.ts`、`owned-files.ts`、`artifacts.ts`、`bash-log-capture.ts`、`proposal-sdk.ts` 使用 `/proc/self/fd/${fd}` 防目录树替换（TOCTOU）。跨平台抽象中，**Linux 保持原有 `/proc/self/fd` 强校验零降级**；macOS 与 Windows 提供基于「`realpath` 规范化 + `O_NOFOLLOW`/`lstat` 拒绝符号链接 + 读写前后 `fstat`/`lstat` 双重 `dev:ino` + `mtimeNs/ctimeNs` 比对」的便携实现，并在 `capabilities.ts` 中显式标注其保护级别，满足审计可追溯要求。

---

### 模块 4：桌面宿主体验与环境（macOS & Windows 清单）

#### 4.1 macOS 桌面体验改动清单

| 维度 | 目标文件 | 具体改动内容 |
| --- | --- | --- |
| **Login-Shell `PATH` 补全** | `desktop/bootstrap/environment.mts`（新增 `hydrateMacOsLoginShellEnv()`） | 当 `process.platform === 'darwin'` 且 `app.isPackaged`（或 `PATH` 仅含 `/usr/bin:/bin:/usr/sbin:/sbin`）时，在启动 `RuntimeSupervisor` 之前，以非交互登录 Shell（`${process.env.SHELL \|\| '/bin/zsh'} -ilc 'printf "__ATELIER_ENV__"; env -0'`，超时 3000ms）抓取 `PATH`、`LANG`、`LC_ALL`、`HTTP_PROXY`/`HTTPS_PROXY` 等白名单变量，合并到桌面主进程及子运行时环境；失败时安全兜底追加 `/opt/homebrew/bin:/usr/local/bin` 并记录告警，绝不阻塞启动。 |
| **原生应用菜单与 `Cmd+C/V/X/A/Z`** | 新增 `desktop/host/lifecycle/app-menu.mts`，在 `desktop/main.mts` `app.whenReady()` 调用 | 在 `process.platform === 'darwin'` 时通过 `Menu.setApplicationMenu()` 注册最小原生菜单：`Atelier`（About / Hide / Hide Others / Unhide / Quit）、`Edit`（Undo / Redo / Cut / Copy / Paste / Paste and Match Style / Delete / Select All）、`View`（Reload / Toggle Full Screen）、`Window`（Minimize / Zoom / Close）。无此菜单时 Electron 在 macOS 上会丢失所有原生剪贴板快捷键。 |
| **Dock `activate` 与窗口关闭不退出** | `desktop/main.mts:113-117, 223-225, 282-285`<br>`desktop/host/lifecycle/tray-policy.mts` | 1) `window-all-closed`：当 `process.platform === 'darwin'` 且 `!stopping && !quitting` 时直接 `return`（不调用 `app.quit()`），符合 macOS HIG；2) `handleWindowClose`：macOS 点击红叉在 `minimizeToTrayOnClose` 开启或默认状态下隐藏窗口而非销毁；3) `activate`：当 `origin` 已就绪但 `window` 已被销毁时，重新调用 `createWindow()` + `bindPairing()` + `attachWindow()` + `loadWindow()` 重建主窗口并聚焦。 |
| **托盘 Template Image 与点击语义** | `desktop/host/lifecycle/tray.mts:21-35`<br>`desktop/host/lifecycle/tray-policy.mts:7-8` | 为 macOS 提供专用单色 alpha 通道图标（16x16 `@1x` + 32x32 `@2x`，PNG base64 或资产文件），创建 `nativeImage` 后调用 `image.setTemplateImage(true)` 以自动适配深浅色菜单栏；在 `darwin` 上通过 `tray.setContextMenu(menu)` 处理点击，不再重复绑定 `tray.on('click', onShowWindow)` 避免与菜单弹出打架。 |
| **快捷键与 Guest 视图衔接** | `desktop/shortcuts.mts:30, 105-132` | 校验 `Cmd+Q`、`Cmd+H`、`Cmd+M`、`Cmd+C/V/X/A` 在内嵌浏览器 Guest WebContents 聚焦时可由系统菜单正常消费；`matchShortcut` 已支持 `mac` 平台。 |
| **macOS Keychain** | `desktop/host/credential-store.mts:18-23`<br>`scripts/desktop-credential-release.mts` | 1) `@napi-rs/keyring` 在 macOS 自动走 Keychain（`linux` 选项仅在 Linux 生效，可显式按平台传参）；2) 打包签名时使用一致的 Developer ID 证书，避免每次更新弹出重复的 Keychain 授权弹窗；3) 按需在 `desktop-credential-release.mts` 补齐 `darwin-x64`（`@napi-rs/keyring-darwin-x64`）与 `darwin-arm64` 并列。 |
| **项目目录选择器** | `server/infra/attachments/project-picker.ts:12` | 当前仅在 Linux 走 `zenity`；桌面端已通过 `desktop/host/files/ipc.mts` 使用 Electron `dialog.showOpenDialog()`，需确认浏览器直连模式或非 Linux 环境下不会错误报错。 |

#### 4.2 Windows 桌面体验改动清单

| 维度 | 目标文件 | 具体改动内容 |
| --- | --- | --- |
| **Git Bash 自动探测与 `CLAUDE_CODE_GIT_BASH_PATH` 注入** | `desktop/bootstrap/environment.mts` & `server/infra/agent/native-harness.ts:44-68` | 1) 若用户已设置 `CLAUDE_CODE_GIT_BASH_PATH` 且文件存在且文件名为 `bash.exe`/`sh.exe`（遵循 Claude Code 官方校验规则，拒绝 `git-bash.exe`），直接透传；2) 否则按序探测：`%ProgramFiles%\Git\bin\bash.exe`、`%ProgramFiles%\Git\usr\bin\bash.exe`、`%ProgramFiles(x86)%\Git\bin\bash.exe`、`%LocalAppData%\Programs\Git\bin\bash.exe`、`where git` 推导上级 `bin\bash.exe`；3) 在 `desktop/host/lifecycle/runtime.mts` 启动子运行时和 `native-harness.ts` `hostEnvironment()` 中显式把 `CLAUDE_CODE_GIT_BASH_PATH`、`SystemRoot`、`COMSPEC`、`USERPROFILE`、`APPDATA`、`LOCALAPPDATA`、`TEMP`、`TMP`、`PATHEXT` 加入透传白名单（当前 `native-harness.ts:50-65` 仅透传 POSIX 变量，Windows 缺少这些变量会导致 SDK 和子工具崩溃！）；4) 未检测到 Git Bash 时通过设置页/诊断接口清晰提示安装 Git for Windows。 |
| **Windows Credential Manager** | `desktop/host/credential-store.mts` | `@napi-rs/keyring` 自动调用 Windows Credential Manager；需处理两点：1) 单条凭据大小不得超过 2560 字节（`CRED_MAX_CREDENTIAL_BLOB_SIZE`），在 `write()` 前做字节长度校验并抛出可诊断错误；2) 捕获 `NoStorageAccess`/`PlatformFailure` 统一映射为可读桌面错误。 |
| **文件句柄锁（`EBUSY` / `EPERM` / `EACCES`）** | `server/infra/platform/fs-safe.ts`<br>`server/infra/attachments/files.ts:457`<br>`server/modules/git/worktree/`<br>`desktop/host/preferences/*.mts` | Windows 上文件被防病毒软件、索引服务或子进程短暂打开时，`rename()` / `unlink()` / `rm({ recursive: true })` 会抛 `EBUSY` / `EPERM` / `EACCES`（而 Linux/macOS 允许 unlink 已打开文件）。在 `server/infra/platform/fs-safe.ts` 提供 `renameWithRetry()` 与 `rmWithRetry()`（仅 Windows 启用，指数退避 30ms/80ms/200ms/500ms，最多 4 次）；同时在 `desktop/main.mts` 与 `server/store.ts` 退出时确保 SQLite WAL 关闭与 `chokidar` watcher `await close()` 完成后再清理目录。 |
| **Windows 通知与窗口行为** | `desktop/main.mts`、`desktop/host/lifecycle/window.mts`、`desktop/host/lifecycle/system-notifications.mts` | 在 `app.whenReady()` 前设置 `app.setAppUserModelId('app.atelier.desktop')` 以启用原生 Toast 通知与任务栏分组；保留 `autoHideMenuBar: true` 与 `setMenuBarVisibility(false)`（`window.mts:17,34` 已处理）。 |
| **定时脚本执行器** | `server/modules/schedules/script-runner.ts:29-30` | 当前硬编码 `/bin/bash` 与 `/bin/sh`，Windows 需改用 `resolveBashExecutable()`（优先已探测的 Git Bash `bash.exe -lc`），无 Git Bash 时返回明确错误码而非 `ENOENT`。 |

---

### 模块 5：内置 RTK、三端打包、更新与 CI

#### 5.1 内置 RTK 三端化

- **上游验证**：`rtk-ai/rtk` 官方已提供 `rtk-oss` 四目标预编译包（Linux x64 musl、macOS arm64、macOS x64、Windows x64 MSVC），且 Windows 原生支持 `rtk.exe`。
- **改造设计**：
  1. `shared/rtk/builtin-rtk.ts`：将单一 `rtkRelease` 升级为按 `${platform}-${arch}` 索引的 `rtkReleases` 映射表（`linux-x64`、`darwin-arm64`、`darwin-x64`、`win32-x64`），每项锁定 `target`、`resourcePath`（Windows 为 `rtk/rtk.exe`）、`launcherPath`（POSIX 为 `rtk/bin/rtk`，Windows 为 `rtk/bin/rtk.cmd` 或由 Node 侧直接封装调用环境变量）、`binarySha256`、`archiveSha256`、`licenseSha256`。
  2. `server/infra/rtk/builtin.ts`：`builtinRtkAvailable()` 改为查 `rtkReleases[currentTarget]`，通过 `isExecutableFile()` 替代 `(stat.mode & 0o111n)` 硬校验，并通过 `openReadOnly()` 替代硬编码 `O_NONBLOCK`。
  3. `server/infra/rtk/rewrite.ts`：Windows 下使用 `rtk.exe` 并注入隔离的 `RTK_DB_PATH` / `RTK_NO_TOML=1` / `RTK_TELEMETRY_DISABLED=1`，无需依赖 `#!/bin/sh` 包装脚本。

#### 5.2 打包方案对比：继续扩展 `scripts/linux/package.mts` vs 引入 `electron-builder`

| 评估维度 | 方案 A：继续扩展 `scripts/linux/package.mts` + `@electron/packager` | 方案 B（推荐）：**双层架构 — 复用自有 Staging 校验层 + `electron-builder` 负责外层封包/签名/公证/安装器** |
| --- | --- | --- |
| **产物覆盖（`.dmg` / NSIS `.exe` / Linux tarball）** | 需手工编写 `hdiutil`/`create-dmg`、NSIS `.nsi` 脚本、macOS `Info.plist` 与 Helper 重命名维护成本极高。 | `electron-builder` 原生输出 macOS `.dmg` + `.zip`、Windows NSIS `.exe`（支持用户级单用户静默安装、升级覆盖与卸载清理）、Linux `.tar.gz`（现有 Arch `PKGBUILD` 可继续保留）。 |
| **安全与依赖审计（Atelier 现有优势）** | `package.mts` 已具备极强的确定性校验：精确白名单复制、SHA-256 资产清单、原生绑定魔数校验、第三方 LICENSE 核对。 | **保留** Atelier 自有的 `scripts/packaging/stage-runtime.mts`（从 `package.mts` 抽离公共 staging + 许可证 + SHA-256 + `node-pty`/`keyring`/`better-sqlite3`/`rtk` 校验），将其产出的干净 `runtime/` 与 `resources/` 作为 `extraResources` 交给 `electron-builder` 封包。 |
| **macOS 签名与公证** | 需手工串联 `@electron/osx-sign` + `@electron/notarize` + `xcrun stapler`。 | `electron-builder` 内置签名、Hardened Runtime、`entitlements.mac.plist` / `entitlements.mac.inherit.plist`、App Store Connect API Key 自动公证与 `stapler validate`。 |
| **维护成本与许可证** | 自研安装器脚本维护面大，易踩 macOS 公证/Windows SmartScreen 坑。 | `electron-builder` 为 MIT 协议、社区维护成熟；且由于内层 runtime staging 仍由我们掌控，不丧失确定性与安全审计能力。 |

**结论**：采用**方案 B（自有 Staging 校验层 + `electron-builder` 统一封包）**。
- **Linux 向后兼容**：`npm run package:linux` 在阶段 3 过渡期内可继续保留现有 tarball + `PKGBUILD` 输出，同时新增 `electron-builder.yml` 统一构建三端发行产物，避免破坏现有 Linux 用户安装与本地更新习惯。
- **macOS 签名与公证要点**：
  - 证书与凭据：CI 注入 `CSC_LINK`、`CSC_KEY_PASSWORD`（Developer ID Application 证书），以及 App Store Connect API Key（`APPLE_API_KEY`、`APPLE_API_KEY_ID`、`APPLE_API_ISSUER`）。
  - Entitlements 分离：主应用 `build/entitlements.mac.plist` 声明 `com.apple.security.cs.allow-jit`、`com.apple.security.cs.allow-unsigned-executable-memory`、`com.apple.security.cs.disable-library-validation`（加载原生 `.node` 模块所需）；**特别注意**：`node-pty` 的 `spawn-helper` 与随包 `node` / `rtk` 必须使用精简的 `entitlementsInherit` 且显式排除摄像头/麦克风等受限权限，防止 macOS 26 `amfid` 拦截（参见 `microsoft/vscode#313690`）。
  - Windows 代码签名：支持 `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` 或 Azure Trusted Signing（无证书时允许开发/预发布构建跳过签名并标注未签名）。

#### 5.3 替代 `systemd` 的跨平台更新方案

现有 `scripts/linux/local-update/apply.mts` 依赖 `systemd-run --user` 与 `gtk-launch`，仅适用于 Linux 本机开发者一键更新。三端发布后需区分**两类更新场景**：

1. **面向三端正式发行版的用户自动更新（推荐主力）**：
   - 引入 **`electron-updater`**（与 `electron-builder` 配套，MIT 协议），对接 GitHub Releases（或私有静态清单 `latest.yml` / `latest-mac.yml` / `latest-linux.yml`）。
   - **关键安全改造（沿用 Atelier 现有忙时保护红线）**：绝不直接调用无条件的 `autoUpdater.quitAndInstall()`。下载并校验签名完成后，仅在主进程进入「待重启更新」状态；用户点击「立即重启更新」或触发更新时，复用现有的 `browser.blocksDevelopmentRestart()` + `supervisor.prepareDevelopmentRestart()` 忙时检查与优雅停机门禁，确保无活跃运行、无数据库写入后再执行 `quitAndInstall()`，并在退出前完成 SQLite 备份。
   - **三端机制**：
     - **macOS**：`electron-updater` 底层走 Squirrel.Mac（依赖 `.zip` 目标 + 有效代码签名），原位原子替换 `.app` 并重启，无需 `systemd`。
     - **Windows**：`electron-updater` 下载 NSIS `.exe` 并以 `/S`（静默用户级安装）在旧进程退出后自动覆盖并拉起新版本，自然规避运行中 `.exe`/`.node` 文件句柄锁问题。
     - **Linux**：支持 `AppImage` 自动更新，或对现有解包式安装保留 `npm run desktop:update-local` 链路。
2. **面向本地开发态的跨平台自更新（可选演进）**：
   - 若 macOS/Windows 仍需类似 `desktop:update-local` 的本地源码直出更新，将 `local-update.mts` 迁移至 `server/infra/platform/ipc.ts`（macOS Unix Socket / Windows Named Pipe），并用脱离父进程的独立 helper 替代 `systemd-run`：macOS 使用 `open -n <app>` + `launchctl`/detached helper，Windows 使用 `cmd /c start` / PowerShell 独立更新进程等待旧 PID 释放后替换目录。Linux 保留现有 `systemd-run --user` 实现不动。

#### 5.4 `.github/workflows/` 三端 CI Matrix 设计

将 `.github/workflows/dependency-checks.yml` 升级为分层三端 CI（或拆分 `ci.yml` + `release.yml`）：

1. **PR 必过门禁（`ci.yml`，快速反馈）**：
   - **`lint-and-typecheck`（`ubuntu-24.04`）**：`format:check`、`check:headers`、`npm run check`（含 `check:architecture`、`check:deps`、`check:query`、`check:i18n`、`check:ui`、`tsc`）。
   - **`test-matrix`（三端矩阵：`ubuntu-24.04` / `macos-15`（arm64）/ `windows-2022`）**：
     - 统一锁定 Node `24.21.0`、`npm ci --no-audit --no-fund`。
     - Linux：保留现有 `bubblewrap` + AppArmor + `xvfb` + `commandsAvailable()` 断言 + `npm test` + `xvfb-run scripts/smoke/terminal.mts`。
     - macOS（`macos-15`）：校验 `sandbox-exec` 可用 + `node-pty` `spawn-helper` 执行位检查 + `npm test` + `npm run build && npm run build:desktop` + 独立终端冒烟 `scripts/smoke/terminal.mts`。
     - Windows（`windows-2022`）：校验 Git Bash 探测（GitHub Runner 自带 `C:\Program Files\Git\bin\bash.exe`）+ `npm test`（跳过仅 Linux 沙盒用例并显式断言 Windows 降级行为）+ `npm run build && npm run build:desktop` + Windows ConPTY 探针。
2. **Tag / 手动发布工作流（`release.yml`）**：
   - 三端并行矩阵（`ubuntu-24.04`、`macos-15`、`windows-2022`），各端分别运行 `stage-runtime` + `electron-builder`：
     - Linux：输出 `.tar.gz` + `acceptance.json` + SHA-256。
     - macOS：输出已签名并公证的 `.dmg` + `.zip` + `latest-mac.yml`。
     - Windows：输出 NSIS `.exe` + `latest.yml`。
   - 打包后在各端执行隔离数据目录冷启动冒烟，全部通过后再发布 GitHub Release Draft。

---

## 四、结论与理由

1. **底层原语先行，禁止在业务层继续散写 `process.platform`**：将进程树、IPC、安全文件 IO、符号链接/复制、路径规范化与平台能力集中收口至 `server/infra/platform/`，既符合 `.dependency-cruiser.cjs` 架构边界，又能一次性解除 12+ 处硬编码 Linux 门控。
2. **沙盒坚持 fail-closed，三端能力分层透明**：Linux 保留 `bwrap`；macOS 用零依赖的 `sandbox-exec`（Seatbelt）实现同等级文件系统与网络隔离；Windows 首版优雅降级绝不退回无限制 shell，二期以 WSL2 / Job Object 补齐。
3. **打包采用「自有 Staging 校验层 + `electron-builder`」双层模式**：既保留 Atelier 现有的强安全审计（精确依赖白名单、原生魔数校验、LICENSE 核对），又避免重复造 `.dmg`、NSIS、公证与自动更新轮子。
4. **发布更新用 `electron-updater` 替代 `systemd`，复用现有忙时停机门禁**：解决三端分发与 Windows 文件锁问题，同时守住「不中断活跃运行、不损坏 SQLite」的核心约束。

---

## 五、分阶段实施计划

### 阶段 1：`platform` 抽象收口 + macOS 全功能跑通

**目标**：建立 `server/infra/platform/` 底层原语与统一 `command-sandbox` 抽象，解除 macOS 平台门控，补齐 macOS 桌面体验与 `node-pty` 适配，实现 macOS 开发态全功能可用且 Linux 全量回归零退化。

#### 精确文件清单

- **新增**：
  - `server/infra/platform/index.ts`（统一导出入口）
  - `server/infra/platform/capabilities.ts`（集中平台能力判定）
  - `server/infra/platform/path.ts`（`normalizePath`、`canonicalPath`、`pathsEqual`、`isPathInside`）
  - `server/infra/platform/process.ts`（`killProcessTree`、`spawnDetachedOption`、`isProcessAlive`）
  - `server/infra/platform/ipc.ts`（`createIpcEndpoint`、`prepareIpcEndpoint`、`cleanupIpcEndpoint`，含 macOS 104 字节 `sun_path` 保护）
  - `server/infra/platform/fs-safe.ts`（`openReadOnly`、`openReadOnlySync`、`ensurePrivateMode`、`isExecutableFile`、无 `/proc/self/fd` 便携防 TOCTOU 读取）
  - `server/infra/platform/link.ts`（`linkOrCopy`、`atomicPublishNewFile`）
  - `server/infra/platform/shell.ts`（跨平台交互/登录 Shell 与 Python 探测）
  - `server/infra/platform/command-sandbox/types.ts`
  - `server/infra/platform/command-sandbox/linux-bwrap.ts`
  - `server/infra/platform/command-sandbox/macos-seatbelt.ts`
  - `server/infra/platform/command-sandbox/index.ts`
  - `desktop/host/lifecycle/app-menu.mts`（macOS 原生 `Edit`/`Window`/`App` 菜单）
  - `tests/platform-primitives.test.ts`、`tests/macos-seatbelt.test.ts`
- **修改**：
  - 沙盒与脚本：`server/infra/tools/commands.ts`、`server/infra/skills/package-execution.ts`、`server/infra/skills/search-broker.ts`、`server/modules/runs/mcp-tools/schedule-tools.ts`、`server/modules/schedules/script-runner.ts`
  - 终端：`server/modules/terminal/process.ts`、`server/modules/terminal/manager.ts`
  - POSIX 文件与路径：`server/modules/git/git-cli.ts`、`server/modules/git/git-safe-io.ts`、`server/modules/git/git-file-discard.ts`、`server/modules/git/commit-journal.ts`、`server/modules/git/commit-plan/execution.ts`、`server/modules/git/commit-plan/recovery.ts`、`server/modules/git/worktree/snapshots.ts`、`server/modules/runs/plan/proposal-sdk.ts`、`server/modules/runs/side-chat/discussion-sdk.ts`、`server/modules/sessions/owned-files.ts`、`server/runtime/session-deletion-runtime.ts`、`server/infra/attachments/artifacts.ts`、`server/infra/attachments/files.ts`、`server/infra/tools/bash-log-capture.ts`、`server/infra/agent/native-harness.ts`、`server/infra/agent/harness-process.ts`、`server/infra/skills/local-catalog.ts`、`server/infra/skills/run-skills.ts`、`server/data-migration.ts`、`server/store.ts`
  - 顶层能力门控：`server/main.ts`、`server/app.ts`、`server/http/runtime-routes.ts`、`server/infra/agent/agent.ts`
  - 桌面宿主：`desktop/main.mts`、`desktop/bootstrap/environment.mts`、`desktop/bootstrap/ipc-and-window.mts`、`desktop/host/lifecycle/tray.mts`、`desktop/host/lifecycle/tray-policy.mts`、`desktop/host/lifecycle/runtime.mts`、`desktop/host/lifecycle/local-update.mts`、`desktop/host/credential-store.mts`、`desktop/shortcuts.mts`

#### 验收标准

1. **Linux 零回归**：`npm run check`、`npm test`、`npm run smoke:linux` 全绿；`bwrap`、`/proc/self/fd`、`systemd` 本地更新行为与改造前完全一致。
2. **macOS 真机开发态验收（Apple Silicon）**：
   - `npm run desktop` 正常启动，从 Finder 启动或最小 `PATH` 环境下能补全 Homebrew / login-shell `PATH`。
   - `Cmd+C/V/X/A/Z` 在输入框、终端和内嵌浏览器正常工作；点击红叉隐藏窗口不退出，点击 Dock 图标重新拉起窗口；托盘 Template Image 在浅色/深色菜单栏均清晰反色。
   - 终端工作台可打开 `/bin/zsh`，`node-pty` `spawn-helper` 具备 `0755` 权限，关闭标签页无残留进程。
   - `runCommand` 与 `runPackagePython` 通过 Seatbelt 正常运行：允许读写工作区、阻断读取 `.env`/`.git` 与外网访问、`/private/tmp` 路径校验不误报。
   - 原生执行、规划模式、侧栏讨论、Git 多提交、Keychain 凭据读写全部通过。

#### 回退路径

- 保留 `ATELIER_PLATFORM_LEGACY_LINUX=1` 紧急开关（或在回退时仅切回 `capabilities.ts` 的非 Linux 开关为 `false`），不影响任何用户数据与 SQLite schema；若 Seatbelt profile 在特定 macOS 版本异常，可将 `macos-seatbelt` 单独降级为 `unavailable` 而不影响终端与桌面原生执行。

---

### 阶段 2：Windows 开发态全功能跑通

**目标**：完成 Windows 进程树清理、Named Pipe IPC、文件句柄锁重试、Git Bash 自动探测注入、ConPTY 终端、Credential Manager 与命令沙盒优雅降级，实现 Windows x64 开发态稳定运行。

#### 精确文件清单

- **新增**：
  - `server/infra/platform/command-sandbox/windows-unavailable.ts`（首版 fail-closed 实现；预留 `windows-wsl2.ts` 接口）
  - `desktop/bootstrap/windows-git-bash.mts`（Git for Windows `bash.exe` 探测与文件名合法性校验）
  - `tests/windows-platform.test.ts`（跨平台可运行的路径/盘符/Named Pipe/重试逻辑与 mock 测试）
- **修改**：
  - `server/infra/platform/process.ts`（补齐 `taskkill /T /F` 进程树终止与 `windowsHide: true`）
  - `server/infra/platform/ipc.ts`（补齐 `\\.\pipe\atelier-<hash>` Named Pipe 适配）
  - `server/infra/platform/fs-safe.ts`（补齐 `renameWithRetry`、`rmWithRetry` 与 Windows 权限位兼容）
  - `server/infra/platform/link.ts`（补齐目录 `junction` 与文件复制降级）
  - `server/infra/platform/path.ts`（补齐盘符规范化、反斜杠与大小写不敏感比对）
  - `server/infra/platform/shell.ts`（补齐 `pwsh.exe` / `powershell.exe` / `cmd.exe` / Git Bash 探测）
  - `server/infra/agent/native-harness.ts`（`hostEnvironment()` 透传 `CLAUDE_CODE_GIT_BASH_PATH`、`SystemRoot`、`COMSPEC`、`USERPROFILE`、`APPDATA`、`LOCALAPPDATA`、`TEMP`、`TMP`、`PATHEXT`）
  - `server/modules/terminal/process.ts` & `server/modules/terminal/manager.ts`（ConPTY 参数、`Path`/`PATH` 去重、Windows 销毁阶梯）
  - `server/modules/schedules/script-runner.ts`（Windows 探测 Git Bash 执行脚本）
  - `server/infra/attachments/files.ts`、`desktop/host/preferences/*.mts`（接入 `renameWithRetry` 防 `EBUSY`/`EPERM`）
  - `desktop/bootstrap/environment.mts`、`desktop/host/lifecycle/runtime.mts`、`desktop/host/lifecycle/system-notifications.mts`、`desktop/host/credential-store.mts`、`desktop/main.mts`（注入 `CLAUDE_CODE_GIT_BASH_PATH`、设置 `AppUserModelId`、校验 Credential Manager 2560 字节限制）

#### 验收标准

1. **Windows 11 x64 真机 / `windows-2022` CI 验收**：
   - `npm ci`、`npm run check`、`npm test`（含路径盘符、Git 仓库打开、Worktree 快照、文件写入、SQLite 读写）全绿。
   - `npm run desktop` 正常启动；自动探测 `C:\Program Files\Git\bin\bash.exe` 并成功注入 `CLAUDE_CODE_GIT_BASH_PATH`（指向 `git-bash.exe` 时被拒绝并回退自动探测）；原生 Claude SDK 执行 Bash 与文件工具正常。
   - 终端工作台可打开 PowerShell (`pwsh.exe`/`powershell.exe`)，支持缩放、UTF-8 中文输出、关闭后无 `conhost`/`powershell` 残留进程。
   - `commandsAvailable()` 返回 `false` 且返回明确中文提示，不退回无限制 shell。
   - Credential Manager 正常读写/删除凭据；退出应用后工作区与临时目录无锁文件残留。

#### 回退路径

- Windows 改造全部封装在 `server/infra/platform/` 与 `desktop/bootstrap/windows-git-bash.mts` 的 `process.platform === 'win32'` 分支内；若某项能力（如 ConPTY 或原生执行）在特定 Windows 环境异常，可在 `capabilities.ts` 中单独关闭该平台能力开关，不影响 Linux 与 macOS。

---

### 阶段 3：内置 RTK 三端化、统一打包、自动更新与三端 CI

**目标**：完成 RTK 三端资源表、抽离公共 Staging 校验层并接入 `electron-builder` 产出三端安装包、落地 macOS 签名公证与 `electron-updater` 自动更新，并上线三端 GitHub Actions CI 与发布流水线。

#### 精确文件清单

- **新增**：
  - `electron-builder.yml`（统一定义 `appId: app.atelier.desktop`、macOS `dmg`/`zip` + `hardenedRuntime` + `notarize`、Windows NSIS、Linux `tar.gz`、`extraResources`）
  - `build/entitlements.mac.plist`、`build/entitlements.mac.inherit.plist`
  - `scripts/packaging/stage-runtime.mts`（从 `scripts/linux/package.mts` 抽离跨平台 runtime staging、依赖白名单、SHA-256 与 LICENSE 校验）
  - `scripts/packaging/terminal-resources.mts`（三端 `node-pty` 原生文件筛选、ELF/Mach-O/PE 校验与 macOS `spawn-helper` `0755` 强制修复）
  - `scripts/packaging/rtk.mts`（三端 `rtk-oss` 归档下载/缓存/SHA-256 校验与 staging）
  - `desktop/host/lifecycle/auto-update.mts`（基于 `electron-updater`，接入忙时保护与 SQLite 退出前备份）
  - `.github/workflows/release.yml`（三端打包、签名公证与隔离冷启动冒烟）
- **修改**：
  - `package.json`（新增 `electron-builder`、`electron-updater` 锁定版本及 `package:mac`、`package:win`、`package:linux` 脚本）
  - `shared/rtk/builtin-rtk.ts`、`server/infra/rtk/builtin.ts`、`server/infra/rtk/rewrite.ts`（支持 `linux-x64` / `darwin-arm64` / `darwin-x64` / `win32-x64` 多目标 RTK）
  - `scripts/desktop-credential-release.mts`（补充 `darwin-x64` 目标声明）
  - `scripts/linux/package.mts`（复用 `scripts/packaging/stage-runtime.mts`，保持现有 Linux tarball + `PKGBUILD` 兼容）
  - `desktop/main.mts`、`desktop/bootstrap/environment.mts`、`desktop/bootstrap/ipc-and-window.mts`（接入 `auto-update.mts` 与多平台 RTK 资源路径）
  - `.github/workflows/dependency-checks.yml`（升级为三端 matrix 检查与测试）

#### 验收标准

1. **三端产物与冷启动冒烟**：
   - macOS：`.dmg` 安装后通过 `spctl --assess --type execute --verbose=4` 与 `xcrun stapler validate`；离线打开正常，集成终端、Keychain、RTK、Seatbelt 沙盒均通过冒烟。
   - Windows：NSIS `.exe` 在无管理员权限下完成当前用户安装、启动、数据持久化、覆盖升级与干净卸载；集成终端、Credential Manager、RTK、Git Bash 探测通过冒烟。
   - Linux：现有 `package:linux`、`smoke:linux` 与 `desktop:update-local` 全量通过。
2. **自动更新安全验证**：在有活跃运行或浏览器占用时触发更新，必须被忙时保护拦截并推迟，不中断正在进行的任务；空闲时正常备份 SQLite、完成替换并保留历史项目与会话。
3. **CI 门禁**：PR 在 `ubuntu-24.04`、`macos-15`、`windows-2022` 三端全绿；`.dependency-cruiser.cjs` 无循环依赖或跨层违规。

#### 回退路径

- **打包回退**：`scripts/linux/package.mts` 与现有 Linux 发行产物保持独立输出目录，阶段 3 任何 `electron-builder` 问题均不阻断 Linux 发版。
- **更新回退**：`auto-update.mts` 通过构建期开关（`ATELIER_AUTO_UPDATE`）控制，默认可先仅开放「检查更新 + 跳转下载页」，待 macOS 公证与 Windows 签名稳定后再开启静默自动替换；任何更新失败不覆盖旧版 SQLite 数据库。

---

## 六、风险与未决项跟踪

| 风险项 | 影响面 | 缓解与核验手段 |
| --- | --- | --- |
| macOS `sandbox-exec` 未来系统版本移除或收紧 | 命令沙盒与 Skill Python 包 | 所有策略隔离在 `macos-seatbelt.ts`，CI 每次在最新 `macos-*` Runner 运行探针；如未来被苹果移除，可平滑切换至 Apple Containerization / 轻量微虚拟机后端。 |
| `node-pty@1.1.0` 在 Node 24 + Electron 45 跨端 ABI 兼容 | macOS / Windows 终端 | 阶段 1/2 优先在 `macos-15` 与 `windows-2022` CI 运行真实 `node-pty` 探针，验证预编译包是否匹配，必要时在 `stage-runtime.mts` 锁定对应目标构建产物。 |
| Windows 防病毒软件误报未签名二进制（`node.exe`、`rtk.exe`、`shunt.exe`） | Windows 安装与首次启动 | 阶段 3 正式发布前配置代码签名证书（EV 或 Azure Trusted Signing），并在文档中说明开发预览包未签名预期行为。 |
| `server/modules/runs/acceptance/html.ts` 强依赖 Linux 工具链 | HTML/PDF 自动视觉验收 | 阶段 1 将其显式收口到 `capabilities.ts`（`htmlAcceptance`），非 Linux 优雅降级；后续视需求以 Playwright 内置 PDF + `pdfjs-dist` 替代 `/usr/bin/pdftoppm` 与 `/usr/bin/pdfinfo`。 |
