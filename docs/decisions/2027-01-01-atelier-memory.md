# Atelier Memory 的边界、阶段与验收

基线为 [#283](https://github.com/CoderLambert/atelier-handoff/pull/283) 的 2.2.1。沿用[项目偏好](2026-12-31-project-preference-memory.md)、[规则顾问](2026-12-31-memory-rule-advisor.md)和[召回策略](2027-01-01-memory-recall-policy.md)。下表是交付计划，实际进度按[执行日志](../../openspec/roadmaps/build-atelier-desktop/task-log.md)与 Plane 的提交证据核对。

| 阶段 | 用户操作与通过条件 | 必测反例 |
| --- | --- | --- |
| 0 · ATELIER-84 | 置顶与四种提供方式独立，版本、重启、编辑、替换与工具回归通过，已合入 1320c5c1 | 无关中文、旧数据、坏文件、并发覆盖 |
| 1 · ATELIER-86 | 本轮停用、无自动记忆的新会话，查看入选与省略原因及来源版本，返回工作台纠正 | 超预算整条省略，条件规则、旧包、伪造插件、取消、排队与分叉 |
| 2 · 2.3 | 宿主个人偏好经预览明确提升后跨项目和模型复用，可逐项目关闭 | 旧文件不动、无双写、项目路径与客户信息不提升、插件不可枚举、冲突以本轮和有效项目规则优先 |
| 3 · 规则顾问 | 按真实授权和生效范围对照说明、条件规则、技能、智能体、顾问、两类记忆，结构化证据可编辑、采用、转笔记或放弃 | 区分独立、重复、互补、范围重叠、冲突和未知；过期证据拒绝写回 |
| 4 · 2.4 | 自选语义学习，原创纠正按偏好键归并，明确意图或至少两独立会话才建议，确认后纠正、忽略、遗忘 | 候选 7 天、忽略 30 天、主动提醒每项目每天至多一次；重试、分叉、引用和工具不作证；网关失效不阻塞回答 |
| 5 · 2.5 | 以任务、环境版本、失败与修复验证证据提炼可复用经验 | 猜测、取消、临时规避、敏感日志及已失效环境不得确认为成功 |
| 6 · 2.6 | 重复流程先搜 Skill，预览修订或新建差异、编辑、确认、拒绝及撤销 | 保护手工、团队、内置和外部来源；变更前复核版本与权限 |
| 7 · 2.7 | 合并、去重、矛盾、失效来源与过期提示，追踪技能使用、保护、可恢复归档 | 无永久自动删除，旧候选不复活，语义维护另行授权 |
| 8 · 3.0 | 项目内按需检索，返回会话、时间、原消息和上下文，区分讨论、决定与现行规则 | 不默认扫描全历史或跨项目；删除失效，压缩、恢复和分叉去重 |
| 总验收 | 双语、双主题、真实浏览器和适用的 Electron，隔离库迁移、失败回滚及性能，证据分层 | 区分替身、SDK、请求确认、首答、安装和长期反馈 |

## 选型依据

只读比对 [NousResearch/hermes-agent 355036fd](https://github.com/NousResearch/hermes-agent/tree/355036fdea317c716661a395dab01ac814693005)（MIT），未运行或复制 Python 代码。

- tools/memory_tool_store.py 的 load_from_disk、prompt_safe_entry 将 USER.md 与 MEMORY.md 分开并复核外部写入。tools/memory_tool.py 的 _pin_matched_entries、_gate_or_stage 将待批变更绑定原文，审批不可用时拒绝写。沿用 Atelier 项目文件单写者，个人数据由运行时 SQLite/Drizzle 单写。两种数据都不能提供授权。
- run_agent.py 的 _spawn_background_review 和 agent/background_review.py 的 cancel_background_review_for_live_turn、_review_tool_whitelist 说明后台任务须可抢占且有独立能力边界。Atelier 不把历史摘要伪装成用户消息，不启动具有写权限的后台模型。后续经许可复用网关，以预算、超时、幂等和取消约束有限证据，不默认产生费用。
- tools/skill_manager_tool.py 的 _guarded_write、apply_skill_pending 和 tools/skill_manager_guards.py 的 changed_since_staged 对待批文件锁定、复核与失败恢复。tools/skill_usage.py 的 is_curation_eligible 区分来源和管理权。agent/curator.py 的 should_run_now、apply_automatic_transitions 首次延后，保护置顶、锁定与定时任务引用的技能。后续复用宿主调度，默认只建议，保护作者与管理范围，不照搬自动修改内置技能的选项。
- tools/session_search_tool.py 的 _in_scope、_resolve_lineage、_search_rows 先限域再按压缩链归并，检索返回真实消息。优先评估现有 SQLite FTS5 和中文分词；先测词法召回，暂无引入向量库或额外服务的依据。
- 对照 [Claude Code](https://code.claude.com/docs/en/memory) 的规则与学习分层、[ADK](https://adk.dev/sessions/memory/) 的会话提炼、[LangGraph](https://docs.langchain.com/oss/python/concepts/memory) 的线程与长期命名空间、[LangMem](https://github.com/langchain-ai/langmem) 的后台及显式记忆管理。保留 SDK 会话独立目录、审批与权限，不引入上述运行时和新依赖。

## 阶段 1 的决策与预审

现状中 prepare-run-scope 会拼接智能体、顾问与技能内容；agent-hooks 还会按插件均分字符后二次 slice。按项目开关临时暂停会误伤其他会话。选用如下约定。

1. 新会话创建与消息请求可带可选的 memoryDisabled 字面量 true，缺省沿用原行为。创建时固定会话选择，分叉继承。停用随请求排队、重试和 Run 保留，宿主在调用项目记忆 Hook 之前跳过，包含旧插件。只影响自动提供和偏好观察，不清除既有历史、不禁用手动检索、不改 SDK 原生行为。保持无关工具与审批钩子不变。
2. 受信且启用的项目记忆插件可额外返回有界结构化条目。宿主按实际预算完整选择，只对实际组装的项目规则做保守逐行去重。其他插件文本不产生记忆证据。旧包只能说明整段组装或省略。项目记忆匹配用本轮任务文本，包含引用等不明来源时不扩大学习。原生安全策略不变。
3. Run 仅保留有限版本指纹、枚举原因和计数，按项目按需复查当前条目；失效、卸载、删除后不把旧正文保存在运行记录。界面只承诺实际组装，SDK 消费、上游收到及遵循需分别举证。工作台沿用现有写入版本校验。禁用无法撤回已发历史。
4. 不创建新常驻资源，沿用 Worker、超时、取消和 Run 存储。结构异常或断连时跳过记忆，正常聊天继续。覆盖并发、短预算、历史记录、停用和不可信返回。回退先停用插件并保留数据，旧主机不识别停用字段，不可依赖其执行限制。

## 评测口径

至少 50 个明确预期的中英及混合样本。分别统计适用样本命中（目标 ≥95%）、无关样本误提供（≤5%）、候选正确数/候选数（≥90%），列失败样本；本地增量组装 P95 ≤50 ms，冷启动另报。凭据、越权、停用后新增注入与未授权跨域传播各为零。真实模型首答遵循率 ≥90%、建议接受率 ≥60%、同一用户同类任务重复交代频率相对下降 ≥40% 需要单独授权和实测，缺分母时不报告达标。
