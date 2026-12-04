# 单轮模型调用以空闲超时替代硬总超时（提示词增强先行）

## 问题与范围

提示词增强（`POST /api/text-enhancements`）在 `server/modules/text-enhancement/service.ts` 用 `AbortSignal.timeout(30_000)` 设置了 **30 秒硬总超时**，且上游调用是非流式请求。用户把工作台模型切到火山方舟 Agent Plan 的 `ark-code-latest` 后，增强稳定报 `TEXT_ENHANCEMENT_TIMEOUT`（504，界面文案「增强提示词超时，请重试。」）。

用真实 Agent Plan Key 对 `https://ark.cn-beijing.volces.com/api/plan/v1/messages` 实测（同一 system 提示词与用户草稿，2026-12-03）：

| 请求方式 | 总耗时 | 存活信号 |
|---|---|---|
| 非流式（现状）两次 | 26.9s / 23.0s，另两组 20.9s / 28.0s | 响应头与 body 在 20.9s、28.0s 才一起到达，生成期间 **0 个 chunk** |
| 流式 SSE 两次 | 17.1s / 17.4s | TTFB 1.2~2.9s，825/929 个事件，事件间隔 p99 ≈ 165ms，**最大 243ms**，含周期性 `ping` |
| 显式 `thinking:{type:"disabled"}` | 5.6s | 仅作对照，不采用（见候选 1） |

网络本身正常（TLS 握手 52ms，无鉴权请求 68ms 返回 401）。根因是：推理模型服务端默认先产出 1000+ tokens 思考块，非流式模式下整个生成期没有任何字节可观察，30 秒总超时贴着正常耗时上沿，轻微波动或服务端排队即越线。

本轮范围：修复提示词增强的超时机制，并在传输层沉淀可复用的「流式 + 空闲超时」能力。`commit-suggestion`、`script-generator` 等同样持有 30/45 秒总超时的 utility 调用后续按同一机制迁移，不在本轮改动。

## 查阅来源

- Anthropic Messages 流式文档（2026-12-03 读取，现跳转 `platform.claude.com/docs/en/build-with-claude/streaming`）：事件顺序为 `message_start` → 若干 `content_block_start/delta/stop` → `message_delta`（`usage` 为累计值）→ `message_stop`；流中可出现任意数量 `ping`；错误以 `event: error` 下发（如 529 overloaded）。
- undici `Client` 文档（nodejs/undici main，`docs/docs/api/Client.md`）：`bodyTimeout` 定义为「receiving body data 时的超时，**监控相邻 body chunk 之间的时间**」，默认 `300e3`；另有独立的 `headersTimeout`。Node 内置 fetch 基于 undici，这是「空闲/静止超时」而非总超时的成熟先例。
- Anthropic 官方 TS SDK（anthropics/anthropic-sdk-typescript main，`src/core/streaming.ts`）：`_iterSSEMessages` 在 `response.body` 上用 reader + TextDecoder 做行缓冲 SSE 解析，配合独立 `AbortController` 在取消时中止流；错误事件转 APIError。
- 仓内既有实现：`server/modules/providers/anthropic-bridge.ts` 的 `writeSseEvent` 已按同一事件序列产出 SSE；`scripts/smoke-text-enhancement.mts` 的回环网关已同时支持 JSON 与 `stream:true` 的 SSE 应答，可直接复用验收。

## 候选对比

1. **给 `ark-code-latest` 画像补 `thinkingDefault:'enabled'`，让 utility 请求自动禁用思考**：实测可降到 5.6s，但改变了上游模型的默认语义，且只对已画像模型有效；用户明确要求不动模型、围绕超时机制修复。排除。
2. **单纯放宽总超时（如 60s/120s）**：改动最小，但无法区分「仍在正常生成」与「连接挂死」（实测遇到过一次 4 分钟无响应），慢模型或长草稿仍会撞线，只是把红线后移。排除作为主方案。
3. **保持非流式，仅在 body 读取期做空闲计时**：实测非流式响应在 20.9s/28.0s 前没有任何 chunk，空闲计时器在每次正常请求上都会误杀。排除。
4. **utility 请求内部切换 SSE 流式，以事件间空闲超时替代总超时，保留硬性兜底（选择）**：流式把「生成中」变成可观察事件（最大间隔 243ms），空闲超时只杀真正静默的连接；对调用方仍聚合返回与非流式完全相同的 `LlmResponse`，业务层契约不变。

## 结论与理由

### 传输层（opt-in，不改变既有调用）

- `LlmRequest` 新增两个可选字段：`stream?: boolean` 与 `onActivity?: () => void`。未设置时所有传输行为与现状完全一致，现有五个 transport 与全部既有用例零影响。
- 新增 `server/modules/providers/anthropic-sse.ts`：行缓冲解析 `text/event-stream`，事件经 zod 从 `unknown` 校验后聚合为 `LlmResponse`（text/thinking/redacted_thinking 块、`message_delta.stop_reason`、累计 usage），处理 `ping`（仅活动信号）与流内 `error` 事件；沿用 `maxResponseBytes`（按在线字节计）与 `maxContentBlocks` 限制；未收到 `message_stop` 视为无效响应。
- `AnthropicMessagesTransport` 在 `stream:true` 时请求体携带 `stream:true`；2xx 响应按 `content-type` 分流：`text/event-stream` 走 SSE 聚合，其余回退现有 JSON 路径（兼容忽略流式标志的网关，代价仅是该网关下没有细粒度活动信号）。每读到一个 body chunk 调用一次 `onActivity`。
- SSE 聚合器独立成文件，避免 `llm-client.ts` 越过职责体量；协议无关的 `onActivity` 后续可被其他 transport 复用。

### 空闲超时助手

新增 `server/modules/providers/idle-abort.ts`，导出 `createIdleAbort({ idleTimeoutMs, totalTimeoutMs, parentSignal })`：

- **空闲超时 30s**：每次 `noteActivity()` 重新计时；无任何 chunk/事件达到 30s 才中止。依据：实测健康流最大事件间隔 243ms，余量约 120 倍，且 TTFB 实测 ≤ 2.9s，首个事件也在同一窗口内受到保护。
- **硬兜底 300s**：无论活动频率如何，整体不超过 5 分钟，防止上游靠保活事件无限占用连接；量级对齐 undici `bodyTimeout` 默认 300s，并覆盖按实测 ~48 tokens/s、8192 max_tokens 估算的最坏 ~170s 生成时长。
- 父信号（客户端断开/路由取消）立即传播；助手在 finally 中清理全部定时器。中止原因区分为 `'idle' | 'total' | null`，供业务层映射错误码。

### 业务层

- `text-enhancement/service.ts` 移除 `AbortSignal.timeout(30_000)`，改用 `createIdleAbort` 并传 `stream:true` 与 `onActivity: noteActivity`；空闲/兜底中止仍映射为现有 `TEXT_ENHANCEMENT_TIMEOUT`（504），客户端断开仍走原取消路径，用户可见文案与 i18n 词条不变。
- 超时常量导出为 `enhancementLimits` 作为测试接缝，测试中压缩到毫秒级，不真实等待 30 秒。

## 验证和回退

- 新增 `tests/idle-abort.test.ts`：空闲触发、活动重置、硬兜底、父信号传播、定时器清理。
- 扩展 `tests/provider-llm-client.test.ts`：`stream:true` 请求体、SSE 聚合（thinking+text、usage、错误事件）、`onActivity` 被调用、JSON 回退。
- 改造 `tests/text-enhancement.test.ts`：回环网关按 `stream` 标志分别回答 SSE/JSON；新增「持续有事件的慢流成功（证明不再被墙钟 30s 误杀）」「静默挂死 → 504」「流内 error → 502」「JSON 回退」「客户端断开仍中止上游」。
- 真实端点：用 Agent Plan Key 通过新 transport 对 Ark 发一次增强请求，确认 SSE 聚合成功且全程无超时。
- 全量门禁：`npm run check`、`npm test`、`npm run build`；与本分支既有失败基线区分。
- 回退：增强服务移除 `stream`/`onActivity` 与 idle-abort 即恢复原 30 秒总超时行为；传输层新代码全部 opt-in，删除两个新文件与 `LlmRequest` 可选字段即完全回到现状。
