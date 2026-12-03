# 模型托管搜索超时窗口与方舟错误块兼容

## 问题与范围

用户在「仅使用模型托管搜索」模式下，经火山方舟 Agent Plan 端点（`/api/plan`，模型 `ark-code-latest`）的 `web_search` 连续失败：4 次工具调用中 3 次精确在 45 秒被中止（`The operation was aborted due to timeout`），1 次返回「当前模型网关未能完成网页搜索」。

通过对真实端点的最小探测（仅本机持有密钥，不回显）定位到两个独立根因：

1. **超时窗口与真实延迟不匹配**：普通对话 3 秒返回；携带 `web_search_20250305` 的请求实测成功耗时 33.4 秒，完整 `searchGateway` 管道实测 66.7 秒（提供商侧搜索 + 模型总结在一次非流式响应内完成）。而代码对所有搜索路径统一施加 45 秒硬超时（`searchGateway` 内部 `AbortSignal.timeout(45_000)`），余量不足。
2. **方舟终止性错误块导致整体误判失败**：方舟在正常结果块之后会追加 `web_search_tool_result` 的非数组 content（`{type:'web_search_tool_result_error', error_code:'max_uses_exceeded'}`）。解析器遇到任何非数组 content 直接抛 `GATEWAY_SEARCH_FAILED`，即使前一个块已携带 10 条有效来源。

同时确认：GA 版 `web_search` 工具类型在该端点不被识别（模型按无搜索能力回答），现用的 `web_search_20250305` 是正确选择；控制台 Harness 豆包搜索抵扣已开通（探测返回了真实搜索结果）。

## 结论与理由

### 分层超时（`server/gateway-search.ts`）

- 独立搜索后端（SearXNG/Tavily/Brave）保持 45 秒窗口（`STANDALONE_SEARCH_TIMEOUT_MS`），它们是纯搜索 API，延迟低。
- 模型托管搜索独立使用 `HOSTED_SEARCH_TIMEOUT_MS = 90_000`，经 `GatewaySearchOptions.hostedTimeoutMs` 注入（生产默认 90 秒，测试可覆盖）；`runWithCache` 增加 `scopeSignal` 参数，托管路径以独立信号参与缓存与在途合并，不影响独立后端的紧迫窗口。
- 托管路径超时抛出专用错误码 `GATEWAY_SEARCH_TIMEOUT`（504），文案说明该路径含提供商搜索与模型总结、建议改用独立后端，替代原来含义不明的 abort 字符串；用户主动取消（外层 `signal` 中止）仍按原取消语义处理，不误报超时。

### 错误块容忍

- `searchWithAnthropic` 解析循环中，非数组的 `web_search_tool_result` 不再立即失败，而是标记 `sawToolResultError` 后跳过，继续收集其他块的来源。
- 仅当**最终零有效来源且只见到错误块**时才抛 `GATEWAY_SEARCH_FAILED`，保留对真正失败的显式报错。
- 该形状同时兼容 Anthropic 官方网关未来可能出现的同类终止块。

### 不采用的方案

- 全局放宽到 90 秒：独立后端失败会被无谓拖慢，且冷却/回退机制依赖及时失败。否决。
- 改流式传输：可降低 TTFB 感知延迟，但服务端工具块的 SSE 状态机改造面大，单独立项评估；当前非流式 + 90 秒窗口已覆盖实测延迟（66.7 秒成功）。

## 验证和回退

- 新增单测：托管路径短超时返回 `GATEWAY_SEARCH_TIMEOUT/504`；Ark 形状（有效数组块 + `max_uses_exceeded` 错误块）正确解析出 10 条来源；纯错误块仍显式失败。`tests/gateway-search.test.ts` 21/21。
- 真实端点 e2e（消耗 1 次搜索额度）：修复前同查询报 `GATEWAY_SEARCH_FAILED`，修复后 66.7 秒返回 10 条来源，diagnostics 为 `anthropic-messages / ark-code-latest`。
- 回归：`provider-llm-client` 7/7；`check:i18n/ui/headers/architecture`、frontend tsc、Prettier、`npm run build` 通过。
- 回退：还原两个常量与解析循环即可；无配置与数据结构变更。

## 关联

- [2026-12-03-explicit-hosted-search-provider.md](./2026-12-03-explicit-hosted-search-provider.md)：托管搜索提供商显式选择与同端点白名单。
