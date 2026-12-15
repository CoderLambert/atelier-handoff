# 决策：LLM 最终输出语音播报（TTS）与独立「语音」设置页

- 日期：2026-12-15
- 分支：`refactor/ui-desktop-ia`
- 状态：已采纳，按 Phase 1 → Phase 2 → Phase 3 分阶段实施

## 1. 问题与范围

当前 `atelier-handoff` 已具备通用语音转文字（STT）能力（`server/modules/voice/transcribe.ts` 与设置页「模型与网关 → 增强能力」中的 `VoiceSttSettingsCard`），但缺少助手最终回复的语音播报（TTS）能力；同时语音类配置散落在模型网关表单中，随着 TTS 的引入不再适合继续挤在网关标签页内。

本轮目标：
1. 在设置页新增独立 **「语音」(`voice`)** 分区（路由 `/settings/voice`，图标 `Volume2`），将新建的 **语音播报（TTS）** 与现有 **语音识别（STT）** 统一归拢管理。
2. 服务端接入两大 TTS 协议：**Google Gemini API TTS（`google-gemini`）** 与 **火山方舟 Agent Plan TTS（`volcengine-agent-plan`，Doubao Seed-TTS 2.0）**，复用 `ProviderSecretStore`（`0o600` 原子落盘）与已有模型提供商密钥关联机制。
3. 前端提供完整的最终输出播报交互：消息操作栏朗读按钮、Markdown 清洗与首段低延迟分片、全局单例播放器 + 预取队列 + 内存 LRU 缓存、输入区上方迷你播放条、自动播报守卫与顶栏临时静音开关，以及与语音输入/发送消息的互斥保护。

## 2. 查阅来源与事实边界

### 2.1 仓库现有实现（已读源码）
- `shared/voice.ts` 与 `shared/providers/providers.ts`：既有 `voiceSttConfigSchema` / `voiceSttConfigWireSchema`、`ProviderEndpoint` 安全 URL 校验（外网强制 HTTPS 且不含内嵌凭据/查询串，本地回环允许 HTTP）。
- `server/modules/providers/secret-store.ts`：`ProviderSecretStore` 通过 `VOICE_STT_SECRET_KEY = '__voice_stt:api_key'` 管理独立 0600 密钥，并在 `load()` / `prune()` 中豁免非 Provider ID 键。
- `server/modules/voice/transcribe.ts` 与 `server/http/voice-routes.ts`：使用 `withClientDisconnect(res, ...)` 传播客户端取消信号；`listVoiceSttProviders` 作为兼容提供商单源清单下发给前端。
- `server/modules/gateway/service.ts` 与 `server/http/settings/gateway.ts`：`GET /api/config` 下发布尔态密钥标记与兼容提供商清单；`PATCH /api/config` 统一做配置与密钥回滚式更新；`POST /api/config/voice-stt-test` 接受未保存草稿做连通性探测。
- `shared/providers/catalog/volcengine.ts`：已预置 `ark-plan`（别名 `agent-plan`/`volcengine-plan`/`volcengine-coding-plan`，`ARK_PLAN_BASE_URL = 'https://ark.cn-beijing.volces.com/api/plan'`）与 `volcengine`（`VOLCENGINE_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3'`）。
- `frontend/src/app/events.ts`：SSE 维护 `minLiveEventId`，并在 `event.type === 'run.finished'` 时分发运行完成通知，天然可用于隔离历史回放与断线重连。
- `scripts/checks/import-boundaries.mts`：`shared/` 根目录受 `ROOT_FILE_ALLOWLIST` 保护，新增共享模块应放 `shared/providers/` 等子目录并通过 `shared/voice.ts` / `shared/types.ts` 复导出；跨 feature 与 `app/` 到 feature 必须经各 feature 根 `index.ts(x)` 导入。

### 2.2 外部协议约束
1. **Google Gemini API TTS（`google-gemini`）**
   - 端点：`POST {baseUrl}/v1beta/models/{model}:generateContent`（默认 `baseUrl = https://generativelanguage.googleapis.com`，若传入值已含 `/v1beta` 则自动去重避免拼出双 `/v1beta`）。
   - 鉴权头：`x-goog-api-key: <API Key>`。
   - 默认模型：`gemini-2.5-flash-preview-tts`（允许自定义 `gemini-2.5-flash-tts`、`gemini-3.8-flash-lite-tts` 等）。
   - 请求体：`generationConfig.responseModalities: ["AUDIO"]`，`generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName`（预设如 `Kore`、`Puck`、`Zephyr`、`Charon`、`Aoede`），可选 `languageCode`；若配置风格提示词，写入 `generationConfig.speechConfig` 兼容字段/提示词前缀。
   - 响应格式：提取 `candidates[0].content.parts[].inlineData`；若 `mimeType` 为 `audio/L16`（裸 PCM，默认 24kHz 16-bit mono，支持从 `rate=NNNN` 参数解析采样率），服务端封装标准 44 字节 RIFF WAV 头后以 `audio/wav` 返回。
   - 语速：Gemini API 不提供服务端语速参数，由前端 `HTMLAudioElement.playbackRate` 控制。

2. **火山方舟 Agent Plan TTS（`volcengine-agent-plan`，Doubao Seed-TTS 2.0）**
   - 端点：默认 Agent Plan 专属语音路径 `POST https://openspeech.bytedance.com/api/v3/plan/tts/unidirectional`；通过 `gatewayMode: 'plan' | 'standard'` 支持切回标准域 `https://openspeech.bytedance.com/api/v3/tts/unidirectional`，亦支持自定义 `baseUrl`。严禁将聊天域名 `ark.cn-beijing.volces.com/api/plan` 直接拼为 TTS 端点。
   - 鉴权与资源头：`X-Api-Key: <API Key>`、`X-Api-Resource-Id: seed-tts-2.0`。
   - 音色约束：内置预设限定为 Seed-TTS 2.0 音色（如 `zh_female_vv_uranus_bigtts`、`zh_male_m191_uranus_bigtts`、`zh_female_xiaohe_uranus_bigtts`、`zh_male_taocheng_uranus_bigtts`、`en_female_dacey_uranus_bigtts`），避免混用 1.0 音色触发 `55000000`。
   - 请求体：`req_params.text`、`req_params.speaker`、`req_params.audio_params`（`format: "mp3"`、`sample_rate: 24000`、`speech_rate` 由倍速 `[0.75, 2.0]` 映射至 `[-50, 100]`），风格指令放入 `req_params.additions` JSON 字符串的 `context_texts: [stylePrompt]`。
   - 响应解析：逐块解析连续 JSON 对象（兼容换行分隔 NDJSON 与粘包连续 JSON），将 `code === 0` 且含非空 `data` 的 base64 音频解码拼接，直至 `code === 20000000` 结束帧；遇非零错误码（如 `45000010`、`55000000`）透出结构化错误码与可读说明。

## 3. 架构与接口设计

### 3.1 Shared 契约与纯函数
- `shared/providers/voice-tts.ts`：
  - `voiceTtsEngines = ['google-gemini', 'volcengine-agent-plan'] as const`
  - `voiceTtsGatewayModes = ['plan', 'standard'] as const`
  - `voiceTtsCodeBlockModes = ['skip', 'announce'] as const`
  - `voiceTtsConfigSchema`（严格表单提交校验）与 `voiceTtsConfigWireSchema`（`z.looseObject` 持久化前向兼容校验）：
    - `engine`: `'google-gemini' | 'volcengine-agent-plan'`（默认 `'google-gemini'`）
    - `providerId?`: 关联的模型提供商 ID
    - `gatewayMode?`: `'plan' | 'standard'`（火山方舟专用，默认 `'plan'`）
    - `baseUrl?`: 自定义端点（外网强制 HTTPS）
    - `model?`: 模型名（Gemini 默认 `gemini-2.5-flash-preview-tts`；火山默认 `seed-tts-2.0`）
    - `voice?`: 音色 ID（Gemini 默认 `Kore`；火山默认 `zh_female_vv_uranus_bigtts`）
    - `speed`: 语速倍速 `0.75 ~ 2.0`（默认 `1.0`）
    - `stylePrompt?`: 风格/情感提示词（≤ 200 字）
    - `language?`: 可选语言代码（如 `zh-CN`、`en-US`）
    - `autoPlay`: 自动播报总开关（默认 `false`）
    - `autoPlayMaxChars`: 长文本自动播报字数上限（`100 ~ 20000`，默认 `1500`）
    - `codeBlockMode`: `'skip' | 'announce'`（默认 `'skip'`）
    - `stripLinks`: 去除链接 URL 仅读锚文本（默认 `true`）
  - `voiceTtsSynthesizeRequestSchema`：`{ text, engine?, model?, voice?, speed?, stylePrompt?, language? }`
  - `voiceTtsTestResultSchema`：`{ ok, engine?, model?, voice?, latencyMs, mimeType?, audioBase64?, message? }`
  - 内置预设清单：`GEMINI_TTS_MODELS`、`GEMINI_TTS_VOICES`、`VOLCENGINE_TTS_VOICES`。
- `shared/providers/voice-tts-text.ts`（并从 `shared/voice.ts` 复导出）：
  - `cleanMarkdownForTts(markdown, options)`：剥离围栏代码块（跳过或替换为简洁提示）、去除行内代码反引号、剥离图片/HTML 标签、链接 `[label](url)` 保留 `label`（`stripLinks !== false`）、去除标题 `#` / 引用 `>` / 列表符号 / 粗斜体 `*`/`_` / 删除线 `~~` / 表格分隔符、折叠多余空白。
  - `splitTtsChunks(cleanText, options)`：按自然句界（`。！？!?；;\n` 及次级 `，,、`）切分，首段目标 `80–120` 字压低首播延迟，后续每段 `200–300` 字；超长无标点段落按字数安全兜底切分。

### 3.2 服务端模块与 HTTP 接口
- `server/modules/providers/secret-store.ts`：新增 `VOICE_TTS_SECRET_KEY = '__voice_tts:api_key'`、`isVoiceTtsSecretKey()`、`hasVoiceTtsSecret()`。
- `server/modules/voice/wav.ts`：44 字节 RIFF WAV 头封装与 `audio/L16` 采样率解析。
- `server/modules/voice/gemini-tts.ts`：Gemini TTS 协议调用与 PCM→WAV 转换。
- `server/modules/voice/volcengine-tts.ts`：火山方舟 Seed-TTS 2.0 调用、倍速映射（`speed <= 1 ? Math.round((speed - 1) * 200) : Math.round((speed - 1) * 100)`，钳位 `[-50, 100]`）与连续 JSON chunk 解析。
- `server/modules/voice/synthesize.ts`：
  - `listVoiceTtsProviders(config)`：筛选已启用且具备可用密钥的兼容提供商（`google-gemini` 协议提供商；以及 `ark-plan` / `volcengine` / `volces.com` 火山方舟提供商），返回 `{ id, name, protocol, engine }`。
  - `resolveVoiceTtsTarget(config, options)`：按「独立草稿/0600 密钥 → 关联提供商密钥 → 环境变量（`GEMINI_API_KEY` / `GOOGLE_API_KEY` / `ARK_API_KEY` / `VOLCENGINE_TTS_API_KEY`）」解析最终目标与端点。
  - `synthesizeSpeech(store, input, options)`：返回 `{ audio: Buffer, mimeType: 'audio/wav' | 'audio/mpeg', engine, model, voice }`。
  - `testVoiceTtsConnection(config, override, fetcher)`：合成简短试听语（按 locale 或默认中英试听句），返回首响耗时及 `audioBase64` / `mimeType` 供前端试听播放，出错时脱敏密钥并返回结构化信息。
- `server/http/voice-routes.ts`：新增 `POST /api/voice/synthesize`，直接输出二进制音频流（`Content-Type: audio/wav | audio/mpeg`、`Cache-Control: no-store`），通过 `withClientDisconnect` 透传 `AbortSignal`。
- `server/http/settings/gateway.ts` & `server/modules/gateway/service.ts`：持久化 `voiceTts` / `voiceTtsSecret`，`GET /api/config` 下发 `voiceTtsSecret` 与 `voiceTtsProviders`，新增 `POST /api/config/voice-tts-test`。

### 3.3 前端设置页与播放管线
- **设置页重构**：
  - `SettingsSection` 新增 `'voice'`，同步更新 `settingsPaths`、`settingsSection()`、`shared/workspace/workspace-location.ts`（`'/settings/voice'`）与 `SettingsPage` 左侧导航（图标 `Volume2`）。
  - `VoiceSettingsPanel` 上半部分承载 `VoiceTtsSettingsCard`（3 组清晰分区：合成引擎与凭证 + 试听测试、模型/音色/语速/风格、自动播报与朗读策略），下半部分承接从 `GatewaySettingsForm` 迁出的 `VoiceSttSettingsCard`。
- **播放管线（`frontend/src/features/voice-tts/`）**：
  - 全局单例 `ttsPlayer`（基于外部订阅 store + `useTtsPlayerState()`）：
    - 状态：`idle | loading | playing | paused | error`；记录 `messageId`、`sessionId`、`excerpt`、`chunkIndex`、`chunkCount`、`playbackRate`、`autoPlayBlocked`、`error`。
    - 抢占与取消：新播报请求立即 `stop()` 当前音频并 `abort()` 在途合成/预取请求。
    - 预取队列：播放 chunk `i` 时异步预取 chunk `i + 1`，切段无缝衔接。
    - 内存 LRU 缓存（最大 40 条）：键为 `(engine, model, voice, speedBucket, stylePrompt, chunkText)`，缓存 `ObjectURL`，淘汰或清空时调用 `URL.revokeObjectURL`。
    - 速度控制：Gemini 实时调整 `audio.playbackRate`；火山引擎在服务端按配置倍速合成并在播放条临时切换倍速时同步应用 `audio.playbackRate`（相对基准倍速比值）。
    - 自动播放降级：捕获 `NotAllowedError` 时将状态置为 `paused` 并标记 `autoPlayBlocked: true`，在迷你播放条以轻提示引导用户点击继续播放而非弹错误框。
  - **自动播报守卫（`useAutoTts`）**：
    - `events.ts` 在收到 `event.type === 'run.finished'` 且 `event.id > minLiveEventId`、`status === 'completed'`、`event.sessionId === viewedSessionId` 时通知 `live-events.ts`。
    - `useAutoTts` 仅对当前活跃主会话（非 `sideChatMode`、非定时任务/后台会话）生效；等待快照刷新拿到最新完成的 assistant 消息后，核对 `autoPlayedMessageIds` 防重播、临时静音开关、`autoPlayMaxChars` 上限后触发播放。
  - **互斥与顶栏**：
    - `VoiceInputButton` 开始录音前、`SessionChat` 提交新消息前调用 `ttsPlayer.stop()`。
    - 当 `voiceTts.autoPlay === true` 时，在会话顶栏显示一键临时静音按钮（`Volume2` / `VolumeX`），仅影响当前运行期内存态。

## 4. 验收标准与回退路径

- **验证计划**：
  1. Phase 1：单测覆盖 `cleanMarkdownForTts` / `splitTtsChunks`、Gemini PCM→WAV 封装与 `x-goog-api-key`、火山 Plan/Standard 端点与连续 JSON chunk 解析及错误码透出、Abort 取消、`ProviderSecretStore` 0600 持久化、`/api/voice/synthesize` 与 `/api/config/voice-tts-test`。
  2. Phase 2：设置页测试覆盖 `voice` 路由白名单、`VoiceSttSettingsCard` 迁移回归、TTS 表单校验与双语 i18n。
  3. Phase 3：前端单测覆盖单例播放器抢占与预取、LRU 淘汰与 `revokeObjectURL`、`NotAllowedError` 降级、自动播报守卫（后台会话/非 completed/历史回放/超长文本/防重播）、消息操作栏朗读按钮状态。
  4. 全量门禁：`npm run format:check`、`npm run check`、`npm run check:headers -- --base 005afc1`、`npm run build` 及相关单测全绿。
- **回退路径**：
  - `AppConfig.voiceTts` 为完全可选字段，旧配置无需数据库迁移即可无损启动；`voiceTts` 默认 `autoPlay: false`，零侵入既有对话流。
  - 若需回退，只需回滚本分支提交，`provider-secrets.json` 中的 `__voice_tts:api_key` 会被旧版 `load()` 安全忽略，不破坏已有模型或 STT 密钥。
