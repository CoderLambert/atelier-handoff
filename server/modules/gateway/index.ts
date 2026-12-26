/**
 * @file gateway 领域模块根出口。
 * @implementation 显式命名导出 gateway 自身公共服务、模型目录、托管中继与联网搜索门面，移除 providers 通配透传与全部 export *。
 * @updated 2026-12-26T13:15:00Z
 */
export { openManagedShuntRequestIds } from './managed/shunt-request-ids.js';
export { gatewayModelId, gatewayModels } from './models.js';
export {
  buildGeminiSearchThinkingConfig,
  clearGatewaySearchCaches,
  gatewaySearchArgs,
  gatewaySearchTimeRangeSchema,
  gatewaySearchTopicSchema,
  gatewayToken,
  HOSTED_SEARCH_TIMEOUT_MS,
  isGoogleGroundingRedirectUrl,
  listHostedSearchProviders,
  pickFastestGeminiSearchModel,
  pickLatestGeminiFlashModel,
  rankSearchSources,
  resolveSearchTarget,
  searchGateway,
  supportsDirectHostedSearch,
  supportsMinimalOrOffThinking,
  type GatewaySearchDiagnostics,
  type GatewaySearchOptions,
  type GatewaySearchResult,
  type GatewaySearchSource,
  type GatewaySearchTimeRange,
  type GatewaySearchTopic,
  type HostedSearchProviderEntry,
  type RankSearchSourcesOptions,
} from './search.js';
export { createGatewayService, type GatewayConfigPatch, type GatewayService } from './service.js';
