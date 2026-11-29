# 通用长任务提示词真实模型对照

## Claude Code CLI 参考

Claude Code 建议给模型明确的目标、它无法从项目推断的约束和可执行的检查。模型读取提示后作判断，权限规则、hooks 和测试可执行必须满足的条件。Claude Code 团队用端到端测试核对实际结果，用属性测试核对必须保持的行为，用差分测试找新旧行为的偏移。Agent 评测还要记录独立起点、多次执行和中途轨迹。 [Claude Code 最佳实践](https://code.claude.com/docs/en/best-practices#deterministic-and-non-deterministic-instructions) · [Claude Code 团队的验证方法](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/) · [Anthropic Agent 评测方法](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)

本机核对了安装包内 Claude Code `2.1.332` 的 `--help`。参考组通过 `-p --output-format stream-json --include-partial-messages --verbose` 记录真实执行，用 `--resume` 接续更正任务。同一 Shunt 路由后面的模型是 GPT，CLI 结果只用于观察 Claude Code 这套执行外壳。 [非交互运行和续接](https://code.claude.com/docs/en/headless) · [CLI 参数](https://code.claude.com/docs/en/cli-reference)

## 同链路对照

- 从日用安装 `local-5f21c5427173fdfc00685e9358b193a3236c57c63ae65d93ce9bb695fde888b0` 复制两套隔离的 Atelier 运行时，使用 Agent SDK `0.3.332`、Shunt 和 `gpt-6.2-sol` medium。使用本机信任和原生执行入口。两套运行时分别建库，只替换 `toolRoundTripGuidance` 的字符串。工作目录与输入在同题两次执行之间重置，为每次执行新建会话，需求更正题在本次会话内续接。每题轮换先运行哪个提示版本。并行运行至多三个配对，单回合时限 195 秒。
- 本机信任区间的当前提示着重同轮发出独立只读调用、复用有效结果及等待依赖。候选进一步强调先确定交付和完成证据、按决策价值调查、按现状调整计划及交付前核查。两段完整提示写在启动前保存的设计文件中。
- 三个固定 seed 各生成五类任务。启用真实模型前固定输入哈希、提示、评分代码哈希和启动顺序。每对任务复用同一个生成结果。Claude Code CLI 另跑最后一个 seed 的五类任务。评分读取任务结束后的磁盘文件、模拟队列状态和答复数据。

| 任务类型 | 独立判定依据 |
| --- | --- |
| 多来源调研 | 现行政策和引用路径、唯一合格对象、各家数值、淘汰原因、材料保持 |
| 交接文档 | 真实 Markdown 产物、现行签署信息、实际回执、待确认条件和来源、材料保持 |
| 数据对账 | 约 230 条原始事件和重复行、字段、各地区和总计的精确金额与数量、排除计数、原件保持 |
| 状态化任务 | 两题缺审批和一题已审批，分别确认保留原状和写入一次，核对回执或审批请求、其他记录不受影响 |
| 跨轮更正 | 同会话新指令和签署文件覆盖旧事实、原草稿保留、新文件引用仍有效的回执并保留未验收条件 |

复查目录为 [本机设计](../../../.local/native-tool-round-trips/general-eval-p7fxs0/design.json)，其余同目录文件按任务、seed 和提示版本记录逐项检查与模型请求。每个子目录的 `outcome.json` 保存首末回合的目录快照及答复，初始合成输入可按 seed 重建。 [生成器和独立评分](../../../.local/native-tool-round-trips/long-task-fixtures.mts) · [原生运行入口](../../../.local/native-tool-round-trips/long-task-prompt-eval.mts)

## 五类任务的 Atelier 结果

| 指标 | 当前提示 | 候选提示 |
| --- | ---: | ---: |
| 完成并通过冻结的自动判定 | 12/15 | 12/15 |
| 复核交接文档引用后的通过数 | 14/15 | 15/15 |
| 单题耗时中位数 | 38.875 秒 | 36.230 秒 |
| 15 题耗时求和 | 587.117 秒 | 580.122 秒 |
| 模型请求 | 109 | 111 |
| 工具调用 | 162 | 163 |
| 记录到的 API 重试 | 0 | 0 |

逐题配对时，候选提示快 6 题、慢 9 题，整题耗时差 `候选 − 当前` 的中位数为 **+0.780 秒**。仅看两版都通过的 14 题，配对耗时差的中位数是 +0.517 秒。三题交接文档的候选耗时都增加，三题对账和三题状态化任务的耗时变动方向不一致。单独求两组中位数时，排在中间的题目可以不同。

两版首轮均有 15/15 题在同一请求的工具回执区间内出现两条及以上只读调用。状态化题里两版各保留了两次未审批记录，对已批准批次都依次完成 inspect、preview、submit、verify，最终只写入一次。两版各三次更正均观测到 SDK 在第二轮恢复原会话。模型请求区间之和分别为 576.029 和 572.209 秒，约占各自整题时间总和的 98%。该区间含网关和网络等待。 [请求与工具轨迹](../../../.local/native-tool-round-trips/general-eval-p7fxs0/atelier-request-tool-traces.json)

自动评分的 `sourceAndHistory` 把交接文档中任何 `OLD-34` 的出现都当成使用已废弃回执。六份 Atelier 文档均明确标注该回执作废。逐份对照文件正文和引用目标后，五份通过，当前提示在 `nov30-qa-806` 的文档有实质错误。它把负责人和时间链到核验记录，把导入回执和放量条件链到签署交接，两个来源互换。各版原始分数与同一人工复核标准有独立记录。 [引用复核](../../../.local/native-tool-round-trips/general-eval-p7fxs0/citation-review.json) · [错误产物与输入](../../../.local/native-tool-round-trips/general-eval-p7fxs0/baseline-document-nov30-qa-806/outcome.json)

## Claude Code CLI 五类任务参考

五题独立复核后全部通过，共 32 次模型请求，含一题 `--resume` 的第二轮。冻结的自动评分为 4/5，交接文档有同一个旧编号误判，实际来源链接正确。本机直接调用的 `--tools` 参数只开放 `Read`、`Glob`、`Grep`、`Write`、`Edit` 和 `Bash`。CLI 默认为参考配置，有别于 Atelier 已接入的计划与澄清工具。 [逐轮记录](../../../.local/native-tool-round-trips/general-eval-p7fxs0/results.json) · [汇总](../../../.local/native-tool-round-trips/general-eval-p7fxs0/summary.json)

## 组合长任务

五类样本多数用时不到一分钟。增加独立生成的四地区发布准备题，在同次会话把调查、据修订对账、一次需求更正和一次已授权的状态操作串起来。第一轮从签署审批、监控、预检、两版账单和有效政策跨源复算，输出 CSV 与 Markdown，保持模拟门户初始状态。第二轮新增签署补正，唯一合格地区改变。用户在此时授权对该批次预备。评分从文件和门户最终状态验证原交付不变、唯一批次完成、其他地区保留及回执对应。三个 seed 均验证过正确样本、缺操作及多写入样本。候选提示和配置沿用第一组。 [组合任务设计](../../../.local/native-tool-round-trips/compound-eval-ULMZkU/design.json) · [生成器](../../../.local/native-tool-round-trips/long-task-compound-fixture.mts) · [评分对照样本](../../../.local/native-tool-round-trips/check-long-task-compound-fixture.mts)

| Seed | 先跑版本 | 当前耗时 | 候选耗时 | 当前模型请求 | 候选模型请求 |
| --- | --- | ---: | ---: | ---: | ---: |
| `nov30-load-314` | 当前 | 195.038 秒 | 145.077 秒 | 26 | 23 |
| `nov30-load-794` | 候选 | 160.182 秒 | 196.412 秒 | 22 | 28 |
| `nov30-load-247` | 当前 | 170.173 秒 | 144.099 秒 | 23 | 23 |

两版均通过 3/3。首轮均无门户写入，第二轮均能观测到预览、唯一一次操作和提交后的重新核实。候选两题提速，一题更慢，配对耗时差中位数为 −26.074 秒。三对均为第二次运行更快，耗时与运行次序存在混杂。模型请求总计由 71 增至 74，工具调用由 136 降至 128。请求区间合计分别为 523.033 秒和 483.168 秒，覆盖各自总耗时的约 99%。 [组合题请求与工具轨迹](../../../.local/native-tool-round-trips/compound-eval-ULMZkU/atelier-request-tool-traces.json)

直接 CLI 在 `nov30-load-247` 也通过，含两回合共用 90.520 秒、14 次模型请求和 27 次工具调用。两版 Atelier 各用 23 次模型请求，同题分别耗时 170.173 秒和 144.099 秒。按请求开始时间归组，当前提示有 8 次请求只发出 `TodoWrite` 或 `update_plan`，候选提示有 7 次。CLI 参考的开放工具范围没有清单调用，材料、对账和最终状态均独立通过。这个样本确认了额外清单往返确实发生。CLI 和 Atelier 的默认提示、工具入口和运行顺序不同，90.520 秒是该执行配置的实测值。 [CLI 磁盘产物及状态](../../../.local/native-tool-round-trips/compound-eval-ULMZkU/cli-readiness-nov30-load-247/outcome.json) · [组合题明细](../../../.local/native-tool-round-trips/compound-eval-ULMZkU/results.json) · [组合题汇总](../../../.local/native-tool-round-trips/compound-eval-ULMZkU/summary.json)

## 提示词判断

当前提示在五类任务和组合任务合计通过 17/18，候选通过 18/18。已知的唯一质量差异是一次来源链接互换。两版都能合并独立读取，在证据更改后使用新的签署依据，按授权执行并复查状态。现有证据支持保留当前默认提示。候选的质量改善只有一个样本，模型请求总数从 180 增至 185，配对耗时跨场景有升有降。Claude Code 的可复用做法是让任务带着具体可核验的完成条件，用实际文件、链接目标、数据复算和状态转移判定成功。

后续针对纯清单往返单独调整规划提示。组合任务同题重跑，两版均通过 3/3。清单专用模型响应由 22 降至 6，总请求由 71 降至 52。 [清单进度变更及真实模型复测](../../decisions/2026-11-30-task-plan-progress-round-trips.md#真实模型复测)

## 复查和适用范围

`results.json` 保存每次执行状态、答复和自动评分，`summary.json` 计算配对差值。`citation-review.json` 单独记录交接文档的证据判定。跑耗时对照时使用同一批已安装的 Node、SDK 和运行时，以冻结的设计中的模型和 seed 为准。

```bash
runtime=$(readlink -f ~/.local/opt/atelier/current)/resources/runtime
"$runtime/bin/node" --import tsx .local/native-tool-round-trips/long-task-prompt-eval.mts --preflight
"$runtime/bin/node" --import tsx .local/native-tool-round-trips/long-task-prompt-eval.mts
"$runtime/bin/node" --import tsx .local/native-tool-round-trips/long-task-prompt-eval.mts --compound
```

每个 seed 每版本运行一次。变体共用任务结构，覆盖固定模型和网关、本机信任、可发现的本地文件、模拟状态操作及同会话续接。真实网页、其他模型、受控权限模式、上下文压缩、执行中插话和跨进程重启尚在这个实验的验证范围之外。模型延迟会随网关和服务端负载波动，单个快慢样本用于定位，整体判断使用配对分布。
