# 普通项目会话的具名子任务与角色管理

对应 [ATELIER-1 验收](../evidence/2027-01-02-natural-delegation-acceptance.md)。基于 34eaab3a 及工作区的自然委派补丁。目标是用户一次交代后可动态分工、保存或授权角色、原线程追问、独立取消并汇总。

## 依据和选择

- [OpenAI Codex 文档](https://developers.openai.com/codex/subagents/) 和 [openai/codex 的工具定义](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/multi_agents_spec.rs) 中的 spawn、wait 和消息回传区分子线程和角色。参考其交互，保留现有 Codex 原生引擎子轮跟踪及所有权校验，不再包装第二层 Codex 模型调用。
- [Claude Agent SDK 子代理](https://platform.claude.com/docs/en/agent-sdk/subagents) 与 [会话恢复](https://platform.claude.com/docs/en/agent-sdk/sessions)，本地 @anthropic-ai/claude-agent-sdk 0.3.358 的 Query、AgentInput，及本仓 server/modules/runs/sdk/runtime-adapter.ts 的 query、resume。原生 Agent 在创建 Query 时固定角色。已复现运行开始后添加授权不改变本轮候选。保留普通 Agent 快速派发。需要可寻址、可继续或同轮新增角色时，使用独立 SDK 会话，按具体 ID 恢复，拒绝从 cwd 猜测最近线程。
- 既有 runs/collaboration/scheduler.ts 的 attempt 面向两个已存在的工作台会话。这里不创建用户会话或另起服务。只管理本主任务下的有界队列，按项目和父会话隔离。宿主工具使用现有 MCP 票据与审批，运行时校验项目及版本，不向模型传管理令牌。复用 creation/service、文件安全发布和授权校验。写入或授权失败分开报告，不宣称已生效。

## 预审与回退

同名不同实例不能互相接管。关闭、取消和超时由执行器回收 Query，队列释放必须晚于清理；晚到消息和未确认追加不能伪造成功。持久化只用已有单写者或受保护的宿主存储，不加主库迁移，不存密钥。拒绝子级递归和非普通场景，角色内容不能自授权。执行前重验权限，不允许未经隔离的并发写或自动重放有副作用的操作。先验证模拟网关和回执，再用不超过三组隔离合成任务做真实模型核查。出现越权、身份错配、残留进程时停止发布并撤掉新入口。保留原生执行与既有授权记录。

## 验收中的取舍

- 当前普通会话持有团队工具，项目持久角色只开放只读工具。临时编辑声明写入范围，按团队串行，交由宿主复核路径、审批和文件基线。子任务不获得 Shell 或创建新角色的权限。
- SDK 验证发现立即打断会使等待回执被替换。仅针对主会话已登记的等待，用户插话采用 SDK 的 next 优先级，在拉取输入后提前释放等待。等待返回进度不领取子任务的完成回执。主会话按任务标识转发纠偏并重新等待。
- 用 SDK 的独立线程目录区分主会话与子任务身份。恢复时同时校验项目、会话、工作目录和线程。工作台私有目录位于项目内时，只在受保护路径可被安全排除的情况下提供文件工具。
- 不自动重放写入，不对已开始或执行状态未知的模型请求做透明重试。进程状态与调度器的重试条件分别验证，保持二者之间的明确契约。
