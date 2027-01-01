# 会话投影日志与原子提交

[长会话性能协议](2027-01-01-session-performance.md)要求历史条目与首屏水位在同一 SQLite 快照中可读，并允许在断线后重放逐会话连续序号。旧 SSE 全局游标和事件正文只用于提醒请求刷新。删除通过同一日志写入墓碑，已整体删除的会话通过现有删除流程返回不可用。

## 选型

SQLite 的 AFTER trigger 可以覆盖文档仓储更新、子代理级联删除和清理路径。在短事务内保留受影响的源记录标识，在提交前使用同一套 TypeScript 投影，避免在 SQL 中复制应用投影与内容引用逻辑。待投影键引用一个始终为空的守卫表，约束延迟到提交检查。正式写入通过 Store 的外层事务清空待处理键。允许写入的应用路径遗漏同步时，SQLite 拒绝提交并回滚。历史数据由 v42 迁移在同一事务分批读取，基线修订从零开始，无需为旧数据生成回放记录。SSE 沿用现有事务提交后的发布逻辑。

CouchDB 的变更流展示了可独立接续的变更位点，同一事务内多次改动只需发布最终投影。PostgreSQL 的逻辑解码使用持久化变更位点，并要求消费者考虑重复交付与保留资源。Atelier 沿用 SQLite 单写者和 Drizzle，无需新增服务或轮询原始 WAL。已读 SQLite 事务与触发器文档、CouchDB 3.5 API 文档和 PostgreSQL 逻辑解码文档。实现复用已有 Drizzle 与 SQLite 驱动。

- [SQLite 触发器](https://www.sqlite.org/lang_createtrigger.html) · [SQLite 事务](https://www.sqlite.org/lang_transaction.html) · [SQLite 延迟外键](https://www.sqlite.org/foreignkeys.html#fk_deferred)
- [CouchDB 3.5 变更流](https://docs.couchdb.org/en/stable/api/database/changes.html) · [PostgreSQL 逻辑解码](https://www.postgresql.org/docs/current/logicaldecoding-explanation.html)

每个会话保留最近 512 条有界变更。事务完成前一并更新最早可接续水位，过期、超前与不匹配代次返回协议定义的恢复错误。条目位置单调分配，现有条目更新保留位置。历史索引、日志和水位由 SQLite 持有，回滚后不会产生已提交的序号或发送提醒。授权校验沿用会话转录模块的同一入口。遇到旧版保留但无法可靠投影的源记录时，仅将对应会话标为转录不可用，轮换代次并清理其投影与回放记录，保留原始文档供旧路径读取。SQLite 错误仍使提交回滚。迁移回填继续安装其余会话。

## 验证与回退

用真实 SQLite 验证空库、v40 升级、内容替换和删除、子代理级联、回滚、保留窗口、多会话隔离、重开和页进展。启动升级沿用既有预升级备份。需要回退程序版本时，从升级前的一致性副本启动旧程序，并保留新版数据库供数据核对。变更层没有独立后台线程、锁或运行时依赖。

### 桌面升级与启动超时

v40 单轮 50,000 条工具记录的首次回填曾用 70 秒，超过现有 12 秒就绪时限。复用 Drizzle 预备语句后本机降到约 1.2 秒。多个超大会话及慢盘仍可能叠加。保留迁移事务和启动前备份，避免数据库未就绪时接受读写。参考 [Electron 进程模型](https://www.electronjs.org/docs/latest/tutorial/process-model)、[Node 子进程通道](https://nodejs.org/api/process.html#processsendmessage-sendhandle-options-callback) 和 [Timeout.refresh](https://nodejs.org/api/timers.html#timeoutrefresh)，复用 RuntimeSupervisor 现有私有子进程通道。仅当 v42 正在处理新记录时，最多每两秒上报一次累计条数。宿主严格校验当前 generation 与递增条数，延续原有 12 秒无进展上限。无路径、正文或凭据，不向 renderer 暴露。正常启动、失联、退出和失败路径不变。

用隔离的 v40 数据根验证真实 Electron 启动、备份与升级。回退时主进程与运行时成套回退，在程序退出后恢复升级前备份，先保留升级后数据副本。
