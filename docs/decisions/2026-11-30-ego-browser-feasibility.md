# Ego Browser 在 Atelier Linux 桌面的替代可行性

日期 2026-11-30。外部项目通过公开文档、发布清单和固定版本源码核查。

## 问题与结论

现有浏览器同时服务两条用户路径。用户在工作台右栏打开网页、接管同一标签登录、交还给 Agent。Agent 通过 `browser_*` 执行授权范围内的网页任务，截图和下载回到工作台。评估以当前 Linux x64 安装目标为准，并以 [桌面路线图 P4/P5](../../openspec/roadmaps/build-atelier-desktop/roadmap.md) 的使用方式为基线。

**现阶段保留内置浏览器。** Ego Linux 实现适合评估为按项目启用的独立浏览器。完整替换需要产品接受独立窗口，或建设一条网页画面和输入转发链路，并重新实现 Atelier 的控制、下载和进程生命周期。若目的是让 Agent 更稳地操作网页，优先对照 Ego 的定位、等待和跨 frame 行为，验证差异后再改现有执行层。

## 当前实现与替代成本

| 职责 | Atelier 当前实现 | 改用独立 Chromium 的影响 |
| --- | --- | --- |
| 右栏与原生输入 | Electron main 创建并挂载 `WebContentsView`。右栏负责尺寸、收起、展开和弹窗遮挡，main 同步缩放和焦点 | 独立 Chromium 提供顶层窗口，经 CDP 驱动。Electron 的 `WebContentsView` 接收本进程的 `WebContents` 对象。若保留同窗，需要自建画面传输和输入转发，并补验 IME、剪贴板、缩放、焦点和文件对话框。[Electron 45.4.1 API](https://github.com/electron/electron/blob/v45.4.1/docs/api/web-contents-view.md) |
| 项目与登录 | `persist:atelier-browser-<project hash>` 为每个项目保存独立站点数据。当前工作台拒绝访客加载自身管理地址，拒绝网站权限请求，并在宿主处理弹窗和导航 | 外部方案需要 Atelier 持有每项目独立的 `user-data-dir`、进程和标签归属。旧 Electron 登录数据的兼容性未验证，试验以新 profile 手动登录；普通 Chrome/Brave profile 导入会扩大登录数据的共享范围 |
| 授权与交接 | 运行时校验项目授权修订、运行模式和审批。Main 接管时先取消并等待在途操作，随后拒绝所有 Agent 读写和截图。交还清除旧 refs，并将 Agent 指向用户交还的标签 | 独立方案需要共享一个控制权来源，覆盖新调用、在途调用和迟到结果。给模型直接开放脚本、通用 CDP 或同一 profile 的第二条自动化通路会绕开这条链路 |
| 截图、文件与恢复 | 截图进入会话交付物。下载由 Electron Session 事件跟踪，支持项目内列举、取消、预览及打开。开发更新会等人工接管和运行中的浏览器操作结束 | 外部浏览器要把下载进度、来源标签、项目归属和最终文件显式交给 Atelier。还需要管理失联、停机、重启回收，以及恢复原标签过程中可能已经收到的站点副作用 |

源码入口为 [右栏挂载与遮挡](../../frontend/src/app/use-native-browser-slot.ts)、[视图、分区与人工接管](../../desktop/browser/controller.mts#L205)、[工具注册与审批](../../server/modules/runs/mcp-tools/browser-tools.ts#L14)、[授权撤销](../../server/desktop-browser-access.ts#L14)、[宿主 IPC](../../desktop/main.mts#L122) 和 [下载](../../desktop/browser/downloads.mts#L97)。当前协议支持可选 `allowedOrigins` 并由宿主消费，内置 `browser_*` 的注册调用目前没有传这个字段。

导航、AX 树快照、截图、点击、输入、等待、滚动、表单批填和 JS 对话框已有内置实现。快照还支持按角色、名称或可编辑性定位长页控件。Ego 的价值应按同一任务的成功率、错误操作和模型往返来评估。已有工作台功能见 [CDP 决策](2026-11-27-browser-cdp-upgrade.md) 与 [安装版浏览器证据](../evidence/desktop-p7-linux-x64/native-browser.json)、[超时与恢复证据](../evidence/desktop-p7-linux-x64/browser-timeout-recovery.json)。当前官方 Vimium 包在 Electron 的兼容问题已有单独记录。系统 Chromium 有机会改善特定扩展兼容性，当前测试范围尚未验证扩展。[Vimium 调研](2026-11-29-desktop-vimium.md)

## 本机隔离验证

环境为 Omarchy 4.5.0 / Arch Linux x86_64、Hyprland 0.56.2、Wayland、Chromium 155.0.8059.84。工作区锁定 Electron 45.4.1。当前 PATH 能找到 Chromium 和 Brave，未找到 `ego-browser` 或 `ego-lite`。

以本机 Chromium 运行两个临时 profile，经进程私有 CDP pipe 控制，保留 Chromium 沙箱。测试服务只监听 `127.0.0.1`，页面、cookie 和 localStorage 全为合成数据。

- Hyprland 对这两个测试 PID 的窗口均报告 `xwayland=false`，确认打开了两个原生 Wayland 顶层窗口。
- CDP 对本地测试页完成 AX 树读取、按钮点击和 PNG 截图。
- 同一 URL 在 profile A 写入持久 cookie 与 localStorage，profile B 两项都为空。关闭后重新打开 A，两项均恢复。

复测条件为以两个临时 `--user-data-dir` 启动本机 Chromium，指定 `--ozone-platform=wayland --remote-debugging-pipe`，使用 `hyprctl -j clients` 按进程 PID 核对窗口，在相同环回 URL 对两个 profile 执行存储读写和重启查看。本轮验证了外部 Chromium 的系统兼容性和 profile 行为。Ego 宿主、真实站点、Atelier 接入和安装件仍待验证。

本轮另复跑了现有浏览器授权、生命周期和查找单测，共 18 项通过。命令为 `node --import tsx --test tests/desktop-browser-access.test.ts tests/desktop-browser-lifecycle.test.ts tests/desktop-browser-find.test.ts`。

## 已核实的外部方案

### CitroLabs 官方 ego lite 和 ego-browser

- 官方桌面程序目前提供 macOS（Apple Silicon、Intel）和 Windows x64。Linux 在路线图上。GitHub v2.2.1 的唯一项目工件是 SDK/Skill ZIP。JS SDK 与 Skill 使用 MIT，桌面应用及其原生绑定独立提供，SDK 由应用的 CLI 注入 `globalThis.ego`。这些公开代码和发布物没有提供可挂到 Electron 现有窗口的官方视图或现成的 `webContents` 传输。 [官方 README](https://github.com/citrolabs/ego-lite/blob/f499162d1b911ba9b320ed31b741dba7ebc2e4d6/README.md#L41-L53) · [SDK 运行说明](https://github.com/citrolabs/ego-lite/blob/f499162d1b911ba9b320ed31b741dba7ebc2e4d6/CONTRIBUTING.md#L51-L78) · [v2.2.1 发布](https://github.com/citrolabs/ego-lite/releases/tag/v2.2.1) · [MIT 许可证](https://github.com/citrolabs/ego-lite/blob/f499162d1b911ba9b320ed31b741dba7ebc2e4d6/LICENSE)
- 上游 Linux PR #291 仍开放。它提出实验性 Linux SDK 宿主，通过私有 Unix socket 和自持有的 DevTools pipe 驱动独立的系统 Chrome/Chromium。可参考宿主管理和 IPC，当前供应状态仍是未合并的社区贡献。 [PR #291](https://github.com/citrolabs/ego-lite/pull/291) · [固定版启动器](https://github.com/nosliwhtes/ego-lite/blob/2be759b69e088f0a59d4945512e89326ee4752d7/package/ego-browser/src/linux/launcher.ts)

### opencue 社区 Linux 移植

- `opencue/agenticbrowser` 是 CitroLabs 的分支。源码安装的 `package/ego-linux` 拉起受管 Chrome/Chromium/Brave/Edge，或连接配置的浏览器级 CDP WebSocket。其可见界面是独立浏览器窗口，Wayland 会话有 X11 显示时默认走 XWayland。强制原生 Wayland 可启动窗口，但程序激活依赖 compositor，移植文档明确可能报告置前失败。这个宿主实现标签页、Task Space、快照、光标和交接能力，模型操作通过桥接进入 stock Chromium。 [Linux 移植源码](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/shim.mjs#L60-L112) · [Wayland 选择逻辑](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/platform.mjs#L31-L55) · [CDP 连接入口](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/chrome.mjs#L707-L715)
- 同仓库有两份 Linux 宿主。v2.3.0-linux.1 发布的 Linux tarball 和哈希对应 `package/ego-linux-host`。这是需要 Node.js 22 或以上与系统 Chromium 的实验性守护进程，独立窗口使用系统 Chrome/Chromium 原生标签页及地址栏，所有 Task Space 位于单一 profile。源码安装的 `package/ego-linux` 有另一套 profile 与任务状态，且默认 Task Space 共享 cookie、localStorage、IndexedDB 等，显式隔离模式才使用独立 context，并可从共用 profile 引入登录状态。两条路径都需要另外建立 Atelier 项目与持久 profile 的绑定。 [发布和校验文件](https://github.com/opencue/agenticbrowser/releases/tag/v2.3.0-linux.1) · [打包入口](https://github.com/opencue/agenticbrowser/blob/78b00eefb91e3e945b6b2b7a17f777f02380c735/scripts/release/package-hosts.sh) · [实验宿主的窗口、隔离与依赖](https://github.com/opencue/agenticbrowser/blob/78b00eefb91e3e945b6b2b7a17f777f02380c735/package/ego-linux-host/README.md#L1-L55) · [源码安装宿主的存储模式](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/README.md#L510-L552) · [MIT 许可证](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/LICENSE)
- 源码安装宿主在交给人工后会拦截许多经桥接送出的 CDP 写动作，但允许截图与部分浏览器级读取。其独立语义快照入口直接调用内部 CDP，交还给 Agent 的 `takeOverTaskSpace` 也是导出的调用。打包宿主有阻止用户接管时页面域 CDP 操作的实现及语义快照测试，同时仍提供脚本可调用的 `takeOverTaskSpace`。源码分别展现了不同策略，仍需验证是否覆盖所有观察通道、并发中途交接及用户确认，才能满足 Atelier 的人工独占。下载逻辑可以把 CDP 下载命令送到当前 browser context，SDK 也具备下载和文件选择，但这些能力没有 Atelier 项目交付登记与授权语义。 [源码安装宿主的允许列表](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/transport.mjs#L89-L102) · [语义快照入口](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/snapshot.mjs#L494-L527) · [所有权切换](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/task-spaces.mjs#L1277-L1323) · [打包宿主用户接管测试](https://github.com/opencue/agenticbrowser/blob/78b00eefb91e3e945b6b2b7a17f777f02380c735/package/ego-linux-host/src/ego-runtime.test.ts#L102-L118) · [打包宿主的控制权切换](https://github.com/opencue/agenticbrowser/blob/78b00eefb91e3e945b6b2b7a17f777f02380c735/package/ego-linux-host/src/ego-runtime.ts#L420-L443) · [下载上下文](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/transport.mjs#L326-L354) · [官方 SDK 下载实现](https://github.com/citrolabs/ego-lite/blob/f499162d1b911ba9b320ed31b741dba7ebc2e4d6/package/ego-browser/src/driver/downloads.ts)
- 从实现推断，`EGO_LINUX_CDP_URL` 只提供接到已有浏览器级 CDP 端点的能力。当前移植依赖浏览器级会话、标签页、浏览器 context 和自有窗口，Electron 的 `webContents.debugger` 绑定在单个 WebContents 上。若复用 Ego 的 JS SDK，需要由 Atelier 主进程实现和维护所选 SDK 能力的适配，映射项目、标签、执行上下文和事件。可先抽取具体语义定位、快照或等待算法评估收益。移植默认的 MCP 工具接受完整 JS 程序，与 Atelier 的逐次受控工具调用相比需要重新定义能力和审批边界。 [移植 WebSocket transport](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/transport.mjs#L144-L151) · [Ego MCP 工具契约](https://github.com/opencue/agenticbrowser/blob/7e44b8a6d6b40d5d4404f0cedfddd1fc2bace2bb/package/ego-linux/src/mcp-server.mjs#L187-L247) · [Electron Debugger](https://www.electronjs.org/docs/latest/api/debugger) · [Electron WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view)

### DeepSeek Harness 的同名 Ego Browser 插件

- 原 `Fisfzy/ego-browser` 已迁到 `omdsh-dev/dsh-ego-browser`。DSH 原生右栏能实时观看并点击、滚动、输入，也可弹出受管 Chromium 窗口。默认 CDP 路线把 Chromium 的 JPEG 帧和事件转发到右栏，鼠标键盘经 CDP 回传。可选 FFmpeg 另行使用，Linux 的系统画面捕捉支持与 CDP 路线不同。由此可行的是「外部浏览器 + 可交互串流」，它需要自行补足原生弹窗、焦点、输入法、剪贴板、辅助技术和文件对话框的产品体验。 [DSH 右栏说明](https://github.com/omdsh-dev/dsh-ego-browser/blob/7802c586cb1067c1b721e01c2cdbe6b082900216/README.md#L44-L55) · [画面后端](https://github.com/omdsh-dev/dsh-ego-browser/blob/7802c586cb1067c1b721e01c2cdbe6b082900216/README.md#L398-L416) · [CDP 输入与图像捕获源码](https://github.com/omdsh-dev/dsh-ego-browser/blob/7802c586cb1067c1b721e01c2cdbe6b082900216/src/worker/capture-cdp.ts)
- 当前插件本体 GPL-3.0-only，内置的 Ego runtime 保留 MIT，可选 FFmpeg 构建是 GPL-3.0-or-later。桌面右栏耦合 DSH UI 服务，README 也说明浏览器跨 DSH 会话共用。插件自带的 Linux shim 将 CDP 直接转发，人工接管时仅靠这个 shim 无法强制禁止模型读写。建议借鉴分帧、背压、操作回传设计，正式引入插件代码前须确认许可证与发行约束。 [第三方许可声明](https://github.com/omdsh-dev/dsh-ego-browser/blob/7802c586cb1067c1b721e01c2cdbe6b082900216/THIRD_PARTY_NOTICES.md#L1-L28) · [跨会话运行范围](https://github.com/omdsh-dev/dsh-ego-browser/blob/7802c586cb1067c1b721e01c2cdbe6b082900216/README.md#L348-L365) · [插件 Linux shim 的控制与观察入口](https://github.com/omdsh-dev/dsh-ego-browser/blob/7802c586cb1067c1b721e01c2cdbe6b082900216/runtime/ego-linux/src/shim.mjs#L66-L121) · [v0.15.3 发布](https://github.com/omdsh-dev/dsh-ego-browser/releases/tag/v0.15.3)

## 可选方案与验收

| 方案 | 适用目标 | 工程取舍 |
| --- | --- | --- |
| 保留右栏，改进内置执行层 | 保持当前人机协作体验，提高自动化成功率 | 在 `desktop/browser/cdp-driver.mts` 与 `tool-executor.mts` 验证并按需复用定位、等待、frame 定位和快照思路。沿用现有 `browser_*` Schema、审批、项目分区、原生视图和下载。上游 SDK 整体替入需要实现并验证宿主绑定 |
| 增加按项目启用的独立浏览器 | 接受用户去独立窗口接管，以换取标准 Chromium 和特定站点或扩展的兼容性 | UI 显示浏览器选择及控制状态，新增后端接在已验证的桌面请求与具体动作执行之间。由 Atelier 管理受监督的进程和专用 profile，向 Agent 继续提供结构化工具。先使用本机 Chromium 作对照，再加入锁定版本的 Ego Linux 宿主，量出 Ego 自身的收益 |
| 把独立浏览器画面接进右栏 | 同窗显示外部浏览器 | 观察画面可走 CDP screencast。要达到当前原生交互效果，还需要输入、防串项目、窗口事件、IME、缩放、剪贴板和下载集成。Wayland 上顶层窗口贴靠依赖 compositor 的布局，保留现有右栏交互还需要独立实现。[Electron Wayland 窗口限制](https://www.electronjs.org/docs/latest/api/browser-window#winsetpositionx-y-animate) |

如果继续验证，先冻结一组同输入任务，包括截断长页定位、动态表单、iframe、站点弹窗和测试下载，比较现有实现、独立 Chromium 基线及固定版本 Ego 的任务成功率、调用次数、关键步骤延迟、误操作和资源占用。只有候选带来实际收益时才推进产品接入。接入后用独立数据根和安装件验收以下行为。

1. 项目 A/B 同站存储和标签隔离。项目 A 重开继续使用自己的登录。用测试账号手动接管并登录同一页，接管与撤权期间拒绝快照、截图、新输入和迟到结果。交还后旧引用失效，Agent 重新观察后继续。
2. 过滤非法导航和不属于项目的目标。验证站点权限、下载、文件选择与交付归属。工具动作经过原有审批，宿主使用私有连接。
3. 在活动请求、人工接管、浏览器崩溃和正常退出下检查取消、恢复、超时结果和进程回收。用安装件确认 Chromium 的依赖发现和异常提示。若选择右栏画面转发，另验中文 IME、缩放、剪贴板、前后台切换、弹窗遮挡与文件选择。

试验期间使用独立 profile 和独立配置。回退时关闭试验并回到现有浏览器入口，试验 profile 可按需保留供问题分析。只有为正式切换确立登录、下载与扩展的迁移和回退路径后，才考虑移除现有实现。
