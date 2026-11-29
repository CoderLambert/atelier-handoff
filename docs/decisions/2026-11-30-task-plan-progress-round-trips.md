# 合并任务清单的阶段进度更新

## 问题与范围

在同一组合任务中，两版 Atelier 各发出 23 次模型请求，其中 8 次和 7 次只更新清单。限制工具集合的 Claude Code CLI 参考组用 14 次请求完成同一交付。Atelier 自动模式现在例示先单独调用清单工具、再执行任务。这个额外提示可能让模型逐项记录状态并增加往返。 [逐轮证据](../evidence/agent-eval/2026-11-30-long-task-prompt-comparison.md#组合长任务)

## 取舍

Claude Code 建议给具体任务配置可执行的验收，并让模型按调查、行动、核验推进。Agent SDK 建议应用在确实消费清单事件时开启清单工具。Gemini CLI 也使用整表替换。沿用 Atelier 现有的两个清单入口和整表状态投影。工具下架、调用限额和宿主推测步骤完成都会改变进度能力或状态语义，超出本次范围。 [Claude Code 执行过程](https://code.claude.com/docs/en/how-claude-code-works) · [Agent SDK 清单](https://code.claude.com/docs/en/agent-sdk/todo-tracking) · [Gemini CLI 整表工具](https://github.com/google-gemini/gemini-cli/blob/60f8082b14ffa7f10b608270232f3f57b5abbec8/packages/core/src/tools/write-todos.ts)

共享规划提示改为按交付阶段跟踪，移除自动模式先单独写清单的范例。让模型按实测进展合并更新、与无依赖的实际操作同轮发出，并在需求变化、阻塞和验收完成时及时更新。保留用户显式要求的跟踪粒度、三种规划模式、两种工具、权限校验、落库和续接。工作台工具说明采用同一取舍。本机并行读取提示沿用日用安装已经验证的版本。

## 验证和回退

使用隔离 SDK 对照核验工具可用性、整表更新和计划模式。在实际模型的重复组合任务中比较同题交付状态、清单专用往返、模型请求和耗时。若显式跟踪或回执验收退化，回退共享规划提示和工具描述即可，数据库无需迁移。

## 真实模型复测

复用四地区组合任务的三个 seed，固定日用安装的 SDK `0.3.332`、`gpt-6.2-sol` medium、项目输入、自动规划、本机信任和工具集合。基线从安装件复制。候选只替换编译后的规划提示模块。先跑基线与宽松初稿的配对，再另跑最终措辞的三个同题样本。宽松初稿三题均未建清单，且一题 CSV 未通过精确检查。最终版保留复杂任务自动规划并引导合批。

| 指标 | 当前安装的提示 | 最终版 |
| --- | ---: | ---: |
| 独立交付与状态验收 | 3/3 | 3/3 |
| 两轮均有真实清单更新的任务 | 3/3 | 3/3 |
| 已写入清单更新 | 22 | 23 |
| 只发出清单工具的模型响应 | 22 | 6 |
| 清单与实际工具同批的模型响应 | 0 | 17 |
| 模型请求 | 71 | 52 |
| 三题耗时之和 | 516.632 秒 | 438.678 秒 |

三题均在第二回合续接原会话，保留之前的交付，按新证据完成唯一一次获批操作，再查实际状态及回执。按请求开始时间和工具时间戳归组得到纯清单响应与混合响应。每题一轮基线和一轮最终版，最终版在后续批次执行，耗时差包含批次和网关等待。样本支持请求结构的改善，耗时作为观察值。 [基线及初稿明细](../../.local/native-tool-round-trips/planning-progress-eval-rRiqTW/results.json) · [最终版轨迹](../../.local/native-tool-round-trips/planning-progress-eval-cpAGmY/results.json) · [同题汇总](../../.local/native-tool-round-trips/planning-progress-eval-cpAGmY/planning-comparison.json)

隔离工作树执行 `npm run check`、`npm test` 和 `npm run build`。测试 1235 通过、11 跳过、0 失败。真实 SDK 配合回环模型确认受控与本机运行都能在一次响应发出清单及独立读取，随后两份回执进入同一个请求。范围包括自动、显式要求、关闭、模型覆盖和定时任务。
