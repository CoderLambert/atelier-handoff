# MCP 票据绑定解析后的工具输入

## 问题与范围

会话里用 `interval: 1800` 创建定时任务时，合法的缺省字段被 SDK 补齐，导致 `PreToolUse` 签发时的原始参数与执行回调里的解析结果哈希不同。在锁定 SDK、回环模型及内存调度替身中，省略默认值、嵌套默认值和首尾空格均已复现误拒；显式传入未变换参数则通过。问题在工作台的 MCP 注册/钩子边界，不改调度、审批策略、数据库或原生工具行为。

## 依据与选择

- [Claude Agent SDK 自定义工具](https://code.claude.com/docs/en/agent-sdk/custom-tools) 与 [Hooks](https://code.claude.com/docs/en/agent-sdk/hooks#modify-tool-input)：可从 Zod 定义工具，并用 `PreToolUse.updatedInput` 转交参数和票据。以本仓锁定的 Agent SDK `0.3.332` 实际回环行为为准。
- 本机锁定的 `modelcontextprotocol/typescript-sdk` `1.32.2`（`dist/esm/server/mcp.js`，`validateToolInput`、`executeToolHandler`）及上游 [v1.29.0 对应源码](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.29.0/src/server/mcp.ts)：正常路径只把解析结果交给处理器，校验失败不调用处理器。[Fastify v5.7.2 `validateParam`](https://github.com/fastify/fastify/blob/v5.7.2/lib/validation.js) 同样将校验结果作为下游使用的正式输入。两者没有工作台的跨钩子一次性票据，不另加框架或依赖。
- 采用同一个 Zod shape：钩子用它验证并产生用于签票的参数，继续将原始业务参数与新票据发给 SDK，由 SDK 独立验证得到同一结果。两端各解析原始输入，避免把已转换的值再次喂回解析器。回调只执行通过哈希核对的已解析参数。工具 schema 应使用确定性的解析。钩子拒绝未知顶层字段，以保留原来对未声明字段的拒绝行为。
- 不为调度字段在哈希层维护第二份默认值；也不忽略参数差异。保留工具名绑定、一次性消费、分支撤销、执行前复核和原有人工审批。原生工具和 RTK 路径不变。

## 为什么保留哈希，而不直接比较内容

- **Schema 检查合法性，票据检查一致性。** 例如 `1800` 秒和 `60` 秒都可能是合法间隔，但不能拿为 `1800` 秒签发的票据执行 `60` 秒的请求。参数绑定是 Atelier 的本地授权机制，不是 [MCP 协议](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)规定的签名，也不替代人工审批或执行前复核。
- **直接比较内容也是可行方案。** 签票时保存独立的已解析参数快照，执行时做结构化深比较：忽略对象属性顺序，但保留数组顺序和字段值差异。JavaScript 的 `===` 比较对象引用，不能代替内容比较。若两端分别拿原始参数和补齐后的参数比较，深比较仍会出现此次误拒。
- **本次保留现有哈希。** 票据只保存固定长度的 SHA-256 参数摘要，不额外保留一份完整参数快照；代价是两端都要序列化并计算摘要，不能据此断言比深比较更快。当前计算会排序对象属性，保留数组顺序。关键约束是签发与核销使用同一套 schema 解析得到的参数；不为此更换比较机制，也不在哈希层另行补默认值。

## 验证与回退

- 修复提交 `5decb63`：在隔离 SQLite、回环模型和锁定 SDK 下，通过实际 `AgentRunner` 创建省略默认值的间隔、每日任务，确认参数、只读模式、通知策略及失败时无写入。票据门禁和高权限审批的定向用例、全量测试、静态检查和桌面构建均通过。
- 隔离补测：本地 stdio MCP 服务收到的嵌套对象、数组、中文、首尾空格及 `null`、`false`、`0` 与提交内容一致，SDK 回执也一致。Skill 脚本省略 `args` 时收到 `[]`，显式参数的空字符串与首尾空格保留；两次均在 bubblewrap 中实际执行成功并留下审批记录。补测使用本地模拟模型响应，未触及正式数据。
- 出现回归可回退本次运行时边界改动，未引入数据迁移。
