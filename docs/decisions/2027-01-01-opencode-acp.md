# ATELIER-147 · OpenCode 的只读 ACP 会话

## 范围与选择

沿用 [本机引擎发现](2027-01-01-local-engines.md)。Linux 上用户显式启用 OpenCode 后，允许选择模型、纯文本对话、原生会话恢复与停止。项目已有 `@agentclientprotocol/sdk` 2.16.1 和受监督的 ACP 传输。复用这两者及分页会话校验，避免另建 HTTP 服务和手写协议。Copilot 的握手、工具桥及权限响应依赖特定版本，不能给 OpenCode 使用。

依据 [OpenCode ACP 协议](https://opencode.ai/docs/cli/acp/)、[命令实现](https://github.com/anomalyco/opencode/blob/d2ace48764099b08451ccb6ffb7840fbfb9f26e8/packages/cli/src/commands/handlers/acp.ts)、[凭据存储](https://github.com/anomalyco/opencode/blob/d2ace48764099b08451ccb6ffb7840fbfb9f26e8/packages/core/src/credential/sql.ts)、[权限策略](https://github.com/anomalyco/opencode/blob/d2ace48764099b08451ccb6ffb7840fbfb9f26e8/packages/core/src/permission.ts) 和本机 2.6.7 隔离试验。ACP 子进程管理自己的私有服务，需要回环网络。原生 CLI 的数据目录包含凭据和会话，保留用户 XDG 数据目录，由 CLI 读取和维护，宿主不读取或复制凭据。OpenCode 原生历史可能出现这些会话。设置、缓存、用户目录与工作目录隔离，禁用项目配置，传入空 MCP 列表和全拒绝工具规则，不开放文件、终端和权限回调。禁止把项目路径或执行命令作为配置输入。

## 风险、验证与回退

每轮一条连接，关闭路径由已有传输回收进程组。握手和恢复有时限，恢复前校验会话与独立目录，启动前再次确认宿主授权。拒绝命令与文件引用语法。记录文本流的字节和队列预算，取消请求超时强制断开。探测仅删除本次新建的临时原生会话。2.6.7 在空配置也返回免登录模型，因此可用模型不代表所有提供方已授权。

用无外网且启用回环的 Linux 命名空间验证真实握手、模型、配置和会话，替身验证取消和流式协议，不提交付费请求。版本或权限协商不符合条件时拒绝运行，可停用 OpenCode 回退，保留既有会话。
