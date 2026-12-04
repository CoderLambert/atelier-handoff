# 模型托管搜索改流式提前返回

## 问题与范围

接上一修复（90 秒超时与错误块容忍），用户反馈 Claude CLI 中同一 Agent Plan 搜索明显更快，35~67 秒的非流式等待不正常。需要给出正常延迟基准并消除调用方式造成的额外等待。

## 实测与官方基准（2026-12-04，真实 Agent Plan Key）

- 官方文档：豆包搜索 Custom 版平均搜索时延 **700ms**，Global 版 1053ms（纯搜索 API，不含模型环节）。
- 对 `/api/plan/v1/messages` 同参数对照探测：

| 调用方式 | 模型 | 工具结果到达 | 全量完成 |
|---|---|---|---|
| 非流式（旧实现） | ark-code-latest | 35.2s（=全量） | 35.2s |
| 流式 | ark-code-latest | 16.5s | 49.7s |
| 流式 | doubao-seed-2.1-lite | 3.7~4.4s | 15~18s |
| 流式无工具 | ark-code-latest | — | 14s（纯思考开销） |

结论：豆包搜索本身约 0.7~1.6 秒，端到端耗时主要来自①模型决定调用工具前的思考（ark-code-latest 是 auto 路由的推理模型）②非流式必须等待搜索后的模型总结全部生成。Claude CLI 默认 `stream:true`，工具块到达即可消费，因此体感快。

## 结论与理由

### 流式提前返回（`searchWithAnthropicStream`）

- 请求体复用 `buildAnthropicMessagesBody(..., stream: true)`，保持 `thinking: disabled`（utility 任务对默认思考模型）、工具归一化与非流式路径完全一致。
- 行缓冲解析 SSE：`content_block_start` 中 `web_search_tool_result` 块携带完整来源（与非流式同构，含 Ark 的 `max_uses_exceeded` 终止错误块）；当工具结果阶段结束（下一个 thinking/text 块开始）立即 `abort()` 上游并返回，剩余模型总结不再等待。
- 兼容性：代理忽略 `stream:true` 返回 JSON 时按非流式消息解析；SSE 中完全没有搜索调用时抛内部码 `GATEWAY_SEARCH_STREAM_SHAPE`，仅该码触发一次非流式重试；HTTP 错误与工具级错误直接上抛，不产生第二次计费调用；用户取消仍按取消语义处理。
- 来源收集逻辑抽为 `collectAnthropicSearchSources`，流式/非流式共用，错误块容忍规则不变。

### 模型选择（配置层，不改默认）

- 托管搜索模型仍由 `webSearch.model` 覆盖或 Provider 首个模型决定，避免影响 Shunt 等其他 Anthropic 网关。
- 实测建议：追求低延迟时在「联网搜索 → 展开配置 → 托管搜索模型」填 `doubao-seed-2.1-lite`（工具结果 4 秒级）；ark-code-latest 为 5~17 秒级。

## 验证和回退

- 新增 SSE 单测：模拟 Ark 事件序列，断言在工具阶段边界即返回（<2s）、拿到来源、不等待 message_stop；既有 22 个 gateway-search 用例（JSON 回退路径）与全部相关套件 36/36 通过。
- 真实 e2e：修复后 `searchGateway` 两次实测 5.2s / 14.9s 返回 10 条来源（修复前同链路 66.7s）；非流式回退与思考关闭断言保持通过。
- 回退：删除流式函数并让 `searchWithAnthropic` 直接调用非流式实现；无配置与数据结构变更。

## 关联

- [2026-12-04-hosted-search-timeout-and-ark-blocks.md](./2026-12-04-hosted-search-timeout-and-ark-blocks.md)：90 秒托管超时与终止错误块容忍。
- [2026-12-03-explicit-hosted-search-provider.md](./2026-12-03-explicit-hosted-search-provider.md)：托管提供商显式选择。
