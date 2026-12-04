/**
 * @file 联网搜索网关薄门面，对外统一复导出 server/modules/search/ 各层能力。
 * @implementation 保持既有导入路径兼容，将类型与配置、纯辅助函数、托管目标解析及两级路由编排委托给 server/modules/search/ 子模块。
 * @updated 2026-12-04T14:35:00+08:00
 */
export { resolveGatewayToken as gatewayToken } from '#server/modules/providers/index.js';
export {
  buildGeminiSearchThinkingConfig,
  isGoogleGroundingRedirectUrl,
  pickFastestGeminiSearchModel,
  pickLatestGeminiFlashModel,
  rankSearchSources,
  supportsMinimalOrOffThinking,
} from '#server/modules/search/index.js';
export {
  listHostedSearchProviders,
  resolveSearchTarget,
  supportsDirectHostedSearch,
} from '#server/modules/search/index.js';
export { clearGatewaySearchCaches, searchGateway } from '#server/modules/search/index.js';
export {
  gatewaySearchArgs,
  gatewaySearchTimeRangeSchema,
  gatewaySearchTopicSchema,
  HOSTED_SEARCH_TIMEOUT_MS,
  type GatewaySearchDiagnostics,
  type GatewaySearchOptions,
  type GatewaySearchResult,
  type GatewaySearchSource,
  type GatewaySearchTimeRange,
  type GatewaySearchTopic,
  type HostedSearchProviderEntry,
  type RankSearchSourcesOptions,
} from '#server/modules/search/index.js';
