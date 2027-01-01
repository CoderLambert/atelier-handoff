# ATELIER-147 本机引擎注册与会话归属

[Plane](http://127.0.0.1:8091/atelier/browse/ATELIER-147/) 接续[本机登录](2027-01-01-local-engines.md)。已检查系统安装的 OpenCode 和 Pi 命令入口、现有 ACP 实现、Zod 绑定、SQLite v40 约束及发布清单。参考 [OpenCode ACP](https://opencode.ai/docs/acp/)、[Pi RPC 源码及协议](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/rpc.md) 与 [SQLite 表结构更改](https://www.sqlite.org/lang_altertable.html)。

保留 acp 作为旧 Copilot 身份，新增 opencode 和 pi。复用现有会话路由、设置、权限与 Zod，静态登记能力，不动态加载用户脚本。共用 acp 身份会把不同 CLI 的恢复标识混用。v41 在迁移事务中重建绑定表，原样复制所有字段和唯一索引，v40 文件保持不变。升级前备份，回退时恢复升级前数据库并切回旧程序，不能用旧程序直接写入新库。

只在配对 Linux x64 上发现新 CLI。优先系统路径，其次用户固定路径和明确的绝对路径覆盖，避免项目 PATH 与读取项目配置的 mise shim。新引擎默认关闭，用户启用后才探测。用户配置不能提供任意命令参数。配置指纹包含程序、引擎和主目录，运行前复核绑定。限定项目根、只读文本，禁用协作、外部 MCP 与工具审批。进程清理由驱动负责，运行时向探测传入取消、超时和关停信号。遇到不支持的配置或协议拒绝运行。

验证旧库迁移、旧偏好、错误引擎与配置切换、取消、退出、模型发现和 Linux 打包。使用临时数据根和隔离用户目录，区分真实 CLI 和模拟服务，不做付费调用。
