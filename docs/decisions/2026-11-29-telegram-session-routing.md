# Telegram 独立对话与项目会话关联

配对授权决定可以接收哪个 Telegram 聊天。当前版本首次收到消息时选用工作区列表第一项，并按受控修改模式发起运行。用户已确认改为先使用独立对话，涉及项目时由桌面用户选择。

## 参考与取舍

- OpenClaw 的 [路由实现](https://github.com/openclaw/openclaw/blob/0cbe4335d18ab6ad2b4a19689fb0bc94dccb7654/src/routing/resolve-route.ts) 用配置匹配聊天和 Agent，再生成会话键。[官方文档](https://docs.openclaw.ai/concepts/multi-agent#routing-rules-how-messages-pick-an-agent) 说明多 Agent 缺省时需要可解析的负责人。借鉴显式路由与默认有固定归属的做法。
- Hermes Agent 的 [gateway/session.py](https://github.com/NousResearch/hermes-agent/blob/7066dcd33db845548ab954eb68774b795b5dedbb/gateway/session.py) 用聊天键保存当前会话。[Telegram 话题文档](https://hermes-agent.nousresearch.com/docs/user-guide/messaging/telegram#restoring-a-previous-session) 提供显式恢复历史会话的方法。借鉴聊天独立与明确复用历史。
- [NanoClaw 安全设计](https://github.com/nanocoai/nanoclaw/blob/6b57f87f8871d8a908d8d5b90b7c5abe176b0b8e/docs/SECURITY.md) 使用容器和显式挂载作为文件边界。Atelier 的独立对话走同一 SDK 的纯文本运行，工具直接禁用，普通项目仍用现有受控审批。

## 操作与数据边界

每个账号配对后默认拥有独立历史。用户在「设置 → 消息通道 → 已绑定账号」可选择项目中新建会话、关联现有活动会话，或切回先前的独立对话。Telegram 的 `/new` 开启当前范围内的新会话。特定智能体或独立工作树需在桌面重新选择会话。`/status` 显示当前范围。

运行时负责选择和验证实际会话，SQLite 保存当前关联及独立会话的引用。保留当前会话强制具备项目 ID 的模型，用应用数据根内的保留目录和内部项目承载独立会话；绑定项目选择器忽略它。独立运行使用只读文本模式，不继承项目工具、Skill、MCP 或浏览器授权。项目运行仍为受控修改并保留已有智能体能力限制。权限在运行提交时以配对和路由版本重新核对，变更后旧桥接队列的消息失效，输出逐片验证权限。远程发消息不改写桌面草稿。已由运行时接收的任务可使用现有停止入口结束。

v17 迁移为现有通道路由增加版本及独立会话字段。v16 自动选出的路由无有效版本，首次使用时回到独立对话。配对、项目会话和历史消息原样保留。

## 验证与回退

用临时 SQLite、真实运行时 HTTP 和桌面窗口验证，无项目首发、不同聊天、已有项目会话、切回独立、旧映射升级、活动会话撤销与旧路由派发拒绝。SDK 回环检查独立对话请求的工具列表及项目模式。切换使用中实例前保留可恢复数据库备份。回退时旧程序打开升级前副本，新库留作恢复升级后产生的历史。

## 绑定时选择项目会话的执行模式

项目会话的桌面草稿显示本机信任，Telegram 派发仍固定使用受控修改。用户要求远程与项目对话支持相同的执行模式。选择保存在「更改会话关联」，生效于该聊天发出的下一条消息。输入框草稿继续保留它自己的设置。

OpenClaw 的[主机审批](https://docs.openclaw.ai/tools/exec-approvals)区分执行位置、会话策略和宿主授权，[代码仓库](https://github.com/openclaw/openclaw/blob/5ac1ccd761e0099103631f492394596a58b96ca1/docs/tools/exec-approvals.md)记录最终派发前重新校验的做法。Hermes Agent 的[安全文档](https://hermes-agent.nousresearch.com/docs/user-guide/security)与 [gateway/slash_commands.py](https://github.com/NousResearch/hermes-agent/blob/296585a6e5e513dfd972d9e546dfe61c1bbf1172/gateway/slash_commands.py)将免审批授权限于指定会话。Atelier 复用项目对话的运行器和权限规则，由已配对桌面设置关联模式。远程发送只带路由版本，Telegram 文字没有授权入口。

- 项目关联可选只读、受控修改、全工具自动化和本机信任。独立对话为纯文字。本机信任遵循当前桌面和智能体能力约束。全工具自动化和本机信任面向配对私聊，实际发件人在 Telegram 私聊中核对。
- 变更模式使用新路由版本。运行提交和后续工具调用复核原版本。桌面切换或解除关联时请求停止旧 Telegram 运行。
- 自动 Skill、自动 MCP、智能体配方、项目工具审批沿用会话运行时。输入框里的临时扩展和附件按单条桌面草稿发送，Telegram 可手动使用项目支持的 `/技能名`。
- v18 在原表增加受枚举约束的执行模式。升级时保留旧项目的受控模式，以及独立对话和原只读智能体的只读范围。未升级的 v17 应用使用迁移前数据副本。
- 使用隔离真实 SDK 核对四种权限、实际 Git 操作、撤权后的旧路由及配对私聊约束。用真实 Electron 验证双语保存、切换、重新打开及既有配置。
