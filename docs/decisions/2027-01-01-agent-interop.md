# 让原生智能体通过同一组授权规则使用工作台工具

2027-01-01 · W1 已合入，其余按波次实施 · M08 / ATELIER-88 · [详细方案](../agent-interop.md) · [执行记录](../../openspec/roadmaps/build-atelier-desktop/task-logs/2027-01-01.md)

## 问题与范围

选 GPT 模型仍走 Claude 的执行管线。当前 [适配器](../../server/modules/runs/sdk/runtime-adapter.ts)的输入、连接、钩子和消费器均有 Claude 类型，模型目录只做短连接。工作台工具已存在，但其进程内 SDK 服务不能直接交给 Codex。另有 [重名实证和缺口](../agent-interop-audit.md)。本提案仅讨论用户显式选择引擎、共享授权工具与同项目协作，不改变既有 Claude 原生语义，不引入常驻全局代理或复制其他应用的凭据。

## 查阅与实验

| 来源                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 核对内容及适用限制                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [stablyai/orca 0b599096 的会话接口](https://github.com/stablyai/orca/blob/0b599096a419aabdeedd617480936981a380082e/src/main/native-chat/agent-session-wire/providers/structured-agent-session-adapter.ts#L211-L401)、[Claude 连接](https://github.com/stablyai/orca/blob/0b599096a419aabdeedd617480936981a380082e/src/main/claude/claude-stream-json-connection.ts#L155-L196)、[Codex 派发](https://github.com/stablyai/orca/blob/0b599096a419aabdeedd617480936981a380082e/src/main/codex/structured/turns/codex-structured-turn-start.ts#L175-L190)、[ACP 适配](https://github.com/stablyai/orca/blob/0b599096a419aabdeedd617480936981a380082e/src/main/acp/session/acp-structured-session-adapter.ts) | 借鉴按引擎处理消息和请求、在发出前装好事件监听的方式。独立保留 Atelier 的会话和审批。未复制实现或捆绑第三方 CLI。                                                                                            |
| [OpenAI App Server](https://developers.openai.com/codex/app-server/)、[openai/codex rust-v0.180.0](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server/README.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 本机 codex-cli 0.180.0。stdio 建连、线程、轮次、取消和交互式审批。动态工具需实验能力，须核对实际 CLI 版本。                                                                                                  |
| [MCP 工具](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)、[传输](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)、[TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/src/server/mcp.ts)                                                                                                                                                                                                                                                                                                                                                                                                                              | 本仓锁定 @modelcontextprotocol/sdk 1.32.2。核对安装包 dist/esm/server/mcp.js 的 registerTool、setToolRequestHandlers、validateToolInput 和 stdio.js 的 close。使用现有库处理协议边界，授权和撤销仍由宿主管。 |
| [ACP 会话初始化](https://agentclientprotocol.com/protocol/session-setup)、[TypeScript SDK](https://agentclientprotocol.com/libraries/typescript)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | session/new 可提供 mcpServers。按客户端与引擎协商选择传输，恢复、权限等不能由品牌名称推断。IA14 锁版本并验证一款真实 CLI。                                                                                   |
| [原生权限决策](2026-12-06-unified-native-execution-and-approval.md)、[数据库边界](2026-11-21-orm-architecture.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Claude Agent SDK 0.3.358 路径保持原样。运行时单写 SQLite，应用受控工具与厂商内建执行分别验收。                                                                                                               |

独立实验使用临时 HOME、CODEX_HOME、SQLite、空项目和仅回环的网络命名空间。用本地 Responses 替身发出固定工具调用。真实 Codex 完成握手、消息增量、重启续聊、拒绝原生命令、取消。经临时 stdio MCP 注册真实 LSP 和终端处理器，文件写入 `export const broken: number = "oops";` 后返回 TS2322。第一次终端调用等待 MCP 审批，测试应答后未附着的终端仍拒写。模拟客户端附着并仅放行固定算术输入，真实 Bash 输出 743，快照与诊断都回到替身。模型元数据采用离线回退。此实验没有验证打包、真实模型、产品权限管线、跨智能体通信或任意 CLI 的兼容性。

## 选项与取舍

- **采用原生驱动和标准 MCP。** Claude 保留进程内路径，Codex 走 App Server，其他引擎先接一个 ACP 样本。用已有 SDK 的标准传输将工作台能力按会话提供给新引擎，代价是增加一个需监督的本地代理及两条生命周期。
- **暂不依赖 Orca CLI。** [Orca CLI](https://orca.dev/docs/cli/reference)适合派单试验，仍需另一个运行环境和会话所有者。终端回退无法保证结构化审批。仅考虑用户显式选择的外部交接场景。
- **暂不选 Codex dynamicTools 作为共享接口。** 可减少单个厂商的代理进程，但属于实验接口，不能复用到其他引擎。若实测代理开销超过约定预算，单独验证此优化。
- **暂不开全局 HTTP MCP 端口。** 首版仅本机 Linux。远端共享会改变授权、凭据及网络暴露范围，另行决策。单纯复用 shell 或屏幕文本适合手工终端，无法可靠关联请求和审批。

## 红队预审与退出条件

1. 避免再造通用插件框架。沿现有注册器抽出描述和 handler，只新增引擎驱动、标准工具出口及任务交接。先用 LSP 证明接入和拒绝均成立，再做同类转换。
2. 每个运行由运行时的 ResourceScope 管监督、取消和回收。外部代理只拥有本次传输，用户 PTY 和语言服务器仍由原管理器持有。取消先撤销新调用，再停止转发，清理计时器、子进程和连接。无法确定的操作转人工核对。
3. 不能以 MCP annotations、插件授权或厂商 approval 替代宿主授权。验证同用户下的连接隔离、子代理身份、路径与参数复核、原生 shell 旁路；不能证明隔离时禁用对应能力。若需更改既有原生行为，先向用户说明并确认。
4. 复用 Zod、PermissionService、ToolInvocationGate、LspManager、TerminalManager、Drizzle 与已有 SDK。不得让协议进程打开第二份数据库、重建 MCP 发现索引或读取用户历史事件文件。

IA19 和 IA20 验证成功与失败路径。任一越权、串会话、重复执行或孤儿进程阻断相应档位。先停止新建外部会话，再撤销连接并保留可读历史，最后按需从升级前副本恢复。具体门禁和回退见[技术方案](../agent-interop.md)。

## W2 落地与回退

运行时用 Store.openRuntime 在迁移已有的低版本数据库前创建私有目录 `before-v40-*/atelier.sqlite`，备份失败则中止启动。空库无需升级备份。一次失败后重试不会覆盖上次备份。v40 绑定引擎和原生线程，旧会话沿用原 Claude 记录，恢复后无法确认副作用的委派保留为 `uncertain`，不能自动重派。

停用外部引擎时优先保留 v40 数据和绑定，禁止把外部线程交给 Claude 续跑。必须降级数据库时先停止运行时和所有写入，另存当前完整数据根，再从核实过的升级前快照在隔离目录恢复。不要混用新库的 WAL 与旧库。先核对升级后新增的消息、操作回执和委派，再决定是否切换数据根。直接替换会丢失快照后的写入。
