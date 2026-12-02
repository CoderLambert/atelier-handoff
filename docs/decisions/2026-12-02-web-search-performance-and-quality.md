# 联网搜索性能与质量优化方案及演进方向

## 背景与问题基线

在内置 Anthropic 回环协议桥（[2026-12-01-builtin-anthropic-bridge.md](./2026-12-01-builtin-anthropic-bridge.md)）与运行时代理传播（`db1b29e`）打通 Google Gemini 直连后，真实场景的多厂商近期新闻检索（主模型 `google-gemini:gemini-3.8-flash`，`webSearch.provider = "model"`）出现了明显的延迟瓶颈。

基于 `.data/atelier.sqlite` 中真实运行 `bcfc99a7-2240-4a25-a701-84a97f5444a4` 的端到端采样，基线问题清晰暴露：

1. **只读 MCP 工具被迫全串行**：`web_search`、`web_fetch` 等未声明 MCP `annotations.readOnlyHint`，Claude Agent SDK 默认按有副作用工具逐个串行执行。第 1 批 5 次搜索耗去 74.7s，第 2 批 3 次搜索耗去 41.2s，工具阶段合计 **125.4s**。
2. **Gemini 3.x 思考控制参数失效且模型过重**：旧代码对所有 Gemini 模型统一发送 `thinkingBudget: 0`（Gemini 2.5 参数），在 `gemini-3.8-flash` 上未降思考；同时检索阶段直接复用主对话模型（`gemini-3.8-flash` 最低仅支持 `thinkingLevel: 'low'`，不支持 `minimal`），单次搜索高达 **10.8s – 21.6s**（均值 14.5s）。
3. **来源信息密度偏低与跳转还原损耗**：每个 `groundingChunk` 仅保留第 1 段 `groundingSupports` 文本（平均 83 字符）；跳转还原先试 `HEAD` 再试 `GET` 存在多余 RTT；且超时收得过窄（1.5s）会在代理链路下大量丢弃一手官网链接。
4. **长尾与回退不均衡**：`web_fetch` 单次超时 15s，个别无响应站点会拖住整批并发；`auto` 模式下 SearXNG 不可用缺少失败冷却，且 Tavily / Brave 报错未自动降级至模型托管搜索。

---

## 第一阶段：基础并发、子模型解耦与质量优化（提交 `87d1b02`）

### 1. 只读内置 MCP 工具并发化
- **改动**：`server/modules/runs/mcp-tools/types.ts`、`server/modules/runs/mcp-tools/index.ts`、`server/modules/runs/mcp-tools/builtin-tools.ts`
- **做法**：扩展 `CustomToolRegistrar` 透传 SDK `tool(..., extras)`，为 `web_search`、`web_fetch`、`weather_lookup`、`read_tool_output`、`list_files`、`search_files` 声明 `annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint }`；写入、删除、命令类工具保持非只读。
- **效果**：同轮多条 `web_search` / `web_fetch` 由串行变为真正并发。

### 2. Gemini 检索子模型解耦与按代际控制思考
- **改动**：`server/gateway-search.ts`
- **做法**：
  - 按 Google Gemini API 官方规范实现 `buildGeminiSearchThinkingConfig(modelId)`：
    - `flash-lite` 系列默认已是 `minimal` / 关闭，不额外覆盖；
    - `gemini-3.0` – `gemini-3.6-flash` 发送 `thinkingLevel: 'minimal'`；
    - `gemini-3.7+`、`gemini-4+`、Pro 模型发送 `thinkingLevel: 'low'`；
    - `gemini-2.5-flash*` 发送 `thinkingBudget: 0`（`gemini-2.5-pro` 发送 `thinkingLevel: 'low'`）。
  - 新增 `pickFastestGeminiSearchModel()`，当主模型不支持极简/关思考（如 `gemini-3.8-flash`）且未手动锁定 `webSearch.model` 时，从账号 `/v1beta/models` 发现结果（30 分钟缓存）中优先选用支持极简/关思考的检索子模型（优先级：`gemini-3.x-flash-lite` > `gemini-3.0–3.6-flash` > `gemini-2.5-flash-lite/flash`），主模型保留在候选链末尾兜底。
  - 增加 **HTTP 400 `thinking` 参数拒绝自愈**：若未来新模型拒绝某思考配置，立即去掉 `thinkingConfig` 自动重试同一模型并缓存该记录。
  - 保留 `maxOutputTokens: 1024`（因 Gemini 将思考 token 计入 `maxOutputTokens`，过小会导致思考阶段被截断），改为通过精简搜索提示词约束简短要点输出。

### 3. Google Grounding 跳转链接稳定还原与多段摘录合并
- **改动**：`server/gateway-search.ts`
- **做法**：
  - `defaultResolveGoogleRedirect` 改为单次 `GET` + `redirect: 'manual'` 读取 `Location` 后立即 `body.cancel()`，超时设为 `3.5s` 并对非中止瞬态失败补 1 次 `1.5s` 重试，消除代理链路下的来源误丢。
  - 合并同一 `groundingChunk` 关联的多条 `groundingSupports` 片段（最多 3 段、去重、上限 600 字符），提高单条来源信息密度。

### 4. 一手权威来源稳定重排
- **改动**：`server/gateway-search.ts`
- **做法**：新增 `rankSearchSources()`（基于 ES 稳定排序），统一应用于所有搜索后端：官方主域与文档域（`openai.com`、`anthropic.com`、`blog.google`、`deepmind.google`、`deepseek.com`、`qwen.ai`、`aliyun.com`、`github.com`、`arxiv.org`、`docs.*` 等）优先于权威媒体，低信号论坛/易 403 聚合站（`reddit.com`、`quora.com`、`m.sohu.com`、`csdn.net` 等）向后排。

### 5. `auto` 统一回退链、失败冷却与 `web_fetch` / 提示词调优
- **改动**：`server/gateway-search.ts`、`server/web-fetch.ts`、`server/modules/runs/mcp-tools/builtin-tools.ts`
- **做法**：
  - `auto` 模式统一 `SearXNG → Tavily → Brave → 模型托管搜索` 级联回退：任意独立后端报错或返回 0 条结果均自动降级；对网络/HTTP 错误的独立后端记录 60 秒冷却（空结果不冷却）。
  - `web_fetch` 单次超时从 `15s` 收紧至 `8s`，减少无响应站点的批尾延迟。
  - 强化 `web_search` 工具描述，引导多实体/多厂商任务在第一轮一次性并发拆出全部独立子查询，并优先对一手官网 URL 做 `web_fetch`。

---

## 三轮同口径实测对比

测试任务：同一句近期全球主流大模型（OpenAI、Google、Anthropic、DeepSeek、阿里通义）联网检索，主模型均为 `google-gemini:gemini-3.8-flash`，`webSearch.provider = "model"`。

| 指标 | 基线（优化前 `bcfc99a7`） | 第一轮（并发 + `low` `e95848cc`） | **第二轮（完整方案 `df221381`）** | 累计变化 |
|---|---:|---:|---:|---|
| 端到端总耗时 | 273.1s（4m33s） | 152.3s（2m32s） | **76.1s（1m16s）** | **-72.1%（3.6×）** |
| 工具阶段实际耗时 | 125.4s | 71.1s | **9.5s** | **-92.4%（13×）** |
| 单次 `web_search` 均值 / 峰值 | 14.5s / 21.6s | 10.2s / 14.0s | **4.3s / 5.1s** | **-70%** |
| 主模型轮次 / API 累计耗时 | 6 轮 / 149.0s | 8 轮 / 82.7s | **4 轮 / 67.3s** | -55% |
| 输入 Token / 估算费用 | 66,710 / \$0.511 | 36,341 / \$0.331 | **26,570 / \$0.306** | 输入 -60%，费用 -40% |
| 平均来源数 / 空结果次数 | 4.3 条 / 0 次 | 2.2 条 / 1 次 | **4.3 条 / 0 次** | 来源完整无丢失 |
| 单条摘录平均长度 | 83 字符 | 125 字符 | **127 字符** | **+53%** |

### 实测沉淀的三条关键经验
1. **不可假设所有 Gemini 3 Flash 都支持 `minimal`**：官方文档确认 `gemini-3.7-flash` / `gemini-3.8-flash` 仅支持 `low / medium / high`，发 `minimal` 会直接 HTTP 400；必须按模型代际区分并保留 400 自动重试兜底。
2. **`maxOutputTokens` 包含思考 token**：压低 `maxOutputTokens` 不会让 Gemini 少思考，反而会截断输出并丢失 `groundingSupports`；控速必须靠思考档位、轻量子模型和简洁提示词。
3. **代理链路下跳转还原不能过度压缩超时**：1.5s 超时导致大量 `vertexaisearch` 链接被静默丢弃（平均来源从 4.3 跌到 2.2），放宽至 3.5s + 1 次重试后来源恢复 100% 且实际总耗时反而大幅降低。

---

## 第二阶段：P0–P2 演进能力全部落地（提交 `79d1056` / `40e16f6` / `33ae53d` / `0844661`）

此前规划的 8 项 P0–P2 演进方向已全部实现并合入 `feat/builtin-anthropic-bridge`：

| 优先级 | 编号与能力 | 状态 | 关键实现与提交 |
|---|---|---|---|
| **P0** | 1–2. 独立搜索引擎常态化 & `auto` 稀疏结果补漏 | 已落地 | `79d1056`：无 `domain` 限制下 SearXNG 结果稀疏时按需触发备用后端补齐并按 URL 去重合并。 |
| **P1** | 3. 搜索可观测性与工具卡片后端徽章 | 已落地 | `79d1056`、`33ae53d`：工具回执记录实际搜索后端、检索子模型、缓存命中与跳转还原率；前端 `ToolDetail` 展示实际搜索后端徽章。 |
| **P1** | 4. 并发同查询去重（In-flight Coalescing） | 已落地 | `79d1056`：带引用计数的在途 `web_search` / `web_fetch` 请求合并，单个调用中止不误杀其他并发调用。 |
| **P1** | 5–6. `web_fetch` 发布日期提取与站点短时冷却 | 已落地 | `79d1056`：HTML 解析提取 `publishedDate`（Open Graph / JSON-LD / `<time>`），并对 403/反爬与连续超时主机做短时失败冷却。 |
| **P2** | 7. 设置页高级搜索配置与连通性测试 | 已落地 | `40e16f6`：支持 `preferredDomains`、`blockedDomains` 与 `POST /api/config/web-search-test` 一键测速连通性。 |
| **P2** | 8. 主模型推理耗时治理 | 已落地 | `0844661`（及后续 `142a7c4`、`a8f4a9a`）：Gemini 3.x `thinkingLevel` / Gemini 2.5 `thinkingBudget` 映射、模型档位继承、速度提示及 `effort: 'off'` 关思考开关，详见 [2026-12-02-deepseek-adapter-thinking-and-model-picker.md](./2026-12-02-deepseek-adapter-thinking-and-model-picker.md)。 |

---

## 验证与回退

- **自动化验证**：`tests/gateway-search.test.ts`、`tests/run-mcp-tools.test.ts`、`tests/web-fetch.test.ts` 全量通过；`npm run check`、`npm run check:headers`、`npm run build` 全绿。
- **真实模型验证**：通过运行 `df221381` 在真实 Electron + Gemini API 链路验证首轮 5 路并发、单次 3.5s–5.1s 返回、一手官网排序置顶。
- **回退路径**：改动隔离在 `server/gateway-search.ts`、`server/web-fetch.ts`、`server/modules/runs/mcp-tools/` 与前端设置/工具徽章展示层，无破坏性数据库迁移；可按提交粒度独立回退。
