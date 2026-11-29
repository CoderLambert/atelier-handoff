# Vimium MV3 桥接对照实验 · 2026-11-29

- Linux x64，Electron `45.4.1` / Chromium `156.0.8078.100`，`--ozone-platform=headless --ozone-override-screen-size=1280,800`，Electron 沙箱启用。
- [Vimium v2.4.2 官方源码 ZIP](https://codeload.github.com/philc/vimium/zip/refs/tags/v2.4.2)，SHA-256：`43e4eeb3b9e5ed38ae549e219fcbd883d2f6702e0d86a5923abe56283d114aad`。桥接为未修改的 [electron-chrome-extensions 4.10.0](https://www.npmjs.com/package/electron-chrome-extensions/v/4.10.0)。
- 不使用实际项目数据、登录态或模型。两次启动分别用独立临时 `userData`，用 Atelier 的 `createBrowserExtensionStore` 导入同一份未修改的源包。真实 Electron `BrowserWindow` 承载 Atelier 控制器创建的 `WebContentsView`；页面是回环服务返回的单个 `<input id="reply">`。

## 复现步骤

1. 两组都使用项目的持久 Session，调用 `session.extensions.loadExtension`，关闭文件 URL 访问。桥接组在调用加载前对该 Session 创建 `ElectronChromeExtensions({ session })`，向它注册测试标签 `addTab(webContents, owner)` 再调用 `selectTab(webContents)`；原生组省略这三步。其他项目与 `defaultSession` 不装扩展或 preload。
2. 用现有可信 IPC 挂载测试标签并接管，等待焦点稳定，用 `webContents.sendInputEvent` 发送 `G`、`I` 的按下、抬起事件（无修饰键）；用 `before-input-event` 核对实际收到两键。另用未启用的项目作为页面收键对照。
3. 检查 `session.serviceWorkers.getAllRunning()` 和 `document.activeElement`。首次访问后测一次，交还、导航到同一测试页并接管后再测一次。另检查网页主世界的 `chrome.webNavigation`、`chrome.windows` 和 `window.electron`。

## 实测

| 条件 | 首次访问时的扩展 Worker | 首次 `gi` 后焦点 | 再次导航 `gi` 后焦点 |
| --- | --- | --- | --- |
| Electron 原生加载 | 无运行项 | `BODY` | `BODY` |
| 加入桥接 | 一个 `chrome-extension://…` Worker | `input#reply` | `input#reply` |

- 原生组 Worker 报 `onHistoryStateUpdated` 和 `onFocusChanged` 所在 API 缺失。桥接组注册了 `frame`、`service-worker` 两种 preload；未出现上述两条初始化异常。
- 桥接组初次导航仍有 `Access to storage is not allowed from this context`，两次导航都有 `inIncognitoContext` 读取失败。未测试搜索历史、链接提示、弹窗、Worker 空闲唤醒或商店。
- 对照项目页面收到了两键；该项目和 `defaultSession` 未注册扩展或桥接 preload。已启用项目的普通网页主世界也未发现上述 API 和桥接对象。这些是当前夹具的边界检查，不是对所有 IPC 与分区组合的安全验证。
- 未测试硬件键盘、Agent 工具发键、Gemini 登录态或打包安装件。未安装到用户 profile 或切换当前实例。
