# Claude Agent SDK 长任务产品对照

调研时间为 2026-11-30。选取公开确认使用 Claude Agent SDK 的桌面工作台、编辑器插件、CI 自动化和商业 Agent 工作流。GitHub 链接固定到实际读取的源码版本。公开案例的部署指标与本文讨论的单轮模型等待是不同口径。

## 现场基线

Atelier 的日用更新任务耗时 616.736 秒，51 条模型响应各只发出一个工具调用，最后一条返回答复。前 22 次工具的执行区间合计 1.165 秒，调用间隔中位数 13.21 秒。随后在开放式模拟更新题上，旧、新版都能自主合批调查。新版早 10.177 秒开始编辑，但首次 Edit 所在请求之后发出 14 次模型请求，旧版发出 9 次。两版均通过 6 项独立验收。一次配对不足以判断新增提示的稳定影响。 [原始运行和配对评测](decisions/2026-11-29-native-tool-round-trips.md)

## 产品怎么处理

### Claude Code GitHub Action

- `anthropics/claude-code-action@4411a9e` 在指定事件模式里由宿主先取 Issue 或 PR 的正文、评论和相关元数据。`createPrompt` 生成提示文件，`createPromptConfig` 把准备好的上下文和用户请求以同一条 SDK 消息的两个块交给 `query()`。已知来源的机械取数在模型启动前完成，模型用这一轮判断任务。这是省掉逐项询问的机会，源码未提供该措施的独立提速数字。 [事件入口](https://github.com/anthropics/claude-code-action/blob/4411a9e9b0283becf4b924f7bce360fd7756c78c/src/modes/tag/index.ts#L63-L89) · [数据读取](https://github.com/anthropics/claude-code-action/blob/4411a9e9b0283becf4b924f7bce360fd7756c78c/src/github/data/fetcher.ts#L406-L478) · [SDK 消息组装](https://github.com/anthropics/claude-code-action/blob/4411a9e9b0283becf4b924f7bce360fd7756c78c/base-action/src/run-claude-sdk.ts#L40-L89)
- CI 可选 `maxTurns` 并记录执行结果，作用是限定预算。所查版本为避免 CI 在 `result` 后仍保持打开而中断消费。公开问题记录表明后台子任务可以在首个 `result` 后才完成。桌面主答复与后台终态应按各自生命周期核对。 [预算及工具参数](https://github.com/anthropics/claude-code-action/blob/4411a9e9b0283becf4b924f7bce360fd7756c78c/base-action/src/parse-sdk-options.ts#L333-L348) · [结束逻辑](https://github.com/anthropics/claude-code-action/blob/4411a9e9b0283becf4b924f7bce360fd7756c78c/base-action/src/run-claude-sdk.ts#L238-L256) · [后台任务回执问题](https://github.com/anthropics/claude-code-action/issues/1499)

### Craft Agents

- `craft-ai-agents/craft-agents-oss@4ab1ab6` 的 Claude 后端使用 Agent SDK，另有独立的 Pi 后端。`TaskRunner` 给长任务建立依赖图，只派发依赖已经满足的节点，默认并行上限是 4。每个节点各有会话和结果，持久日志恢复时复用已完成且输出仍存在的节点。缩短的是独立工作的等待路径，且能避免恢复后重做，所有子会话的模型请求仍要计入总量。 [SDK 后端](https://github.com/craft-ai-agents/craft-agents-oss/blob/4ab1ab644175946a6c763878b545b7a274762d8d/README.md#L16-L28) · [调度和并发](https://github.com/craft-ai-agents/craft-agents-oss/blob/4ab1ab644175946a6c763878b545b7a274762d8d/packages/server-core/src/tasks/TaskRunner.ts#L364-L386) · [默认上限](https://github.com/craft-ai-agents/craft-agents-oss/blob/4ab1ab644175946a6c763878b545b7a274762d8d/packages/server-core/src/tasks/TaskRunner.ts#L147-L152) · [重启恢复](https://github.com/craft-ai-agents/craft-agents-oss/blob/4ab1ab644175946a6c763878b545b7a274762d8d/packages/server-core/src/tasks/TaskRunner.ts#L278-L325)
- Claude 会话可以跨用户回合复用一个流式 `query()`，单轮 `result` 关闭该轮的输出通道，持久连接继续接收后台事件。会话固定系统提示以稳定缓存前缀。大 MCP 回执可将完整结果落盘并给模型有界预览，必要时再回看完整内容。该策略降低输入负担，裁剪过度也可能引发额外读取。 [持久查询](https://github.com/craft-ai-agents/craft-agents-oss/blob/4ab1ab644175946a6c763878b545b7a274762d8d/packages/shared/src/agent/claude-agent.ts#L503-L517) · [回合收尾](https://github.com/craft-ai-agents/craft-agents-oss/blob/4ab1ab644175946a6c763878b545b7a274762d8d/packages/shared/src/agent/claude-agent.ts#L2608-L2620) · [提示快照](https://github.com/craft-ai-agents/craft-agents-oss/blob/4ab1ab644175946a6c763878b545b7a274762d8d/packages/shared/src/agent/claude-agent.ts#L1403-L1428) · [大工具回执](https://github.com/craft-ai-agents/craft-agents-oss/blob/4ab1ab644175946a6c763878b545b7a274762d8d/packages/shared/src/agent/claude-agent.ts#L3025-L3067)

### Claudian

- `YishenTu/claudian@81b077c` 的 Obsidian 插件锁定 Agent SDK `0.3.322`。持久策略在 `restartKey` 相同时复用 SDK 查询，配置变化时重建。另存 provider 会话 ID、分叉点和回放标志，优先使用原生恢复，在无法恢复或明确需要补历史时回放应用历史。该做法减少重复初始化和历史重送，公开源码没有证明单轮工具响应数量下降。 [SDK 依赖](https://github.com/YishenTu/claudian/blob/81b077c28fc8dabf993014d61beef05dbfc1abde/package.json#L60-L66) · [持久执行策略](https://github.com/YishenTu/claudian/blob/81b077c28fc8dabf993014d61beef05dbfc1abde/src/providers/claude/execution/ClaudeExecutionStrategies.ts#L231-L277) · [恢复状态](https://github.com/YishenTu/claudian/blob/81b077c28fc8dabf993014d61beef05dbfc1abde/src/providers/claude/execution/ClaudeResumeState.ts#L24-L78)

### Cresta Conductor

- Cresta 公开说明其商业 Agent 构建器以 Claude Agent SDK 做开放式调查和开发，在写代码前产生可审查的蓝图，构建后由模拟用例验收并迭代。它用相同的构建、修改、写测试和根因分析任务回归，分别评估交付物、执行路线、质量和资源。产品公布的初始部署耗时改善包含整个工作流，无法推导出 SDK 往返减少了多少。 [Cresta 产品发布](https://cresta.com/press/cresta-launches-conductor-the-agent-for-ai-agent-development) · [SDK 接入与评测](https://claude.com/resources/articles/how-cresta-turned-cx-expertise-into-an-agent-builder-on-the-claude-agent-sdk#how-cresta-evaluates-conductor)

## Anthropic 提供的可复用机制

- 多上下文原型用初始化者建立运行入口、功能清单和 Git 基线，后续会话读取进展、完成一个可验收增量并留下测试回执。另一个实验用 planner、builder、独立 evaluator 提高复杂交付质量，也记录了质量和耗时的取舍。其游戏构建样本里完整编排跑了 6 小时，对照单 Agent 20 分钟但产物不可玩。换模型后作者移除了细粒度 sprint 分解。这些数据支持按任务期限和质量要求选择编排代价。 [多上下文接力](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) · [生成与验收实验](https://www.anthropic.com/research/harness-design-long-running-apps)
- Agent SDK 官方 `Workflow` 示例让脚本处理阶段顺序、并发、筛选和汇总，子代理做需要推理的部分。它需要模型发起工作流，启动、子代理及收尾仍会消耗推理。主回复之后还要接收工作流终态。Messages API 的 programmatic tool calling 是另一套依赖 Claude 服务端代码执行的功能，官方支持表没有 GPT 响应适配器。 [SDK 动态工作流](https://platform.claude.com/cookbook/claude-agent-sdk-08-dynamic-workflows) · [Messages API 适用范围](https://platform.claude.com/docs/en/agents-and-tools/tool-use/programmatic-tool-calling#availability)

## 放回 Atelier 的问题

1. **减少模型往返**。GitHub Action 最贴近原任务的做法是由宿主先汇总已经能确定的事实。对本机更新而言，安装目标、当前指针、候选回执、构建工具版本及允许使用的源码清单都可由同一次只读预检给出，陌生文件与依赖仍交给模型调查。这个候选措施直接瞄准前期探索，提升整轮耗时仍须对照。测试应继续统计从第一次编辑到交付的请求数，覆盖当前试验出现的后半段额外往返。 [现有更新入口](../scripts/linux/update-local.mts) · [开放任务证据](decisions/2026-11-29-native-tool-round-trips.md#2026-11-30--开放式本机更新任务)
2. **减少重做和长会话负担**。Atelier 已有原生续接、恢复检查点和长输出按需回查。Craft 的持久查询和稳定提示可作后续对照。当前本机预设用 `snapshot: false`。锁定 SDK 的类型说明指出 `snapshot: true` 会固定会话提示到压缩或新会话，因此旧会话如何接收规则变化和 Shunt 路由实际缓存行为都需要实测。`startup()` 和 `prewarm()` 省的是启动成本，无法减少同轮编辑所需的模型请求。 [Atelier 恢复入口](../server/agent.ts#L280-L291) · [长回执策略](decisions/2026-11-22-native-harness.md#模型接收的工具回执) · [当前 SDK 选项](../server/native-harness.ts#L27-L39) · [SDK 预热](https://code.claude.com/docs/en/agent-sdk/typescript#startup)
3. **区分并行、反馈和完成**。依赖图适合可独立交付的长分支。原生后台调用适合让用户继续交互，最终成果仍等分支真实终态。对同一份配置和打包结果的依赖链，新增多个 Agent 可能增加等待和模型用量。现有后台任务和权限边界应作为评测的固定条件。 [Atelier 会话并行与插话](claude-code-comparison.md#会话并行与插话)

本轮为公开源码和官方材料调研。引用的结构说明能解释机制与代价，第三方产品未在本机复测，也没有跨产品复用耗时数字。Atelier 的改动与发布不在本轮范围内。

## 对通用长任务提示的核对

本机更新预检只用于解释已知事实由宿主汇总的例子。通用任务依赖的是交付目标、证据依赖和完成条件。本机信任新增提示负责合并独立的只读检查、复用仍有效的结果和等待依赖回执。受控执行有自己的提示，委派分支中要求按需搜索和复用证据，默认提示还要求以实际工具回执确认写入。清单模式已按用户要求及依赖选择，澄清只用于会改变交付的关键问题。调研结论的来源充分性、数据的口径和复算、文件的可用性、网页操作的确认结果，都需要由任务给出可观察证据。 [本机提示](../server/native-harness.ts#L21-L39) · [受控提示](../server/modules/runs/run-environment.ts#L268-L295) · [按需清单](../server/modules/runs/task-plan-guidance.ts#L48-L62) · [澄清与完成检查](../server/modules/runs/acceptance-stop.ts#L18-L36)

用于对照的通用提示可聚焦决策和验收。先从用户要求识别交付物和完成证据，只查会改变结论或下一步行动的未知项。已知且独立的核对可以同轮发起，依赖结果或共享状态的操作按依赖顺序执行。需求变动时根据当前状态更新剩余步骤，完成时以任务实际产物或回执交付，并标明未验证的条件。现有按需清单、澄清、审批和续接仍由各自的运行路径负责。

现有写作、资料研究、清单、HTML、数据和取消等用例提供了可复用的夹具与评分思路。要回答当前默认提示对多种长任务的影响，应只换提示，固定实际 SDK、模型、推理档位、权限和起始状态。覆盖多来源调研、资料合成并交付文件、对账与汇总、共享网页状态上的顺序操作、执行中改需求或恢复。按任务置换来源冲突、输入量、页面结果和中断时点，从未用于调提示的变体复测。先判结论、文件和权限回执，再比可避免调用、等待、总请求和整轮耗时。当前只读六文件和开放更新正式对照都发生在本机信任，这些结果无法覆盖上述任务族。 [既有评测能力](harness-eval.md#tasks-and-outcome-checks) · [清单与交付评测](task-plan-eval.md) · [Agent 评测方法](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)

2026-11-30 按 Claude Code 的独立验收原则补跑了真实模型对照。报告记录同一 Atelier 运行链路的五类单项任务、组合任务和直接 Claude Code CLI 参考，分别保留原始评分、产物复核、模型往返和逐对耗时。 [通用长任务提示词对照](evidence/agent-eval/2026-11-30-long-task-prompt-comparison.md)
