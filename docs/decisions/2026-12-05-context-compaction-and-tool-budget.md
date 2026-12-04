# 模型上下文真实能力压缩与原生 MCP 工具预算收敛

## 问题与范围

在长会话 `239892c6-3d7f-4d68-b707-c903438b9905`（模型 `agent-plan:ark-code-latest`，直连网关 `https://ark.cn-beijing.volces.com/api/plan`，执行器 `native-v1`）的诊断取证中，SQLite 运行记录与 SDK JSONL 暴露出四类叠加问题：

1. **自动压缩在未知/中窗口模型上彻底失效**：[atelier.sqlite](../../.data/atelier.sqlite) 中 `86fb8f8f` 的 `contextUsage` 实报 `model: "ark-code-latest"`、`usedTokens: 148,615`，而 `windowTokens: 1,000,000`（`free_space: 818,385`）。同期显式标 1M 的 `gemini-3.8-flash` 因下发了 `CLAUDE_CODE_AUTO_COMPACT_WINDOW=786432` 反而只有 `windowTokens: 786,432`。原因在于 `autoCompactWindowForProfile()` 仍基于旧版 SDK“缺省 200K”的假设，对 `contextWindow <= 200_000` 或 `undefined` 返回 `undefined`，导致锁定 SDK `0.3.332` 将未知模型按 1M 窗口处理、直至 ~967K 才触发压缩。最终会话 `d13ffa1b` 累计 176 轮、0 次压缩，膨胀至 `215,215` tokens，撞上方舟 >190K–200K 的 TTFT 延迟悬崖（30–150 秒/次）。
2. **每轮固定 MCP 工具 schema 负担过高**：同份快照中 `mcp_tools` 占 `8,881 tokens`（27 个工具合计 `26,147` 字符），其中 6 个定时任务工具就占 `12,029` 字符（46%），另有 `mcp__atelier__web_fetch` 与 `native-v1` 原生 `WebFetch` 重复。
3. **手动停止后重建上下文体积过大且丢失已发生轮次/token 统计**：`recentConversationContext` 上限为 96 KiB，停止 `bb25f637` 后下一轮 `adc91cd7` 首条消息注入 85,774 字符（~58K tokens）；且因未收到终态 `SDKResultMessage`，执行轨迹中的 `SDK 轮次` 与 `输入/输出 tokens` 均显示 `—`。
4. **缺少主动 `/compact` 入口**：前端会话命令和上下文弹窗均无压缩上下文操作，`stream-consumer` 亦未结构化记录 `system:compact_boundary`。

范围覆盖 `shared/providers/model-profiles.ts`、`shared/sessions/session-commands.ts`、`server/modules/runs/`、`server/http/sessions/command-routes.ts`、`server/infra/agent/session-checkpoint.ts`、`frontend/src/use-query/sessions/`、`frontend/src/features/chat/` 与 `frontend/src/features/inspector/`。不改动 SQLite 表结构，不引入新第三方依赖。

## 查阅来源与隔离实验

- **锁定 SDK 源码与接口**（`@anthropic-ai/claude-agent-sdk@0.3.332`：`sdk.d.ts`、`sdk.mjs`、`core.mjs`）：
  - 核对 `createSdkMcpServer({ alwaysLoad })`、`_meta['anthropic/alwaysLoad']`、`CLAUDE_CODE_AUTO_COMPACT_WINDOW` 及 `SDKCompactBoundaryMessage` 定义。
- **隔离真实 SDK 回环实验（2026-12-05，本机锁定 `0.3.332`）**：
  1. 传入 `CLAUDE_CODE_AUTO_COMPACT_WINDOW=160000` 时，`getContextUsage({ detail: 'summary' })` 实报 `rawMaxTokens: 160000`、`autocompact_buffer: 33000`（有效自动压缩触发点 = `W - 33,000`）。
  2. 在 `resume: sdkSessionId` 上以字面 prompt 发送 `/compact keep key facts`，SDK 原生执行手动压缩，依次发出 `system:compact_boundary`（含 `trigger: "manual"`、`pre_tokens`、`post_tokens`、`duration_ms`）与 `result:success`，随后 `getContextUsage` 反映压缩后计数。
  3. 在 `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` 条件下，即便设置 `alwaysLoad: false` 并在 `tools` 中包含 `ToolSearch`，SDK 仍将全部 20+ MCP 工具完整写入请求 `tools` 数组（`deferredNames: []`）。因此针对外部/非 Anthropic 网关，无法依赖 `defer_loading`，必须在 `buildRunMcpTools` 注册侧收敛。
- **成熟项目源码对照**：
  - **`openclaw/openclaw`（`main` 提交 `dd45d2b47bed364aba752c1a232c16d6140fa399`）**：
    - `src/plugin-sdk/provider-catalog-live-runtime.ts`、`src/plugin-sdk/provider-catalog-live-normalize.internal.ts`（`readLiveModelContextWindow`）：实时拉取厂商 `/models` 并跨顶层与 `capabilities`/`architecture`/`top_provider`/`model_info` 解析 11 类窗口字段，未上报时保持 `undefined`、不猜测硬编码值。
    - `src/agents/context.ts`、`src/agents/context-resolution.ts`、`src/agents/context-window-guard.ts`（`resolveContextWindowInfo`）：按 `(providerId, modelId)` 隔离缓存，区分 `modelsConfig`（配置覆写）→ `model`（动态发现/运行观测）→ `default`（`200_000` 兜底）并显式携带 `source` 溯源。
    - `extensions/volcengine/index.ts`、`extensions/volcengine/openclaw.plugin.json`：对 `/models` 未返回窗口的厂商通过开源元数据目录 **`models.dev`**（`"modelsDev": { "volcengine": "volcengine", "volcengine-plan": "volcengine-coding-plan" }`）水合真实 `limit.context` / `limit.input`。
  - **实测 `https://models.dev/api.json`（2026-12-05）**：返回 `6.74 MB` JSON（327 个提供方，支持 `ETag` 条件请求）；其中 `volcengine-coding-plan` 覆盖 14 个具名模型（如 `doubao-seed-2.1-pro` 实为 `1,024,000`、`doubao-seed-2.0-mini` 实为 `context: 256,000 / input: 224,000`、`glm-5.4` / `deepseek-v4.1-flash` 实为 `1,000,000`、`kimi-k3.1-pro` 实为 `1,048,576`），实证静态手写表极易过时失准；动态路由别名 `ark-code-latest` 不在目录内，保持未声明并由安全基线兜底。
  - **Claude Code CLI** 的 `CLAUDE_CODE_AUTO_COMPACT_WINDOW` 与 `/compact [focus]` 手动压缩语义（与本仓锁定 SDK `0.3.332` 直接对齐）。
  - **`openai/codex`** 对会话历史恢复采用有界窗口与摘要优先策略，避免将整段超长历史原样灌回新上下文。

## 候选对比

| 议题 | 候选方案 | 取舍结论 |
|---|---|---|
| 模型上下文窗口真源 | ① 在 `model-profiles.ts` 硬编码各厂商正则表 vs ② **零硬编码动态解析**（厂商 `/models` 实时发现 + `models.dev` 磁盘缓存/ETag 水合 + Provider 可选 `modelContextWindows` 覆写 + 显式 `[1m]`/`[200k]` 后缀 + 兜底 `200K`，全链路保留 `source` 溯源） | 选 ②（用户明确确认方案 2）。实测证明手写静态表与真实厂商规格偏差巨大；方案 ② 在所有支持 `/models` 的厂商走一手实时字段，在静态/无字段端点由 `models.dev` 精准补齐，离线或未知路由别名安全回落 `200K`。 |
| 自动压缩窗口 | ① 仅对 `> 200K` 设环境变量（现状） vs ② 由动态解析结果对**所有模型**显式下发单调非降的 `CLAUDE_CODE_AUTO_COMPACT_WINDOW`（`>=1M -> 786,432`、`200K..1M -> max(200K, floor(w*0.75))`、`<=200K -> max(4K, floor(w))`、未知 `-> 200K`） | 选 ②。现状已被 SDK `0.3.332` 默认 1M 窗口打破；单调映射避免 224K 反而小于 200K 的边界倒挂。 |
| MCP 工具瘦身 | ① 依赖 `alwaysLoad: false` + `ToolSearch` vs ② 在 `buildRunMcpTools` 去除 `native-v1` 重复的 `web_fetch`，并对 6 个定时任务工具在 `native-v1` 下按需挂载（项目已有定时任务 / 本轮为定时任务 / 用户输入含定时意图时挂载） | 选 ②。隔离实验证明 `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` 下 `ToolSearch` 不生效；按需挂载立省 `12,029` 字符（~46% MCP 体积），同时保留全部既有测试与显式定时任务创建能力。 |
| 主动 `/compact` | ① 仅支持直接续接活跃 SDK vs ② 中断后临时注入 `<prior_conversation>` 让普通对话总结 vs ③ **严格对齐 Claude CLI**：活跃 SDK 直接发原生 `/compact`；中断失去 `sdkConfigKey` 时用锁定 SDK 原生 `forkSession(upToMessageId)` 从最后已完成消息锚点切出干净 transcript 再执行原生 `/compact`；无已完成原生锚点或不兼容时以 `COMPACT_UNAVAILABLE` 拒绝 | 选 ③（用户明确确认「1 + 选项 A」）。方案 ② 会把旧历史原文作为普通 user 消息残留在新 SDK 会话中且无法产出原生 `compact_boundary`；方案 ③ 100% 沿用 Claude CLI 原生压缩管线，同时用系统压缩分割条（`CompactRunRow`）渲染。 |
| 重启恢复与中断统计 | ① 保留 96 KiB / 停止丢弃用量 vs ② `recentConversationContext` 收紧至 32 KiB，并在 `stream-consumer` 按唯一消息累计增量 `usage` 与轮次 | 选 ②。配合 24 KiB 结构化检查点，32 KiB 足以覆盖最近关键轮次，重启首轮体积降 ~65%；停止后执行轨迹不再显示空白 `—`。 |

## 结论与理由

1. **零硬编码的多层动态上下文窗口解析与溯源**：
   - 清空 `shared/providers/model-profiles.ts` 中 `MODEL_PROFILE_RULES` 的硬编码 `contextWindow`，仅保留协议兼容性特征与显式 `[1m]`/`[200k]` 后缀解析。
   - 新增 `server/modules/providers/context-window-fields.ts`，对齐 OpenClaw 跨顶层与嵌套对象（`capabilities`/`architecture`/`top_provider`/`model_info`/`limit`）提取全部主流上下文窗口字段，覆盖 `openai-models`、`google-models`、`shunt-routes` 与 `magpie`；未上报时保持 `undefined`。
   - 新增 `server/modules/providers/models-dev.ts`，以精简索引 + 原子写盘（`<dataDir>/cache/models-dev-index.json`）+ `ETag` 条件刷新（12h TTL，单飞去重，离线容错，单测默认隔离不碰外网）为未吐出窗口的端点水合真实 `limit.context`/`limit.input`（按 `baseUrl` 主机与路径优先匹配，如 `ark.cn-beijing.volces.com/api/plan` → `volcengine-coding-plan`）。
   - `ProviderEndpoint` 支持可选 `modelContextWindows` 覆写；运行启动前通过 `gateway.resolveContextWindow` 按 `suffix` → `config` → `provider` → `models-dev` → `default (200_000)` 推导 `resolvedContext` 并写入 `Run`，由 `RunEnvironment` 下发 `CLAUDE_CODE_AUTO_COMPACT_WINDOW`，同时在执行轨迹中透明展示当前压缩窗口与来源。
2. **原生 `/compact` 全链路贯通（严格对齐 Claude CLI）**：通过 `POST /api/sessions/:id/commands/compact` 派发字面 `/compact` 运行，并在 `resolveRunSdkResume` 中按原生语义处理两类场景：① 活跃可续接 SDK 直接执行原生 `/compact`；② 上一轮中断导致 `sdkConfigKey` 被清空时，调用 `forkSessionTranscriptInDirectory`（底层隔离调用锁定 SDK 原生 `forkSession(..., { upToMessageId })`）从最后已完成消息的兼容 `forkAnchor` 派生干净 transcript 后再执行原生 `/compact`。无可用原生上下文或锚点时不回退到伪提示词，直接返回 `409 COMPACT_UNAVAILABLE`。消费 `compact_boundary` 事件写入结构化 `sdk.compacted`，前端以 `CompactRunRow` 系统分割条与折叠摘要渲染，同时支持 `/` 菜单、输入框 `/compact` 与上下文弹窗触发，补齐中英文 i18n。
3. **原生模式 MCP 工具预算收敛**：`native-v1` 不重复注册 `mcp__atelier__web_fetch`，且仅在存在定时任务上下文或显式调度意图时注册 6 个定时任务工具；受控模式 (`!native`) 保持原样以维持完全兼容。
4. **恢复体积与中断统计**：`recentConversationContext` 上限调整为 32 KiB；`stream-consumer` 在未收到终态 `result` 时将已观测的唯一 `stream_event`/`assistant` 帧汇总为 `complete: false` 的增量 `usage` 并写入 `sdk.partial_summary` 事件供执行轨迹展示。

## 验证与回退条件

- **验证**：
  - 单元测试覆盖：`tests/models-dev-catalog.test.ts`（`models.dev` 解析、ETag 304、磁盘缓存、Volcengine/Zhipu/代理路由匹配、离线降级）、`tests/provider-llm-client.test.ts`、`tests/provider-endpoints.test.ts`、`tests/unified-model-providers.test.ts`、`tests/model-capabilities.test.ts`、`tests/session-checkpoint.test.ts`、`tests/run-mcp-tools.test.ts`、`tests/sdk-request-traces.test.ts` 与前端命令/上下文/轨迹测试。
  - 真实锁定 SDK `0.3.332` 回环测试：验证动态发现 / `models.dev` / 默认回落驱动的 `CLAUDE_CODE_AUTO_COMPACT_WINDOW`、`/compact` 发出 `sdk.compacted` 并刷新 `contextUsage`、手动停止保留部分 `usage` 与轮次、`native-v1` 纯代码对话不挂载定时任务工具与重复 `web_fetch`。
  - 全量门禁：`npm run check`、`npm run check:headers`、`npm run build`、`npm run build:desktop`、`npm test`。
- **回退**：无数据库迁移，全部改动局限在模型画像与发现层、`models.dev` 只读缓存目录、运行装配、会话命令路由与前端展示层；设 `ATELIER_MODELS_DEV_DISABLED=1` 可随时关闭 `models.dev` 拉取，亦可直接按提交回退。
