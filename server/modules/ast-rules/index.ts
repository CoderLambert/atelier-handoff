/**
 * @file 暴露 server/modules/ast-rules 的公共入口与具名导出，禁止通配重导出。
 * @implementation 聚合二进制解析、配置发现、规则目录索引、扫描执行器、增量过滤、写后自愈检查器与工作区结构化搜索替换的显式具名 API。
 * @updated 2026-12-28T03:20:00-06:00
 */
export { resolveBundledAstGrepBinary, type ResolveAstGrepBinaryOptions } from './binary.js';
export {
  discoverAstRulesConfig,
  resolveBuiltinAstRulesConfigPath,
  type AstRulesConfigSource,
  type DiscoverAstRulesConfigOptions,
  type DiscoveredAstRulesConfig,
  type ResolveBuiltinAstRulesConfigOptions,
} from './config-discovery.js';
export {
  computeChangedLineSpans,
  filterMatchesByChangedSpans,
  type ChangedLineSpan,
} from './delta-filter.js';
export {
  DEFAULT_POST_EDIT_TIMEOUT_MS,
  MAX_POST_EDIT_SNAPSHOT_ENTRIES,
  createAstPostEditInspector,
  type AstPostEditHookEvent,
  type AstPostEditInspector,
  type CreateAstPostEditInspectorOptions,
} from './post-edit-inspector.js';
export {
  loadAstRuleCatalog,
  loadAstRuleMap,
  loadIndexedAstRulesFromConfig,
  normalizeCanonicalRuleId,
  parseAstRuleYamlDocuments,
  type IndexedAstRuleDocument,
} from './rule-catalog.js';
export {
  buildAstRuleYamlFromBeforeAfter,
  previewAstRule,
  type PreviewAstRuleParams,
} from './rule-builder.js';
export {
  DEFAULT_AST_SCAN_TIMEOUT_MS,
  MAX_AST_SCAN_BYTES,
  scanFileWithAstGrep,
  scanStdinWithAstGrep,
  toOneBasedLspRange,
  type AstGrepRawPosition,
  type AstGrepRawRange,
  type ScanFileWithAstGrepOptions,
  type ScanStdinWithAstGrepOptions,
} from './runner.js';
export {
  expandAstSearchLanguages,
  isOverlyBroadAstPattern,
  replaceAstWorkspace,
  searchAstWorkspace,
  type ReplaceAstWorkspaceParams,
  type SearchAstWorkspaceParams,
} from './search.js';
