# 同项目协作的工具身份、回信和用户操作

2027-01-01 · [IA16](../agent-interop-tasks.md#ia16) · [整体方案](../agent-interop.md)

## 范围与依据

已有委派调度、信封、受控工具和独立审批。尚缺宿主组合。只读运行在通用派发器中不能调用要求审批的工具，直接把回信标记为读取会让普通只读会话获得发送能力。

沿用[总体调研](2027-01-01-agent-interop.md)和[原生工具授权实验](2027-01-01-interop-codex-host.md)中已核对的 Claude Agent SDK 0.3.358、MCP TypeScript SDK 1.32.2 与 openai/codex 0.180.0 的线程和工具调用。复查仓内 ToolInvocationGate.claim、createDispatchHost、PermissionService.request 和 IA15 的 verifyCaller、claimDelegation、sendMessage。SDK 输入校验、原生请求审批与宿主授权各有职责。SDK 工具参数不提供主体身份。

## 决策与预审

- 已配对桌面运行时显式启用 Codex 和 ATELIER_INTEROP_COLLABORATION=1 时才装配。仅同项目根的普通 Claude 与 Codex 两个方向，复查项目、会话、运行、配置和两端权限。用户请求经普通消息交给主智能体。HTTP 只列出本会话可用目标、近期显式收发摘要并取消所属委派，不伪造主运行身份。结果按项目和源会话查，和用于防止迟到写入的代次校验分开。
- 使用同一工具注册器和运行时，不增加代理协议。关闭的内置名同样保留。Claude 复核已核销票据及运行记录，Codex 复核主线程审批和连接，并由 IA06 继续核销。拒绝原生子代理。主运行只在编辑模式开放。只读目标按真实认领回执限制回信，只对内置 agent_send 作审批例外，仍经独立宿主人工审批。禁止递归委派。关闭、失效、取消会移除授权。
- 沿用单个协作调度器与现有执行槽。先终止委派再关闭存储，断连后不重投。保留现有 v40 数据。验证隔离双向交接、拒绝、重放、跨会话读取与取消、登记清单及开关关闭。回退时撤销开关，重启后复核待核对记录。

## 验收入口与边界

沿用 Codex 的独立配置，桌面侧另设 `ATELIER_INTEROP_COLLABORATION=1`。来源会话以审批档提交任务描述，主智能体调用 `agent_delegate`，在父运行内等待并读取 `agent_result`。目标会话只能在已受理的只读任务内用 `agent_send` 显式回信。委派、发送及模型发起的取消各需人工审批。用户在来源会话直接取消无需再审批。查询最多返回该来源最近 12 项委派及每项最多 32 条显式回信，隐藏或归档的目标从投影移除。

在 Linux 仅回环的独立网络命名空间中，以 `ATELIER_TEST_CODEX_BIN` 指定已验证的 CLI 绝对路径，执行 `node --import tsx --test tests/interop/composition.test.ts`。用临时数据根、真实 Claude SDK 与 Codex CLI、回环模型分别验证双向委派、拒绝委派、拒绝回信、用户取消与模型取消。未指定该变量时跳过原生 CLI 用例。架构检查同时比对父任务七项工具、只读目标三项工具和关闭时的空集合。
