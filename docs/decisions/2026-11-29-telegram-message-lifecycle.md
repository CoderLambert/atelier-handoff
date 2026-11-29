# Telegram 多消息生命周期：持久接收、统一排队与可恢复回复

**状态：用户已确认第一阶段通过独立测试 Bot 真机验收；第二阶段为隔离候选，未发布。** 范围是 P5 的已配对 Telegram 对话，优先 Linux 桌面私聊。下文的现状审计以 `c7be982` 为基线；候选实现从 `e788bdf` 分出，实际差异和切换前的门槛见[第一阶段候选与发布边界](#第一阶段候选与发布边界)和[第二阶段候选与手工验收](#第二阶段候选与手工验收)。本文补充[会话路由](2026-11-29-telegram-session-routing.md)、[命令菜单](2026-11-29-telegram-command-menu.md)、[手机审批](2026-11-29-telegram-mobile-approvals.md)及[桌面队列的授权复核](2026-11-27-queued-followup-scope.md)，不改变其授权约定。

## 结论

保留 Atelier 的「**显式项目与会话关联、版本化授权、桌面和手机共享执行记录**」。借鉴 OpenClaw 的「**收到先落盘，再确认更新；运输、调度和发送回复有各自的状态**」。运行与桌面输入共用现有 SQLite 会话队列，去掉 Electron 的聊天执行队列。先交付逐条、可靠的下一轮排队，再用短时间窗口改善连发；**Telegram 普通消息默认不插入活动 SDK 轮次、不自动打断、不自动摘要丢弃**。这是 Telegram 的消息派发策略，不改桌面已有的实时插话或锁定 SDK 的执行语义。显式手机插话另行决策。

## 1. 当前链路审计

```text
Telegram getUpdates → Electron/grammY：消息、配对、命令与回调
  → 会话路由（channel + chatId，持久化；带 routeRevision）
  → Electron HarnessBridge（每个聊天一条内存 Promise 链）
  → POST /api/channels/messages（本次提交生成随机 UUID）
  → 运行时校验路由、配置、执行槽 → 当前会话的新 Run / 忙时拒绝
  → 订阅全局事件、反复读取会话消息、编辑手机占位消息 → 收到 run.finished 后释放下一条
```

| 场景 | 源码确认的行为 | 影响 |
|---|---|---|
| 停机期间收信、应用重启 | [`telegram-adapter.mts:269`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/telegram/telegram-adapter.mts#L269) 使用 `drop_pending_updates: true`；锁定 grammY **1.48.0** 的 `handleUpdates` 先记录尝试过的 ID，下一次 `getUpdates` 和 `stop()` 用其加一，不是以 SQLite 提交为准。适配器还会捕获 handler 异常。 | 远端积压能被丢弃；应用已收到但尚未持久受理的消息也可能丢失。仅删 `drop_pending_updates` 不解决确认时点。 |
| 手机连续发三条 | [`channel-manager.mts:370`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/channel-manager.mts#L370) 将执行移出入站 handler；[`harness-bridge.mts:66`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/harness-bridge.mts#L66) 等上一条完成**回复链路**才启动下一条。每条是独立 Run，通常继续同一 Atelier 会话；能否续用 SDK 会话按现有规则。 | 执行中的卡顿、等待审批或发送阻塞会拖住后续输入；内存中的第二、三条没有运行时队列记录，`/status` 的持久队列数不能完整反映。没有连发合并。 |
| 同一个会话在桌面忙 | [`create-run.ts:255`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/server/modules/runs/create-run.ts#L255) 的通道分支在会话活动或已有队列时拒绝 `CHANNEL_SESSION_BUSY`；[`server-client.mts:239`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/server-client.mts#L239) 对没有 Run 的回执也不继续跟踪。现有运行时队列另有持续的队首、撤回、授权范围和中断恢复规则。 | 手机要重发，并不是已经排进桌面 SQLite 队列。不同聊天若显式关联同一个会话，按聊天串行也不能解决彼此竞争。 |
| 重复更新、HTTP 回执丢失 | [`telegram-adapter.mts:188`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/telegram/telegram-adapter.mts#L188) 有 `message_id`，没有往运行端传 Bot 账户和 `update_id`；[`server-client.mts:239`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/server-client.mts#L239) 每次生成新的幂等键。运行时已有对同一请求键的幂等回执，不等于同一个 Telegram 更新端到端去重。 | 重投可能再次准入模型；不能用文本内容去重，用户可以有意重复发送同一句。 |
| `/stop`、`/new`、切项目和审批 | [`session-router.mts:150`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/session-router.mts#L150) 的本地命令不调用模型；`/stop` 针对 bridge 当前登记的运行，不清后续输入。切换/解绑使旧路由失效，并尝试停止该版本的活动运行；bridge 开始前和发回复分片前检查路由。手机审批另有配对私聊、开关代次、审批与路由版本检查。 | 应保留撤权语义。旧路由排在内存中的文本可能直接跳过；内存队列也不能作为手机审批期间的权威状态。 |
| 回复、断线和错过终态 | [`harness-bridge.mts:97`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/harness-bridge.mts#L97) 先发占位，节流编辑并分片；等 `run.finished` 没有状态兜底，且在途预览可晚于终稿写入。重连未传 SSE 游标，服务端[按默认 0 回放](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/server/http/events/routes.ts#L15)，故短断线不一定丢事件；重启会丢占位映射。当前本地停止分支认 `canceled`，运行时真正的终态包含 [`stopped`、`interrupted`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/server/modules/runs/run-outcome.ts#L21)；停止请求前设置本地 `aborted`，读取最终文本失败则当空字符串。 | 占位发送失败会阻止准入；漏终态可能卡住后续项；桌面停止或重启中断可能被报成「已完成」，反过来请求停止失败也可能误报中止。终态与发送应分开对账，不把推导当成已复现的生产事故。 |
| 长历史、桌面插话与回复归属 | [`server-client.mts:263`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/server-client.mts#L263) 从会话列表先取 200 条再按 Run 过滤，长历史会漏掉窗口之外的答案；现有 [实时插话入口](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/server/modules/message-queue/actions.ts#L38) 容许兼容的桌面输入进入同一个 Run，运行器[为后续输入写新的回复记录](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/server/agent.ts#L370)，仅凭 Run ID 会拼进桌面输入的回复。 | 不可通过调大 limit 或扩大 Telegram 授权范围修复；外发必须按原始输入轮次限定归属，分不清就留在本地，不把整个 Run 的输出发到手机。 |
| 手机审批的投递与回执 | [`harness-bridge.mts:181`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/harness-bridge.mts#L181) 先将 `permissionId` 记为已尝试再发卡，预览或发送失败后本轮 SSE 重放不能补发；[回调](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/mobile-approvals.mts#L62) 提交成功但响应丢失后，重按可能只看到失效。服务端现有授权、路由和审批版本检查仍有效。 | 当前主要缺口是送达、反馈与对账，不是需要扩大裁决权限。不能把未知回执解释为未执行，更不能再次执行工具。 |
| 配对及不同聊天 | [`pairing-guard.mts:80`](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/desktop/channels/pairing-guard.mts#L80) 目前按聊天授权；普通 Telegram 对话没有 topic ID 路由，不能把现有群配对描述成逐发送者授权。首次私聊的独立对话、既有项目关联和模式限制由[运行时路由](https://github.com/CoderLambert/atelier-handoff/blob/c7be982062d76ee861e8edb5e3f338b91b0efecf/server/modules/channels/session-routing.ts#L222)裁决。 | 新增 Bot 身份和去重不能隐式扩权；不把群/话题、媒体或多 Bot 路由当作本期已支持功能。 |

本轮重跑 `node --import tsx --test tests/channels-batch3.test.ts tests/channel-session-routing.test.ts tests/telegram-bundle.test.ts`：**12 通过，0 失败**。覆盖现有串行/停止、路由撤销、审批事件去重、流式编辑和 Bot API 替身；路由测试还使用项目锁定 SDK 与本地替身。它们不是重启/丢回执断点测试，也没有使用真实 Telegram 账号或验证付费模型。检查过程中有原有 SDK 工具回调诊断警告，本轮未改其行为。

## 2. 外部方案核对和取舍

| 来源 | 实际读取到的行为 | 采用与否 |
|---|---|---|
| [Telegram Bot API：Getting updates](https://core.telegram.org/bots/api#getting-updates)、[`getUpdates`](https://core.telegram.org/bots/api#getupdates)、[`Update`](https://core.telegram.org/bots/api#update) | 发起比某条 `update_id` 大的 offset 即确认该条；未获取的更新最多保留 24 小时。超过一周没有新更新后，下一个 ID 可以随机选取。[`sendMessage`](https://core.telegram.org/bots/api#sendmessage) 未提供通用的客户端幂等键。 | SQLite 提交是确认边界；以 `getMe` 的 Bot ID 区分账户，`update_id` 去重，但不作为永久单调序号。不承诺外发消息绝对只投一次。 |
| OpenClaw `bdc9ee74`：[`polling-session.ts`](https://github.com/openclaw/openclaw/blob/bdc9ee74e4ec02a19f706dba4f25a1a18d108ae7/extensions/telegram/src/polling-session.ts)、[传输文档](https://docs.openclaw.ai/channels/telegram/transports) | `TelegramPollingSession.#runPollingCycle` 先等待 `ingressMonitor.admitBatch`，失败不 ACK；成功后发起 offset 持久化并让 worker 推进。offset 写入未必已落盘，因此仍靠 durable ingress 的去重。 | 采用「先持久受理再确认」和可重放/去重；不另引入网关、Webhook 或第二个数据库写者。 |
| 同版本 OpenClaw：[`bot-handlers.inbound-buffer.ts`](https://github.com/openclaw/openclaw/blob/bdc9ee74e4ec02a19f706dba4f25a1a18d108ae7/extensions/telegram/src/bot-handlers.inbound-buffer.ts)、[`settings.ts`](https://github.com/openclaw/openclaw/blob/bdc9ee74e4ec02a19f706dba4f25a1a18d108ae7/src/auto-reply/reply/queue/settings.ts)、[队列文档](https://docs.openclaw.ai/concepts/queue) | 入口普通文本默认 **300 ms**，按账户/会话（含话题）/发送者分桶，保留原消息；默认批上限 12 条、50,000 文本单位，近 4,000 的长片段使用独立时间规则。入口缓冲和会话队列是两层：队列默认 `steer`，不支持时等下一轮；文档说明 Telegram 已准入队列的 `collect` 按 `followup`，不是再次合成。 | 借鉴分桶、有界缓冲和每条原始回执。不复制 50,000 上限、长片段推断、已准入项二次合并、默认插话或溢出摘要。也不复制 Agent 默认 DM 共享范围。 |
| Hermes Agent `7bdd2f4`：[`TelegramAdapter` 的 `_text_batch_key` / `_flush_text_batch`](https://github.com/NousResearch/hermes-agent/blob/7bdd2f4eee0684dad9393980e09c8de910ff8ef1/plugins/platforms/telegram/adapter.py#L5917) | 会话/话题基础键加发送者，短文本快收束，接近分片边界才延长；flush 由键拥有，避免新消息取消已在派发的旧批。本次只将源码里观察到的缓冲/轮询行为作对照，不推断其崩溃一致性等价于 OpenClaw。 | 借鉴键隔离及不可取消已封口批次。先采用单一短窗口，以样本决定是否需要自适应，不引入第二套合并实现。 |

## 3. 用户行为规范

| 用户操作 | 目标行为 |
|---|---|
| 发一条或在上一轮运行中继续发 | 一旦已**获授权并且进入运行队列**，手机收到与原消息关联的「已排队」或「正在处理」；桌面队列与 `/status` 看到同一状态、同一条目。没获授权、未入队或容量已满时不显示已排队。默认下一轮，桌面已排队项保持依该队列优先级及序号的既有规则。 |
| 短时间连发补全一个问题（第二阶段） | 同一 Bot、聊天、发送者、路由版本和执行策略的普通文本可合并为一轮；在手机上标明合并条数，桌面和内部审计可以追溯各条原消息。不同聊天/发送者/配对/路由不得合并；带引用的消息、命令、按钮、转发、媒体不进入第一版普通批次。 |
| `/stop` | 优先处理，无须等模型或回复发送。只停止当前路由发起并仍处于活动状态的 Telegram Run；以 Run ID 和 routeRevision 作最终条件，不误停桌面主动发起的 Run 或下一轮。待执行文字保留；不采用「最新消息自动取消旧任务」。 |
| `/new`、`/projects` 切换、改模式或解绑 | `/projects` 仅查看不改路由。有效切换使旧版本作废；旧缓冲、旧队列不改投新项目。旧项显示取消原因，原始内容留在本地供核对；只能由用户在新路由主动重发。旧 Run 仍按既有入口请求停止，已经发生的工具副作用不会回滚；旧回复和审批不得继续向已撤权目的地发送。 |
| 桌面或网络中断后恢复 | 未持久受理的消息仰赖 Telegram 的保留期限；本地已提交的未启动项可核对。保留现有运行时的异常关机后队列暂停语义，不代用户重启有副作用的运行。手机 `/status` 显示暂停及桌面复核入口；已登记的终态可恢复投递，不重跑模型。 |

## 4. 技术决策与边界

### A. 接收与确认：Electron 持连接，运行时持事实

- 继续由 Electron main 和系统钥匙环持有 Token，复用 `grammy/web`、`net.fetch`、Bot API 命令/发送客户端；用显式 `getUpdates` loop 取代 `bot.start()` 的隐式确认，保留单 poller、超时、取消、409 冲突、429 `retry_after` 和有上限的退避。旧、新轮询器不能同时为同一 Bot 消费；停止和断网均不得发送越过已提交范围的最后确认。正常启动不 drop pending；不支持改用开放公网端口来规避本机配对。
- 运行时以共享 schema 校验并只持久化最小入站信封：已验证 Bot ID、`update_id`、类型、聊天/发送者/来源消息 ID、接收顺序、必要文字或受限的控制标识。拒绝/忽略的更新只存足以去重的标记，不存未配对聊天全文。配对请求与有效授权是不同的状态；后来配对不追投历史未授权文本。Bot Token、审批票据原值、完整原始 update、附件内容不得进入入站表或诊断日志；需恢复的控制状态保存在原领域的安全、可失效引用中。
- 以 `(botAccountId, updateId)` 保有唯一回执，运行排序用本地持久序号而非永久比较外部 ID。整批落盘成功（包含可说明的忽略记录）后才允许用该批最大 ID + 1 确认。未落盘或回执超时，不推进；重投先查同一身份。冷启动从最早未确认更新恢复，不盲用旧 offset；连续轮询在带 offset 的确认成功且拿到空批后清除该 offset；进程恢复或未确认批已超 Telegram 保留期时也从无 offset 的拉取重新对账，避免一周后 ID 重选号被旧水位误确认。同一账户和更新 ID 若对应的信封摘要不同，记录冲突并暂停待核对，不当成已去重成功。恢复不依赖消息正文去重，也不宣称能补回停机超过 Telegram 保留期的更新。
- Bot 身份由 Electron 的 `getMe` 提取，通过桌面配对信道登记，运行时保存当前接收代次并拒绝迟到 poller 的提交/投递。现有配对行不记录 Bot ID，不把它们自动授给不同 Bot。升级时只有能证明原账户一致才保留访问；无法证明时保留记录和历史但暂停远端处理，桌面确认迁移到当前 Bot 或重新配对。更换 Token 但 Bot ID 相同和真正换 Bot 分开处理；换 Bot 不复用旧的授权、offset 或发件目标。
- 设有界批量和未消费积压，不静默丢弃已受理项。第一阶段拟对单会话采用 **20 条未启动 Telegram 待办**，计入缓冲项、不计已运行项；不会自动删旧、重写摘要或挤掉桌面待办。超过时留明确的拒绝回执，提示稍后重发；不以填满后丢弃已入队内容作为背压。另保留控制/去重小条目的处理容量。运行时不可用时停在未确认批，不在 Electron 增长持久性不明的积压。限值属建议，实施前用验收负载确认。

### B. 授权、归属与统一队列：一个执行权威

- 保持 SQLite 单写者、Drizzle 具名仓储、配对 IPC/HTTP 的 schema 和运行时权限服务。入站表负责接收、去重、控制顺序和归属；**不成为第二条模型执行队列**。普通消息受理后由现有 `pending_messages` / 执行槽负责同一会话的顺序，入站回执关联其队列 ID，派发后关联 Run ID。无法把桌面和 Telegram 整体用「按 Telegram 时间先来先得」排序，采用运行时共同队列的已提交顺序；桌面显式提升优先级语义不变。
- 文字执行的准入、稳定请求键、来源关联与入队/绑定 Run 回执需原子提交；后置加载不跨事务等网络。外部重投只复核和查找原回执，不能重新抽取当下路由创建新任务。内部模型请求键由首条接收标识或已封口批标识稳定派生，成员关系写库；在入队→Run 的事务里存对应链接，不能仅在队列行删掉后依赖内存映射。Run 已建但工具/SDK 结果不确定，恢复现有运行状态并显示待核对，不重发模型请求。
- 入站时固定配对/接收代次及桌面切换的版本围栏；按聊天持久入站顺序解析 Telegram 命令与普通消息。桌面改关联与入站写入以运行时事务的提交顺序为准，外部切换先提交则新消息可进入新路由；入站先提交、后来遇到桌面切换则失效，不能在消费时重新解析目标。Telegram 自己成功执行的 `/new` 或项目切换记录原命令与产生的路由版本，同一入站序列里只让该命令之后的消息沿已验证的版本衔接；该变更必须核对旧版本，不能跨过桌面围栏。旧菜单按钮须绑定出示时的会话/版本，或重新向用户确认；不能把旧按钮作用到新路由。
- 冻结入队授权所需的路由、会话、项目、发件人、执行模式与现有授权指纹。实际领取队首、创建 Run、执行工具、向外发送各自复核有效版本；配对/路由变化取消项，工作树或 Skill/MCP/浏览器等授权范围变化走原队列的桌面复核，不能靠普通「继续」扩大授权或改投。暂无不可逆动作的远端重试保证；保留原有审批版本及私聊边界。
- 不只是删除 `CHANNEL_SESSION_BUSY`：当前调度器可能自动将兼容的待办插进活跃轮次。通道输入需要明确的来源和 `next-turn-only`（概念名）约束，调度器和显式插入入口均检查；桌面输入仍沿用既有自动/手工插话。Telegram 控制命令先于可等待的模型工作，按聊天顺序提供批次边界；`/stop` 记录实际目标，不复用同一个入站命令去停止后续 Run。审批按钮继续通过唯一的审批服务决定，重复/过期只返回状态。

**最小状态契约**：接收回执记录「待分流 → 已忽略 / 已拒绝 / 已关联待办或 Run / 控制已处理」；待办仍在现有队列上表达「等待 / 暂停复核 / 撤回或路由取消 / 已建 Run」；回复意图独立表达「待发送 / 重试等待 / 已发送（有消息 ID） / 结果待确认 / 已过期或撤权」。这三者不相互冒充：仅持久接收不能显示已入队，Run 完成不等于手机已收到。重试必须携带相同来源、版本和幂等键；不得凭 `run.finished` 重新创建发送意图。

### C. 回复：可恢复结果，不以成功发送占位为前提

- 运行终态以 Run ID 查询，模型文本以同一 Run 内**原始输入 ID / 可核对的轮次归属**查询，绑定到可外发的来源；仅凭 Run ID、最近若干条或时间猜测不得发正文。桌面仍可按既有规则插话，但桌面输入与由它触发的输出不自动转发至手机；缺归属只回不含正文的状态提示。回复目的地及已知 Telegram 消息 ID 持久化。SSE 用于降低延迟，重连按游标续读或补查状态；用运行时共享终态 schema 区分完成、停止、中断、失败，与读取失败或确实无正文分开，不为每条回复持有全历史订阅，不为等待 Telegram 成功而占用执行队首。
- 对有限的关键反馈（已排队、最终答复、不能投递）存可恢复的发送意图，运行时保有状态，Electron 只执行 Telegram API 调用。临时进度可丢，节流并只保留最新文本；同一回复的预览、终稿和分片有单一写入序列，终稿不能被迟到的预览覆盖。使用来源消息关联；在引用或消息已删除时仅按同一仍有权目的地降级，不向其他路由发送。手机审批不能作为常规可重放文本携带。
- 对已知 Telegram 消息可按 ID 重试编辑，相同内容视为达成；确认未发送的暂时错误才自动退避重试。首次 `sendMessage` 网络超时或进程中断且无法知道 Telegram 是否已收时，标为「发送结果待确认」。不盲发第二条；桌面提供查看结果或显式补发出口。没有跨 Telegram 与本地 SQLite 的原子事务；也不能撤回已经发出的片段，撤权保证的是阻止后续未发内容。运输和模型状态分别可观察。
- 审批卡片有限期：发卡前复查待审批状态；已知未发的临时失败可重试，未知送达留待核对。回调只按现有权限服务提交，一次裁决与其幂等状态回执须一同落盘；重复回查在当前仍获授权时显示已裁决状态，不用「失效」覆盖成功。无法安全恢复尚未提交的回调时要求重新点仍有效的卡片或回桌面裁决，不重放票据、不绕过状态机。手机只可裁决原已支持的操作范围。

### D. 第二阶段：有界连发合并

- 仅合并同一归属键下的连续普通文本，窗口拟 **300 ms 空闲 / 1.5 s 总等待 / 8 条最多**，并受 Atelier [`composerTextLimit`](../../shared/message-quotes.ts#L9) 的 **32,000** 长度校验（计入分隔符）。检查目标 Run 的请求 schema 而非沿用 Telegram 消息长度。到限值就切新批，不截断、不靠长度猜测跨条长粘贴。把名称与默认写为候选值；若验收样本显示漏合并或手感变慢再调整。不引入全产品设置面板作为先决条件。
- 以本地持久接收顺序、批次已封口状态及截止时间驱动，不依赖只在 Electron 中存活的计时器。原消息各保有回执、顺序与来源 ID，争用时一次封口；新条目不能修改已提交的一轮。控制命令、引用、配对/路由边界不能越过合并窗口，弃用旧路由的缓冲批时记录原因。较晚消息不自动修改正在跑的任务。
- 实施：仅把无引用、话题或转发标记的私聊正文标为可合并；非候选正文独立派发且不可越过同聊天前一批。按 SQLite 入站顺序以空行连接，首条回执是批次键和回复目标。所有成员与共享队列/Run 一同关联；等待时不声称已入队，也不占执行槽。恢复时把未派发批送入原队列的暂停态，需桌面确认；暂停不等于再次投递或自动执行。
- 只把安静窗口和成员关系作为接收状态持久化；不另建运行队列。运行时按已记录的截止时间唤醒。普通命令及审批只封口，不等模型；`/stop` 只看受理命令时的活动 Run。可能改路由的命令在处理期间暂时挡住旧缓冲；真实切换在同一事务撤销旧缓冲，失败或不切换则释放已封口批。运行时启动环境 `ATELIER_TELEGRAM_TEXT_BATCH=0` 只关闭新批合并，保留第一阶段可靠收发并按原边界恢复之前的批；无须还原数据库。

## 5. 分期、验收及回退

优先把现有的「误报完成、输出归属不明」用失败用例固定下来，修复时先保证终态正确、未经归属核对不外发。随后接收、共享队列和可恢复回复作为同一可靠性阶段上线，不启用一半的协议；合并另开阶段。验收用例至少明确断点、持久记录、手机可见状态和模型调用次数。

| 交付门槛 | 必须有的可观察证据 |
|---|---|
| **I：可靠收发与 FIFO，可以单独交付** | 重复相同 update 或丢失 HTTP 回执只产生一份队列项或 Run；提交失败未推进 Telegram offset。桌面与两条 Telegram 消息争同一会话时遵循共同队列，手机收到已排队，`/status` 可查，桌面草稿不被改写。模拟 SQLite 提交前/后、执行槽领取前/后退出，核对接收、队首及已建 Run，不重做未知工具副作用；模拟连续空闲一周后 ID 重选号以及冷启动/换 Bot。`/stop`、`/new`、项目切换与审批在忙时可用；提交/发答案时撤销路由应阻止旧路由继续派发，不投到新 Bot。 |
| **I：回复验收与灰度前置** | 让 Telegram 替身返回 429、断连、占位失败、发送成功但回执丢失、消息被删除；Run 不等待 Telegram，已知消息不重复发送，未知结果能在桌面核对。覆盖 SSE 丢终态和重连、`stopped` / `interrupted`、停止请求失败、历史超过 200 条、桌面实时插话与 Telegram 答案的分离、超长分片和旧预览竞态；审批覆盖已提交但响应丢失、重复按钮不重做动作。校验 `/status` 计数及双语「已排队/暂停/不可投递」。记录从收到更新到落盘/用户反馈的 p50/p95 和峰值积压；候选门槛：Linux 回环下单 Bot 突发 100 个更新、已有活动 Run 和一个待审批时，全部正确入队或有明确拒绝，**不丢、不重复建 Run**，授权且未超容量的排队反馈 p95 ≤ 1 秒（远端 Telegram 网络耗时另计）。 |
| **II：连发体验，可独立关闭** | 虚拟时钟覆盖窗口内/外、最大等待、批条数和 32,000 边界；同一人连发 3 条只建一个 Run，原始 3 条可查。不合并不同发送者、话题、Bot、路由版本、引用及命令；入站重放、窗口中重启、`/new` 与切换插入都不串批。单条普通消息新增等待不超过合并窗口和测得调度容差。 |
| **实施回归与发布** | 纯状态机测试和真实临时 SQLite/HTTP 分开；Bot API 替身能够观测下轮 offset、崩溃点和回复请求；锁定 SDK + 回环模型检查不默认插话、审批/停跑与重复输入。实际 Electron 窗口与隔离 `userData` 做桌面/手机双语检查，Linux 还需实际安装件升级/恢复。授权后用隔离测试 Bot/私聊做真机对打，确认断网与重连（与替身报告分开）。执行 `npm run check`、`npm test`、`npm run build`；比较空库和旧数据副本，记录失败复现。 |

- **迁移与回退**：仅追加库结构和必要来源字段，原有项目、历史、审批、桌面草稿和队列不得改写；在旧数据一致性副本上验证。灰度由阶段开关控制，先可单独关闭合并，保留接收/去重。严重故障时停止 Telegram polling，保留入站/未发结果，由桌面对账；迁移前备份与升级后新库分别保留。旧程序若不认识新数据，用迁移前副本回退，**不得直接对新库启用旧版丢积压 poller**。已向 Telegram 确认的消息不会随应用回退自动重投；保留新库的可恢复/可导出记录，用户确认未派发项后再处理。不会假设换程序能回滚 Telegram 已发内容。
- **保留与诊断**：各阶段必须明确消息正文和幂等标记的保留期。未解决项保留到对账、撤回或显式过期；已处理的暂存正文按历史归属尽早清除，初步建议从最后一次处理起保留去重标记 30 天，至少覆盖 Telegram 的 24 小时重投窗口，不因达到条数阈值提前删掉窗口内标记。使用运行时现有清理职责，不输出消息全文、Bot Token、审批票据或项目路径。记录延迟、积压深度、重复命中、撤销计数和发送结果待确认数量。
- **非目标**：本期不新增多 Bot、群组/话题路由、媒体/编辑消息支持、Webhook、自动重跑、默认 `steer` 或第三方网关。

## 第一阶段候选与发布边界

- **已接入**：普通正文持久准入后推进 Telegram offset；重复更新复用入站回执。待办与桌面共用运行时队列，最多 20 条未开始的 Telegram 待办；不会自动插话。SQLite v20 在同一事务记录队列或 Run 的来源回执。连接代次和路由版本在提交以及投递领取前复核；无证据证明旧配对归属同一 Bot 时，停止接收而不是继承授权。
- **可恢复回复**：用排队提示和独立终稿替代旧实时编辑桥接。终态不依赖 SSE；未知排队提示不会阻止终稿，未知终稿不自动重发。已知 429 会退避。手机 `/status` 显示待复核及发送不明数量；桌面现有会话可查本地答案，但没有单独的待确认补发面板。
- **控制与审批边界**：命令和回调先保留去重标记再执行，防止重投重复切换、停止或裁决；若进程恰好在二者之间退出，需由用户重新发命令或用桌面处理，尚未实现控制命令可恢复回执。移动审批发现/领取复用现有权限服务；卡片首次发送不明不自动重复，无法保证配对手机收到每张审批卡；桌面审批仍可用。
- **发布门槛**：实施时用 Bot API 替身和回环模型验证，后来用户确认第一阶段通过独立测试 Bot 真机验收。隔离 Electron 窗口不等于安装件；安装件升级与 100 条突发负载没有完整证据。升级前备份、旧版不能直接消费新库的约定仍适用。

## 第二阶段候选与手工验收

- 从独立 worktree 启动 Linux 开发版，使用独立数据目录、应用 profile 和测试 Bot；不要让两个实例同时轮询同一个 Bot。合并默认开启；在运行时环境设置 `ATELIER_TELEGRAM_TEXT_BATCH=0` 再启动可回到逐条派发，不移除数据库迁移或去重记录。
- 把一个问题快速分成三条普通文本发给 Bot，如「检查报错」「只看最近三次」「先别改代码」。也可让测试 Bot 暂停轮询，发完三条后再启用，用于验证同一批轮询。预期手机仅收到一条带合并数的排队反馈和一份终稿，回复指向第一条，桌面只有一个运行，执行轨迹中的「Telegram 连发合并」能展开核对三条来源 ID。相隔超过 300 ms（以运行时接收间隔为准）的文字不保证合并。
- 在普通文本之间发送引用、转发或本地指令核对边界。`/stop` 只停止当前关联的活动 Telegram Run，不清待办；`/new` 或切换成功使旧路由未派发的文字失效，不改投新会话。若运行时在落盘后、派发前退出，重开并连上同一测试 Bot 后批次进入暂停队列，在桌面确认后才能执行。
- v21 只追加字段及索引。SQLite 持有原始来源编号；入队后暂存正文清除，合成文本留在会话历史。未解决的投递保留，已解决的回执沿用 30 天清理窗口。旧路由的缓冲在本地记录取消原因并清除暂存正文，不向已撤权目的地另发通知。第二阶段真实 Telegram 网络和 Linux 安装件升级尚未验收；未切换日用桌面。
