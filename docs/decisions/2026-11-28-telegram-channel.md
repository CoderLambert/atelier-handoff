# 外部消息通道持久化架构决策（Telegram v1）

凭证和网络传输的当前方案见[桌面消息通道凭证与 Telegram 传输](2026-11-29-desktop-channel-credentials-and-transport.md)。本文件记录历史取舍和 SQLite 设计。

v17 的独立对话、显式项目关联和升级方式见[Telegram 独立对话与项目会话关联](2026-11-29-telegram-session-routing.md)。

## 背景
Atelier 需要通过适配器注册表模式接入 Telegram 等外部消息通道，将已授权聊天账号绑定与 `(channel, chatId) -> (atelierSessionId, workspacePath)` 会话映射持久化到现有 SQLite 数据库中。

## 决策
- 新增 v16 迁移 `server/db/migrations/0016-channels.sql` 与 `apply-channels.ts`，仅新增 `channel_bindings` 和 `channel_sessions` 两张表。
- 运行时读写完全通过 Drizzle ORM 仓储 `server/db/repositories/channels.ts` 进行，仅在迁移加载器 `apply-channels.ts` 中调用 `db.exec(...)` 执行固定建表 DDL。
- Bot Token 等敏感凭证不进入 SQLite，而是通过 Electron `safeStorage` 加密存储于桌面端 profile 目录。

## 2026-11-29 · 桌面启动与长轮询

- Telegram 依赖在 esbuild 打包的 ESM 主进程中调用 `require("http")` 时，Electron 在创建窗口前退出。开发版和 Linux 发行版为主进程共用 Node `createRequire` 构建前缀，继续由 esbuild 收录 grammY 的依赖及许可证。前缀只进入主进程。单独分发 grammY 会扩大安装包的依赖布局和校验范围。参照 [Node 24 API](https://nodejs.org/docs/latest-v24.x/api/module.html#modulecreaterequirefilename)、[esbuild 维护者说明](https://github.com/evanw/esbuild/issues/1232) 和 [Tianshu-harness 的 tsup 构建规则](https://github.com/huiliyi37/Tianshu-harness/blob/main/tsup.config.ts)。
- Linux 的主进程产物只允许保留 Electron 与 Node 内置模块的外部引用。grammY 的日志依赖 [debug 4.4.3](https://github.com/debug-js/debug/blob/4.4.3/src/node.js#L29) 可选读取 `supports-color` 来扩展终端配色，HTTP 依赖 `node-fetch` 可选读取 `encoding` 来支持 `textConverted()`。开发和发行构建均固定使用它们缺省时的行为。Telegram JSON 读写沿原有的 fetch 实现，发行外部引用检查继续生效。
- 将 v16 SQL 加入 Linux 运行时资源清单和安装态检查。打包期间启动随包的 Node 及 SQLite 驱动来初始化空库，安装态冷启动再核对资源和数据可读取。
- grammY 的 [简单长轮询](https://grammy.dev/advanced/scaling#long-polling) 逐条等待中间件。Atelier 在完成鉴权和路由后提交既有的按聊天串行队列，释放轮询入口。Agent 完成之前，后续的 `/stop` 可以进入路由。使用 runner 并发处理更新会同时改变配对与路由顺序，当前场景沿用简单长轮询。
- 验证开发版和 Linux 工件的真实 Electron 冷启动，保留消息通道检查，并覆盖第一条任务尚未完成时 `/stop` 已能到达处理器。回退时撤销对应修正及回归用例。若要撤销整个 Telegram 功能，使用合并前代码和升级前的 SQLite 副本。

## 2026-11-29 · 连接测试与 Omarchy 凭证

- Electron 45.4.1 实测，打包后连接测试在发送请求前失败。`node-fetch` 2.7.0 按构造器名称判断中止信号，esbuild 因重名将 grammY 所用的信号重命名。开发与发行的主进程配置统一启用 `keepNames`，保留原有中止与超时语义。独立打包探针启用该选项后，测试令牌收到 Telegram 的 401 响应。依据是 [node-fetch 的信号判断](https://github.com/node-fetch/node-fetch/blob/v2.7.0/src/request.js) 和 [esbuild keep names](https://esbuild.github.io/api/#keep-names)。
- Omarchy 的 Secret Service 已运行且默认钥匙环已解锁，Electron 默认将 Hyprland 判为 `basic_text`。启动时对 Hyprland 选用 `gnome-libsecret`，已有显式后端选项优先。凭证存储明确拒绝 Electron 的 `basic_text` 回退。Electron 45 的同步加密格式沿用既有实现，以保持旧密文兼容性。参照 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage#getselectedstoragebackend-linux)。
- 使用隔离 profile、测试 Bot Token 和 loopback Bot API 分别验证真实钥匙环写入、API 连通、错误分类和打包中止信号。回退时撤销启动选择与打包配置。已通过 libsecret 保存的密文仍需 libsecret 才能解密。
