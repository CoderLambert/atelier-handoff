# Linux 单次授权 MCP 通道

2027-01-01 · [IA09 / ATELIER-97](../agent-interop-tasks.md#ia09) · [总体选择](2027-01-01-agent-interop.md)

## 问题与选项

运行时持有项目、审批和唯一工具实例。Codex 0.180.0 通过独立 stdio 子进程使用这些工具。引擎自行创建子进程，无法要求它透传 Atelier 的私有文件描述符。公开 HTTP 端口、写入可读配置或环境变量的 bearer、只靠目录权限的 Unix socket 都无法隔离同用户的其他进程。

- [MCP stdio 标准](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 和 [modelcontextprotocol/typescript-sdk](https://github.com/modelcontextprotocol/typescript-sdk/tree/v1.x/src) 已提供协议。核对本仓 1.32.2 的 dist/esm/server/stdio.js、shared/stdio.js、shared/protocol.js 和 server/index.js。ReadBuffer 限制输入，Protocol 根据请求 ID 中止处理器。重复的在途 ID 会覆盖取消目标，SDK 部分参数解析也会去掉未知字段。所以在交给 SDK 处理器前守卫在途 ID 和原始调用参数。复用标准帧，避免再维护一套代理 RPC、任务状态和取消映射。
- [Linux unix(7)](https://man7.org/linux/man-pages/man7/unix.7.html) 说明抽象地址与文件目录无关，最后一个引用释放后自动清理。SO_PEERCRED 提供建连时内核确认的 pid、uid、gid。[Node 26 FFI](https://nodejs.org/api/ffi.html) 可直接读取 Linux x64 的 struct ucred。仅开放固定 libc getsockopt 签名及本地缓冲区，不接收外部符号、路径、指针或长度。对照 [nodejs/node v26.13.1 net.js](https://github.com/nodejs/node/blob/v26.13.1/lib/net.js) 的 Socket 句柄，本机菜单版 resources/runtime/bin/node v26.13.1 已实测抽象地址往返、pid、uid 匹配。Node 24、关闭 FFI、无可用 fd、缺 procfs 或其他平台均关闭该入口。避免新增编译型 addon 和运行时 Python 依赖。若 Node 提供稳定的对端凭据接口，替换隔离的实验性 FFI 和私有句柄访问。
- [openai/codex 0.180.0 App Server](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/README.md) 使用按线程提供的服务配置。身份从运行时监督的引擎进程和 IA06 绑定获取。公开地址只用于寻址。验证对端、直接父进程、启动命令和可执行文件后才消费唯一连接。代理反向核对监听方。原生工具和子代理可能共用同一条 MCP 连接，进程身份不足以证明每次请求的发起角色。IA09 仅开放宿主逐项选择、能向所有连接使用者披露的已验收只读能力。敏感工具和所有写操作保持关闭，后续验证独立身份与原生审批覆盖后另行接线。

## 预审、验证与回退

每个桥只组装一次 IA05 目录，复用 IA06 的 checkGrant、派发、取消、回执和重放保护。SDK 在可信运行时的 socket 上终止协议，子进程只处理有界 stdio 帧，无数据库和工具入口。限帧、在途数、输出和有效期，断线、超时、引擎退出和宿主撤销均先停止接收并取消调用，ResourceScope 统一释放。原有 Claude 入口保持不变。

运行 tests/interop/mcp-stdio.test.ts，核对真实 SDK 与受监督的子进程、同用户抢连、伪造、撤销、旧地址重连和孤儿进程。另用无凭据 Codex 检查真实父子进程关系。IA13 负责安装件代理路径和生命周期联调。任一检查失败即停止提供新增代理，保持既有会话可读，绝不退回仅凭地址授权。

## 本机结果

以临时 HOME、CODEX_HOME 和仅回环的网络命名空间运行真实 Codex 0.180.0，使用菜单版随包 Node 26.13.1 验证源码入口和 esbuild 生成的独立代理。thread/start 按线程设置 MCP，mcpServerStatus/list 只列出 terminal_list，mcpServer/tool/call 经真实目录与派发调用一次空终端替身。未启动模型轮次。完整安装包接线和原生命令审批留给 IA13。复现时设置 ATELIER_TEST_CODEX_BIN 为受信任的绝对路径，验证编译代理可另设 ATELIER_TEST_MCP_PROXY，运行上文测试文件。
