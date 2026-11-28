# Telegram 私聊逐次审批

## 范围和依据

Telegram 发起的项目运行在现有审批服务中等待，桌面能裁决，手机目前只能通过 /status 看到数量。用户确认在已配对私聊内推送审批卡片，并在桌面逐个授权手机裁决。沿用 [Telegram 会话路由](2026-11-29-telegram-session-routing.md) 的配对、路由版本和私聊身份检查。

[Telegram Bot API 的消息按钮与回调](https://core.telegram.org/bots/api#inlinekeyboardbutton) 复用当前 grammY 轮询和身份检查，回调最多 64 字节。[OpenClaw exec approvals](https://docs.openclaw.ai/tools/exec-approvals) 和 [OpenClaw 审批源码](https://github.com/openclaw/openclaw/blob/5ac1ccd761e0099103631f492394596a58b96ca1/src/infra/exec-approvals.ts) 将转发目标与宿主最终裁决分开。[Hermes 私聊与命令路由](https://github.com/NousResearch/hermes-agent/blob/296585a6e5e513dfd972d9e546dfe61c1bbf1172/gateway/slash_commands.py) 提供基于已授权会话的命令入口。Atelier 采用单次按钮和已有审批服务。全会话免审、额外服务端口和文字批准命令超出本次范围。

## 决策与交付顺序

1. 运行时保存每个配对的独立开关，默认关闭。禁用、解绑重绑或重新启用使旧按钮失效。用现有 SQLite 设置表存放授权代次，无结构迁移。
2. 运行时只为当前 Telegram 路由发起的待处理审批生成卡片，签名绑定审批版本、绑定 ID、路由版本和开关代次。批准前再次检查，再由同一个 PermissionService 提交及记录来源。桌面先处理、超时或停止时，旧手机按钮不能再裁决。
3. 首批可手机裁决的是可完整展示的单条字面命令（新建 Git 分支、touch 文件、mkdir 目录）。工作区限定为项目执行模式。变量、脚本、任意命令、文件内容、MCP 参数、模型说明和路径根目录留在本机。其余待审批只发不含操作参数的桌面查看提醒。Telegram 只向实际发起任务的配对私聊送卡。
4. 用临时 SQLite、自带审批服务和 Telegram Bot API 替身验证成功、重复、身份、过期和撤销。再检查发行构建及用户级客户端升级。回退旧发行版时，旧版本忽略新增的设置项，桌面审批继续可用。

## 2026-11-29 · 实施与验收

- 实际 SDK 接本地模型替身，触发命令审批并在隔离工作区验证副作用。覆盖私聊、群组、跨绑定回调、关闭与重新启用、并发重复批准、拒绝、过期、桌面先处理和中止。grammY Bot API 替身核对按钮、接收人、禁止转发与回调数据。
- 全量运行时 1,002 项通过、6 项跳过，前端 186 项通过、1 项跳过。随后提交前的 21 项定向通道测试通过。Linux 构建通过预打包检查并生成便携和 Arch 工件，SHA-256 校验通过。
- 解包便携工件在真实 Wayland Electron 中核对中英文、群组无开关、默认关闭、开启、重载与撤销。真实 Telegram 账号未参与测试。本地证据位于 `.local/telegram-mobile-approvals/`。
- **开发过程 review**：复用现有路由测试中的真实 SDK 和 SQLite，在同一运行中核对审批与实际副作用。用 Bot API 替身单独验证身份和按钮传输，再从同一个归档验证桌面开关，避免重复启动外部服务。
