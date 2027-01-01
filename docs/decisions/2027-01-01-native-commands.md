# ATELIER-158 · 会话命令与恢复

已核对 [0.180.0 TUI 分发](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/tui/src/chatwidget/slash_dispatch.rs)、[协议](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/src/protocol/common.rs)、本机实验 schema 和 ATELIER-148 的隔离连接。沿用现有传输与 TanStack Query。

- /plan 是持续模式，/default 是兼容入口，映射到 turn/start.collaborationMode.default。独立命令更新草稿，不发模型请求。带正文时切换并按提交快照执行。禁止跨模式插话。
- /side 与 /btw 在 TUI 打开旁聊。公开协议没有等价的旁聊请求。工作台沿用 thread/fork 做独立分支，保留父会话入口和问题，明确展示分支语义。/fork 复用已完成历史，不重发原请求。分叉写入失败不自动重试。
- /usage 查询 account/usage/read 账户汇总及 account/rateLimits/read 窗口。仅显示可验证的统计，不传递凭据。单项不可用时标注边界。
- 验收覆盖隔离 CLI、交互、跨会话和失败分支。使用可选 JSON 字段。回退时撤销该片，已有原生分支仍可打开。
