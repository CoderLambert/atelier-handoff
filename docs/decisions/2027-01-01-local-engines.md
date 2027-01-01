# 本机引擎发现和原生登录

[ATELIER-146](http://127.0.0.1:8091/atelier/browse/ATELIER-146/) 延续 [M08](2027-01-01-agent-interop.md)。仅 Linux 配对原生运行时自动检测系统和用户固定安装目录，不从项目、相对 PATH 或 HTTP 输入选择可执行文件。显式路径保持优先，未配对和替身环境不自动挂载。

依据 [Codex 登录说明](https://developers.openai.com/codex/auth/)、[app-server 协议](https://developers.openai.com/codex/app-server/) 与 [CLI 存储实现](https://github.com/openai/codex/blob/main/codex-rs/login/src/auth/storage.rs)。CLI 使用 rename 更新文件。复制凭据会产生过期副本，软链接也可能被刷新操作替换。自动模式让原生 CLI 自行使用本机登录和刷新流程，宿主不读取认证文件。登录仅允许显式操作，限制为官方 Codex 登录，受监督子进程负责打开浏览器，退出、取消和超时回收进程组。

实测 0.180.0 不支持 --ignore-user-config，空表覆盖不会清除原 MCP。复用锁文件中 smol-toml 解析个人配置中的服务键，逐个进程级禁用，保留原有握手复核和保留名拒绝。自动模式固定官方提供方。Copilot ACP 继续使用隔离 HOME，保留已有专用配置，不能直接引入任意用户扩展和 hooks。所有开关保持在本机数据根，关闭阻止新任务，不自动重放。

验证覆盖已有登录、多服务、禁用及重启、缺失程序、登录取消、显式配置和真实 CLI 回环。若配置无法安全隔离则拒绝激活。可关闭自动引擎或使用显式专用配置回退，不迁移会话和凭据。

原项目还有项目级 MCP。自动模式同时处理工作目录的 `.codex/config.toml`，并清空本次进程的 notify。Codex 0.180.0 在加载项目层之前就通过 account/read 校验配置。仅项目层存在的服务需同时传入禁用标记和同类型占位传输，否则登录检查会失败。占位命令为 `/usr/bin/false`，地址为 `http://127.0.0.1:1/`，均不复用项目给出的执行目标。启动仍复核生效配置。Linux 与 Windows 打包清单显式纳入 TOML 解析依赖。
