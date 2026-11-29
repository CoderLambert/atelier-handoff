# 项目浏览器本地 Vimium

用户选择 Vimium，并确认已启用插件的标签仍可由 Agent 使用。原生快照定位不依赖插件。

- [Vimium v2.4.2](https://github.com/philc/vimium/releases/tag/v2.4.2) 源码包根目录可作为解包扩展；[Electron 45.4.1 扩展 API](https://github.com/electron/electron/blob/v45.4.1/docs/api/extensions-api.md) 支持向持久分区加载本地目录。Electron 只支持 [Chrome 扩展 API 子集](https://github.com/electron/electron/blob/v45.4.1/docs/api/extensions.md)，尤其不提前承诺 Vimium 的后台、标签命令或 `gi` 可用。对照 [Electron 跨分区历史公告](https://github.com/advisories/GHSA-m55f-7gqj-fr98)，已核对锁定版本不在受影响范围内，不把分区当成恶意扩展沙箱。
- Main 管理本机 profile 的托管目录、偏好和各项目分区加载。构建不包含扩展；沿用同一 profile 即保留一份副本。导入只从可信 UI 打开的原生目录选择器完成（不添加 Agent 安装入口）；本地文件校验不代表上游签名验证，首版只导入可信来源的 Vimium。默认全局关，项目可以继承、开启或关闭。工作台 renderer 和默认 Session 永远不加载。
- 启动时锁定本次有效策略，项目分区首次使用时加载，首次导航等待该加载结束。设置可在运行中保存，完全退出再启动后生效；停用不会假装能清除当前页面已注入的内容脚本。扩展操作不走 Agent 审批、可能读写有权限的网站并自行联网。不允许向工作台运行时地址发起请求、不附加管理认证头，文件 URL 权限关闭；常规 Agent 工具授权和人工接管仍适用。
- 验证：存储夹具、隔离 Electron 夹具验证真实注入、不同项目分区和无扩展工作台，重启验证偏好恢复。只有官方包中实际导航后验证 `gi`，才能宣称真实 Vimium 兼容。回退：关闭全局并让项目继承（或关闭项目），完全退出并重启；无项目数据库迁移。

## 2026-11-29 · 官方源码包验收（阻塞）

- 本地 ZIP 与 [GitHub v2.4.2 源码 ZIP](https://codeload.github.com/philc/vimium/zip/refs/tags/v2.4.2) 逐字节一致，SHA-256 为 `43e4eeb3b9e5ed38ae549e219fcbd883d2f6702e0d86a5923abe56283d114aad`。
- 复现时解包到独立目录，使用临时 `userData` 走 `createBrowserExtensionStore(...).importVimium`。当时导入器的严格 `JSON.parse` 在第 15 行拒绝了官方 `manifest.json` 的注释。
- 为区分导入失败与运行时不兼容，在同一次隔离实验中让锁定版 Electron `45.4.1` 直接用项目分区的 `session.extensions.loadExtension` 加载未修改的官方目录。Electron 返回 `Vimium 2.4.2`，但 `background_scripts/main.js:87` 的 `chrome.webNavigation.onHistoryStateUpdated` 以及 `background_scripts/tab_recency.js:43` 的 `chrome.windows.onFocusChanged` 因缺少 API 报错，MV3 service worker 注册失败（状态码 `15`）。随后用项目浏览器控制器访问回环测试页（单个 `<input id="reply">`），依次发送 `g`、`i`；实际 DOM 焦点仍是 `BODY`。
- 两处失败是独立的。单改清单解析不能让官方包可用；不修改上游包、不以合成 MV3 扩展的结果代替兼容验收。如果仅需要快速聚焦输入框，优先考虑 Atelier 原生快捷键；Agent 直接定位继续走 `browser_snapshot.find`。

## 2026-11-29 · 对齐扩展元数据解析

- Electron `45.4.1` 自报 Chromium `156.0.8078.100`。该版本的 Chromium [`LoadManifest`](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.100/extensions/common/file_util.cc) 与 [`LoadMessageFile`](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.100/extensions/common/extension_l10n_util.cc) 读取明文文件时使用 [`JSONFileValueDeserializer` 的默认选项](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.100/base/json/json_file_value_serializer.h)。[`JSON_PARSE_CHROMIUM_EXTENSIONS`](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.100/base/json/json_reader.h) 允许行注释、块注释、字符串内原始 CR/LF 和 `\xNN`，**不**允许尾随逗号。前一次记录把 `逗号 + 行末注释 + 下一个成员` 误称为官方包有尾随逗号；官方包实际没有这一语法问题。
- [Electron 扩展 API](https://www.electronjs.org/docs/latest/api/extensions-api) 没有只解析、不执行的入口。导入阶段不调用 `loadExtension`，避免在仍未启用时执行第三方代码。对照 [microsoft/node-jsonc-parser 3.3.1](https://github.com/microsoft/node-jsonc-parser/blob/v3.3.1/src/main.ts)，其注释支持适合普通 JSONC，但不支持 Chromium 的字符串规则，且容错返回值仍要另外检查错误；JSON5 又接受 Chromium 不接受的语法。
- 选择在桌面 main 侧仅规范化扩展文件文本中的这几项 Chromium 语法，再交给 `JSON.parse` 校验结构。不更改磁盘内容、语言偏好文件的严格 JSON 规则、现有 Vimium 标记和路径检查，也不调整开关、IPC 或扩展权限。Electron 仍负责真正加载，不把导入成功说成 API 兼容。
- 验收：对照锁定版 Electron 覆盖注释/字符串、非法语法、官方 ZIP 原样导入与重启后恢复，确认导入时不加载、不自动启用。若回退只需撤销读取解析变更，没有格式迁移；旧版导入器将再次无法识别含注释的副本。

## 2026-11-29 · Chrome 扩展 API 桥接预研

- 候选 [electron-chrome-extensions 4.10.0](https://www.npmjs.com/package/electron-chrome-extensions/v/4.10.0) 与 [electron-chrome-web-store 0.13.0](https://www.npmjs.com/package/electron-chrome-web-store/v/0.13.0) 的 npm 元数据均为 MIT；前者发布物附 MIT 许可证，构造函数类型和实现无 `license` 选项。按实际版本判断，不沿用历史 changelog 或第三方示例。Electron 锁定 `45.4.1`，Chromium `156.0.8078.100`。
- 对照 [Electron #44411](https://github.com/electron/electron/pull/44411) 和发布物 `dist/esm/index.mjs` 中的 `ElectronChromeExtensions.prependPreload`、`RoutingDelegate`、`ExtensionRouter`：候选会为指定 Session 注册 frame 和 Service Worker preload，后者利用 Electron 沙箱中的隔离 realm 和扩展 Worker IPC 补充 `webNavigation` 等 API。是否能修复原版 Vimium 则需要真实 Worker 和 `gi` 的结果；商店库只负责另一层的安装来源，不提供这些 API。
- 对比 [Min 的 `viewManager.js`](https://github.com/minbrowser/min/blob/ef39979f39a6cc6b578736d951eac7f5aa31db93/main/viewManager.js)：`createView`、`setView` 和 `destroyView` 统一管理原生视图，适合对照标签生命周期；不是 Chrome 扩展兼容层。Atelier 已有同类控制器，不改其状态所有权，也不把所有项目合并到一个分区。
- 验证计划：用未修改的 npm 发布物和官方 Vimium v2.4.2，在两个临时 profile 分别运行原生对照、候选桥接；使用启用沙箱的 `WebContentsView` 和本地测试网页。观察 Worker、网站 API 隔离和 `gi` 后 DOM 焦点。不使用真实登录、商店、项目数据或扩展界面。预研不改变运行中的应用；能复现后再按 Worker 唤醒、项目隔离、敏感 API 和打包预载路径决定是否接入。
- **结果**：Linux x64、Electron 45.4.1 无头窗口（`--ozone-override-screen-size=1280,800`，启用沙箱），以 Atelier 控制器挂载项目 `WebContentsView`，先经现有 IPC 接管，再用 `sendInputEvent` 发送 `g`、`i`；记录原生键事件和 `document.activeElement`。未启用扩展的对照项目收到了两键。只用 Electron 原生扩展加载时，Worker 未运行，两次按键后焦点都在 `BODY`；在加载前给该项目 Session 创建桥接实例并调用 `addTab`、`selectTab` 后，Worker 运行，首次打开和再次导航都聚焦到 `<input id="reply">`。另一个项目与工作台默认 Session 未注册扩展/preload，测试网站主世界也没有 `webNavigation`、`windows` 或桥接对象。未验证两个同时启用的项目、Worker 空闲后唤醒和真实安装件。[实验步骤、对照结果及边界](../evidence/2026-11-29-vimium-extension-bridge.md)。
- **仍有限制**：桥接后页面初次加载仍报 `Access to storage is not allowed from this context`；首次打开和再次导航都报 `lib/find_mode_history.js` 所用的 `chrome.extension.inIncognitoContext` 不可用。候选 `storage` 实现保留原生 `session`，不会补齐其行为；不得以 `gi` 通过推断搜索历史等功能可用，也不把会话存储改成持久存储来消除报错。本轮未对已登录 Gemini、Agent 发键、工具栏弹窗或商店做运行验证。
- **推荐首版范围**：本地可信 Vimium、按已启用的项目 Session 桥接，在扩展加载前注册，不改项目分区、旧 profile、导入器、Agent 审批或控制交接。Main 的既有控制器是标签状态唯一所有者。默认不开放扩展创建窗口、系统 native messaging、商店或工作台里的通用 `<browser-action-list>`；候选有全局 IPC、按目标分区路由和 native messaging，接入前须核对调用者、项目归属与可用 API，不能只凭负向网页检查断言无跨项目通道。生产验收覆盖两个启用项目的枚举/导航隔离、未启用项目及工作台、Worker 停止后重启、人工接管/交还、同一 profile 重启开关、Linux 安装件能解析候选的独立 preload，以及没有这些 API 的扩展失败时不影响原浏览器。回退为关闭桥接并完整重启，不迁移扩展或浏览器数据。本轮只验证候选，不安装到用户 profile，也未更改产品依赖。
