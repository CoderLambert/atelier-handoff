# Windows 源码编译与验收指南（方式 A）

日期：2026-12-04。适用分支：`chore/path-aliases-and-dep-guard`（HEAD `1f9cf27` 及以后）。

本文指导在一台真实 Windows x64 机器上，从源码完成依赖安装、编译、无头门禁与桌面人工冒烟，覆盖 GitHub Actions `windows-2022` 矩阵作业的同等内容，并补上 CI 不覆盖的 GUI/终端验证。候选 ZIP 免安装方式不在本文范围。

## 1. 系统要求

| 项       | 要求                                                                                                                                                              |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 操作系统 | Windows 10 22H2 或 Windows 11（x64）。ConPTY 终端需要 Win10 1809+                                                                                                 |
| 磁盘     | 约 3 GB（依赖 + Electron 二进制 + 构建产物），NTFS 本地盘，不要放在网络盘或 WSL 的 `/mnt/c` 映射目录里编译                                                        |
| 网络     | 可访问 npm registry、`cdn.sheetjs.com`（xlsx 依赖）、GitHub Releases（Electron 二进制下载）；企业代理需先配置 `npm config set proxy/https-proxy` 与 `HTTPS_PROXY` |
| 权限     | 普通用户即可，不需要管理员（安装系统软件时按安装器要求提权）                                                                                                      |

## 2. 前置软件

### 2.1 Node.js 26.13.1（`engines` 要求 >=24，仓库根目录已配 `.node-version`，CI 通过 `node-version-file` 读取同一文件）

推荐用版本管理器安装，避免污染系统环境：

```powershell
# 方式一：fnm（推荐，进入仓库目录后会自动识别 .node-version）
winget install Schniz.fnm
fnm install
fnm use
node --version   # 期望 v26.13.1
```

也可从 https://nodejs.org/dist/v26.13.1/ 下载 `node-v26.13.1-x64.msi` 安装。

### 2.2 Git for Windows

默认选项安装即可（安装器第一屏保持 “Git from the command line and also from 3rd-party software”）。应用只接受 `Git\bin\bash.exe` 或 `Git\usr\bin\bash.exe`，**显式拒绝 `git-bash.exe` 包装器**；标准路径会被自动探测，也可手动设置环境变量 `CLAUDE_CODE_GIT_BASH_PATH`。

```powershell
git --version
Test-Path 'C:\Program Files\Git\bin\bash.exe'   # 期望 True
```

### 2.3 C++ 构建工具（仅预编译缺失时才需要）

三个原生依赖默认走预编译二进制，正常情况下**不需要**编译器：

- `better-sqlite3@13.2.0`：自带 `win32-x64.node` prebuild；
- `node-pty@1.1.0`：发布包含 `prebuilds/win32-x64/pty.node`，安装时 `prebuild.js` 命中即跳过编译；
- `@napi-rs/keyring`：通过可选依赖 `@napi-rs/keyring-win32-x64-msvc` 自动安装 MSVC 二进制。

只有 `npm ci` 日志出现 `node-gyp rebuild` 且失败时，再安装 Visual Studio 2022 Build Tools（勾选 “使用 C++ 的桌面开发”）与 Python 3.12，然后重试。

## 3. 克隆与换行符

仓库根目录已配置 [`.gitattributes`](../.gitattributes)（`* text=auto eol=lf`），会自动覆盖 Windows Git 默认的 `core.autocrlf=true`，**新克隆直接按常规 `git clone` 即可保持 LF**：

```powershell
git clone https://github.com/CoderLambert/atelier-handoff.git
cd atelier-handoff
```

验证工作树换行符（索引 `i/` 与工作树 `w/` 均应为 `lf`）：

```powershell
git ls-files --eol | Select-Object -First 5
```

如果是在**加入 `.gitattributes` 之前**已经用 `core.autocrlf=true` 克隆过旧副本、导致 `format:check` 报大量 CRLF 差异，可按以下方式刷新工作树（无需重新下载）：

```powershell
git checkout -- .
```

## 4. 安装依赖

```powershell
cd atelier-handoff
npm ci --no-audit --no-fund
```

预期与检查点：

- 末尾退出码为 0；`node_modules/better-sqlite3/prebuilds/win32-x64.node`、`node_modules/node-pty/prebuilds/win32-x64/pty.node` 存在；
- `node_modules/@napi-rs/keyring-win32-x64-msvc/` 被自动装入；
- Electron 安装步骤会下载 `electron-v45.4.1-win32-x64.zip`，代理环境下若失败，设置 `ELECTRON_GET_USE_PROXY=true` 后重试。

## 5. 无头门禁（与 `windows-2022` CI 作业逐条一致）

以下命令全部在 PowerShell 中、仓库根目录执行。

### 5.1 全量静态检查

```powershell
npm run check
```

包含架构边界、依赖巡航、Query 遗留、i18n、UI 语义与 4 份 tsconfig 编译。期望退出码 0。

说明：输出中的 `missing-tsc-transpiler` 是 dependency-cruiser 对 `typescript@7.0` 的已知非致命告警，扫描仍会完成并报告 `no dependency violations`，不影响退出码。

### 5.2 跨平台矩阵测试（4 个文件，60 个用例）

```powershell
npm run test:cross-platform
```

等价于 `npx tsx --test tests/platform-primitives.test.ts tests/macos-seatbelt.test.ts tests/desktop-tray.test.ts tests/architecture-boundaries.test.ts`，期望：`tests 60 / pass 60 / fail 0`。

（可选）前端纯 Node 单元测试也可在 Windows 直接运行：

```powershell
npm run test:frontend
```

### 5.3 Windows 安全红线探针（fail-closed 是正确结果）

```powershell
node --import tsx --input-type=module -e '
  import { commandsAvailable } from "./server/infra/tools/commands.ts";
  import { getPlatformCapabilities } from "./server/infra/platform/capabilities.ts";
  if (commandsAvailable()) throw new Error("Windows command sandbox must stay fail-closed");
  if (getPlatformCapabilities().ipcTransport !== "named-pipe") throw new Error("Expected named-pipe IPC on Windows");
'
```

无输出且退出码 0 即通过：它证明 Windows 上受控命令沙盒保持硬关闭、IPC 走 Named Pipe。

### 5.4 双端构建

```powershell
npm run build
npm run build:desktop
```

期望均退出码 0，产物在 `dist/client/`（前端包）与 `dist/desktop/main.mjs`、`preload.cjs`。

### 5.5 一键编译、安装到本机并启动（持续使用推荐）

如果希望脱离源码终端、像常规桌面应用一样通过「开始菜单」和桌面快捷方式启动并持续使用：

```powershell
npm run install:windows
```

该命令会自动完成：

1. 编译前端、桌面主进程/预加载、服务端运行包与数据库迁移，并校验 `node.exe`、`better-sqlite3`、`node-pty`（ConPTY）、`@napi-rs/keyring` 与 `claude.exe`；
2. 停止旧版已安装进程后，安装到 `%LOCALAPPDATA%\Programs\atelier`（免管理员权限，应用数据独立保存在 `%APPDATA%\atelier`）；
3. 创建「开始菜单」与桌面快捷方式 `atelier.lnk` 并直接启动 `atelier.exe`。

常用可选参数：`--with-check`（安装前先跑 `npm run check`）、`--no-desktop-shortcut`、`--no-launch`、`--install-dir <绝对路径>`；若只需生成独立目录不修改本机安装，可运行 `npm run package:windows`（输出到 `dist/windows/atelier`）。

### 5.6 桌面「快捷入口」一键编译独立产物

桌面端「快捷入口」（`Ctrl/Cmd+Shift+K`）的「自动化任务」分组已注册按需脚本任务「编译 Windows 独立产物」（slug `build-windows-standalone`，绑定本项目）。点击后执行：

```bash
node --import tsx scripts/windows/build-standalone.mts
```

- 脚本先校验 Windows x64、Electron、`better-sqlite3` 与 `node-pty` 的 Windows 预编译产物；缺失时明确提示先执行 `npm ci`（脚本本身不安装依赖）；
- 然后调用 `npm run package:windows`，把前端、桌面与服务端运行包组装到 `dist/windows/atelier`，不安装到本机；
- 任务为按需手动触发（`timing.kind = manual`），不会定期自动运行；退出码、耗时与 stdout/stderr 可在「自动化任务」页面查看，也可在快捷入口将该项钉选到顶栏。

同一命令也可在源码终端直接运行；脚本源码在 `scripts/windows/build-standalone.mts`。

### 5.7 生成可分发的免安装 ZIP

独立产物验证后，可一条命令生成发给他人的压缩包（含使用说明与校验值）：

```powershell
npm run archive:windows           # 复用已编译的 dist/windows/atelier
npm run archive:windows -- --build # 先重新编译再归档
```

输出在 `dist/windows/`：

- `atelier-<版本>-win-x64.zip`：顶层为 `atelier/` 目录与 `README.txt`（ASCII 文件名，内容为中文说明，避免不同区域设置解压乱码）；
- `atelier-<版本>-win-x64.zip.sha256`：`sha256sum -c` 格式的校验文件。

脚本优先使用 7-Zip（`C:\Program Files\7-Zip\7z.exe`，也可用环境变量 `SEVENZIP` 指定），未安装时回退 Windows 10 1803 自带的 `C:\Windows\System32\tar.exe`（bsdtar）。归档前后会校验 `atelier.exe` 与 `resources/release.json` 是否齐备。自定义文件名可用 `--name <基础名>`。

## 6. 桌面人工冒烟（CI 不覆盖，真机必做）

先用临时数据根，避免污染日常数据：

```powershell
npm run build
npm run build:desktop
$env:ATELIER_DATA_DIR = "$env:TEMP\atelier-win-acceptance"
npm run desktop
```

Electron 窗口出现后按清单验收：

1. 首启弹出「绑定项目目录」，绑定一个新建的空目录（如 `$env:TEMP\atelier-demo-project`），对话框正常关闭；
2. 新建会话，打开右侧终端：node-pty 经 ConPTY 启动，Shell 探测优先级为显式指定 → `pwsh.exe`（PowerShell 7）→ `powershell.exe` → `%COMSPEC%\cmd.exe`；执行 `$PSVersionTable` 或 `ver`、`dir` 有输出，中文无乱码；关闭终端标签后 shell 进程退出；
3. 设置页可打开，切换中/英文界面，核对可见文案与无障碍名称（两种语言各看一遍主要面板）；
4. 凭证写入走 Windows Credential Manager（`@napi-rs/keyring`），保存账号设置后重启应用仍可读取；单条凭证超 2560 字节（UTF-16LE）会被拒绝，这是预期校验；
5. 触发一次 Agent 的 Bash 类工具调用，预期收到 409 `COMMANDS_UNAVAILABLE`（“当前平台未启用可用的受控命令沙盒隔离，首版不会退回无限制 shell。”）——这是安全红线，不是缺陷；
6. 关闭窗口后检查 `$env:TEMP\atelier-win-acceptance` 下 SQLite 文件正常生成、无残留 electron 进程（任务管理器核对）。

## 7. Windows 上刻意不支持的范围（看到报错不用提缺陷）

| 功能                      | 行为                                | 源码位置                                                       |
| ------------------------- | ----------------------------------- | -------------------------------------------------------------- |
| 受控命令执行（Bash 工具） | 409 fail-closed，不退回无限制 shell | `server/infra/platform/command-sandbox/windows-unavailable.ts` |
| CommitJournal 安全日志    | `UNSUPPORTED_PLATFORM`              | `server/modules/git/commit-journal.ts`                         |
| bash 日志捕获             | 非 Linux fail-closed                | `server/infra/tools/bash-log-capture.ts`                       |
| Python 类 Skill 包执行    | 硬拦截非 Linux                      | `server/infra/skills/package-execution.ts`                     |
| 原生目录选择器            | 仅 Linux                            | `server/infra/attachments/project-picker.ts`                   |

## 8. 不要在 Windows 上跑的命令

- **不要跑完整 `npm test`**：后端 `tests/*.test.ts` 大量用例依赖 bwrap、`/proc`、Linux 文件语义与 Xvfb，CI 的 Windows 作业刻意只跑第 5.2 节的 `npm run test:cross-platform`（前端 `npm run test:frontend` 已支持 Windows 直接运行）；
- 不要跑 `scripts/smoke/*` 与 `npm run smoke:linux`：均为 Linux 桌面/安装态验收脚本；
- `npm run format:check` 可跑但不属于 Windows CI 矩阵；若报大面积 CRLF 错误，回到第 3 节修复换行符后重试。

## 9. 故障排查

| 现象                                                                                                                               | 处理                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format:check` 全仓报错                                                                                                            | 旧工作树残留 CRLF（或检出时尚未带 `.gitattributes`），执行 `git checkout -- .` 刷新工作树换行符后重试                                                                                                                                                            |
| `npm ci` 卡在 node-gyp / 找不到 MSBuild                                                                                            | 预编译未命中，安装 VS 2022 Build Tools（C++ 桌面负载）+ Python 3.12 后重试；确认未设置 `npm_config_build_from_source`                                                                                                                                            |
| 启动终端报 `pty.node` 加载失败                                                                                                     | 检查 `node_modules/node-pty/prebuilds/win32-x64/pty.node` 是否存在、架构是否 x64；删除 `node_modules` 重新 `npm ci`                                                                                                                                              |
| better-sqlite3 报 `EBUSY`/`EPERM`                                                                                                  | Windows 文件锁，常见于杀毒软件实时扫描或上次进程未退出；关闭占用句柄、把项目目录加入杀软排除项后重试                                                                                                                                                             |
| Electron 下载失败                                                                                                                  | 配置代理（含 `ELECTRON_GET_USE_PROXY=true`），或手动从 GitHub Releases 放入 npm 缓存                                                                                                                                                                             |
| 桌面窗口起不来                                                                                                                     | 确认先执行过 `npm run build` 与 `npm run build:desktop`；查看数据根目录下日志与终端输出                                                                                                                                                                          |
| `TERMINAL_UNAVAILABLE 找不到可执行的本机 shell`                                                                                    | 系统缺少 pwsh/powershell/COMSPEC 任一可用项；检查 `%COMSPEC%` 与 PowerShell 安装                                                                                                                                                                                 |
| Git Bash 探测为空                                                                                                                  | 确认 `C:\Program Files\Git\bin\bash.exe` 存在；或显式设置 `CLAUDE_CODE_GIT_BASH_PATH` 指向 `bash.exe`（不能是 `git-bash.exe`）                                                                                                                                   |
| Git 工作区报「操作失败。请检查系统 Git 和工作树后重试。」，手动复现 `git` 报 `fatal: unable to access '\\.\nul': Invalid argument` | 旧版本把 `os.devNull`（Windows 上为 `\\.\nul`）传给 `GIT_CONFIG_GLOBAL`/`core.hooksPath`/`core.attributesFile`，Git for Windows 无法访问；已统一改用 `gitNullDevice`（Windows 为 `NUL`）。安装包含该修复的版本即可                                               |
| 文件变动已加载，但提示「无法确认是否有待恢复的提交操作。」                                                                         | 多提交安全日志（CommitJournal）仅支持 Linux，旧版本在 Windows 仍无条件构造，读取待恢复列表时抛 `UNSUPPORTED_PLATFORM`；已改为非 Linux 直接返回空列表，并在提交/恢复入口返回明确的 `PLAN_PLATFORM` 提示。多提交计划发布在 Windows 仍属刻意不支持范围（见第 7 节） |

## 10. 回传证据的要求

每一步保留完整终端输出（不要只截最后一行），失败时附上：

1. `node --version`、`npm --version`、`git --version` 与 `git config --get core.autocrlf`；
2. 失败命令的完整输出；
3. `npm ci` 失败时附上 `npm ls better-sqlite3 node-pty @napi-rs/keyring` 输出；
4. 桌面冒烟失败时附数据根目录下的日志文件；凭证库含密钥，回传前不要导出 Credential Manager 内容。

参照本指南第 5 节全绿、第 6 节清单通过，即完成 Windows x64 首轮真机验收；剩余发行级事项（签名、安装器、命令沙盒 WSL2 后端）在后续阶段推进。
