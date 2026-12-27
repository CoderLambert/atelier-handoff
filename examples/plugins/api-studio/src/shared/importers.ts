/**
 * @file API Studio 规范导入器统一入口（cURL / OpenAPI / Swagger / Postman / Env / 幂等合并）。
 * @implementation 聚合 shared/importers/ 下各领域子模块的具名导出，保持零 export *。
 * @updated 2026-12-26T19:35:00-08:00
 */
export { parseCurlCommand, parseStructuredDocument } from './importers/curl.js';
export { extractOpenApiServers, importOpenApiDocument } from './importers/openapi.js';
export { autoImportSpec, importPostmanCollection } from './importers/postman.js';
export {
  computeCollectionMergeDiff,
  filterIncomingCollectionByKeys,
  getEndpointMergeKey,
  mergeImportedCollection,
  type CollectionMergeDiffSummary,
  type EndpointFieldDiff,
  type EndpointMergeDiffItem,
} from './importers/merge-diff.js';
export {
  parseEnvironmentImport,
  type ParsedEnvImportResult,
  type ParsedEnvImportVariable,
} from './importers/environment.js';
