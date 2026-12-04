# 语音识别提供商能力边界与绑定校验

## 问题与范围

语音识别（STT）设置卡片的「复用已有模型提供商」下拉只按「是否启用」过滤，把全部已启用 Provider 都列了出来，包括 `anthropic-messages`（火山 Agent Plan）与 `deepseek` 协议的聊天模型提供商——它们没有音频转写接口，选中后服务端 `inferProtocolFromProvider` 又把任何非 Gemini Provider 一律当作 OpenAI Whisper，运行时才以协议错配失败。同时发现 auto 模式下 Gemini 解析器会吞掉用户为本地 Whisper 配置的自定义 `baseUrl/model`，返回「Gemini 协议 + Whisper 地址」的错配目标。

目标：让 STT 提供商选择与真实协议能力严格对应，聊天类提供商不出现在下拉中；历史脏配置显式报错而非静默错路；保持本地 Whisper 自定义路径与已保存配置可用。

## 查阅来源

- 既有实现：`server/modules/voice/transcribe.ts`（Gemini `generateContent` 与 OpenAI `/audio/transcriptions` 两种转写协议）、`shared/providers.ts` 的 `voiceSttProtocols`（`auto/google-gemini/openai-whisper`）与 `providerProtocols`。
- 同构先例：`server/gateway-search.ts` 的 `listHostedSearchProviders()`（2026-12-03 联网搜索显式提供商选择），服务端作为能力事实的唯一来源，UI 只消费清单。
- 用户真实配置（只读 SQLite）：`voiceStt = { protocol: 'auto', baseUrl: 'http://127.0.0.1:8000/v1', model: 'qwen3-asr-1.7b' }`，本机 Whisper 服务实测 HTTP 200。

## 候选对比

1. 仅在前端过滤提供商：服务端仍可被绕过（旧配置/直接 PATCH），且协议知识双写会漂移。否决。
2. 服务端能力清单 + 保存校验 + 运行时守卫，UI 只渲染清单（选择）。
3. 为聊天提供商增加「模拟转写」适配：超出范围且厂商无对应 API。否决。

## 结论与理由

### 能力契约（`server/modules/voice/transcribe.ts`）

- 明确 STT 兼容协议集合：`google-gemini`、`openai-responses`、`openai-chat`；导出 `isVoiceSttCompatibleProvider()` 与严格映射 `sttProtocolForProvider()`（不兼容即抛 `STT_UNAVAILABLE`，替代旧的「非 Gemini 即 Whisper」默认推断）。
- 导出 `listVoiceSttProviders(config)`：已启用、协议兼容且当前密钥可用（`authScheme: none` 或 token 非空）的 Provider 清单，作为设置页下拉的唯一数据来源。
- `resolveVoiceSttTarget()` 增加前置守卫：`providerId` 指向不存在/停用/不兼容提供商，或显式 STT 协议与 Provider 协议不一致时，抛结构化 `STT_UNAVAILABLE` 并给出可操作文案，不再静默回退。
- 修复跨协议污染：解析器新增 `useCustomBaseUrl` 选项。auto 回退与已绑定 Provider 路径不消费用户的自定义 `baseUrl`（端点归 Provider 所有）；自定义地址/模型只在「不绑定」路径生效，使本地 Whisper 在 auto 下稳定解析为 `openai-whisper` 协议目标。

### 配置链路

- `GatewayService.configInfo()` 下发 `voiceSttProviders`；`update()` 持久化前校验 `providerId` 必须命中启用且兼容的 Provider，且与显式协议匹配，否则 `INVALID_VOICE_STT`。
- `ConfigInfo` 增加 `voiceSttProviders` 类型；设置卡片改用该清单，按当前协议进一步收窄选项；历史失效绑定显示告警条（`voiceSttLinkedProviderStale`），提示重新选择或「不绑定」。
- 纯函数模块 `frontend/src/features/inspector/voice-stt-options.ts` 承载协议映射、选项收窄与陈旧判定，配 node 单测。

### 语音能力边界

- 本应用当前只有 STT（转写），没有 TTS 代码路径；方舟套餐中的 TTS/ASR 模型不通过本设置接入。STT 与联网搜索、聊天模型三条能力线各自维护独立的 Provider 清单（`listVoiceSttProviders` / `listHostedSearchProviders` / 聊天模型目录），互不引用，避免再次混淆。

## 验证和回退

- 新增 `tests/voice-stt.test.ts`（6/6）：兼容性辅助函数、清单三重过滤、Gemini/OpenAI/本地 Whisper 正常解析、聊天协议/失效 ID/协议不匹配硬错误、auto 模式 Whisper 地址不再被 Gemini 吞掉、GatewayService 持久化校验与清单下发。
- 回归 `tests/telegram-upgrade.test.ts` 8/8（含既有 Groq Whisper 与 GEMINI_API_KEY 回退用例）；前端 `voice-stt-options` 等单测 7/7；`check:i18n/ui/headers/architecture/query`、前后端 tsc、Prettier、`npm run build` 通过。
- 真实配置离线验证：当前唯一启用的 agent-plan 不进入 STT 清单；运行时目标正确解析为 `openai-whisper → http://127.0.0.1:8000/v1 / qwen3-asr-1.7b`，与本机 200 的 Whisper 服务一致。
- 回退：移除 `providerId`（改为「不绑定」）即回到自定义地址/环境变量路径；代码回退为删除新增守卫与清单函数，旧配置字段均为可选，无数据迁移。

## 关联

- 同日前置：[2026-12-03-explicit-hosted-search-provider.md](./2026-12-03-explicit-hosted-search-provider.md)（联网搜索侧同构的显式提供商选择）。
