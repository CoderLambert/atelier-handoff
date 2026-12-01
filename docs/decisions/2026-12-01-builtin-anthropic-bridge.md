# 内置 Anthropic `/v1/messages` 回环协议桥与多后端联网搜索

## 问题与范围

工作台主对话运行引擎基于 `@anthropic-ai/claude-agent-sdk`，原生仅讲 Anthropic Messages (`/v1/messages`) 协议。在此前多 Provider 路由改造中，DeepSeek（`/anthropic`）、智谱 GLM（`/api/anthropic`）、Anthropic 与 LiteLLM 可直连主对话，而 Google Gemini 与 OpenAI 官方 API 无法直接跑通主对话、工具调用和联网搜索，桌面端用户不得不额外安装并维护 LiteLLM 或 Shunt。

本轮在工作台内落地「按需回环 Anthropic 协议桥 + Vercel AI SDK 传输层 + 多后端联网搜索」方案，范围包括：

- `shared/providers.ts`：扩展 `ProviderProtocol`（新增 `openai-responses`、`google-gemini`）与 `ProviderDiscoveryMode`（新增 `google-models`）。
- `server/modules/providers/discovery.ts`：新增 Gemini `/v1beta/models` 模型发现。
- `server/modules/providers/anthropic-bridge.ts`：按需回环 HTTP 服务，将 Anthropic `/v1/messages`（含流式 SSE、非流式 JSON、`/v1/messages/count_tokens`）翻译到 Vercel AI SDK（`@ai-sdk/google`、`@ai-sdk/openai` 及 OpenAI Chat 兼容端点）。
- `server/modules/runs/run-environment.ts` 与 `server/modules/runs/create-run.ts`：解除非 Anthropic 协议主对话拦截，在 `RunEnvironment.prepare()` 中按需启动回环桥并在 `dispose()` / `AbortSignal` 时立即释放。
- `server/modules/providers/llm-client.ts`：补齐 `GoogleGeminiTransport` 与 `OpenAIResponsesTransport`，使侧聊、Git 提交建议/规划、提示词增强全链路一致。
- `server/gateway-search.ts`：保持 `web_search({ query, domain })` 契约与域名校验不变，按目标或可用 Provider 自动路由至 Gemini `googleSearch`、OpenAI `webSearch`、Anthropic `web_search_20250305`，并为无内置搜索的 Provider（如 DeepSeek / 智谱）自动借道已启用的托管搜索 Provider。
- `frontend/src/features/inspector/settings-providers-card.tsx` 与 `shared/i18n/catalogs/inspector.ts`：新增「Google Gemini」预设，将「OpenAI」预设升级为 `openai-responses`，补齐协议与模型发现文案。

## 架构与关键边界决策

### 1. 按需回环协议桥与零中转直连分层

- 当所选模型协议为 `anthropic-messages`（Anthropic、DeepSeek `/anthropic`、智谱 `/api/anthropic`、LiteLLM、Shunt、Magpie）时，继续零中转直连，不启动桥接器。
- 仅当所选模型协议为 `google-gemini`、`openai-responses` 或 `openai-chat` 时，`RunEnvironment.prepare()` 才按需监听 `127.0.0.1:0` 随机端口，签发单次随机 Bearer Token 鉴权，拒绝 `connect`/`upgrade`，并在 `dispose()` 或 `AbortSignal` 触发时立即关闭连接与服务器（参照 `server/managed-shunt-request-ids.ts` 安全模式）。

### 2. 六项协议与运行边界兜底

1. **Gemini 3+ 多轮工具调用 `thoughtSignature`**：桥接器在运行期内按 `tool_use.id` 缓存上游返回的 `thoughtSignature`（来自 `providerMetadata.google.thoughtSignature`），下轮回放 `tool_use` 时自动补回 `providerOptions.google.thoughtSignature`；跨会话冷恢复（缓存未命中）时自动回填 Google 文档允许的 `skip_thought_signature_validator` 哨兵值，防止 HTTP 400。
2. **工具 JSON Schema 清洗与 Zod 4 避坑**：Anthropic `tools[].input_schema` 直接通过 AI SDK 的 `jsonSchema()` 包装传入，绕开 Zod 4 `z.record` 转换问题；发往 Gemini 前递归清洗不支持的 `$schema`、`additionalProperties`、`$defs`/`definitions`、`$id`、`default`、`examples` 等字段，保证合法对象 Schema。
3. **Anthropic 私有字段过滤**：转发前过滤 Anthropic 专属服务端工具（`web_search_*`、`computer_*`、`bash_*`、`text_editor_*`、`code_execution_*` 等带 `type` 且无 `input_schema` 的内置工具），并忽略 `cache_control` / `anthropic-beta` 等私有字段，避免上游 400。
4. **消息归一化与错误脱敏**：严格映射 `text`、`image(base64)`、`thinking`、`tool_use`、`tool_result`（含 `is_error` 与嵌套文本/图片）；无法表达的内容块或上游 4xx/5xx 统一通过 `redactSecrets` 脱敏后返回标准 Anthropic `{ type: "error", error: { type, message } }`，不泄露任何 API Key。
5. **SSE 状态机与中断防扣费**：严格按 `message_start` → `content_block_start` / `content_block_delta` / `content_block_stop`（支持 `thinking`、`text`、`tool_use` 交错）→ `message_delta`（准确映射 `stop_reason` 与 `usage`）→ `message_stop` 发射；同时支持 `stream: false` 与 `/v1/messages/count_tokens` 轻量估算；HTTP 连接断开与 `RunEnvironment` 的 `AbortSignal` 双向绑定到 `streamText({ abortSignal })`，立即终止上游生成。
6. **诚实边界**：仅使用官方 API Key（或用户自建兼容端点），不内置 ChatGPT 网页订阅 OAuth；如需订阅额度，用户仍可选择 Shunt 或外部 LiteLLM。

### 3. 两层联网搜索路由（纯搜索后端优先 + 模型托管搜索兜底）

- 保持内置 MCP 工具 `web_search({ query, domain })` 返回 `{ query, domain, sources: [{ url, title, excerpt }] }` 及严格域名归属校验不变。
- 新增可选 `AppConfig.webSearch`（`provider: 'auto' | 'searxng' | 'tavily' | 'brave' | 'model'`，默认 `'auto'`；`searxngUrl` 遵循 `isSafeProviderEndpointUrl` 安全策略）。Tavily / Brave API Key 复用 `0600` 独立凭证文件（`ProviderSecretStore` 保留键 `__web_search:tavily` / `__web_search:brave`，避免与自定义 Provider ID 冲突且不受 Provider 增删裁剪影响），绝不落入 `AppConfig` / `Run` 快照并自动注册到 `secret-redaction.ts`。
- **第一层（零额外 LLM 调用）**：
  - `searxng`：`GET <searxngUrl>/search?q=site:<domain>+<query>&format=json`；
  - `tavily`：`POST https://api.tavily.com/search`（`search_depth: 'basic'`、`include_domains: [domain]`、`max_results: 10`）；
  - `brave`：`GET https://api.search.brave.com/res/v1/web/search?q=site:<domain>+<query>&count=10`（`X-Subscription-Token`）。
- **第二层（模型托管搜索兜底）**：`google-gemini` 使用 `google.tools.googleSearch({})`；`openai-responses` 使用 `openai.tools.webSearch({})`；`anthropic-messages` / Shunt / Magpie 保持 `web_search_20250305`；当主模型为 DeepSeek / 智谱 / `openai-chat` 等无内置搜索模型时，按优先级（`google-gemini` → `openai-responses` → `anthropic-messages` / Shunt）自动借道完成搜索。
- **`'auto'` 路由顺序**：SearXNG（已配置地址）→ Tavily（已存密钥或 `TAVILY_API_KEY`）→ Brave（已存密钥或 `BRAVE_SEARCH_API_KEY`）→ 模型托管搜索兜底；`'model'` 模式强制跳过独立搜索后端。

- **Gemini 托管搜索防过期与真实链接还原**：
  - 针对真实 Gemini Grounding 返回的 `https://vertexaisearch.cloud.google.com/grounding-api-redirect/...` 跳转链接，使用 `redirect: 'manual'` 发轻量 `HEAD`/`GET` 读取 `Location` 还原真实目标 URL，再走严格 `domain` 白名单校验，同时从 `groundingSupports` 提取关联片段作为 `excerpt`。
  - 搜索子请求通过三层防过期策略择优轻量模型（可选 `AppConfig.webSearch.model` 覆盖 → 同代 `-pro` 推 `-flash` 与 `/v1beta/models` 动态选最新稳定 `gemini-*-flash` → `gemini-flash-latest` 与当前主模型兜底），遇到 404/400 自动无感回退并短期冷却失效模型；同时显式关闭思考（`thinkingBudget: 0`）并内置 5 分钟 / 64 条有界去重缓存。

## 验证与回退

- 单元测试覆盖：协议桥流式文本/思考/多轮 `tool_use` + `thoughtSignature` 往返与冷恢复兜底、Schema 清洗、Anthropic 私有字段过滤、非流式响应、`/v1/messages/count_tokens`、中断取消、错误脱敏；Gemini 模型发现；`GoogleGeminiTransport` / `OpenAIResponsesTransport`；以及 `searchGateway` 的 Gemini / OpenAI / Anthropic 与 DeepSeek 自动借道搜索路径。
- 全量门禁：`npm run check`、`npm run check:headers`、`npm test`、`npm run build`。
- 回退：所有 `anthropic-messages` 协议路径保持零中转直连不变；禁用或移除新增 Provider 即回到既有路由。
