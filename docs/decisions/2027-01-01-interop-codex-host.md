# Codex 的受控工作台连接

2027-01-01 · [IA13](../agent-interop-tasks.md#ia13) · [通道决策](2027-01-01-interop-transport.md)

## 问题与依据

IA08 在启动线程前接收静态 MCP 配置，IA09 在启动引擎后才能核对代理的直接父进程。现有驱动缺少二者的交接点。即便父进程可信，一个连接也可能被多个原生线程使用。共享终端的观察和输入都要求核实主线程。

- [OpenAI 文档](https://developers.openai.com/codex/app-server/)和 [openai/codex 的 MCP 审批集成测试](https://github.com/openai/codex/blob/main/codex-rs/app-server/tests/suite/v2/mcp_server_elicitation.rs)说明 thread/start 的策略与表单交互。当前文档和上游测试仅用于定位。以本机 0.180.0 在无凭据、仅回环环境实测为准。config/read 返回按 cwd 合并的配置和 origins。关闭的同名 MCP 仍出现在 origins 中。model/list 返回模型标识与隐藏标志。
- [Orca 与 MCP SDK 1.32.2 对照](2027-01-01-agent-interop.md)已覆盖按引擎分离驱动和标准协议处理。沿用 IA09 的 SDK 处理器和限流，避免维护第二个代理。IA10 的真实探针在 item/started 收到 server、tool、arguments、id。随后原生审批带工具名和参数。MCP 调用另带 callId、threadId、sessionId 和轮次元数据。元数据只能用于关联，缺少已批准的主线程事件时拒绝调用。

## 决策及预审

沿用宿主数据锁、AgentRunner、PermissionService 与工作树。每次运行独占子进程，在握手及配置核对后建立一次性通道，启动或恢复线程时注入。禁止向磁盘写入服务配置。监听关闭、超时、异常或撤销时停止派发，按已有进程组监督释放。运行结束不关闭用户终端。旧 Claude 会话保留既有入口，外部会话只接受明确启用的桌面配置，按配置标识绑定，缺失时拒绝继续。

原生沙箱限定只读、无网络、按需请求人工审批，拒绝命令与文件提权。工作台审批档仅额外允许受控终端输入。限定已验收内置工具的来源、版本、名称和权限。原生 MCP 请求按主线程、轮次、唯一同名同参活动项匹配，审批成功后才可核销一次。拒绝重放、乱序和身份不明的调用。终端继续独立走宿主审批和附着基线检查。禁用自动化档。相较于直接透传元数据，这要求每次调用可与原生事件互证，版本漂移时宁可拒绝。相较于安装全局 MCP 配置，不留下跨运行可重连的入口。

## 验证和回退

运行 tests/interop/codex-host.test.ts，使用独立 HOME、CODEX_HOME、数据根、项目和仅本地的 Responses，检查真实 CLI、TS7、双 PTY、拒绝、恢复和清理。安装件从随包 Node 加载同目录 proxy.js，另做安装态验收。失败时撤销显式启用配置，禁止新建或运行外部会话，保留历史可读。无付费模型调用、全局配置迁移或外部发布。

## 启用和联调

Linux x64 桌面已配对且允许原生执行时，启动前显式设置 `ATELIER_CODEX_BIN` 为受信任的 Codex 0.180.0 绝对路径，`ATELIER_CODEX_HOME` 为用户已授权的专用配置绝对路径。仅向子进程提供 HOME、该 CODEX_HOME 和固定系统 PATH。执行前复查模型、配置来源及主线程，禁用原生 shell、应用、插件、钩子和网页搜索。不能证明其他原生 MCP 的审批覆盖，存在已启用的其他服务时返回 `unsupported_profile`。同名服务即使停用也返回 `mcp_conflict`。未登录、缺少程序及配置身份变化分别为 `login_required`、`missing_cli`、`profile_changed`。原生子代理工具可能仍可见。工作台只接受本轮主线程原生事件、人工审批与 MCP 调用三者一致的请求。

[HTTP 样本](../../scripts/linux/interop/http.json)与 [Zod 契约](../../shared/sessions/interop/http.ts)供界面和编辑器联调。样本模型和标识仅供测试。实际从 `GET /api/interop/engines?projectId=p` 获取候选引擎、模型和工具上限。以样本 create 为请求体调用 `POST /api/interop/sessions`，201 响应见 created。指定目标时查询 `GET /api/interop/engines?projectId=p&sessionId=s`，返回 inspect。代次按启动次数变化，派发前复核完整 target。实际工具按当前授权和插件开关进一步收窄。原生沙箱在两档均只读，终端输入仅限审批档。支持普通文字消息与当前轮次已确认的实时插话。停止时，已发送未确认的消息保留为结果未知，不能自动重发。

测试设置 `ATELIER_TEST_CODEX_BIN=/usr/bin/codex` 后运行指定用例。该变量仅供测试选择真实二进制。使用独立 HOME 及仅开启 lo 的网络命名空间，测试自动生成临时配置与本地剧本。工具执行和审批使用真实运行时，模型为本地替身。
