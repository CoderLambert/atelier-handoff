# MCP 票据绑定解析后的工具输入

## 问题与范围

会话里用 `interval: 1800` 创建定时任务时，合法的缺省字段被 SDK 补齐，导致 `PreToolUse` 签发时的原始参数与执行回调里的解析结果哈希不同。在锁定 SDK、回环模型及内存调度替身中，省略默认值、嵌套默认值和首尾空格均已复现误拒；显式传入未变换参数则通过。问题在工作台的 MCP 注册/钩子边界，不改调度、审批策略、数据库或原生工具行为。

## 依据与选择

- [Claude Agent SDK 自定义工具](https://code.claude.com/docs/en/agent-sdk/custom-tools) 与 [Hooks](https://code.claude.com/docs/en/agent-sdk/hooks#modify-tool-input)：可从 Zod 定义工具，并用 `PreToolUse.updatedInput` 转交参数和票据。以本仓锁定的 Agent SDK `0.3.332` 实际回环行为为准。
- 本机锁定的 `modelcontextprotocol/typescript-sdk` `1.32.2`（`dist/esm/server/mcp.js`，`validateToolInput`、`executeToolHandler`）及上游 [v1.29.0 对应源码](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.29.0/src/server/mcp.ts)：正常路径只把解析结果交给处理器，校验失败不调用处理器。[Fastify v5.7.2 `validateParam`](https://github.com/fastify/fastify/blob/v5.7.2/lib/validation.js) 同样将校验结果作为下游使用的正式输入。两者没有工作台的跨钩子一次性票据，不另加框架或依赖。
- 采用同一个 Zod shape：钩子用它验证并产生用于签票的参数，继续将原始业务参数与新票据发给 SDK，由 SDK 独立验证得到同一结果。两端各解析原始输入，避免把已转换的值再次喂回解析器。回调只执行通过哈希核对的已解析参数。工具 schema 应使用确定性的解析。钩子拒绝未知顶层字段，以保留原来对未声明字段的拒绝行为。
- 不为调度字段在哈希层维护第二份默认值；也不忽略参数差异。保留工具名绑定、一次性消费、分支撤销、执行前复核和原有人工审批。原生工具和 RTK 路径不变。

## 验证与回退

在隔离 SQLite、回环模型和锁定 SDK 下，通过实际 `AgentRunner` 创建省略默认值的间隔、每日任务，确认参数、只读模式、通知策略及失败时无写入。保留票据门禁和高权限审批的定向单测，再跑检查、测试与构建。出现回归可回退本次运行时边界改动，未引入数据迁移。
