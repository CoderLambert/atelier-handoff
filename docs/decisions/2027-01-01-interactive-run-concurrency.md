# 普通主会话的并发准入

2027-01-01 · ATELIER-76 / ATELIER-78（SG02）· 基线 `origin/main@c273a508`。仅取代[定时任务决策](2026-11-27-scheduled-tasks.md)中普通交互也受全局三路限制的部分。

## 问题和边界

`tests/git-workbench.test.ts` 在两棵 linked 工作树和原目录各有一个活动运行时，第四次发送得到 409 SERVER_BUSY。普通用户可以同时在更多独立主会话中发送消息。共享同一目录沿用现有规则，仍有文件写入冲突风险。

- `create-run.ts` 校验输入、派发回执和实时授权。普通发送、同一消息出队、用户显式只读续接共用事务。是否为调度投递由本次经过校验的 `scheduleDispatch` 判断，不能按会话的创建来源判断。定时任务可投递到普通会话，人也可在自动化会话继续对话。
- `message-queue/scheduler.ts` 和显式复核重用持久化意图，恢复通道及调度身份。命令与规划、通道、定时派发、未提升侧聊和工单会话保留数量检查。已提升侧聊按主会话处理。工单由 `ticket-runtime.ts` 按阶段派发，依据仓储中的会话关联识别。
- `schedules/scheduler.ts` 的到期检查仍统计全部活动运行，达到 2 暂缓，非手动触发按原重叠策略处理。手动试跑和排队调度仍在提交事务检查 3 的上限，脚本保持独立计数。保留 SERVER_BUSY 可重试错误及原有队列唤醒逻辑。

## 依据和取舍

查阅 [SQLite 事务隔离](https://www.sqlite.org/isolation.html)与仓内 Store 的同步写事务、`runs.listActive`、`commitAcceptedRunTransaction`。锁定依赖已有 SQLite、Drizzle、croner 与 Claude Agent SDK。本次只改应用层准入，沿用单一事务中的活动快照及冲突检查。

源码对照（未安装或运行）包括 [sindresorhus/p-queue v8.1.0](https://github.com/sindresorhus/p-queue/blob/v8.1.0/source/index.ts) 的 `#tryToStartAnother` 分开判断速率和并发、完成或抛错后在 finally 调用 `#next`，以及 [sindresorhus/p-limit v6.2.0](https://github.com/sindresorhus/p-limit/blob/v6.2.0/index.js) 的 `resumeNext` 和 `run` 在成功与失败后释放计数。两者都用进程内排队，无法独自恢复本仓的持久回执和目录占用。新增信号量会重复记录活动状态。调高上限仍会拒绝合法交互，删除数量判断会放开手动调度和侧聊。

## 决策与预审

在运行提交时由服务端标记普通交互，执行槽默认沿用限制，复核侧聊和工单身份。保持原有检查顺序，工作树租约、同会话和父子目录冲突优先，只有数量判断按来源区分。客户端不能传入豁免标记。无需更改 API、表结构、权限、SDK、上游限流或重试。无新增定时器或资源所有者，断连、停止、退出及崩溃后恢复仍由原有 Runner、租约和队列负责。大量并发会增加内存、模型调用和扫描活动运行的开销，繁忙时定时任务可能延后。

## 验证和回退

先复现旧 409，再保持前序运行活动验证第 4、7 路、独立停止、审批、幂等、同会话排队恢复、目录和锁。覆盖触发跳过、试跑失败、队列恢复及上游 429。用相同隔离负载记录接纳延迟、CPU 与 RSS。若出现自动化越权、重复派发或资源不可接受，可单独撤回本切片的执行槽、提交入口和相关测试，恢复旧数量门槛，不改数据库、不删除会话或工作树。

## SG02 验收记录

Linux x64，Core i7-12700K，Node v26.13.1。各版本单独启动一个临时数据根的本地 HTTP 服务，使用真实 SQLite 和保持 running 的替身 Runner。同一项目七个会话依次 POST 单条纯文本，每次使用新幂等键，保留先前活动运行到本批结束，再逐一停止。预热 2 批，采样 15 批。计时从请求发出至读完响应，不含建会话和停止。CPU 为服务与回环客户端所在 Node 进程每批用户态和内核态用时之和，RSS 在每批发送完时采样。

| 指标            |        c273a508 |            SG02 |
| --------------- | --------------: | --------------: |
| 返回 202 的请求 |          45/105 |         105/105 |
| 第 4 路 P95     | 10.21 ms（409） | 10.21 ms（202） |
| 第 7 路 P95     |  8.62 ms（409） | 10.41 ms（202） |
| 前三路 P95      |         9.66 ms |        10.54 ms |
| 每批 CPU 中位数 |        61.07 ms |        64.81 ms |
| 采样最高 RSS    |      372.87 MiB |      359.94 MiB |

旧版用例先确认第四路 409。改为期望 202 后，Git 场景与主会话、混合调度用例在旧实现均因 SERVER_BUSY 失败。修改准入后通过。复查入口为 `node --import tsx --test tests/interactive-run-concurrency.test.ts tests/git-workbench.test.ts tests/schedules.test.ts tests/message-queue.test.ts`。另用 `tests/conversation-transcript-sdk.test.ts` 和 `tests/side-chat-runtime.test.ts` 验证锁定 SDK 与本地模型替身的限流重试、审批、侧聊与恢复。七路测量只反映接纳路径，未测七个 SDK 进程、付费模型或桌面负载，不能据此推算真实模型资源预算。
