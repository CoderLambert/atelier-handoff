# Orca 扩展本地试用（ATELIER-126）

## 问题与范围

基线 origin/main 81af905e，分支 plugin/orca/feat/extensions。Atelier 的 shared/plugins/external-manifest.ts 不接受原生 orca-plugin.json。ATELIER-124 用 Chromium 对三个固定样本实际跑通了单次画图保存回读、npm 运行关闭、Git 查询，未覆盖真实安装器和用户审批。本轮从插件设置逐个预览、确认安装，沿用开关、摘要授权、禁用卸载。验收 Linux 本地桌面。用户主动点击安装，不自动开启可信插件开关。以发现技能指导后续选型。

## 依据与取舍

- [stablyai/orca 0b599096](https://github.com/stablyai/orca/blob/0b599096a419aabdeedd617480936981a380082e/docs/reference/plugin-authoring.md) 的 sandboxed-ui、trusted-worker、document.session 与 plugin.request。核对 [宿主接口](https://github.com/stablyai/orca/blob/0b599096a419aabdeedd617480936981a380082e/docs/reference/plugin-host-api.md) 和 [官方目录](https://github.com/stablyai/orca-plugins/blob/main/orca-catalog.json)、[社区目录](https://github.com/stablyai/orca-community-plugins/blob/main/orca-catalog.json)。
- 已读 stablyai/orca-plugins Excalidraw 2.7.0 的 editor/index.html、build/src/scene-sync.js，duknd/workspace-script-runner 0.1.0 的 src/worker.ts 和 SatangBudsai Git Control 0.29.5 的 panel/sidebar.html、worker/main.mjs。原生插件 Worker 可以直接访问文件与进程。直接执行会绕过 Atelier 项目边界，复制整套 Orca 运行时则负担过重。
- 沿用 Atelier 现有安装器和受信扩展的项目级 HostServiceContainer、createWorkerHostBridge、task-runner 的终端服务、Git 只读服务。第三方前端只在隔离 iframe 中使用，窗口间通信限绑定的端口和具体操作。受信代码只包括自己维护的适配器，禁止执行上游 Node Worker。白板优先使用项目级存储，需可导入导出或保存回读。脚本限项目 package.json 的安全命名并由用户确认，Git 限状态、差异、历史。暂不支持任意插件。直接复用现成 esbuild、Zod 和插件 SDK。
- 发布权限未验证，尤其 Git Control 未见随包许可。使用本机锁定原件生成独立的可安装目录，忽略生成物，禁止随源码分发第三方包。缺包明确提示准备步骤，保留既有其他入口。

## 预审、验收和回退

按样本适配，不增加通用任意代码入口。路径、命令、项目和终端归属在可信边界校验。不得扩大公共静态文件读取范围，iframe 禁止同源和网络访问，避免将数据交给外部 URL。切换项目、停用、卸载、超时、断连时，释放端口与终端并避免覆盖未保存内容。验证伪造消息、越权路径、非允许命令、禁用操作、暗亮主题和重新打开。产品功能仅以真实安装流程验收，独立预演与产品结果分开记录。失败可禁用卸载对应扩展、移除本地生成物并撤销本分支，原生插件不迁移。

## 2027-01-01 · P0 回归与 P1 共用 SDK

试用版三份 frame.ts 分别拼装 window.orca，host.has 固定返回 false，插件监听和页面清理重复，两个 Worker 都引用 Git 目录内的协议。先保存三个试用包的可观察行为，再抽取公共接口。保留包 ID、现有存储键、项目 scope 和授权流程。试用实例文件不参与自动验收。

- 再次核对上文 Orca 0b599096 的 Frame API、plugin.request/on、document.session 和 plugin-host-api.md 的 workspace.readContext、storage.get/set、settings.get、terminal.create。后者是 Worker 操作。参照前述 Excalidraw 自定义编辑器与 Workspace Script Runner 面板各自的入口和失败路径。Atelier 的 shared/plugins/host-sdk、server/infra/plugins/worker-host-bridge.ts、scripts/orca/surface.tsx 已提供注册、IPC 与可信确认。
- 选择按现有三个样本实际消费抽取接口。单一清单描述 ID、权限、可调用方法和适配类型，面板及文档复用 frame SDK、环境变化、订阅释放、错误与超时。宿主侧按插件和项目分发，Worker 共用 workspace 和终端受控服务。无需第二套安装器、完整模拟所有 Orca 服务或启动上游 Worker。已支持的 host.has 必须有真实实现，未支持方法明确拒绝，不能以透传底层 IPC 降级。脚本命令审核和终端归属保留在可信端。
- 预审核对未知插件、越权、取消及面板销毁。原生文档回调仅适用于项目白板，未接入磁盘编辑器。首批用锁定包安装、保存重开、确认运行与停止、只读差异和历史、卸载回归，另测通用契约、事件释放和跨项目拒绝。仅本地刷新生成目录。异常时沿用原有已安装摘要，移除新适配器，按原固定输入重建旧版本。P2 市场与 P3 自动转换单独评估。

## 2027-01-01 · P2 至 P6 交付顺序

ATELIER-126 继续沿用同一工作树。P2 做目录同步、搜索、输入 GitHub 仓库分析以及 20 个分层样本。P3 将可判定的原包自动转换，经现有预览、信任与安装路径接入。P4 从编辑器按类型打开、保存项目文件。P5 通过受控工具向智能体开放适配能力。P6 由智能体按分析结果生成适配器、隔离验证、交用户决定是否安装。各阶段分别验证和回退。明确区分原始包和经验证的本地有限功能适配，未经审核的上游 Worker 不得当作可信宿主代码运行。

### P2 决策与预审

已有的安装器只识别 Atelier 清单，且手工查目录遇到过社区 JSON 截断。2027-01-01 从 stablyai/orca-plugins 和 stablyai/orca-community-plugins 各自 main 的 orca-catalog.json 完整解析出 52 和 1882 项，前者使用子目录，后者常用镜像提交。核对上文原版清单与 [Orca 编写指南](https://github.com/stablyai/orca/blob/0b599096a419aabdeedd617480936981a380082e/docs/reference/plugin-authoring.md)、[Git Trees](https://docs.github.com/en/rest/git/trees) 及本项目 81af905e 的 github-installer.ts 中 parseGithubPluginUrl、previewGithubPlugin 及其截断、哈希和请求预算处理。只读分析不能以安装预览代替。沿用 GitHub HTTPS 白名单、提交与子目录固定、限量读取和显式错误。按用户请求同步，按来源区分成功和失败，失败时保留最近可用结果并标明。点击候选才读源码，避免批量拉取与后台执行。无新增守护服务或周期任务。

比较字符串搜索、运行上游 SDK 与静态语法树。前者无法区别注释，后者可能执行任意代码。选用已有 babel/babel 7.29.14 @babel/parser 的 parse 和 parse5 8.1.1 的 Parser.parse，读取本地安装的 lib/index.js 与 dist/parser/index.js。显式声明生产依赖。对解析错误、动态分发、跳过的大文件和未知接口保留不确定性。结合 shared/plugins/orca-catalog.ts 和真实入口，区分宿主调用、面板业务请求、文档协议、原生依赖与声明，按去重方法报告覆盖率与适配成本。仅靠地址、包名、描述或静态覆盖率永远不能授予权限。网络请求有超时与取消，拒绝任意域名、危险路径和失控解包。测试混合目录、URL、实际样本、恶意输入、空结果和失败重试，以及设置页中英文交互。失败时可移除独立页面入口、接口和分析模块，不改变三个本机包与用户状态。

### P3 至 P6 的复用边界和验收

工作树于 2027-01-01 从 81af905e 快进至 faed4903。主线带入了 [智能体互操作](2027-01-01-agent-interop.md) 的统一工具目录、冲突检查和 LSP 更新。保留本轮未提交工作，后续在此基线上验证。

- **原包转换**。核对上文 Orca 编写指南的 data、declarative、sandboxed-ui 和 trusted-worker，读取 stablyai/orca-plugins 的 One Dark Pro 1.0.0 和社区镜像 Onyx 0.1.4、Vesper 0.1.0 的 themes 与 terminalThemes。颜色数据可以按白名单映射到已有 frontend/src/styles/themes.css 的语义变量和终端色板。不能直接注入 CSS、字体、任意 URL 或脚本。CubeSandbox 0.2.1 的 mcpServers 使用 python3 -c 和原生目录引导，需区分独立可用的服务与依赖原生宿主的启动命令。复用现有 MCP 导入、预览和项目选择，不自动运行服务。参考 server/modules/plugins/external/installer-service.ts 的 preview、install、checkUpdate 和 external-manifest.ts 沙箱约束。转换由确定性映射处理，用户检查来源、提交、派生摘要和权限，安装时重新核验。仅有已适配子集可安装，拒绝伪造包名和未经审核的 Worker。验收实际导入、启用、撤销、换包拒绝和主题清理。
- **文件编辑**。复用 frontend/src/app/plugins/host-sdk/file-viewer-registry.ts 的 register 和 Code Explorer IDE 的 useEditorViewerState、EditorMainContent、useTabSaveLifecycle。与 Excalidraw 2.7.0 的 editor/index.html、scene-sync.js 以及本仓 scripts/orca/sdk/document-session.ts 对照。文件查看器只更新当前文件对应的编辑缓冲区，沿用现有冲突、保存、脏标签和只读判定。不能赋予 iframe 任意路径读写。按多标签、关闭回读、外部改动冲突、错误文档和退回源代码验证。保留左侧原项目白板。
- **智能体**。复用主线的 server/modules/plugins/external/worker-mcp-tools.ts、mcp-governance.ts 和 server/modules/runs/capabilities/catalog/plugins.ts。工具按项目、安装摘要和权限裁剪，写入或运行操作需审批。复用现有编辑器诊断，插件工具不重复冒充内置工具。真实宿主与模型替身证据分开，撤权、项目切换、取消和拒绝必须无副作用。
- **生成适配器**。扩展发现技能，让智能体结合报告和源码生成可执行的适配交付物，优先使用声明式模板，缺少接口时明确任务和限制，隔离构建与验证后才可进入预览。生成与信任、发布相互独立，禁止市场元数据指挥智能体执行命令。验证一个未登记过的原包、一个明确拒绝的候选和一次生成到试用的全流程。无须新建常驻模型服务。
- **回退和清理**。撤销安装、停用工具、切回原主题或文本查看器、删除隔离生成物分别可回退。断连用既有请求 signal 和插件生命周期处理，适配器不自行持有数据库、守护进程或跨项目状态。对权限、安装、编辑和工具路径各做定向回归，再跑跨层门禁。

### P5 及 P6 补充验证

主线新增 #304 单会话 stdio 和 #305 终端边界，工作树已快进到 9cd1548c。复用 [单次授权通道](2027-01-01-interop-transport.md)，在隔离 HOME、仅本机回环网络下实测 tests/interop/mcp-stdio.test.ts，8 项通过，含真实 Codex 0.180.0 发现和调用测试用 terminal_list。该证据只验证原通道，新加 Orca 工具另行验证。白板创建要避免先判断存在再写入引入并发覆盖，沿用 server/infra/platform/link.ts 中 atomicPublishNewFile 的同目录排他发布及 server/modules/sessions/fork-sdk.ts 的失败清理路径。授权仅限当前项目，有重名、软链接、越界和已撤销的调用应拒绝。旧写入接口的默认行为不变。Worker 收到已下发请求的取消通知时只中止指定请求，已经完成的外部操作不能许诺撤销。

P6 取 sabre-coder.release-downloads 1.0.0 的社区镜像提交 333aeecc2de7536c7a77d56506024fd7498c456b 作为未注册样例。清单只有一个 panel，panel.html 的 Example 能离线演示，含内联 JavaScript，P3 的纯静态路径应拒绝。由智能体在独立目录生成受限适配器，不在分析阶段执行不可信代码。沿用 frontend/src/app/plugins/external/sandbox-frame.tsx 的隔离框架和 server/http/plugins/asset-route.ts 的 CSP，试用只在临时数据根中进行。禁止原包声明冒充高权限 Atelier 清单，生成物不得自动进入用户安装目录。报告入口只带经校验的来源，不拼接上游说明、脚本或指令。

### 验证后调整

- **同一个工具只有受控入口**。普通面板 RPC 和流式通道不能使用仅供智能体的 Worker 方法。由宿主写入进程内来源标志，并在异步启动前后复检项目、安装版本、摘要与授权。换版时使旧的启动失效，避免陈旧进程接收新请求。普通插件已有的非专属方法沿用原路径。发现权限回归时先禁用对应适配包，保留审批和审计记录。
- **可复现的适配**。静态转换之外，单页离线交互使用受限按钮映射，或审阅后绑定固定来源、ID、版本、入口、SHA-256 和 1 至 24 个可观察动作。抽取脚本后用 parse5 在页面头部插入脚本哈希策略，避免带属性的 head 被遗漏。沙箱响应另设 CSP，不注入宿主桥。生成器先在临时目录验证摘要和 Chromium 交互，成功才输出包。临时目录失败清理，保留失败说明。复查来源时若限流，不能按新版本通过处理。
- **桌面权限**。复核 Electron 45.4.1 的 [权限检查和请求回调](https://www.electronjs.org/docs/latest/api/session#sessetpermissioncheckhandlerhandler)、本机 electron.d.ts 和 desktop/host/lifecycle/window.mts。旧主窗口 origin 兜底不能区分同源子框架。两个回调都要求可信且存活的工作台主框架、匹配的请求来源和本窗口 WebContents。隔离验收用虚拟麦克风，主框架成功，同源子框架被拒绝。若某项功能需要子框架调用，单独设计受控桥和审批，不能恢复全窗口兜底。
- **证据边界**。Linux x64 上实际安装三个可信适配包和一个通过配方生成的沙箱包，实测 Codex 0.180.0 通过 stdio 调用 orca_scene_read。只在回环网络运行，无在线模型对话。已有工具目录和进程内测试不代表其他厂商客户端全部通过。市场样本和执行日志分别记录可转换与实际验收的范围。

### ATELIER-150 · 固定来源二进制查看器

以 57046766 为基线。对照 [Orca 官方目录](https://github.com/stablyai/orca-plugins)、[自定义编辑器模型](https://code.visualstudio.com/api/extension-guides/custom-editors)、原版 image-markup 与 sqlite-browser 的 7052077d75e572688be3c7bc3d1e6826f88fc3ed、spreadsheet 的 6f10c477cc25689f9d213a7343dc39a3f036bd30。核对三份清单、editor/index.html、document-sync.js、workbook-document.js 与 SQLite 的 SQL.js Worker 和 Wasm。三者只声明 customEditors，文档为 bytes。复用原版 UI 和解析库、现有安装器及 file-viewer-registry，避免分别重写三套编辑器。普通 HTML 沙箱不提供文件，受信插件的全工作区权限超出需求。

仅允许固定发行提交、路径与原件校验一致的派生包，单独预览和确认。宿主决定后缀和写入策略。隔离页只拿到当前明确打开的文件副本，宿主执掌保存、冲突、权限与项目生命周期，不向页面开放通用文件系统、网络、Node 或任意路径写入。仅为 SQLite 允许本地解析 Worker 和 Wasm，销毁时释放资源。拒绝未知版本和伪造注册，保留原有打开方式。用三份真实原件在临时项目验证市场安装、打开、SQLite 查询、图片和表格编辑保存回读、撤权与冲突。回退先停用派生包，保留原文件和内置查看器。原件与构建产物不直接纳入仓库。

SQLite 的隔离页无法直接加载跨源 Worker。宿主将校验过的脚本交给本地 Blob Worker，显式传入 Wasm 二进制，保留网络限制。Linux 本地更新只允许显式选择已有插件目录下的 TypeScript 源码和客户端入口产物，已安装的受信插件仍由用户确认更新。若回退，先处理未保存文档，再切回旧宿主与对应的 Code Explorer IDE。
