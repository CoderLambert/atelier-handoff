# 跨协议（Gemini / DeepSeek / OpenAI / 托管 Shunt）启用 MCP 渐进式延迟加载与外部工具可发现性治理

## 问题与范围

PR #275（`e406d4b4`）与 PR #277（`284d87a8`）接入了基于 `@anthropic-ai/claude-agent-sdk`（锁定版本 `0.3.358`）的 MCP 单工具渐进式披露（`alwaysLoad` / `searchHint` + `ToolSearch`），但当前门控 `supportsDeferredMcpToolLoading()` 仅对直连 `api.anthropic.com` 的 `anthropic-messages` 协议返回 `true`。当项目挂载外部 MCP（如自托管 Plane MCP 30 个工具）并使用主力非 Anthropic 路径时，暴露四类实际问题：

1. **门控阻断导致外部工具全量内联**：`google-gemini`、`deepseek`、`openai-chat`、`openai-responses`（内置 `anthropic-bridge`）及本机托管 `managed-shunt`（`http://127.0.0.1:<port>` → Codex OAuth `/backend-api/codex/responses`）均回退到 `alwaysLoad: true`，每轮请求固定携带 30+ 外部 MCP 工具完整 JSON Schema。
2. **协议桥与托管 Shunt 对 SDK `0.3.358` 真实延迟加载协议与 `/compact` 压缩后状态未对齐**：
   - `anthropic-bridge`（`request-converter.ts`）未剥离客户端预裁剪哨兵工具 `DeferredToolPlaceholder` 与未解锁 `defer_loading: true` 工具，且在 `convertToolResultOutput()` 中丢弃了 `ToolSearch` 返回的 `{ type: "tool_reference", tool_name }` 内容块，同时未兼容放开 `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` 后新增的实验性元数据块与会话中途 `role: "system"` 工具变更通知。
   - 本机 `shunt 0.66.2` 虽内置 `tool_search_native=false` 文本回退，但经回环实测发现其在 `/compact` 压缩后因历史 `tool_reference` 被清除而误删已解锁工具。
3. **外部 MCP 在延迟加载下的检索盲区与审批注解隐患**：外部工具原注册名为无语义 `external_${serverIndex}_${toolIndex}` 且 `searchHint` 退化为固定通用串，首轮 `<system-reminder>` 与 `ATELIER_MCP_INSTRUCTIONS` 均未暴露已挂载服务/动作线索；同时跨项目共享 MCP（`shared === true`）强制人工审批，不能盲打 `readOnlyHint: true`。
4. **DeepSeek 非 V4 思考模型多跳工具调用空思考兜底**：`@ai-sdk/deepseek` 对非 V4 思考模型（如 `deepseek-reasoner`）仅在存在 `reasoning` 分片时序列化 `reasoning_content`，`ToolSearch` 增加一跳工具调用后若偶发空思考或冷恢复缺失 `thinking` 块，易触发上游 `400 Missing reasoning_content`。

改动范围覆盖：`shared/providers/providers.ts`、`server/modules/providers/`（`resolver.ts`、`anthropic-bridge.ts`、`bridge/`）、`server/modules/gateway/managed/shunt-request-ids.ts`、`server/modules/runs/`（`run-environment.ts`、`mcp-tools/`、`sdk/controlled-approval.ts`）及对应单元测试。不涉及数据库迁移，不引入新第三方依赖。

## 查阅来源与隔离实测

1. **项目锁定 `@anthropic-ai/claude-agent-sdk@0.3.358` 源码与本机 SSE 回环抓包（2026-12-31）**：
   - 核查 `sdk.d.ts`、`core.mjs`（`createSdkMcpServer` / `tool` 的 `_meta['anthropic/alwaysLoad']` 与 `_meta['anthropic/searchHint']`）及 `bridge.mjs` 实验内容块注册表（`tool_reference`、`tool_addition`、`tool_removal`、`mid_conv_system`、`connector_text`、`compaction`、`mcp_tool_use`、`mcp_tool_result`、`tool_search_tool_result` 等）。
   - **隔离实验 A（环境变量优先级）**：在 `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` 下，无论设 `ENABLE_TOOL_SEARCH=true` 还是 `ENABLE_TOOL_SEARCH=force`，SDK 均剥离 `ToolSearch` 并全量内联所有 MCP 工具（`deferredTools = 0`）；取消 `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` 并设 `ENABLE_TOOL_SEARCH=true` 后，`claude-sonnet-4-5`、`gemini:gemini-2.5-pro`、`gpt-6.1-sol` 与 `deepseek:deepseek-reasoner` 全部激活客户端 `ToolSearch`。
   - **隔离实验 B（SDK `0.3.358` 线协议与 `/compact` 行为）**：
     - 首轮 `tools[]` 不携带未解锁的外部工具，仅注入哨兵 `{ name: "DeferredToolPlaceholder", defer_loading: true }`，未解锁工具名列表由客户端写入首条 `user` 消息 `<system-reminder>`；`ToolSearch` 本身为无 `type` 字段的标准客户端工具（全程默认 `auto` 调度，不发强制 `tool_choice`）。
     - `ToolSearch` 命中后，下一轮 `tool_result.content` 内含 `{ type: "tool_reference", tool_name }`，同时 `tools[]` 追加命中工具（仍带 `defer_loading: true`）。
     - 执行原生 `/compact` 后，下一轮 `messages[]` 不再含 `tool_reference` 或 `tool_use` 块，但 `tools[]` 仍保留已解锁工具（`defer_loading: true`）+ `DeferredToolPlaceholder`，并在 `messages[]` 末尾追加 `role: "system"` 的中段工具变更提示。
     - 子代理（`atelier-explore`）显式白名单不含 `ToolSearch` 与延迟工具，抓包确认子代理请求既无 `ToolSearch` 也无延迟工具 `<system-reminder>`。
2. **本机 `shunt`（`0.66.2`）二进制真实请求回环实验（2026-12-31）**：
   - `kind = "responses"` 默认解析 `tool_search_native=false`，常规轮次可剔除未引用 `defer_loading` 工具并将 `tool_reference` 展开为包含 `Description` 与 `Parameters` 的文本。
   - **复现缺陷**：向 `shunt 0.66.2` 发送上述 `/compact` 后的真实请求体时，`shunt` 因仅扫描 `messages[]` 中的 `tool_reference`，将已解锁工具从转发 `tools[]` 中误删（仅剩 `Read` 与 `ToolSearch`），同时仍把 `"The following tools were added mid-conversation..."` 转为 `developer` 消息发给上游。
3. **跨厂商 SDK 适配器源码核对**：
   - `@ai-sdk/deepseek`（`src/chat/convert-to-deepseek-chat-messages.ts:369`）：V4 模型缺失 `reasoning` 时回填 `''`，非 V4 模型置 `undefined`。
   - `@ai-sdk/google` 与 `@ai-sdk/openai`：Prompt Cache 均按 `[system, tools, messages...]` 前缀匹配。

## 候选对比与 5 分钟红队预审

| 议题                               | 候选方案                                                                                                                                                                                                                                                 | 取舍结论                                                                                                                                                                                                                                               |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 托管 `shunt`（Codex 订阅）接入方式 | **2A**：直接放行 `managedGateway` 依赖 `shunt 0.66.2` 内置翻译 vs **2B**：在 Atelier 本机回环转发层（`openManagedShuntRequestIds`）复用与 `anthropic-bridge` 同源的纯函数先行剥离 `DeferredToolPlaceholder` / `defer_loading` 并展开 `tool_reference`    | **选 2B**。实测证实 `shunt 0.66.2` 在 `/compact` 后会误删已解锁工具；2B 将 Bridge 与 Shunt 收口到同一可单测纯函数，零依赖上游与用户自定义 `shunt.toml`，且在 `deferredToolLoading=true` 时强制无条件经过回环层（启动失败 fail-closed，禁止裸连回退）。 |
| 内置 Bridge 协议门控范围           | ① 仅默认开启 `google-gemini` / `openai-*` 而排除 `deepseek` vs ② **所有内置 Bridge 协议（含 `deepseek`）统一默认开启**，并在 `ProviderEndpoint` 提供可选 `deferredToolLoading?: boolean` 端点级覆盖与全局环境变量开关                                    | **选 ②**。抓包证实 `deepseek-reasoner` 在 `ENABLE_TOOL_SEARCH=true` 下 `thinking` 重放完整且 `ToolSearch` 不触发强制 `tool_choice`；统一策略心智最简，叠加空思考兜底与端点级开关即可兼顾本地弱小模型。                                                 |
| 外部 MCP 工具命名与检索提示        | ① 维持无语义 `external_0_0` 仅补 `searchHint` vs ② 保留唯一索引前缀并追加清洗截断后的语义后缀 `external_${s}_${t}_${server}_${tool}`（完整名 `<= 64` 字符），同步补齐清洗后 `searchHint`、动态服务摘要 `instructions` 及 `!shared` 条件化 `readOnlyHint` | **选 ②**。全仓核查无前后端硬编码依赖旧名；语义后缀让所有模型在首轮 `<system-reminder>` 中直接看清外部工具归属与动作，一步 `ToolSearch("select:...")` 精确解锁。                                                                                        |

**红队预审四问结论**：

1. **无过度抽象**：仅新增一个纯函数模块 `server/modules/providers/bridge/deferred-tools.ts`，Bridge 与 Shunt 回环层直接调用。
2. **资源生命周期唯一**：Shunt 回环代理与 `openAnthropicBridge` 均绑定单次运行的 `AbortSignal` 并由 `RunEnvironment.dispose()` 统一 `closeAllConnections()`；请求体读取统一受 `MAX_REQUEST_BODY_BYTES`（32 MiB）保护，响应保持 `pipeline` 流式透传不缓冲 SSE。
3. **无权限/审批绕过**：`controlled-approval.ts` 对带 `agentID` 的子代理显式拒绝 `ToolSearch`（与 `hooks.ts` 白名单双重闭环）；跨项目共享外部 MCP（`shared === true`）严禁标注 `readOnlyHint: true`；`searchHint` 剥离控制字符、双向覆盖符与 `[<>]` 并截断，动态 `instructions` 仅输出受正则约束的 `server.name` 与工具数量。
4. **缓存稳定性**：不按字母序重排 `tools[]`（保持头部常驻工具顺序不变）；会话中途出现在 `messages[]` 内部的 `role: "system" | "developer"` 原位转为 `user` `<system-reminder>` 消息，避免篡改顶层 `system` 引发整段缓存雪崩。

## 结论与实施要点

1. **共享纯函数 `rewriteDeferredAnthropicPayload(rawBody)`**：
   - 始终移除 `DeferredToolPlaceholder`；当请求含 `DeferredToolPlaceholder`（SDK `0.3.358` 预裁剪模式）时保留其余已由客户端解锁的工具并移除 `defer_loading` 字段；当不含该哨兵（旧式全量 `defer_loading: true` 模式）时按 `tool_reference`、`tool_use` 与 `<tools-used-before-summary>` 派生解锁集过滤。
   - 将 `tool_reference` 展开为 `<functions><function>{"name":...,"description":...,"parameters":...}</function></functions>` 文本，并对指向未解锁工具的 `tool_choice` 安全回落 `auto`。
   - 同时接入 `normalizeAnthropicBridgeRequest`、`/v1/messages/count_tokens` 与 `openManagedShuntRequestIds`。
2. **门控、实验块容错与 DeepSeek 兜底**：
   - `supportsDeferredMcpToolLoading` 默认对官方 `api.anthropic.com`、所有非 `anthropic-messages` 内置 Bridge 协议及经 `isVerifiedManagedShuntGateway` 验明正身的托管 Shunt 返回 `true`；尊重 `ENABLE_TOOL_SEARCH=false|0`、`ATELIER_ENABLE_MCP_DEFERRED_LOADING=0|1` 及 `ProviderEndpoint.deferredToolLoading`。
   - `request-converter.ts` 兼容 SDK 实验性元数据块（不误抛 400）、保护中段 `system` 消息不污染顶层缓存前缀，并在 DeepSeek 思考模式下为缺失 `reasoning` 的 `tool-call` 历史助手消息补齐空 `reasoning` 分片。
3. **外部 MCP 可发现性与安全边界**：
   - 外部工具名改为 `external_${serverIndex}_${toolIndex}_${serverSlug}_${toolSlug}`（含 `mcp__atelier__` 总长 `<= 64`），补齐 `sanitizeMcpSearchHint`、`!shared` 条件化 `readOnlyHint: true` 与动态外部服务摘要 `instructions`。

## 验证与回退条件

- **验证**：以 TDD 红绿循环先编写失败单测（覆盖 `DeferredToolPlaceholder`、`tool_reference` 富文本展开、`/compact` 后防重锁、中段 `system` 缓存前缀保护、实验块不抛 400、DeepSeek 空思考回填、托管 Shunt 脱离 `requestTraces` 的回环改写与 `Content-Length` 重算、门控矩阵、外部 MCP 语义命名/`searchHint` 清洗/`!shared` `readOnlyHint` 及子代理 `ToolSearch` 拒绝），修复至全绿并通过 `tsc --noEmit`、`npm run check:architecture`、`npm run check:type-safety`、`npm run check:knip`、`npx oxlint`、`npx oxfmt --check` 与 `npm run check:headers -- --base main`。
- **回退**：无持久化数据结构变更；运行时设置环境变量 `ATELIER_ENABLE_MCP_DEFERRED_LOADING=0`（或单端点配置 `deferredToolLoading: false`）即可即时回退为全量常驻加载并恢复 `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1`。
