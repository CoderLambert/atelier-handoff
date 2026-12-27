/**
 * @file providers 领域模块根出口。
 * @implementation 统一向其他服务端领域模块暴露公共契约与用例入口。
 * @updated 2026-12-26T12:20:00-06:00
 */
export {
  createAiSdkModel,
  createDeepSeekProvider,
  createGoogleProvider,
  createOpenAiProvider,
  DeepSeekTransport,
  GoogleGeminiTransport,
  mapAiSdkFinishReason,
  mapAiSdkUsage,
  normalizeDeepSeekBaseUrl,
  normalizeGoogleBaseUrl,
  normalizeOpenAiBaseUrl,
  normalizeToolSchema,
  OpenAIResponsesTransport,
  redactTokenAndSecrets,
  sanitizeJsonSchemaForGemini,
} from './ai-sdk-transports.js';
export {
  formatSanitizedAnthropicError,
  normalizeAnthropicBridgeRequest,
  openAnthropicBridge,
  SKIP_THOUGHT_SIGNATURE_VALIDATOR,
  type AnthropicBridgeHandle,
  type OpenAnthropicBridgeOptions,
} from './anthropic-bridge.js';
export { readLiveContextWindow, readLiveMaxOutputTokens } from './context-window-fields.js';
export { discoverProviderModels, discoverSingleProvider } from './discovery.js';
export {
  createIdleAbort,
  type IdleAbort,
  type IdleAbortOptions,
  type IdleAbortReason,
} from './idle-abort.js';
export {
  AnthropicMessagesTransport,
  buildAnthropicMessagesBody,
  buildOpenAIChatBody,
  defaultLlmClient,
  LlmClient,
  LlmError,
  OpenAIChatTransport,
  type LlmContentBlock,
  type LlmErrorKind,
  type LlmMessage,
  type LlmRequest,
  type LlmResponse,
  type LlmTaskKind,
  type LlmToolChoice,
  type LlmTransport,
  type LlmUsage,
} from './llm-client.js';
export { magpieModel, magpieModels, magpieOrigin } from './magpie-models.js';
export {
  createModelsDevCatalog,
  DEFAULT_MODELS_DEV_URL,
  lookupModelsDevIndex,
  projectModelsDevApiPayload,
  type CreateModelsDevCatalogOptions,
  type ModelsDevCatalog,
  type ModelsDevIndex,
  type ModelsDevListQuery,
  type ModelsDevLookupQuery,
  type ModelsDevModelEntry,
} from './models-dev.js';
export {
  fetchOllamaContextWindows,
  isLikelyOllamaEndpoint,
  parseOllamaShowContextWindow,
} from './ollama-context.js';
export {
  resolveChatCompletionsEndpoint,
  resolveDiscoveryEndpoint,
  resolveEffectiveModelRoute,
  resolveGatewayToken,
  resolveMessagesEndpoint,
  resolveModelTarget,
  resolveProviderToken,
  type EffectiveModelRoute,
  type ProviderAuthScheme,
  type ProviderKind,
  type ProviderProtocol,
  type ResolvedModelTarget,
  type ResolveModelTargetOptions,
} from './resolver.js';
export {
  getStoredProviderSecret,
  getStoredWebSearchSecret,
  isVoiceSttSecretKey,
  isVoiceTtsSecretKey,
  isWebSearchSecretKey,
  ProviderSecretStore,
  setActiveProviderSecretStore,
  VOICE_STT_SECRET_KEY,
  VOICE_TTS_SECRET_KEY,
  WEB_SEARCH_SECRET_KEYS,
  type ProviderSecretStoreIssue,
} from './secret-store.js';
export {
  buildProviderAuthHeaders,
  DEFAULT_MAX_RESPONSE_BYTES,
  parseUpstreamErrorBody,
  readBoundedResponseBytes,
} from './transport-types.js';
export { sideChatRouteKey } from './side-chat-route.js';
