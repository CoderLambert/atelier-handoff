# Atelier 的 Orca 兼容 SDK

本页供维护适配器的人使用。日常试用见[安装和更新](orca-extensions.md)。三个经过审核的原版界面共用窗口通信、项目上下文、能力检查和资源清理。SDK 实现这些界面所需的 Orca API 子集。原包转换和生成器只发布受支持的派生物，不加载第三方 Node Worker。

## 新增适配时先查什么

1. 找到目标版本的 `orca-plugin.json`，检查 `contributes`、`capabilities`、`main` 和面板入口。再从实际 UI 的一次点击追到对应调用。重点区分 `orca.host.call`、`orca.plugin.request` 和 Worker 直接使用的 Node API。
2. 查看 [能力目录](../shared/plugins/orca-catalog.ts)。`orcaCapabilities` 将每项能力对应到安装权限、允许通过桥调用的方法和暴露给 `host.call` 的方法。`orcaPackages` 为每个固定包选择能力、打包方式和入口元数据。[策略模块](../scripts/orca/sdk/policy.ts)将同一份声明用于生成权限清单、通知前端可用方法和宿主复核。仅修改界面的 `host.has` 返回值无法开启权限。
3. 先选择最接近的样本。已有能力可满足需求时，只添加包声明、锁定版本的输入、安装卡片文案和具体面板的业务转换。缺少宿主能力时，先在可信侧明确输入、授权、项目归属、失败和撤销规则，再注册。禁止将任意方法名、路径或终端命令原样转交本机执行。
4. 新接口同时补允许与拒绝测试。核对原有包的权限未扩大，再用隔离 Electron 覆盖真实点击。未取得分发许可的上游资源继续保留在本机。

## 三个参考实现

| 参考入口 | 可复用部分 | 仍由各插件处理 |
| --- | --- | --- |
| [Excalidraw](../scripts/orca/draw/frame.ts) | 文本文档会话、编码与解码、变更、刷新、关闭和项目私有存储 | 场景格式、空白文档、保存错误提示及白板键 |
| [Workspace Scripts](../scripts/orca/scripts/frame.ts) | 项目上下文、面板请求和事件、可信确认、单任务终端的创建与清理 | 根目录 package.json 解析、脚本校验、状态展示 |
| [Git Control](../scripts/orca/git/frame.ts) | 项目上下文、只读配置、面板请求、受控 Worker 通信 | Git 结果转换和隐藏未支持的写入操作 |

## 调用与授权

- [受信窗口](../scripts/orca/surface.tsx)从已批准的安装版本打开独立 iframe。先核对来源窗口、一次性令牌和专属端口，再发送环境。原版模块在握手后启动。每个挂载实例只对应一个项目。
- [窗口侧 SDK](../scripts/orca/frame-rpc.ts)统一提供 `window.orca`。优先用 `host.has(name)` 判断宿主方法，`host.call` 只调用当前包获准的能力。面板自有操作走 `plugin.request`，订阅保留返回的句柄并在不用时调用 `dispose()`。主题、语言和运行状态各有更新来源。
- [受信分发器](../scripts/orca/host-rpc.ts)按当前项目和包复核请求。白板可用 `storage.get/set`，通用键加独立前缀，不能覆盖原来的 `drawing`。iframe 内的 Web Storage 仅保存当前页面偏好。脚本和 Git 面板可用 `workspace.readContext` 与 `settings.get`，配置只读，无法获取未授权项目文件、其他插件的终端或用户凭据。
- [Worker 通道](../scripts/orca/sdk/worker-rpc.ts)在服务端再次限制方法。[脚本终端](../scripts/orca/sdk/worker-terminal.ts)只运行经确认的项目脚本，检查名称和最新脚本内容，限制输出并按终端 ID 清理。未开放通用 shell、全局终端列表或任意命令执行。
- 打开命令和左栏入口由 Atelier 的清单和可信包装器注册。当前没有向上游插件开放任意命令注册、设置写入、跨工作区监听、外部文件冲突合并或远端 Git 操作。项目白板不具备磁盘文件编辑器的全部语义。

## 文件、会话和工具

文件树通过宿主查看器注册表匹配 `.excalidraw` 与 `.excalidraw.json`，由编辑器维护每个标签的文本、脏状态、冲突与保存。左栏的项目白板保留独立存储。面板和智能体都不直接持有编辑器全局对象。

[工具声明](../shared/plugins/orca-tools.ts)进入现有插件工具目录。每个包只声明自己需要的工具。由宿主决定会话是否可见、是否只读、是否需要审批及何时撤销。

| 适配器 | 只读 | 需要审批 |
| --- | --- | --- |
| Excalidraw | `orca_scene_read` | `orca_scene_create`，仅创建，不覆盖 |
| Git Control | `orca_git_status`、`orca_git_diff`、`orca_git_history` | 无 |
| Workspace Scripts | `orca_scripts_list` | `orca_script_run` 核对脚本和命令，`orca_script_stop` 核对脚本和终端归属 |

这些声明都启用 `mcpOnly`。工具调用携带由服务端生成的来源标志，通用 RPC 和流式调用拒绝直接进入这些方法。等待启动和实际发送之间重新检查安装目录、包摘要、启用和授权。面板自己的操作另走既有受限方法。接入统一目录的智能体共享能力定义，单个会话的权限和工具列表仍以本次授权为准。

## 市场和生成器

用 [20 包抽样](evidence/orca-extensions/p2-samples.md)了解覆盖率与转换条件。市场只读分析、预览、批准安装分步进行。自动转换限可映射配色和纯静态面板。独立 HTTPS MCP 进入项目导入预览。检测到原生内容时需单独核查。上游未受信任的 HTML、源码和描述都不能替代用户的操作或新增授权。

对于无法直接转换的单页交互，按 [Orca 发现技能](../.agents/skills/orca-plugin-finder/SKILL.md)运行生成器。只接受固定的 GitHub 提交。简单按钮可用受限交互模板，复杂离线页面须绑定人工或智能体审核过的入口摘要和页面动作。脚本哈希插入页面头部，沙箱不给同源、宿主桥、后台或网络权限。构建器不执行上游安装脚本。静态检查不能证明任意 JavaScript 的行为安全，试用前仍应审查源码和许可。

## 回归条件

使用相同的三份固定原料，在仓库根目录运行以下检查。缺少原料时，打包测试可能跳过对应样本，不能据此判定真实 UI 通过。

```bash
node --import tsx scripts/orca/build.mts
node --import tsx --test scripts/orca/tests/*.test.mts tests/orca-*.test.ts tests/plugin-asset-route-security.test.ts tests/workbench-plugins-m2a.test.ts
npm run desktop:build
node --import tsx scripts/smoke/orca-extensions.mts
node --import tsx scripts/smoke/orca-editor.mts
node --import tsx scripts/smoke/orca-market.mts
node --import tsx --test scripts/orca/generator/*.test.mts
```

桌面回归使用隔离 HOME、数据根和 Git 项目。先证明确认前无法安装，再安装三包。白板画出矩形后关闭重开，同时校验存储 ID 和画布像素。脚本先取消再运行，核对实际副作用和计算结果，停止长任务后核验子进程退出。Git 检查工作区差异和提交详情。最后卸载三包并检查安装入口恢复。失败保留临时目录与错误阶段。

市场回归需要可用的 GitHub API 额度。在工作树根目录运行 `node --import tsx scripts/smoke/orca-generated.mts <输出目录>` 验证草稿交接与实际安装、点击、卸载。追加 `--offline` 可用固定响应复验已生成的包，跳过联网取源。

## 开发二进制文件编辑器适配

市场从 [已审发行列表](../shared/plugins/orca-editors.ts) 匹配官方来源、路径和提交，读取 [原件锁](../server/modules/plugins/orca/editor-release.ts) 中指定的文件，检查长度、SHA-256 和清单。发布者提供的名字和后缀不能自行注册文件处理器。预览和安装都需要通过同一组检查。发布新版本须重审入口、资源许可与文件操作范围，并更新原件锁，不能只替换提交号。

Code Explorer 向匹配的查看器交付当前标签的文档副本。每个页面的消息端口绑定窗口、握手令牌和当前版本，用户保存时先刷新编辑器，完成编码后由工作台复核写入资格。保存使用二进制专用入口，限制目标后缀和文件格式、大小、磁盘修改时间与路径。不会把 Base64 作为文本推给 LSP。图片与工作簿使用上游自带的编解码器，SQLite 仅读取快照。三个沙箱不接收工作区目录访问令牌。

维护时先构建 Code Explorer，再构建桌面。隔离试用命令如下，实际联网访问目录和固定下载地址。可设置环境变量 ATELIER_ORCA_EDITOR_KINDS 为 sqlite-browser、image-markup、spreadsheet 中的一项，或用英文逗号连接多项。

```bash
npm run build:plugins
npm run desktop:build
node --import tsx scripts/smoke/orca-custom-editors.mts
```

若已将官方三个插件目录按上述名称放在同一父目录，可指定 ATELIER_ORCA_EDITOR_ORIGINALS 为该父目录，运行 `node --import tsx --test tests/orca-editor-release.test.ts tests/binary-editor-file-save.test.ts`，验证固定原件和二进制写入限制。不要把原包、真实项目文件或用户数据目录提交到仓库。
