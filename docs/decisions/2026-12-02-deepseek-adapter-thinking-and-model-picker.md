# 多厂商协议解耦适配、DeepSeek 接入、思考控制与模型选择器重构

## 背景与范围

在内置 Anthropic `/v1/messages` 回环协议桥（[2026-12-01-builtin-anthropic-bridge.md](./2026-12-01-builtin-anthropic-bridge.md)）落地后，随着 Google Gemini、OpenAI、DeepSeek 等多厂商同时接入，早期将厂商差异散落在 `anthropic-bridge.ts` 与 `ai-sdk-transports.ts` 的写法已难以维护；同时用户侧出现三类明确痛点：

1. **DeepSeek 协议与思考控制不一致**：通过兼容层直连 `/anthropic` 无法稳定控制深度思考开关与推理档位，且缺少端到端思考过程折叠展示。
2. **模型选择器信息密度低且存在误报/重复**：原单栏下拉缺少厂商分组、使用频次与准确能力标签，部分聚合网关或 Google `/v1beta/models` 还会混入非对话模型（如 `tts`、`image`、`lyria`、`robotics`、`gemma`）或跨网关重复项。
3. **推理耗时治理缺少直观关闭入口**：模型思考档位缺少 `off`（关闭思考）选项，且 Claude Code CLI 省略请求体 `thinking` 字段时，桥接层无法获知当前运行的思考偏好。

本阶段改动（提交 `88cb816`、`0844661`、`142a7c4`、`c31aa0c`、`4449676`、`bdc2133`、`a8f4a9a`）覆盖以下范围：

- **多厂商解耦适配层**：`server/modules/providers/adapters/{types,google-gemini,openai-common,openai-chat,openai-responses,deepseek,registry}.ts`、`server/modules/providers/anthropic-bridge.ts`、`server/modules/providers/ai-sdk-transports.ts`
- **思考过程采集、展示与关闭控制**：`shared/ordered-transcript.ts`、`server/run-transcript.ts`、`server/modules/runs/run-transcript-ledger.ts`、`server/modules/runs/agent-runtime-adapter.ts`、`server/modules/runs/run-environment.ts`、`frontend/src/features/chat/{ordered-transcript-model.ts,ordered-run.tsx,chat.css}`
- **模型发现、严格能力边界与双栏选择器**：`shared/models.ts`、`server/modules/providers/discovery.ts`、`server/modules/gateway/service.ts`、`frontend/src/features/chat/{model-picker-model.ts,model-picker.tsx}`

---

## 核心架构与设计决策

### 1. 基于 `ProviderAdapter` 注册表的厂商解耦与 `@ai-sdk/deepseek` 独立接入（`88cb816`）

- 抽象统一 `ProviderAdapter` 契约，将各厂商专属行为（模型实例化、工具 JSON Schema 清洗、桥接请求参数覆盖、单轮 `providerOptions`、运行期会话状态与用量缓存提取）按协议拆分为独立模块并通过 `adapters/registry.ts` 注册分发，桥接器主干不再包含厂商 `if/else` 分支。
- 新增 `deepseek` 协议并接入官方 [`@ai-sdk/deepseek`](https://ai-sdk.dev/providers/ai-sdk-providers/deepseek)（`3.0.93`），同时补齐单轮 `DeepSeekTransport`：
  - `normalizeDeepSeekBaseUrl` 自动归一化根路径或 `/anthropic` 后缀至 `/v1`；
  - 思考模式下自动省略 `temperature` / `topP` 并将强制 `toolChoice` 降级为 `auto`，规避上游参数冲突；
  - 从 `providerMetadata.deepseek.promptCacheHitTokens` 提取缓存命中统计。

### 2. 思考过程端到端持久化、折叠 UI 与 `effort: 'off'` 开关（`88cb816`、`0844661`、`142a7c4`、`a8f4a9a`）

- **采集与隔离**：在 `RunTranscript` 与 `run-transcript-ledger.ts` 中捕获并持久化模型 `thinking` 块，流式与历史回放均以独立折叠区块渲染（`ordered-run.tsx`）；思考正文不拼入最终回复 `message.text`，也不外发至 Telegram 通道。
- **推理深度映射与速度提示**（`0844661`）：按模型代际将 `output_config.effort` 映射为 Gemini 3.x `thinkingLevel` 与 Gemini 2.5 `thinkingBudget`，模型发现阶段继承 `ModelProfile.supportedEfforts`，前端选择器附带耗时/速度提示。
- **可关闭思考 (`effort: 'off'`) 与桥接直传**（`142a7c4`、`a8f4a9a`）：
  - `reasoningEfforts` 扩展为 `['off', 'low', 'medium', 'high', 'xhigh', 'max']`，模型能力新增 `thinkingControl: 'toggleable' | 'always-on' | 'unsupported'`；
  - `agent-runtime-adapter.ts` 将 `effort === 'off'` 映射为 SDK `thinking: { type: 'disabled' }`；
  - `run-environment.ts` 将本次运行的 `config.effort` 作为 `defaultEffort` 传入 `openAnthropicBridge`，确保即使 Claude Code CLI 未在 `/v1/messages` 请求体携带 `thinking` 字段，DeepSeek 与 Gemini 适配器仍会强制下发关闭思考（`thinking: { type: 'disabled' }` / `thinkingBudget: 0`）。

### 3. 双栏模型选择器、能力「宁缺毋滥」与严格模型过滤（`142a7c4`、`c31aa0c`、`4449676`、`bdc2133`）

- **双栏模型选择器重构**（`142a7c4`）：`ModelPicker` 改版为顶部操作栏（刷新、手动输入）+ 搜索框 + 左侧服务商分组及计数 + 右侧双行模型卡片，支持按本地使用频次优先排序。
- **能力徽章「宁缺毋滥」原则**（`c31aa0c`）：
  - 在 `discovery.ts` 解析聚合网关原生多模态字段（`architecture.input_modalities`、`modalities.input`、`supports_vision`）以及 Google `/v1beta/models` 原生 `thinking` 布尔字段；
  - 收缩 Gemini `ModelProfile` 静态推断规则至已验证通用对话系列，不对专用或预览模型猜测 `reasoning` / `imageInput`；
  - 卡片仅展示高置信度能力徽章（`推理`、`识图` 与 API 明确声明的上下文窗口 / `PDF` / `音视频`），宁可留空也不误标。
- **跨网关去重与分组隔离**（`4449676`）：
  - `server/modules/gateway/service.ts` 过滤带 Provider 前缀的默认占位项并按 `id` 去重；
  - `model-picker-model.ts` 为服务商分组键增加命名空间（`provider:<id>`、`magpie`、`shunt`），消除同名冲突；右侧列表通过复合 key 与 `key={activeProvider}` 保证切换分组时重置滚动位置。
- **Google 非对话模型过滤**（`c31aa0c`、`bdc2133`）：
  - `isChatCapableGoogleModelId` 要求模型 ID 匹配 `^gemini-` 并排除 `tts`、`image`、`audio`、`native-audio`、`live`、`robotics`、`computer-use`、`deep-research`、`embedding`、`aqa`、`bison`、`gecko`、`learnlm`，自动过滤 `lyria-*`、`gemma-*`、`gemini-robotics-*`、`*-tts`、`*-image` 等不适用于主对话的模型。

---

## 验证与回退

- **自动化验证**：
  - 覆盖适配器单测（`tests/anthropic-bridge.test.ts`、`tests/provider-llm-client.test.ts`、`tests/provider-discovery.test.ts`、`tests/gateway-service.test.ts`）、前端模型选择器与转录单测（`frontend/src/features/chat/model-picker-model.test.ts`、`frontend/src/features/chat/ordered-transcript-model.test.ts`）；
  - 全量门禁：`npm run check`、`npm run check:headers`、`npm run build` 均通过。
- **真实链路验证**：配置 DeepSeek 为 `DeepSeek` 协议 + `https://api.deepseek.com` + `Bearer` 鉴权后，实测 `deepseek:deepseek-flash` 在 `effort: 'off'` 下不再输出思考过程，且模型列表去重、分组与非对话模型过滤均符合预期。
- **回退路径**：适配层、思考展示与模型选择器均为增量模块化改动，不破坏既有 `anthropic-messages` 直连与数据库结构，可按功能提交粒度独立回退。
