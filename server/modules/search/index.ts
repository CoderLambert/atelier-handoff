/**
 * @file search 领域模块根出口。
 * @implementation 统一向其他服务端领域模块暴露公共契约与用例入口。
 * @updated 2026-12-26T12:20:00-06:00
 */
export {
  buildGeminiSearchThinkingConfig,
  pickFastestGeminiSearchModel,
  pickLatestGeminiFlashModel,
  supportsMinimalOrOffThinking,
} from './gemini-models.js';
export {
  applyHostedModelOverride,
  clearHostedSearchCaches,
  listHostedSearchProviders,
  resolveSearchTarget,
  searchWithAnthropic,
  searchWithGoogleGemini,
  searchWithOpenAIResponses,
  supportsDirectHostedSearch,
} from './hosted.js';
export { buildHostedSearchPrompt, fetchJsonBackend } from './http-client.js';
export { clearGatewaySearchCaches, searchGateway } from './router.js';
export {
  addVerifiedSource,
  applyDomainPolicy,
  currentLocalDateString,
  emptySearchMessage,
  hostnameOf,
  isGoogleGroundingRedirectUrl,
  isHostedAnthropicSearchEndpoint,
  isRecord,
  mergeSupplementedResults,
  rankSearchSources,
} from './sources.js';
export {
  ANTHROPIC_VERSION,
  BRAVE_FRESHNESS,
  DEFAULT_BRAVE_ENDPOINT,
  DEFAULT_TAVILY_ENDPOINT,
  DISCOVERED_FLASH_TTL_MS,
  FAILED_BACKEND_COOLDOWN_MS,
  FAILED_MODEL_COOLDOWN_MS,
  gatewaySearchArgs,
  gatewaySearchTimeRangeSchema,
  gatewaySearchTopicSchema,
  GOOGLE_GROUNDING_REDIRECT_HOST,
  GOOGLE_GROUNDING_REDIRECT_PREFIX,
  HOSTED_SEARCH_ENDPOINTS,
  HOSTED_SEARCH_TIMEOUT_MS,
  MAX_SEARCH_RESPONSE_BYTES,
  NO_HOSTED_SEARCH_HOSTS,
  NO_HOSTED_SEARCH_VENDORS,
  SEARCH_CACHE_MAX_ENTRIES,
  SEARCH_CACHE_TTL_MS,
  SPARSE_OPEN_WEB_THRESHOLD,
  STANDALONE_SEARCH_TIMEOUT_MS,
  TIME_RANGE_ZH,
  type GatewaySearchDiagnostics,
  type GatewaySearchOptions,
  type GatewaySearchResult,
  type GatewaySearchSource,
  type GatewaySearchTimeRange,
  type GatewaySearchTopic,
  type HostedSearchProviderEntry,
  type InFlightSearch,
  type RankSearchSourcesOptions,
} from './types.js';
