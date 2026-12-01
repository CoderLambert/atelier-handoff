# 联网搜索性能与质量优化方案及演进方向

## 背景与问题基线

在内置 Anthropic 回环协议桥（[2026-12-01-builtin-anthropic-bridge.md](./2026-12-01-builtin-anthropic-bridge.md)）与运行时代理传播（`db1b29e`）打通 Google Gemini 直连后，真实场景的多厂商近期新闻检索（主模型 `google-gemini:gemini-3.8-flash`，`webSearch.provider = "model"`）出现了明显的延迟瓶颈。

基于 `.data/atelier.sqlite` 中真实运行 `bcfc99a7-2240-4a25-a701-84a97f5444a4` 的端到端采样，基线问题清晰暴露：

1. **只读 MCP 工具被迫全串行**：`web_search`、`web_fetch` 等未声明 MCP `annotations.readOnlyHint`，Claude Agent SDK 默认按有副作用工具逐个串行执行。第 1 批 5 次搜索耗去 74.7s，第 2 批 3 次搜索耗去 41.2s，工具阶段合计 **125.4s**。
2. **Gemini 3.x 思考控制参数失效且模型过重**：旧代码对所有 Gemini 模型统一发送 `thinkingBudget: 0`（Gemini 2.5 参数），在 `gemini-3.8-flash` 上未降思考；同时检索阶段直接复用主对话模型（`gemini-3.8-flash` 最低仅支持 `thinkingLevel: 'low'`，不支持 `minimal`），单次搜索高达 **10.8s – 21.6s**（均值 14.5s）。
3. **来源信息密度偏低与跳转还原损耗**：每个 `groundingChunk` 仅保留第 1 段 `groundingSupports` 文本（平均 83 字符）；跳转还原先试 `HEAD` 再试 `GET` 存在多余 RTT；且超时收得过窄（1.5s）会在代理链路下大量丢弃一手官网链接。
4. **长尾与回退不均衡**：`web_fetch` 单次超时 15s，个别无响应站点会拖住整批并发；`auto` 模式下 SearXNG 不可用缺少失败冷却，且 Tavily / Brave 报错未自动降级至模型托管搜索。

---

## 本轮已落地优化方案（提交 `87d1b02`）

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

## 验证与回退

- **自动化验证**：`tests/gateway-search.test.ts`、`tests/run-mcp-tools.test.ts`、`tests/web-fetch.test.ts` 共 **31/31 通过**；`npm run check`、`npm run build` 全绿。
- **真实模型验证**：通过运行 `df221381` 在真实 Electron + Gemini API 链路验证首轮 5 路并发、单次 3.5s–5.1s 返回、一手官网排序置顶。
- **回退路径**：本轮改动完全隔离在 `server/gateway-search.ts`、`server/web-fetch.ts` 与 `server/modules/runs/mcp-tools/`，无数据库结构或外部契约破坏；单条 `git revert 87d1b02` 即可无损回退。

---

## 后续可进一步补充的方向

当前 `df221381` 中，76.1s 总耗时里搜索工具仅占 **9.4s（12%）**，其余 **67.3s（88%）** 在主模型推理与撰写。后续可按优先级从以下 5 个方向继续演进：

### P0：独立搜索引擎常态化与混合补漏
1. **优先启用纯搜索后端（Tavily / Brave / 本地 SearXNG）**：纯 HTTP 搜索单次 0.5s–2s，且原生返回**完整文章标题**与 **`publishedDate`**（弥补 Gemini Grounding 只有裸域名、缺发布日期的天然短板）。
2. **`auto` 模式可选「稀疏结果补漏」**：当开网检索（无 `domain` 限制）走 SearXNG 仅返回 1–2 条低相关结果时，可增加策略开关或按需触发备用后端补齐并按 URL 去重合并（注意仅在结果明显不足时触发，避免拖慢正常秒级查询）。

### P1：搜索可观测性与执行轨迹诊断
3. **工具回执增加轻量元数据（仅诊断视图展示）**：在运行诊断 / 工具记录中标明每次 `web_search` 实际使用的后端（`searxng` / `tavily` / `brave` / `google-gemini`）、实际检索子模型（如 `gemini-3.5-flash-lite`）、是否命中缓存、以及 `vertexaisearch` 跳转还原成功率（`resolved / total`），方便一眼排查某次变慢或少结果的原因。
4. **并发同查询去重（In-flight Coalescing）**：并发开启后，若同一轮多个子代理或主模型重复发起相同 `web_search` / `web_fetch` 请求，可增加带引用计数的在途请求合并（确保单个调用取消不会误取消其他并发调用）。

### P1：`web_fetch` 抓取质量与日期提取增强
5. **正文提取保留发布日期与结构化元信息**：在 `server/web-fetch.ts` 解析 HTML 时，顺带提取 `<meta property="article:published_time">`、JSON-LD `datePublished`、`<time datetime>` 等字段，作为 `publishedDate` 返回，帮助主模型在核对新闻/版本发布时间时减少误判。
6. **站点友好度与防挂死策略**：对常见返回 403/反爬的站点（如 Reddit、部分付费墙）或连续超时域名做短时失败记忆与明确错误提示，引导模型直接改抓一手官网或其他来源。

### P2：用户可配置搜索策略与主模型减负
7. **设置页补充高级搜索选项**：支持用户在「设置 → 网页搜索」显式查看/覆写检索子模型（`webSearch.model`）、配置偏好域名白名单或屏蔽低质域名列表，以及一键测试当前搜索后端连通性与延迟。
8. **主模型推理耗时治理**：当前 88% 耗时集中在主模型推理；后续可为纯信息检索/摘要类会话提供更直观的推理深度快捷档位（例如在输入区快速切 `low` / `medium`），在保证核验准确的前提下把端到端整轮进一步压进 **30–45 秒**。
