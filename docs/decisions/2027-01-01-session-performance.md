# 长会话有界读取与增量回放

- 日期 2027-01-01
- 范围 ATELIER-133 / SP02 契约，供 ATELIER-134–137 接线
- 基线 [桌面执行日志](../../openspec/roadmaps/build-atelier-desktop/task-logs/2027-01-01.md#2027-01-01--atelier-129-长会话交互延迟本地验收通过)

## 问题与证据

42 轮、3,570 条工具记录的隔离基线完整响应约 15 MB。流式阶段会重复读完整响应。旧链路从 `frontend/src/app/events.ts` 按 `event.sessionId` 失效 `keys.snapshot`，经 `use-session-snapshot.ts` 到 `GET /api/sessions/:id`。该路由使用 `get-session-snapshot.ts`，由 `server/db/repositories/session-snapshot.ts` 读取会话所有运行、消息、工具与审批，以及附件、交付物、子代理和近 500 事件。部分旧分叉读取还会尝试恢复锚点。新读路径要能独立完成首屏、向上读历史、打开指定工具详情、断线追赶。

仓库已有 Zod 4、Drizzle、better-sqlite3 与 TanStack Query。可复用 `Store.readTransaction`、`Store.transaction` 的提交后事件通知和 `resolveConsumerRunScope` 的项目关系核验。当前 `RunEvent.id` 是全局事件行号，删除与其他会话可产生空洞，`RunEvent.seq` 按 run 计数，两者都无法验证会话投影的连续性。现有 `message.delta` 可能只有消息 ID，不能重放原正文。思考保存在 `Message.transcriptParts` 的单独片段，正文区间按 UTF-16 计数。旧消息可能没有顺序或思考片段。原始 `ToolCall` 含输出、命令与 Bash 执行数据，`Permission` 含命令和修改前后内容。

## 查阅与取舍

- [WHATWG Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html) 的 `Last-Event-ID` 只恢复连接上的派发位置。沿用工作台已有 `/api/events`，连接打开、重连、`cursor-reset` 和相关已提交事件仅唤醒拉取。
- [Matrix v1.14 Syncing](https://spec.matrix.org/v1.14/client-server-api/#syncing) 提供历史和增量分别推进的范例。[element-hq/synapse v1.132.0，`sync.py` 的 `_load_filtered_recents`](https://raw.githubusercontent.com/element-hq/synapse/v1.132.0/synapse/handlers/sync.py) 初读走历史顺序，增量走写入顺序，有缺口时显式标记，并给出反向分页位置。Atelier 会话只有一个权威写者，采用单一会话序列和独立历史索引。
- [Kubernetes API Concepts](https://kubernetes.io/docs/reference/using-api/api-concepts/) 用列表水位接续 watch，过期以 410 请求重建。[kubernetes/client-go v0.33.0，`reflector.go` 的 `ListAndWatchWithContext` 和 `list`](https://raw.githubusercontent.com/kubernetes/client-go/v0.33.0/tools/cache/reflector.go) 将接续游标与缓存替换关联，并对过期或超前版本重新读取。Atelier 采用有界 HTTP changelog 页，免去第二条连接和独立的生命周期。
- 原样重复旧快照会把流式请求成本绑定到历史总量。直接重放旧 SSE 则缺少正文、删除与连续性。消费端框架可沿用 TanStack Query，协议只定义小型投影、分页与读后回放。复用原生库处理事务、验证和请求，无需引入同步引擎。

以上对本仓库做了源码核对，外部实现仅做源码调研。预审检查了服务重启、请求取消与连接断开后的释放归属，沿用现有请求/事件连接，新增读取无常驻资源。没有授权的项目即使知道 entity ID、游标或 scope 也不能读取。旧快照只供未升级客户端或显式兼容切换使用。

## v1 HTTP 契约

共享入口为 `shared/sessions/performance/`。响应均含 `version: 1`。请求先认证，再核验会话、当前项目授权、删除成员及读目标归属，然后解析服务端游标绑定与版本。所有读取都走统一错误响应，JSON 用 `Cache-Control: no-store`。请求 `projectId` 缺省明确表示 workspace-free，相当于调用 `resolveConsumerRunScope(store, id, null)`，项目内必须显式传项目 ID。历史中没有现行项目绑定的数据不自动经新端点开放。被确认支持的旧历史入口沿用现有授权并由客户端单独选择。

| GET 路径（前缀 `/api/sessions/:sessionId/transcript`） | Query / 响应                                                                                                                                          | Schema                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 前缀本身                                               | `projectId?`、`runId?`、`view?`（`timeline` 或 `controls`）、`before? / after? / messageId?` → `{ scope, watermark, entries, nextBefore, nextAfter }` | `reads.ts` 的 `transcriptPageQuerySchema`、`transcriptPageSchema`             |
| `/changes`                                             | `projectId?`、`instanceId`、`generation`、`after` → `{ scope, after, through, changes, hasMore }`                                                     | `change-feed.ts` 的 `transcriptChangesQuerySchema`、`transcriptChangesSchema` |
| `/tool-calls/:toolCallId`                              | `projectId?` → `{ scope, toolCallId, revision, sections }`                                                                                            | `reads.ts` 的 `transcriptToolDetailQuerySchema`、`transcriptToolDetailSchema` |
| `/content/:contentId`                                  | `projectId?`、`instanceId`、`generation`、`revision`、`offset?` → `{ scope, contentId, revision, offset, utf16Length, text, nextOffset }`             | `reads.ts` 的 `transcriptContentQuerySchema`、`transcriptContentPageSchema`   |

查询字符串读取时用 `undefined` 表示缺省字段。数值只接受十进制安全整数，领域 ID 沿用最长 1024 个 UTF-16 单元的非空字符串，运行时和代次使用短格式不透明令牌。所有响应的 `scope = { sessionId, projectId, instanceId, generation }`。运行时进程启动新发 `instanceId`，同一进程中清理或重建单会话投影更换 `generation`。代次令牌绑定已验证的项目和会话。只有在所有已授权项目看到相同投影时，写入层才可共享同一个会话日志。如果不同项目可见内容不同，按授权范围生成完整连续的日志，读取时不能过滤另一个范围的序列。一次连接可服务多个会话。缓存以运行时连接 + scope + 当前界面选择隔离，每次选择或重建递增请求 epoch，A/B/A 也产生新的 epoch。切换立即中止旧请求。任何成功或错误结果先核对请求 epoch，成功时再核对 scope 和代次。迟到的 A/g1 成功页或 410 都不能使当前 A/g2 失效；只有当前 epoch 的 410 触发重建。

`bounds.ts` 给出页预算。首屏与历史页各最多 96 条、256 KiB，变更页最多 64 条、128 KiB，工具详情索引最多 8 节、16 KiB，内容页 64 KiB。单个投影实体最多 16 KiB，单条变更包含类型、序号和负载后最多 20 KiB，留出完整实体 upsert 的封装空间。字符串过大时给可分页的引用；历史页、变更页都能容纳单条进展。预算是完整 `JSON.stringify` 后的 UTF-8 字节数，包括标点、转义、扩展字段与游标。响应 Schema 用相同字节预算验收；生产者在装页时增量计量，超限时只推进到最后实际写入的项。每个正文引用给预览、精确 `utf16Length`、内容 ID 与修订。单正文可读取多个内容页。内容页按 UTF-16 区间承接前页，避免拆开 surrogate pair。服务端按源内容校验起点和边界，客户端用 `isTranscriptContentContinuation` 校验相邻页的 scope、修订、长度、偏移和编码边界。工具详情返回按显式字段投影的内容引用，不能把终端日志、凭据及内部数据作为通用 JSON 透传。既有 Bash 受权限的文件/日志入口可继续使用。

首屏和历史使用相同的条目模型与索引。全会话读从尾部向前，按可比较且稳定的 `position` 返回升序条目，单轮查 `runId` 只是索引约束。条目可独立分页，包括同一轮的消息、思考和工具行。工具摘要只含名称、按白名单生成的可选安全标签、状态、时间、绑定与是否有详情，以及类型化退出码、后台 Bash、生成 UI、Read 图片或计划任务的展示元数据，不携带原始命令、输入、输出、审批正文。工具摘要 Schema 只允许已声明的字段，其他响应继续透传非敏感扩展。正文直接传小文本，大文本通过引用。历史 `before`、`after` 是互斥的独占位置，不透明游标绑定 scope（包括代次）、`runId` 和 `view`。缺省 `runId` 按 `null` 绑定，缺省 `view` 与显式 `timeline` 等价。SP03 先校验不透明游标的来源，再用 `readTranscriptHistoryPosition` 对照已核验的 scope 和请求过滤条件。已经删除的边界位置仍可用，跨视图、跨轮次或跨范围的游标返回 410。指定 `messageId` 定位一条获授权消息，包括继承消息，命中时返回包含目标的有界窗口，继续向任意方向分别使用返回的游标。缺失或未授权统一走 404，不静默定位到其他轮次。方向游标和消息定位不能同时提交。不移动已分配的 `position`。条目 ID 在代次内唯一稳定，可使用命名空间加源记录 ID。源记录 ID 单独暴露，供工具详情、引用与既有动作 API 使用。可变渲染顺序如补到的旧工具/思考位置，依据独立的 `transcriptOrder` 与消息片段 `start/end`；历史 keyset 不用这个可变值。处于同一轮的页首条目可能先于 run 行到达，消费端按 `runId` 拼接，等到轮次行再补充元数据。

SP04 详情索引的内容按原有工具读取和审批权限从权威记录显式选取。审批摘要携带原版本 `decisionVersion` 和原动作 `permissionKind`。打开证据时以项目、会话、工具 ID 和审批 ID 请求工具详情，由服务端核对四者关系和当前会话授权，并以受限内容引用返回证据。新客户端通过同一会话前缀下的 `POST /tool-calls/:toolCallId/permissions/:permissionId/decision?projectId=…` 提交 `transcriptPermissionDecisionSchema` 校验的原版本和决定。路由在统一审批服务执行前重新核验当前项目、会话、工具、审批关联及版本，复用 `PermissionService.decide` 的裁决契约，成功返回 204 并等提交后事件同步。审批证据和裁决不能从全局权限 ID 入口直接读取或写入。失败和取消用工具状态或可确认的退出码，审批前后及 diff 仅作为已授权的详情节，后台 Bash 保留 phase、控制资格和受管日志状态。生成 UI 与计划任务通过原有专用解析器验证取回的工具输出，必要时按内容引用继续读，渲染时继续应用现有安全规则。Read 图片使用经过会话与项目重新核验的工具详情附属二进制入口 `/tool-calls/:toolCallId/media`（`projectId`、`instanceId`、`generation`、`revision`、`view=image|bash-log`），复用 `server/http/files/tool-output-routes.ts` 的内容识别与二进制响应能力。只有在复核当前项目与会话授权后才能复用图片和受管 Bash 日志读取。附件仅投影可见 ID、名称、MIME 与尺寸，客户端通过已复核项目和会话授权的现有附件读取能力请求二进制。前端切换、中止或撤权后丢弃详情、图片结果与临时 URL。

活跃控制用同一个 GET 的 `view=controls` 按已授权会话读取活跃运行摘要、未裁决审批和正在评审的计划条目，仍遵守页预算和独立历史游标。尾部渲染用 `view=timeline`，不会因活跃控制跨页而隐藏审批。运行摘要给出 `planPhase`，`plan-review` 逐修订记录 `live` 或旧 `proposal`、原修订 ID、状态与内容可分页的标题。旧 `cancelled` 与现有计划修订路由一致映射为 `dismissed`。打开计划正文时复用 `/api/sessions/:sessionId/commands/plan/:runId/revisions/:revision` 的读取逻辑，启用前补同一项目 scope 核验并通过有限的内容引用或现有计划字数上限返回正文。发起/修改/裁决仍走既有计划命令与原版本校验，补齐同一范围核验。任务投影的 `owner` 与稳定 ID 对齐，`blockedBy` 拆分为可分页的 `task-dependency` 条目，替换或删除计划时一并补齐必要的变更与墓碑。启用能力前用活跃计划、旧计划、任务 DAG 和权限复核跑一次完整主流程。

## 生产、重放与恢复

- SP03 在 SQLite 中直接按会话、轮次和不可变条目位置取限额，先投影后编码；旧数据也走同一条分页路径。将现有 `runs`、`messages`、`tools`、`permissions`、`artifacts`、可见附件、子代理记录和 `Run.transcript.notices` 显式映射到小投影。任务状态取已有 `Run.plan` / `plan.updated` 权威写入，每项用稳定任务 ID 单独分页，缺失 ID 的旧计划使用稳定的派生 ID，无法匹配的替换使用 remove/upsert。继承消息映射为 `runId: null` 的会话内只读条目。旧的 `transcriptOrder` 缺省时按稳定的原始插入顺序确定位置。分页所需的位置/修订若落入新索引，应以现有 SQLite 数据作为权威，按有界批次回填，显式记录就绪与回退；不得在请求中通过 `sessionSnapshots.read` 全量解码。SP03 用生产执行计划证明索引与字节预算。
- SP05 把投影变更的序号、负载和数据变更放进同一 SQLite 提交，单会话递增一个序号。优先复用 `Store.transaction`、文档仓储与 `run-transcript-ledger.ts` 的写入口。盘点非 Store 写入及删除参与者。旧 `Store.event` 提交后唤醒，不从旧事件臆造变更。写入只有清理或维护导致无法声称完整连续时轮换代次；恢复后按权威数据重建。会话整体删除走当前删除接受通知与后续 404。未删除会话内的消息、思考、工具或任务删除写入 remove，使用修订墓碑，保证迟到历史页不会复活条目。
- 首屏把每行修订和 `watermark` 在同一读事务提交给浏览器。订阅可在首读前或首读期间就绪，首读完成后总从其水位至少补拉一次。若已有提醒、请求在途时又收到提醒、连接重新打开或收到 `cursor-reset`，置 dirty 标记，由同一会话串行追赶。提醒没有序号权威。影响读取授权的关系写入须在提交后通过同一 SSE 派发通用权限变更提醒，不带被撤销实体的正文，客户端收到时重新验证当前 scope。发生断线后重连，使用已应用的 `through`，全局 SSE 游标只服务本身。
- `after` 独占，`through` 包含，`hasMore` 为真即继续拉取。过期、跨代次、跨范围或超前的游标返回 410；服务端在已授权的范围内用保留窗验证，客户端不从全局事件猜测缺口。每个成功页严格覆盖 `after + 1 … through`，无变更成功响应的水位不推进。举例，首屏 `watermark: 40`，增量收到 41、42 后才把已应用水位置 42。重复页 41、42 丢弃，收到 44 时从 42 补拉；确认服务端无法回放 43 时重建。`recovery.ts` 对过往或越界页分类，单次恢复周期只允许一次自动重建；重建后的首次补拉如果再次过期，停止自动重试。收到同范围、同代次的有效增量页或无变更确认后结束恢复周期。对晚回的历史页按条目 `revision`（或删除墓碑）合并，历史的水位不推进已应用的增量游标。
- `upsert` 是完整小投影，`remove` 是稳定条目键与新修订。正文和思考分别使用 `text.append` / `text.replace`。append 含基线修订及 UTF-16 起点，只在同一目标的已缓存内联正文及同修订、同起点上拼接；思考追加只更新相应思考片段。替换用于请求重写、流中正文纠正、思考回填或转内容引用。变更封装的 20 KiB 上限不能代替完整实体的 16 KiB 上限。SP05 在提交前用 `applyTranscriptTextChange` 校验完整候选实体，超限时改为引用型 replace 并再次校验，历史和增量使用同一投影。消费端对已加载目标复用此校验，按序应用有效结果，直接丢弃旧修订，基线错误或候选无效时保留原条目并进入限次有界重建。已确认不在加载窗口的旧条目可以只记修订/墓碑，不能无条件跳过当前尾部的新条目。
- 兼容上下文由 bootstrap 顶层可选 `sessionTranscriptVersion: 1` 协商，未声明支持的实例沿用旧流程。新版前端只对进入新读路径的项目/会话停止旧快照流式刷新，其他旧消费者继续处理已有事件。旧前端无需理解新契约。权限、删除、数据校验和游标错误均不能触发旧快照回退。若无法完整接线，停用 capability，维持既有授权和旧入口；新增投影与日志是派生数据，回滚时先停写停读，按仓库迁移与备份流程处理兼容，业务历史保持权威。

## 错误、责任与验证

共享 `errors.ts` 的错误代码和穷尽双语表用于前端类型化词条。沿用现有 `INVALID_INPUT`（400）与未经认证的现有响应。会话拒权或删除对外使用相同 404。只在已获授权的会话范围内返回目标不可用，同范围的不存在与跨会话/项目请求统一处理。所有错误与重试提示须有中英文，下面是本协议语义。

| 状态与代码                                  | 本地化建议 中文 / English                                                               | 客户端动作                                                   |
| ------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| 404 `SESSION_TRANSCRIPT_UNAVAILABLE`        | 会话内容当前不可用。 / Session content is unavailable.                                  | 清空当前 scope 的分页、内容与增量缓存，停止本次追赶          |
| 404 `SESSION_TRANSCRIPT_TARGET_UNAVAILABLE` | 这条会话记录当前不可用。 / This session entry is unavailable.                           | 关闭目标导航或详情并丢弃其缓存，保留当前获授权会话的其他内容 |
| 410 `SESSION_TRANSCRIPT_CURSOR_EXPIRED`     | 会话读取位置已失效，正在重新加载。 / The session position expired. Reloading.           | 丢弃旧代次、窗口备份及墓碑，从有界首屏重建                   |
| 409 `SESSION_TRANSCRIPT_CONTENT_CHANGED`    | 内容已更新，请重新打开。 / Content changed. Reopen it to continue.                      | 丢弃已组装的内容，将摘要或详情索引重新读到最新修订           |
| 503 `SESSION_TRANSCRIPT_NOT_READY`          | 会话内容暂未就绪，请稍后重试。 / Session content is still preparing. Try again shortly. | 可退避或手动重试，保留来源于当前已授权 scope 的上次成功读取  |

| 任务                              | 独立入口与验收                                                                                                                                                                                       |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ATELIER-134 / SP03 历史分页       | `server/db/repositories/session-snapshot.ts` 附近的独立有界投影仓储、分页 HTTP GET、`reads.ts`。在真实 SQLite 验证 42 轮及单轮数千条、旧值、有界读取与位置稳定的执行计划。                           |
| ATELIER-135 / SP04 工具摘要与详情 | 基于 `tools`、`permissions` 及已有 output 权限校验，按 `projection.ts` 摘要和 `reads.ts` 工具/内容 GET 分离。验证首屏缺原始输出、点击才读、超大详情翻页、交叉项目拒绝及更新后弃用旧修订。            |
| ATELIER-136 / SP05 增量与续传     | `Store.transaction`、会话投影日志、`change-feed.ts` 与现有 `/api/events`。注入多轮/项目交错、重复乱序、断线、保留窗过期、撤权、删除与首读竞态。                                                      |
| ATELIER-137 / SP06 前端缓存与接线 | `frontend/src/use-query/sessions/` 按操作接码，`frontend/src/app/events.ts` 唤醒、缓存取消与本地化，真实工作台验收向上翻历史、单轮跨页、工具打开、A/B/A 切换和旧端混用。将响应测试补进前端响应套件。 |

串行接点先由 SP03 固化仓储、项目鉴权、scope、HTTP 路由与位置，SP04 接上同一授权和实体修订的详情，SP05 实现共同的投影提交和读事务水位。SP06 可先用契约夹具实现，等服务端齐备后再打开 bootstrap 能力。SP02 的 `tests/session-performance-contract.test.ts` 验证 wire 形状、分页进展、UTF-8、旧值兼容、两类文本更新、乱序和删除，不能代替上述集成证据。

## W3 前端接入与兼容

SP06–08 复用 TanStack Query 的 [取消信号](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation)、[缓存生命周期](https://tanstack.com/query/latest/docs/framework/react/guides/caching) 以及仓库已有单一工作区 SSE。核对现有 session snapshot、队列、运行回放与审批消费者后，保留旧端读取接口。只在 bootstrap 明确声明 v1 时为工作区对话接入窗口。事件唤醒按已应用水位读取变化，禁止用权限错误触发旧请求。以项目、会话、实例和代次约束元数据，拒绝迟到回包。恢复未声明新协议的 bootstrap 后重走旧消费路径。

分页投影没有工作树、草稿队列、运行配置和分支锚点。另从同一授权边界按当前窗口的 ID 点查这些字段，保留现有操作语义，避免为补一个字段读取整份历史。提问目录按索引反向读取有限预览，正文由定位窗口读取。全文和回执按独立引用读取。验证实际窗口、跨页查询、冷暖切换、撤权与增量恢复。窗口变化只影响缓存，不修改运行任务、授权或持久化历史。

生产构建中，统一接入后 workspace 超过原 420 KiB 预算。按 frontend/vite.config.ts 已有 Rolldown 分组机制显式分离窗口协议和适配，限制为 56 KiB，避免递归收集 Zod 等依赖，保持原主包上限。实测独立块 24.19 kB。若回退，在关闭能力并切回旧读取入口后同步撤销该分组，保留迁移数据。见[前端验证](../evidence/session-performance/frontend/README.md)。
