# Windows x64 本机一键编译安装与启动方案

日期：2026-12-04。关联路线图：[桌面路线图](../../openspec/roadmaps/build-atelier-desktop/roadmap.md)（P8 前置本机安装体验）与[跨平台改造决策](2026-12-04-cross-platform-macos-windows.md)。

## 一、问题与范围

用户需要在 Windows x64 真机上从源码**一键完成编译、安装到本机固定目录、创建系统快捷方式并启动持续使用**，后续更新源码只需重跑同一命令即可平滑覆盖升级，不丢失历史会话和配置，也不需要长期保留源码终端窗口（`npm run desktop`）。

当前限制：
- `desktop/bootstrap/environment.mts` 与 `desktop/host/lifecycle/runtime.mts` 已支持 Windows 打包态运行（读取 `process.resourcesPath/runtime/bin/node.exe`、`server/main.js`，数据根默认落在 `%APPDATA%\atelier`）。
- 仓库仅有 Linux 打包脚本（`scripts/linux/package.mts`）及从 Linux 交叉组装无终端预览 ZIP 的脚本（`scripts/package-platform-preview.mts`），尚未提供在 Windows 本机直接运行的一键编译与安装入口。
- 跨平台决策文档阶段 3 规划的 `electron-builder` + NSIS + `electron-updater` 依赖额外打包工具下载与代码签名基础设施，在开发验收阶段和代理网络下门槛较高。

## 二、查阅来源

- Electron 官方应用分发目录规范：[Application Distribution](https://www.electronjs.org/docs/latest/tutorial/application-distribution)（Windows 下拷贝 `electron/dist`、`electron.exe` 重命名为 `atelier.exe`、移除 `resources/default_app.asar` 并放入 `resources/app` 后，`app.isPackaged` 为 `true`）。
- 仓库既有打包与更新实现：
  - `scripts/linux/package.mts`（`compileDesktop`、`closure`、`RUNTIME_MIGRATIONS`、`server/` + `shared/` esbuild ESM 编译、运行时导入与数据库探针）。
  - `scripts/linux/update-local.mts` 与 `scripts/linux/local-update/apply.mts`（先构建验证再停旧进程、目录备份与原子切换、失败回退、拉起新实例）。
  - `scripts/desktop-credential-release.mts`（声明 `@napi-rs/keyring-win32-x64-msvc` 与 `keyring.win32-x64-msvc.node`）。
  - `node_modules/node-pty/lib/windowsPtyAgent.js` 与 `lib/utils.js`（Windows 下从 `prebuilds/win32-x64/` 加载 `conpty.node`、`conpty_console_list.node`、`pty.node`、`conpty/conpty.dll`、`conpty/OpenConsole.exe`、`winpty-agent.exe`、`winpty.dll`）。

## 三、候选对比

| 评估维度 | 方案 A：立刻引入 `electron-builder` 打 NSIS 安装器 | 方案 B（采用）：本机复用已安装 Electron/Node 直出独立目录 + 用户级安装与快捷方式 |
| --- | --- | --- |
| **网络与外部依赖** | 需下载 `nsis` / `winCodeSign` 等二进制缓存，国内网络易失败 | 零新增构建依赖，直接复用 `npm ci` 已安装的 `electron` 与当前 `node.exe` |
| **首次部署体验** | 编译出安装包后还需再点一次安装向导 | 单条命令 `npm run install:windows` 自动完成编译、校验、停旧进程、安装、建快捷方式并启动 |
| **覆盖升级与数据保留** | 需处理 NSIS 进程占用检测 | 安装脚本先校验新包可用，再关闭旧安装目录进程并备份回退，数据独立留在 `%APPDATA%\atelier` |
| **与未来正式发行的关系** | 直接进入阶段 3 发行格式 | 不冲突；未来引入 `electron-builder` 对外发版时可并存，且复用同一套资源校验边界 |

## 四、结论与理由

1. **采用方案 B**，新增 `scripts/windows/package-helpers.mts`（跨平台纯逻辑与校验辅助）和 `scripts/windows/install.mts`（Windows x64 打包、安装、快捷方式与启动入口），在 `package.json` 暴露：
   - `npm run install:windows`：编译前端/桌面/服务端，验证运行时与原生绑定后，安装到 `%LOCALAPPDATA%\Programs\atelier`（免管理员权限），生成开始菜单（`%APPDATA%\Microsoft\Windows\Start Menu\Programs\atelier.lnk`）与桌面快捷方式（`%USERPROFILE%\Desktop\atelier.lnk`），并独立启动 `atelier.exe`。
   - `npm run package:windows`：仅组装独立输出到 `dist/windows/atelier` 而不修改本机安装目录。
2. **原生模块与运行时校验**：
   - `node.exe` 优先取当前 Node 24+ x64（或 `ATELIER_BUILD_NODE`），通过 PE32+ x64 魔数校验；
   - `better-sqlite3` 仅保留 `prebuilds/win32-x64.node`；
   - `node-pty` 保留 `lib/` 与 `prebuilds/win32-x64/` 运行时文件（排除 `.pdb` 调试符号以减小体积），兼容 ConPTY 与 WinPTY 回退；
   - `@napi-rs/keyring` 配对纳入 `@napi-rs/keyring-win32-x64-msvc`；
   - `@anthropic-ai/claude-agent-sdk` 配对纳入 `@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe`。
   - 启动阶段在同盘临时目录完成组装后，使用随包的 `bin/node.exe` 校验语法、SQLite/Drizzle、Keyring 与 `claude.exe --version`，确认可用后再替换目标目录。
3. **快捷方式图标与退出保护**：
   - 复用 `desktop/host/lifecycle/tray-policy.mts` 内嵌 PNG 封装生成合法 Windows `.ico`（PNG-in-ICO），作为开始菜单和桌面快捷方式图标；
   - 替换安装目录前先温和停止指向该安装目录的旧 `atelier.exe` / 子进程，并在重命名切换时保留 `.previous` 备份目录，任一步失败自动回滚；
   - 拉起 `atelier.exe` 时显式删除 `ELECTRON_RUN_AS_NODE`，以 `detached: true` + `unref()` 启动，保证关闭构建终端后应用持续独立运行。

## 五、验证和回退条件

- **Linux 本机静态与单测验证**：
  - `npm run check`、`npm run format:check`、`npm run check:headers` 全绿；
  - 新增 `tests/windows-install.test.ts`（纳入 `npm run test:cross-platform`）验证 PE32+ x64 头校验、ICO 打包、Windows 原生依赖文件筛选、PowerShell 快捷方式脚本转义及安装路径校验。
- **Windows 真机验收清单**（在目标 Windows 10/11 x64 上执行）：
  1. 执行 `npm run install:windows`，确认自动打开 `atelier.exe` 窗口且关闭 PowerShell 后窗口仍正常存在；
  2. 从「开始菜单」或桌面快捷方式再次打开，确认可正常新建项目、打开终端（ConPTY）、保存凭证（Credential Manager）；
  3. 修改源码或再次执行 `npm run install:windows` 覆盖升级，确认旧进程被平滑关闭、历史会话与 `%APPDATA%\atelier` 数据保留完好。
- **回退条件**：该能力完全隔离在 `scripts/windows/` 与 `package.json` 的 `install:windows` / `package:windows` 脚本中，不影响 Linux/macOS 构建与 `npm run desktop` 开发态；安装过程中若阶段校验或切换失败，保留原 `%LOCALAPPDATA%\Programs\atelier` 目录与 `%APPDATA%\atelier` 用户数据不受损。
