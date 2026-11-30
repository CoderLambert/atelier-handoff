# Batch 3B：存量会话使用方切流（v25）

## 问题、范围与取舍

基线 `1efc8d6`。现有入口仍从 `Session.projectId` 推导运行工作区，Telegram 的缺省助手靠假项目且持久队列要求项目目录。使用方应从自己的有效关系解析目标，经运行时验证后进入同一 `RunScope`。保留现有会话字段、双写、老历史和旧假项目行/目录；不新增跨渠道授权、用户 UI 或 SDK 执行模式。多目标而调用方未选择时拒绝，不选第一条；旧历史可用于显示，不能批准当前操作。

[SQLite ALTER TABLE](https://www.sqlite.org/lang_altertable.html) 支持追加列而不重写原表，适合保留 NOT NULL 兼容列。[OpenClaw `resolveAgentRoute`](https://github.com/openclaw/openclaw/blob/0cbe4335d18ab6ad2b4a19689fb0bc94dccb7654/src/routing/resolve-route.ts) 在默认选择之前匹配显式路由；[Hermes `SessionStore`](https://github.com/NousResearch/hermes-agent/blob/7066dcd33db845548ab954eb68774b795b5dedbb/gateway/session.py) 区分路由索引和持久历史。借鉴目标关系与历史独立、重置不改写旧记录，不引入通用绑定中心。[Telegram getUpdates](https://core.telegram.org/bots/api#getupdates) 按 offset 确认，迁移保持原 `(botId, updateId)` 去重证据且不重放未知投递。

## 协议、验证与回退

追加 v25 明确渠道目标种类；历史助手仅在关系可证明时原地转 `projectId:null`。已验证的切换路由更换 revision，撤销旧 Telegram 未执行请求及其明确归属的队列；不改项目路由版本、桌面队列或历史 Run。持久工具策略区分纯文本与桌面跨项目只读；运行使用受验证的来源决定策略，策略必须同时参与 SDK 和应用恢复隔离。真实 Telegram 工具权限不随切流扩大。定时、侧聊、工作树、终端、分叉遵循当前有效业务关系，提交或副作用前复核；旧快照字段不是授权。

用临时 SQLite 验证 v24 升级、旧数据混合样本、完整性、重开与回滚；用回环传输与锁定 SDK 验证 Telegram 的持久入站到出站、无工具及无跨范围上下文；另跑存量使用方、全量门禁、真实 Linux Electron 和候选包验证。升级前做一致性备份；回退必须用升级前副本，不以旧运行时打开 v25 数据库。
