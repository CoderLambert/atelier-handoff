# 外部 MCP 发现：对齐 OpenCode，执行仍走原生 SDK

ATELIER-2 · 基线 cededc76；入口 `server/modules/runs/mcp-tools`。旧版只提示前 12 个服务，现按 4096 字节摘要预算并提供分页。原生 ToolSearch 没有结构化 namespace、offset。目标是零服务词典、同输入同排序，非翻译引擎。

## 从用户问题到工具调用

用户说“对比 Plane 工单和 GitHub Issues”，无需手选扩展。先看当前授权目录；已加载的工具直接使用。服务未知先查目录，不对所有服务逐一搜索。已知单个服务时限定 `namespace`。只有延迟加载且挂载多个有效服务时，`disclosure-policy.ts` 才追加分搜提示：任务确实需要多个来源时，同轮发出独立的只读发现调用，各写自己的 query，共享约 5 个候选名额，仅补搜缺失范围。提示不是强制调度器。

1. `mcp_discover({namespace:"plane", query:"workitem", limit:2})` 和 `mcp_discover({namespace:"github", query:"list issues", limit:3})` 分别排序，不混排服务。
2. 核实描述与操作意图，用返回的 `toolName` 批量 `ToolSearch(select:…)`。不要执行逻辑 path；出现删除工具不代表可以写入。歧义先确认，执行前仍要过授权与审批。
3. 如果查询无结果，按目录语言换词或在同一服务内枚举。真实 Plane 的 `work item` 主工具排名第六，`workitem` 第一。404 不等于零条记录；计数不可用时可读最少字段的分页列表，报告覆盖范围。长回执按 continuation 续读；sourceTruncated 表示保存前已截断，需缩小源请求，不能把回执读完当作业务分页读完。

## 怎么看评测与成本

`tests/mcp-discovery-relevance.test.ts`：11 个合成服务，同语言中英文各 10 条，每条标注 2–5 个目标。每条 Recall@5 = 前五名中命中的不同目标数 / 目标总数，逐条取平均，分语言门槛 95%。首查中文 100%、英文 96.67%、总体 98.33%。无匹配、换词、枚举与分搜均另测。

保留混搜 `plane workitem github issues` 漏掉 `github.list_issues` 的样本。相同 5 个位置下，混搜 2/3，预设分搜 3/3；关键词也改写了，不能归因于范围过滤这一项。该次模拟回执 567 → 607 字节，不是计费 Token。单服务不追加指引；多服务多一段指引和可能的工具参数、授权复核及回执。没有单独路由模型。不保证模型同轮发起，若串行可能增加往返。

验收时固定模型、推理等级、网关、权限和目录，用独立新会话对照有无指引，分别看跨服务覆盖、额外搜索轮次、每成功任务成本、首次有效调用与总耗时 P95。建议成本增幅 ≤5%、总耗时 P95 增幅 ≤10%，错误写入为零；这些是建议线，非实测结论。若收益不稳，撤除 `splitHint` 即可，不必回退检索器。

## 来源与取舍

- [anomalyco/opencode 7daf7e71](https://github.com/anomalyco/opencode/tree/7daf7e7199f6a716636d9d0b8df023229cc12de8/packages/codemode/src/codemode)：tool-runtime.ts (blob 2034191ddef13aea8c0a97b170bd2e2288d754bb) 的 prepare、toSearchEntry、makeSearchTool、rank、buildWordIndex；tool-schema.ts 的 identifierSegment、inputProperties；packages/core/src/codemode/{catalog,instructions}.ts 的 build/render/update。另见 [MCP](https://opencode.ai/docs/mcp-servers/) 和 [执行边界](https://opencode.ai/docs/tools/)。核查 MIT、npm @opencode/codemode 2.7.0 根导出及 dist：无独立 search API，不深导私有路径，不引入 Effect/psychoscript/execute。
- [Codex](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/handlers/tool_search.rs) 同样按来源缓存 BM25，但不是本次排序基准。仓内没有直接 BM25 依赖。采用 MIT 纯检索移植和固定发布包差分，不另调权或引入翻译模型。
- [Claude SDK ToolSearch](https://code.claude.com/docs/en/agent-sdk/tool-search)：锁定 0.3.358，复用 alwaysLoad、defer、select 和现有票据/审批。仅在有外部工具且实际 deferred 时新增只读 mcp_discover。返回逻辑路径、描述及 SDK 工具名而非 JS 签名。SDK 仍可能发送扁平名称；不改私有协议、不承诺省 token。目录按运行快照生成，非 Code Mode 会话增量消息。

## 预审与验证

无新增执行器、连接、计时器、存储或跨项目缓存；按当前已注册授权清单建索引，查询复核版本与授权，失效不回退到旧数据。目录与描述属于不可信数据，不作指令。仅精确加载使用真实 wire 名，执行仍由 invokeCheckedMcp 复核。测试覆盖跨服务、路径碰撞、分页、撤权、降级、万级目录与上游差分。若出现权限泄漏或排序漂移，停止升级；回退发现注册与摘要接线，保留原生 ToolSearch，无数据迁移。

## 上游测试追踪

升级时同步比较 [tool-paths.test.ts](https://github.com/anomalyco/opencode/blob/7daf7e7199f6a716636d9d0b8df023229cc12de8/packages/codemode/test/tool-paths.test.ts)（blob 52845e2975ab52da8c6ffe78af35a74bb8c820c3）。`tests/run-mcp-tools.test.ts` 按原始 Slack 子树预期验证注册入口；`tests/mcp-discovery.test.ts` 适配 callable namespaces、特殊成员名、namespace metadata、object query 和空浏览。嵌套描述用合并字段模拟，MCP 不提供独立子层描述；不测试 JS 执行、Promise 或签名。与上游不同，空段名称安全扁平化以保留已注册工具。上游注释中的 dumber/evals/tool-search 未能公开读取，不计入验收。

## 上游升级手册（每次变更发现层或升级 SDK 时执行）

1. 比较 `npm view @opencode/codemode version` 与 2.7.0，并检查 [上游搜索历史](https://github.com/anomalyco/opencode/commits/dev/packages/codemode/src/codemode/tool-runtime.ts) 和 [目录历史](https://github.com/anomalyco/opencode/commits/dev/packages/core/src/codemode/catalog.ts)。npm 版本与 dev 提交分别追踪，不假定一一对应。若提供公开纯检索 API，优先重新评估替换移植。
2. 从仓库根运行（Linux，当前基准）：

```sh
ref=$(mktemp -d .cache/oc-reference-XXXXXXXX)
npm pack --ignore-scripts --pack-destination "$ref" @opencode/codemode@2.7.0
tar xOf "$ref"/opencode-codemode-2.7.0.tgz package/dist/codemode/tool-runtime.js | node --import tsx scripts/checks/opencode-discovery.mts /dev/stdin
node --import tsx --test tests/{mcp-discovery*,run-mcp-tools,mcp-deferred-disclosure,mcp-adapters,anthropic-bridge,managed-shunt-request-ids}.test.ts
```

3. 脚本只接受已核对的 SHA-256；VM 不是安全沙箱。升级前先静态审查新包、MIT 声明、分词与索引、路径规范、参数抽取、排序/平局、分页、目录提示及权限边界；再更新脚本摘要、版本、片段锚点与本文，禁止自动接受未知版本。先跑旧版再对比新版，按差异补固定回归，不用候选结果覆盖期望。当前 49 个合成工具，11 个范围 × 27 个查询 × 3 个偏移 = 891 次差分（非上游测试条数），比较有序路径、描述、remaining、next；用纯数据代替 Effect、参数解析和签名渲染。不是完整 OpenCode CLI 测试。
4. 确认 `search.ts` 保留五字段 3/2/1/0.4/0.3、k1=1.2、b=0.75、短名 0.5、前缀 0.3；`tools` 是上游根别名（有同名服务除外）。不做跨语言翻译，模型应按目录语言查询或枚举。`catalog.ts` 仅做授权映射与适配：规范化冲突加序号，`listNamespaces:true` 提供摘要超预算后的分页入口，query ≤512、limit 1–30 默认10、描述截到240字符，长页按宿主 6000 字符回执上限提前翻页。无全局索引共享；撤权与断连在下次查询或调用生效，新增权限下轮挂载。发现仅返回元数据，不代替调用审批。
5. 跑全量检查与真实 SDK 回归，隔离项目验证有/无 deferred 两条路径。实际模型验收需独立授权：不输入 #，记录 mcp_discover → ToolSearch(select:…) → 指定外部工具与审批轨迹、上下文大小及延迟；对多源歧义写操作应先确认，不凭排序改投。
