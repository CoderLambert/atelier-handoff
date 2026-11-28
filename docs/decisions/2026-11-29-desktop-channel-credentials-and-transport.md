# 桌面消息通道凭证与 Telegram 传输

## 问题与范围

桌面安装在 Linux、Windows 或 macOS 后应通过同一功能配置、连接和保存 Bot。先前的桌面名称特判在 Omarchy 上可用，无法根据系统实际提供的持久凭证能力工作。旧 Node 传输依赖 CommonJS 可选模块和构造器名，连接失败时也只显示同一条网络错误。

## 对比与选择

- [Electron 45 safeStorage](https://github.com/electron/electron/blob/v45.4.1/shell/browser/api/electron_api_safe_storage.cc) 提供新版异步读取，可读取旧密文。该版本在异步加密器初始化时报告可用，无法用这一返回值可靠区分 Linux 的安全后端与回退。VS Code 的 [EncryptionMainService](https://github.com/microsoft/vscode/blob/main/src/vs/platform/encryption/electron-main/encryptionMainService.ts) 使用 Electron 同步接口另查 Linux 后端，并依赖显式启动参数处理识别失败。
- 锁定 [keyring-node 2.1.2](https://github.com/Brooooooklyn/keyring-node/releases/tag/v2.1.2)。其 N-API `AsyncEntry` 在 Windows 使用 Credential Manager，在 macOS 使用 Keychain，在 Linux 指定 freedesktop Secret Service，未配置时返回错误。相比默认回退到 Linux 内核会话钥匙环，显式使用该库的持久后端与重启恢复语义一致。接口模型与 [Git Credential Manager](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/credstores.md) 使用平台级凭证相同。主进程保存及读取凭证，使用 profile 派生的账户身份做隔离。旧密文只在迁移时由 Electron 异步解码。
- 使用 [grammY 的 Fetch 配置](https://grammy.dev/ref/core/apiclientoptions#fetch) 与官方 `grammy/web` 入口，将 JSON Bot API 请求交给 [Electron net.fetch](https://www.electronjs.org/docs/latest/api/net#netfetchinput-init)。同一网络实现覆盖各平台的系统代理、TLS 和中止。保留 polling、更新路由与发送逻辑。移除为 Node 传输引入的主进程构建选项。

## 验证和回退

先用隔离 OS 凭证账户验证创建、重读、删除和旧密文读取，再用回环 Bot API 验证连接和错误类型，最后使用 Linux 安装包检验平台绑定，检查 Windows x64 与 macOS arm64 的锁定原生包及预览布局。回退时保留新的系统钥匙环记录。旧版如需继续使用，在旧版界面重新保存 Token。
