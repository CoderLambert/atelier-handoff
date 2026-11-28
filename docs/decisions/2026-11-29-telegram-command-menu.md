# Telegram 原生快捷指令

现有 Telegram 长轮询只接收文本并把 `/new`、`/stop`、`/status` 交给本地路由；缺少原生菜单、项目切换和运行时摘要。不改变 Agent SDK、授权模式、会话归属和数据格式。

- 依据 [Telegram Bot API](https://core.telegram.org/bots/api#setmycommands)、[命令作用域](https://core.telegram.org/bots/features#command-scopes)、[按钮协议](https://core.telegram.org/bots/api#inlinekeyboardbutton)、[grammY Composer](https://grammy.dev/ref/core/composer#command) 与仓库锁定的 grammY 1.x。参考 [Home Assistant `core` `dev` 分支 `telegram_bot/bot.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/telegram_bot/bot.py) 的 `handle_update` 与 `authorize_update`：回调先分派、授权独立于菜单；不沿用其群组成员可共享聊天授权的行为来披露项目或切换路由。
- 菜单使用普通列表和 `zh` 翻译，注册失败不影响轮询。与 BotFather 手动维护或新建 webhook 服务相比，现有适配器启动时同步更少维护，不引入公网入口。按钮只携带有界、经过校验的 action；每次重新核对配对，项目查询和切换仅允许真实私聊，群组不可用；`/status` 群组仅显示本聊天的运行状态。复用现有绑定版本和路由版本检查。点击项目会在目标项目创建会话；再次点击同一个已选项目不创建重复会话。切换不取消已有运行，`/stop` 只取消来自本聊天的当前运行。
- 项目摘要由运行时在同一个读事务内生成，只传名称、活跃运行摘要、队列和待审批数量，不传提示词、路径、审批参数或历史。独立助手只查当前助手会话，不跨聊天汇总。普通消息仍由原 Harness 消费。
- 验证：使用 Telegram API 替身核对菜单、消息与回调过滤、配对/群组边界及零模型派发；隔离运行时验证项目摘要；检查桌面构建和真实窗口。回退可恢复前版代码（无迁移）；如需隐藏客户端已同步的菜单，可调用 `deleteMyCommands` 清理`all_private_chats` 作用域的默认和 `zh` 两个列表。
