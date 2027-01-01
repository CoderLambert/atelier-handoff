# ATELIER-161 · Codex 子任务

只读对照 ATELIER-1 与 w1-subagents 的动态注册表设计、2026-12-30 决策和实施计划。该工作是 Claude 角色配置及创建流程，此处不移植未交付代码。复用现有 subagents 表、Store 事件、转录、权限服务和运行控制。基于 #335 的操作去重。核对 [0.180.0 协议](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/src/protocol/common.rs) 和本机 CollabAgentState、ThreadReadResponse、turn/interrupt。

真实 0.180.0 的 spawn_agent 通过 subAgentActivity 发送父线程通知，wait 可能没有接收者。投影父线程已确认的 subAgentActivity 与 collabAgentToolCall，不将子线程当成主回复，不自动接受子线程工具请求。本机子线程 ID 仅用于本轮关联，持久记录用新本地 ID。按来源、父轮、子线程和代次校验，等待与跟进不重复创建，恢复执行创建新周期，历史终态不可覆盖。停止单项前核验来源和活动轮次，无确证不宣称停止成功。父运行关闭时未决子任务标为中断，重启不重放执行。取消、重复通知、历史和隔离 CLI 验证后交付。撤回分支即可回退，无迁移。
